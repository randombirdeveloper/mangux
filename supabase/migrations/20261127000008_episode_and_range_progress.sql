alter table public.user_media
  add column if not exists episode_season_number integer check (episode_season_number is null or episode_season_number >= 0),
  add column if not exists episode_number numeric(14,4) check (episode_number is null or episode_number >= 0);

do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any (con.conkey)
    where nsp.nspname = 'public'
      and rel.relname = 'tracking_events'
      and con.contype = 'c'
      and att.attname = 'event_type'
  loop
    execute format('alter table public.tracking_events drop constraint %I', v_constraint_name);
  end loop;
end $$;

alter table public.tracking_events
  add constraint tracking_events_event_type_check
  check (
    event_type in (
      'add',
      'status_change',
      'complete_movie',
      'undo_movie',
      'complete_unit',
      'undo_unit',
      'set_episode_progress',
      'set_chapter_units',
      'set_counter',
      'set_label',
      'set_score',
      'set_note',
      'set_favorite',
      'set_showcase',
      'start_rewatch',
      'delete_entry',
      'resolve_conflict'
    )
  );

create or replace function public.apply_tracking_action(
  p_action_id uuid,
  p_payload_hash text,
  p_expected_revision integer,
  p_action jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_prev_event public.tracking_events%rowtype;
  v_existing public.user_media%rowtype;
  v_has_existing boolean := false;
  v_media_id uuid;
  v_event_type text;
  v_run_id uuid;
  v_target_run_id uuid;
  v_new_revision integer;
  v_result jsonb;
  v_unit_id text;
  v_unit_type text;
  v_runtime_minutes integer;
  v_runtime_is_estimate boolean;
  v_next_status text;
  v_next_score integer;
  v_is_manual boolean;
  v_manual_title text;
  v_manual_kind text;
  v_manual_format text;
  v_manual_release_status text;
  v_existing_media_owner uuid;
  v_existing_media_manual boolean;
  v_next_ep jsonb;
  v_ep_season integer;
  v_ep_number numeric(14,4);
  v_completed_payloads jsonb;
  v_completed_units jsonb;
  v_unit_item jsonb;
  v_completed_count integer := 0;
  v_next_volume_count integer;
  v_has_active_chapters boolean := false;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_action_id is null or p_payload_hash is null or char_length(trim(p_payload_hash)) = 0 then
    raise exception 'INVALID_ACTION_ENVELOPE';
  end if;

  select *
  into v_prev_event
  from public.tracking_events te
  where te.user_id = v_user_id
    and te.action_id = p_action_id;

  if found then
    if v_prev_event.payload_hash <> p_payload_hash then
      raise exception 'ACTION_ID_PAYLOAD_MISMATCH';
    end if;
    return v_prev_event.result_snapshot || jsonb_build_object('idempotentReplay', true);
  end if;

  v_media_id := (p_action ->> 'mediaId')::uuid;
  v_event_type := p_action ->> 'eventType';
  v_run_id := coalesce((p_action ->> 'runId')::uuid, gen_random_uuid());
  v_is_manual := coalesce((p_action ->> 'isManual')::boolean, false);

  if v_media_id is null or v_event_type is null then
    raise exception 'INVALID_TRACKING_ACTION';
  end if;

  if v_is_manual then
    select m.is_manual, m.owner_user_id
    into v_existing_media_manual, v_existing_media_owner
    from public.media m
    where m.id = v_media_id;

    if found and (not v_existing_media_manual or v_existing_media_owner is distinct from v_user_id) then
      raise exception 'FORBIDDEN_MEDIA_OWNER';
    end if;

    v_manual_title := coalesce(
      nullif(trim(coalesce(p_action ->> 'snapshotTitle', p_action ->> 'title', '')), ''),
      'Untitled'
    );
    v_manual_kind := coalesce(p_action ->> 'mediaKind', p_action ->> 'kind', 'movie');
    if v_manual_kind not in ('movie', 'series', 'anime', 'manga', 'manhwa', 'manhua') then
      v_manual_kind := 'movie';
    end if;
    v_manual_format := coalesce(p_action ->> 'trackingFormat', 'movie');
    if v_manual_format not in ('movie', 'episode', 'chapter') then
      v_manual_format := 'movie';
    end if;
    v_manual_release_status := coalesce(p_action ->> 'releaseStatus', 'unknown');
    if v_manual_release_status not in ('ongoing', 'completed', 'hiatus', 'upcoming', 'unknown') then
      v_manual_release_status := 'unknown';
    end if;

    insert into public.media (
      id,
      kind,
      tracking_format,
      original_title,
      titles,
      total_units,
      runtime_minutes,
      release_status,
      provider,
      is_manual,
      owner_user_id,
      policy_version
    ) values (
      v_media_id,
      v_manual_kind,
      v_manual_format,
      v_manual_title,
      jsonb_build_object('original', v_manual_title),
      case when (p_action ->> 'totalUnits') is not null then greatest(0, (p_action ->> 'totalUnits')::integer) else null end,
      case when (p_action ->> 'runtimeMinutes') is not null then greatest(0, (p_action ->> 'runtimeMinutes')::integer) else null end,
      v_manual_release_status,
      'manual',
      true,
      v_user_id,
      1
    )
    on conflict (id) do nothing;
  end if;

  select *
  into v_existing
  from public.user_media um
  where um.user_id = v_user_id
    and um.media_id = v_media_id
  for update;

  v_has_existing := found;

  if v_has_existing and v_existing.revision <> p_expected_revision then
    if v_event_type not in ('complete_unit', 'complete_movie') then
      return jsonb_build_object(
        'status', 'conflict',
        'idempotentReplay', false,
        'field', v_event_type,
        'serverRevision', v_existing.revision,
        'authoritativeState', jsonb_build_object(
          'mediaId', v_existing.media_id,
          'status', v_existing.status,
          'score', v_existing.score,
          'isFavorite', v_existing.is_favorite,
          'privateNote', v_existing.private_note,
          'showInShowcase', v_existing.show_in_showcase,
          'activeRunId', v_existing.active_run_id,
          'runCount', v_existing.run_count,
          'chapterProgressMode', v_existing.chapter_progress_mode,
          'chapterCounter', v_existing.chapter_counter,
          'chapterLastLabel', v_existing.chapter_last_label,
          'volumeCount', v_existing.volume_count,
          'episodeSeasonNumber', v_existing.episode_season_number,
          'episodeNumber', v_existing.episode_number,
          'revision', v_existing.revision,
          'updatedAt', v_existing.updated_at
        )
      );
    end if;
  end if;

  if not v_has_existing then
    if v_event_type = 'delete_entry' then
      v_new_revision := 1;
    else
      insert into public.user_media (
        user_id,
        media_id,
        media_kind,
        tracking_format,
        status,
        active_run_id,
        run_count,
        is_manual,
        snapshot_title,
        snapshot_poster_url,
        revision
      ) values (
        v_user_id,
        v_media_id,
        coalesce(p_action ->> 'mediaKind', p_action ->> 'kind', 'movie'),
        coalesce(p_action ->> 'trackingFormat', 'movie'),
        coalesce(p_action ->> 'status', 'planned'),
        v_run_id,
        1,
        v_is_manual,
        coalesce(p_action ->> 'snapshotTitle', p_action ->> 'title', 'Untitled'),
        p_action ->> 'snapshotPosterUrl',
        1
      )
      returning * into v_existing;
      v_new_revision := v_existing.revision;
    end if;
  else
    v_new_revision := v_existing.revision + 1;
  end if;

  if v_event_type = 'complete_movie' or v_event_type = 'complete_unit' then
    v_unit_id := coalesce(p_action ->> 'unitId', 'movie-run-' || v_existing.active_run_id::text);
    v_unit_type := coalesce(p_action ->> 'unitType', case when v_event_type = 'complete_movie' then 'movie' else 'episode' end);
    v_runtime_minutes := (p_action ->> 'runtimeMinutes')::integer;
    v_runtime_is_estimate := coalesce((p_action ->> 'runtimeIsEstimate')::boolean, false);

    insert into public.user_unit_progress (
      user_id,
      media_id,
      unit_id,
      run_id,
      unit_type,
      runtime_minutes,
      runtime_is_estimate,
      completed_at,
      undone_at,
      last_action_id
    ) values (
      v_user_id,
      v_media_id,
      v_unit_id,
      coalesce((p_action ->> 'runId')::uuid, v_existing.active_run_id),
      v_unit_type,
      v_runtime_minutes,
      v_runtime_is_estimate,
      now(),
      null,
      p_action_id
    )
    on conflict (user_id, media_id, run_id, unit_id) do update
      set undone_at = null,
          completed_at = now(),
          runtime_minutes = coalesce(excluded.runtime_minutes, public.user_unit_progress.runtime_minutes),
          runtime_is_estimate = excluded.runtime_is_estimate,
          last_action_id = p_action_id;

    v_next_status := case
      when v_event_type = 'complete_movie' then 'completed'
      when v_existing.status = 'planned' then 'inProgress'
      else v_existing.status
    end;

    v_ep_season := case
      when p_action ? 'episodeSeasonNumber' then
        case when (p_action ->> 'episodeSeasonNumber') is not null then (p_action ->> 'episodeSeasonNumber')::integer else null end
      else v_existing.episode_season_number
    end;
    v_ep_number := case
      when p_action ? 'episodeNumber' then
        case when (p_action ->> 'episodeNumber') is not null then (p_action ->> 'episodeNumber')::numeric(14,4) else null end
      else v_existing.episode_number
    end;

    if (v_ep_season is not null and v_ep_season < 0) or (v_ep_number is not null and v_ep_number < 0) then
      raise exception 'INVALID_EPISODE_PROGRESS';
    end if;

    update public.user_media
    set status = v_next_status,
        episode_season_number = v_ep_season,
        episode_number = v_ep_number,
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'undo_movie' or v_event_type = 'undo_unit' then
    v_unit_id := coalesce(p_action ->> 'unitId', 'movie-run-' || v_existing.active_run_id::text);
    update public.user_unit_progress
    set undone_at = now(),
        last_action_id = p_action_id
    where user_id = v_user_id
      and media_id = v_media_id
      and run_id = coalesce((p_action ->> 'runId')::uuid, v_existing.active_run_id)
      and unit_id = v_unit_id;

    update public.user_media
    set status = coalesce(p_action ->> 'status', v_existing.status),
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'set_episode_progress' then
    v_target_run_id := coalesce((p_action ->> 'runId')::uuid, v_existing.active_run_id);

    if p_action ? 'nextEpisodeProgress' then
      v_next_ep := p_action -> 'nextEpisodeProgress';
      if v_next_ep is null or jsonb_typeof(v_next_ep) = 'null' then
        v_ep_season := null;
        v_ep_number := null;
      elsif jsonb_typeof(v_next_ep) = 'object' then
        v_ep_season := case
          when (v_next_ep ->> 'seasonNumber') is not null then (v_next_ep ->> 'seasonNumber')::integer
          else null
        end;
        v_ep_number := case
          when (v_next_ep ->> 'episodeNumber') is not null then (v_next_ep ->> 'episodeNumber')::numeric(14,4)
          else null
        end;
      else
        raise exception 'INVALID_EPISODE_PROGRESS';
      end if;
    elsif (p_action ? 'episodeSeasonNumber') or (p_action ? 'episodeNumber') then
      v_ep_season := case
        when (p_action ->> 'episodeSeasonNumber') is not null then (p_action ->> 'episodeSeasonNumber')::integer
        else null
      end;
      v_ep_number := case
        when (p_action ->> 'episodeNumber') is not null then (p_action ->> 'episodeNumber')::numeric(14,4)
        else null
      end;
    else
      v_ep_season := null;
      v_ep_number := null;
    end if;

    if (v_ep_season is not null and v_ep_season < 0) or (v_ep_number is not null and v_ep_number < 0) then
      raise exception 'INVALID_EPISODE_PROGRESS';
    end if;

    v_completed_payloads := case
      when jsonb_typeof(p_action -> 'completedUnitPayloads') = 'array' then p_action -> 'completedUnitPayloads'
      else '[]'::jsonb
    end;
    v_completed_units := case
      when jsonb_typeof(p_action -> 'completedUnits') = 'array' then p_action -> 'completedUnits'
      else '[]'::jsonb
    end;

    if jsonb_array_length(v_completed_payloads) > 0 then
      v_completed_count := jsonb_array_length(v_completed_payloads);
      for v_unit_item in select value from jsonb_array_elements(v_completed_payloads)
      loop
        v_unit_id := v_unit_item ->> 'unitId';
        if v_unit_id is null or char_length(trim(v_unit_id)) = 0 then
          continue;
        end if;
        v_unit_type := coalesce(v_unit_item ->> 'unitType', 'episode');
        v_runtime_minutes := case
          when (v_unit_item ->> 'runtimeMinutes') is not null then (v_unit_item ->> 'runtimeMinutes')::integer
          else null
        end;
        v_runtime_is_estimate := coalesce((v_unit_item ->> 'runtimeIsEstimate')::boolean, false);

        insert into public.user_unit_progress (
          user_id,
          media_id,
          unit_id,
          run_id,
          unit_type,
          runtime_minutes,
          runtime_is_estimate,
          completed_at,
          undone_at,
          last_action_id
        ) values (
          v_user_id,
          v_media_id,
          v_unit_id,
          v_target_run_id,
          v_unit_type,
          v_runtime_minutes,
          v_runtime_is_estimate,
          now(),
          null,
          p_action_id
        )
        on conflict (user_id, media_id, run_id, unit_id) do update
          set undone_at = null,
              completed_at = now(),
              runtime_minutes = coalesce(excluded.runtime_minutes, public.user_unit_progress.runtime_minutes),
              runtime_is_estimate = case
                when excluded.runtime_minutes is not null then excluded.runtime_is_estimate
                else public.user_unit_progress.runtime_is_estimate
              end,
              last_action_id = p_action_id;
      end loop;
    elsif jsonb_array_length(v_completed_units) > 0 then
      v_completed_count := jsonb_array_length(v_completed_units);
      for v_unit_id in select value from jsonb_array_elements_text(v_completed_units)
      loop
        if v_unit_id is null or char_length(trim(v_unit_id)) = 0 then
          continue;
        end if;
        insert into public.user_unit_progress (
          user_id,
          media_id,
          unit_id,
          run_id,
          unit_type,
          runtime_minutes,
          runtime_is_estimate,
          completed_at,
          undone_at,
          last_action_id
        ) values (
          v_user_id,
          v_media_id,
          v_unit_id,
          v_target_run_id,
          'episode',
          null,
          false,
          now(),
          null,
          p_action_id
        )
        on conflict (user_id, media_id, run_id, unit_id) do update
          set undone_at = null,
              completed_at = now(),
              last_action_id = p_action_id;
      end loop;
    else
      v_completed_count := 0;
    end if;

    for v_unit_id in
      select value
      from jsonb_array_elements_text(
        case
          when jsonb_typeof(p_action -> 'undoneUnitIds') = 'array' then p_action -> 'undoneUnitIds'
          else '[]'::jsonb
        end
      )
    loop
      update public.user_unit_progress
      set undone_at = now(),
          last_action_id = p_action_id
      where user_id = v_user_id
        and media_id = v_media_id
        and run_id = v_target_run_id
        and unit_id = v_unit_id;
    end loop;

    v_next_status := case
      when v_existing.status = 'planned' and (coalesce(v_ep_number, 0) > 0 or v_completed_count > 0) then 'inProgress'
      else v_existing.status
    end;

    update public.user_media
    set episode_season_number = v_ep_season,
        episode_number = v_ep_number,
        status = v_next_status,
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'set_chapter_units' then
    v_target_run_id := coalesce((p_action ->> 'runId')::uuid, v_existing.active_run_id);
    v_completed_units := case
      when jsonb_typeof(p_action -> 'completedUnits') = 'array' then p_action -> 'completedUnits'
      else '[]'::jsonb
    end;

    for v_unit_id in select value from jsonb_array_elements_text(v_completed_units)
    loop
      if v_unit_id is null or char_length(trim(v_unit_id)) = 0 then
        continue;
      end if;
      insert into public.user_unit_progress (
        user_id,
        media_id,
        unit_id,
        run_id,
        unit_type,
        runtime_minutes,
        runtime_is_estimate,
        completed_at,
        undone_at,
        last_action_id
      ) values (
        v_user_id,
        v_media_id,
        v_unit_id,
        v_target_run_id,
        'chapter',
        null,
        false,
        now(),
        null,
        p_action_id
      )
      on conflict (user_id, media_id, run_id, unit_id) do update
        set undone_at = null,
            completed_at = now(),
            last_action_id = p_action_id;
    end loop;

    for v_unit_id in
      select value
      from jsonb_array_elements_text(
        case
          when jsonb_typeof(p_action -> 'undoneUnitIds') = 'array' then p_action -> 'undoneUnitIds'
          else '[]'::jsonb
        end
      )
    loop
      update public.user_unit_progress
      set undone_at = now(),
          last_action_id = p_action_id
      where user_id = v_user_id
        and media_id = v_media_id
        and run_id = v_target_run_id
        and unit_id = v_unit_id;
    end loop;

    v_next_volume_count := greatest(
      0,
      coalesce(
        (p_action -> 'nextChapterProgress' ->> 'volumeCount')::integer,
        (p_action ->> 'volumeCount')::integer,
        v_existing.volume_count
      )
    );

    select exists (
      select 1
      from public.user_unit_progress uup
      where uup.user_id = v_user_id
        and uup.media_id = v_media_id
        and uup.run_id = v_target_run_id
        and uup.unit_type = 'chapter'
        and uup.undone_at is null
    )
    into v_has_active_chapters;

    v_next_status := case
      when v_existing.status = 'planned' and (v_has_active_chapters or jsonb_array_length(v_completed_units) > 0 or v_next_volume_count > 0) then 'inProgress'
      else v_existing.status
    end;

    update public.user_media
    set chapter_progress_mode = 'units',
        volume_count = v_next_volume_count,
        status = v_next_status,
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'status_change' then
    update public.user_media
    set status = p_action ->> 'status',
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'set_score' then
    v_next_score := (p_action ->> 'score')::integer;
    if v_next_score is not null and (v_next_score < 0 or v_next_score > 100) then
      raise exception 'INVALID_SCORE_RANGE';
    end if;
    update public.user_media
    set score = v_next_score,
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'set_note' then
    update public.user_media
    set private_note = p_action ->> 'privateNote',
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'set_favorite' then
    update public.user_media
    set is_favorite = coalesce((p_action ->> 'isFavorite')::boolean, false),
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'set_showcase' then
    update public.user_media
    set show_in_showcase = coalesce((p_action ->> 'showInShowcase')::boolean, false),
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'set_counter' then
    update public.user_media
    set chapter_progress_mode = 'counter',
        chapter_counter = greatest(0, coalesce((p_action ->> 'chapterCount')::numeric, (p_action ->> 'chapterCounter')::numeric, v_existing.chapter_counter)),
        volume_count = greatest(0, coalesce((p_action ->> 'volumeCount')::integer, v_existing.volume_count)),
        status = case when v_existing.status = 'planned' then 'inProgress' else v_existing.status end,
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'set_label' then
    update public.user_media
    set chapter_progress_mode = 'label',
        chapter_last_label = coalesce(p_action ->> 'lastLabel', p_action ->> 'chapterLastLabel'),
        volume_count = greatest(0, coalesce((p_action ->> 'volumeCount')::integer, v_existing.volume_count)),
        status = case when v_existing.status = 'planned' then 'inProgress' else v_existing.status end,
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'start_rewatch' then
    update public.user_media
    set active_run_id = coalesce((p_action ->> 'nextRunId')::uuid, gen_random_uuid()),
        run_count = v_existing.run_count + 1,
        status = 'inProgress',
        episode_season_number = null,
        episode_number = null,
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'resolve_conflict' then
    v_next_score := case
      when p_action ? 'score' then (p_action ->> 'score')::integer
      else v_existing.score
    end;
    if v_next_score is not null and (v_next_score < 0 or v_next_score > 100) then
      raise exception 'INVALID_SCORE_RANGE';
    end if;

    v_ep_season := case
      when p_action ? 'episodeSeasonNumber' then
        case when (p_action ->> 'episodeSeasonNumber') is not null then (p_action ->> 'episodeSeasonNumber')::integer else null end
      when p_action ? 'episodeProgress' then
        case
          when jsonb_typeof(p_action -> 'episodeProgress') = 'object' and ((p_action -> 'episodeProgress') ->> 'seasonNumber') is not null
          then ((p_action -> 'episodeProgress') ->> 'seasonNumber')::integer
          else null
        end
      else v_existing.episode_season_number
    end;
    v_ep_number := case
      when p_action ? 'episodeNumber' then
        case when (p_action ->> 'episodeNumber') is not null then (p_action ->> 'episodeNumber')::numeric(14,4) else null end
      when p_action ? 'episodeProgress' then
        case
          when jsonb_typeof(p_action -> 'episodeProgress') = 'object' and ((p_action -> 'episodeProgress') ->> 'episodeNumber') is not null
          then ((p_action -> 'episodeProgress') ->> 'episodeNumber')::numeric(14,4)
          else null
        end
      else v_existing.episode_number
    end;

    if (v_ep_season is not null and v_ep_season < 0) or (v_ep_number is not null and v_ep_number < 0) then
      raise exception 'INVALID_EPISODE_PROGRESS';
    end if;

    update public.user_media
    set status = coalesce(p_action ->> 'status', v_existing.status),
        score = v_next_score,
        private_note = case
          when p_action ? 'privateNote' then p_action ->> 'privateNote'
          else v_existing.private_note
        end,
        is_favorite = coalesce((p_action ->> 'isFavorite')::boolean, v_existing.is_favorite),
        show_in_showcase = coalesce((p_action ->> 'showInShowcase')::boolean, v_existing.show_in_showcase),
        chapter_progress_mode = coalesce(p_action ->> 'chapterProgressMode', v_existing.chapter_progress_mode),
        chapter_counter = greatest(0, coalesce((p_action ->> 'chapterCounter')::numeric, (p_action ->> 'chapterCount')::numeric, v_existing.chapter_counter)),
        chapter_last_label = case
          when p_action ? 'chapterLastLabel' then p_action ->> 'chapterLastLabel'
          when p_action ? 'lastLabel' then p_action ->> 'lastLabel'
          else v_existing.chapter_last_label
        end,
        volume_count = greatest(0, coalesce((p_action ->> 'volumeCount')::integer, v_existing.volume_count)),
        episode_season_number = v_ep_season,
        episode_number = v_ep_number,
        active_run_id = coalesce((p_action ->> 'activeRunId')::uuid, v_existing.active_run_id),
        run_count = greatest(1, coalesce((p_action ->> 'runCount')::integer, v_existing.run_count)),
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'delete_entry' then
    delete from public.user_unit_progress
    where user_id = v_user_id and media_id = v_media_id;

    if v_existing.id is not null then
      delete from public.user_media
      where id = v_existing.id;
    end if;
  else
    update public.user_media
    set revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;
  end if;

  perform public.recompute_user_stats(v_user_id);

  v_result := jsonb_build_object(
    'status', 'applied',
    'idempotentReplay', false,
    'revision', v_new_revision,
    'mediaId', v_media_id,
    'eventType', v_event_type
  );

  insert into public.tracking_events (
    user_id,
    action_id,
    media_id,
    run_id,
    event_type,
    payload,
    payload_hash,
    expected_revision,
    resulting_revision,
    result_snapshot
  ) values (
    v_user_id,
    p_action_id,
    v_media_id,
    coalesce(v_existing.active_run_id, v_run_id),
    v_event_type,
    p_action,
    p_payload_hash,
    p_expected_revision,
    v_new_revision,
    v_result
  );

  return v_result;
end;
$$;

revoke all on function public.apply_tracking_action(uuid, text, integer, jsonb) from public, anon;
grant execute on function public.apply_tracking_action(uuid, text, integer, jsonb) to authenticated;

create or replace function public.merge_guest_batch(
  p_batch_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_payload_hash text;
  v_existing_batch public.guest_merge_batches%rowtype;
  v_manual jsonb;
  v_entry jsonb;
  v_unit jsonb;
  v_media_id uuid;
  v_existing_media public.user_media%rowtype;
  v_resolution text;
  v_unit_resolution text;
  v_merged_count integer := 0;
  v_conflict_count integer := 0;
  v_conflicts jsonb := '[]'::jsonb;
  v_summary jsonb;
  v_manual_title text;
  v_manual_kind text;
  v_manual_format text;
  v_manual_release_status text;
  v_existing_catalog_manual boolean;
  v_existing_catalog_owner uuid;
  v_guest_ep_season integer;
  v_guest_ep_number numeric(14,4);
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_batch_id is null or p_payload is null then
    raise exception 'INVALID_MERGE_BATCH';
  end if;

  v_payload_hash := encode(digest(p_payload::text, 'sha256'), 'hex');

  select *
  into v_existing_batch
  from public.guest_merge_batches gmb
  where gmb.user_id = v_user_id
    and gmb.batch_id = p_batch_id;

  if found then
    if v_existing_batch.payload_hash <> v_payload_hash then
      raise exception 'BATCH_ID_PAYLOAD_MISMATCH';
    end if;
    return v_existing_batch.result_summary || jsonb_build_object('idempotentReplay', true);
  end if;

  for v_manual in select value from jsonb_array_elements(coalesce(p_payload -> 'manualMedia', '[]'::jsonb))
  loop
    v_media_id := coalesce((v_manual ->> 'mediaId')::uuid, (v_manual ->> 'id')::uuid);
    if v_media_id is null then
      continue;
    end if;

    select m.is_manual, m.owner_user_id
    into v_existing_catalog_manual, v_existing_catalog_owner
    from public.media m
    where m.id = v_media_id;

    if found and (not v_existing_catalog_manual or v_existing_catalog_owner is distinct from v_user_id) then
      raise exception 'FORBIDDEN_MEDIA_OWNER';
    end if;

    v_manual_title := coalesce(
      nullif(trim(coalesce(v_manual ->> 'title', v_manual ->> 'originalTitle', '')), ''),
      'Untitled'
    );
    v_manual_kind := coalesce(v_manual ->> 'kind', v_manual ->> 'mediaKind', 'movie');
    if v_manual_kind not in ('movie', 'series', 'anime', 'manga', 'manhwa', 'manhua') then
      v_manual_kind := 'movie';
    end if;
    v_manual_format := coalesce(v_manual ->> 'trackingFormat', 'movie');
    if v_manual_format not in ('movie', 'episode', 'chapter') then
      v_manual_format := 'movie';
    end if;
    v_manual_release_status := coalesce(v_manual ->> 'releaseStatus', 'unknown');
    if v_manual_release_status not in ('ongoing', 'completed', 'hiatus', 'upcoming', 'unknown') then
      v_manual_release_status := 'unknown';
    end if;

    insert into public.media (
      id,
      kind,
      tracking_format,
      original_title,
      titles,
      total_units,
      runtime_minutes,
      release_status,
      provider,
      is_manual,
      owner_user_id,
      policy_version
    ) values (
      v_media_id,
      v_manual_kind,
      v_manual_format,
      v_manual_title,
      jsonb_build_object('original', v_manual_title),
      case when (v_manual ->> 'totalUnits') is not null then greatest(0, (v_manual ->> 'totalUnits')::integer) else null end,
      case when (v_manual ->> 'runtimeMinutes') is not null then greatest(0, (v_manual ->> 'runtimeMinutes')::integer) else null end,
      v_manual_release_status,
      'manual',
      true,
      v_user_id,
      1
    )
    on conflict (id) do nothing;
  end loop;

  for v_entry in select value from jsonb_array_elements(coalesce(p_payload -> 'entries', '[]'::jsonb))
  loop
    v_media_id := (v_entry ->> 'mediaId')::uuid;
    v_resolution := coalesce(v_entry ->> 'resolution', 'auto');
    v_guest_ep_season := case
      when (v_entry ->> 'episodeSeasonNumber') is not null then greatest(0, (v_entry ->> 'episodeSeasonNumber')::integer)
      else null
    end;
    v_guest_ep_number := case
      when (v_entry ->> 'episodeNumber') is not null then greatest(0, (v_entry ->> 'episodeNumber')::numeric(14,4))
      else null
    end;

    if coalesce((v_entry ->> 'isManual')::boolean, false) then
      select m.is_manual, m.owner_user_id
      into v_existing_catalog_manual, v_existing_catalog_owner
      from public.media m
      where m.id = v_media_id;

      if found and (not v_existing_catalog_manual or v_existing_catalog_owner is distinct from v_user_id) then
        raise exception 'FORBIDDEN_MEDIA_OWNER';
      end if;

      v_manual_title := coalesce(
        nullif(trim(coalesce(v_entry ->> 'snapshotTitle', v_entry ->> 'title', '')), ''),
        'Untitled'
      );
      v_manual_kind := coalesce(v_entry ->> 'mediaKind', 'movie');
      if v_manual_kind not in ('movie', 'series', 'anime', 'manga', 'manhwa', 'manhua') then
        v_manual_kind := 'movie';
      end if;
      v_manual_format := coalesce(v_entry ->> 'trackingFormat', 'movie');
      if v_manual_format not in ('movie', 'episode', 'chapter') then
        v_manual_format := 'movie';
      end if;

      insert into public.media (
        id,
        kind,
        tracking_format,
        original_title,
        titles,
        provider,
        is_manual,
        owner_user_id,
        policy_version
      ) values (
        v_media_id,
        v_manual_kind,
        v_manual_format,
        v_manual_title,
        jsonb_build_object('original', v_manual_title),
        'manual',
        true,
        v_user_id,
        1
      )
      on conflict (id) do nothing;
    end if;

    select *
    into v_existing_media
    from public.user_media um
    where um.user_id = v_user_id
      and um.media_id = v_media_id
    for update;

    if not found then
      insert into public.user_media (
        user_id,
        media_id,
        media_kind,
        tracking_format,
        status,
        score,
        is_favorite,
        private_note,
        show_in_showcase,
        active_run_id,
        run_count,
        chapter_progress_mode,
        chapter_counter,
        chapter_last_label,
        volume_count,
        episode_season_number,
        episode_number,
        is_manual,
        snapshot_title,
        snapshot_poster_url,
        revision
      ) values (
        v_user_id,
        v_media_id,
        coalesce(v_entry ->> 'mediaKind', 'movie'),
        coalesce(v_entry ->> 'trackingFormat', 'movie'),
        coalesce(v_entry ->> 'status', 'planned'),
        (v_entry ->> 'score')::integer,
        coalesce((v_entry ->> 'isFavorite')::boolean, false),
        v_entry ->> 'privateNote',
        coalesce((v_entry ->> 'showInShowcase')::boolean, false),
        coalesce((v_entry ->> 'activeRunId')::uuid, gen_random_uuid()),
        greatest(1, coalesce((v_entry ->> 'runCount')::integer, 1)),
        coalesce(v_entry ->> 'chapterProgressMode', 'units'),
        greatest(0, coalesce((v_entry ->> 'chapterCounter')::numeric, 0)),
        v_entry ->> 'chapterLastLabel',
        greatest(0, coalesce((v_entry ->> 'volumeCount')::integer, 0)),
        v_guest_ep_season,
        v_guest_ep_number,
        coalesce((v_entry ->> 'isManual')::boolean, false),
        coalesce(v_entry ->> 'snapshotTitle', 'Untitled'),
        v_entry ->> 'snapshotPosterUrl',
        1
      );
      v_merged_count := v_merged_count + 1;
    else
      if v_resolution = 'keep_account' then
        v_merged_count := v_merged_count + 1;
      elsif v_resolution = 'keep_guest' then
        update public.user_media
        set status = coalesce(v_entry ->> 'status', v_existing_media.status),
            score = case
              when v_entry ? 'score' then (v_entry ->> 'score')::integer
              else v_existing_media.score
            end,
            private_note = case
              when v_entry ? 'privateNote' then v_entry ->> 'privateNote'
              else v_existing_media.private_note
            end,
            is_favorite = coalesce((v_entry ->> 'isFavorite')::boolean, v_existing_media.is_favorite),
            show_in_showcase = coalesce((v_entry ->> 'showInShowcase')::boolean, v_existing_media.show_in_showcase),
            chapter_progress_mode = coalesce(v_entry ->> 'chapterProgressMode', v_existing_media.chapter_progress_mode),
            chapter_counter = greatest(0, coalesce((v_entry ->> 'chapterCounter')::numeric, v_existing_media.chapter_counter)),
            chapter_last_label = case
              when v_entry ? 'chapterLastLabel' then v_entry ->> 'chapterLastLabel'
              else v_existing_media.chapter_last_label
            end,
            volume_count = greatest(0, coalesce((v_entry ->> 'volumeCount')::integer, v_existing_media.volume_count)),
            episode_season_number = case
              when v_entry ? 'episodeSeasonNumber' then v_guest_ep_season
              else v_existing_media.episode_season_number
            end,
            episode_number = case
              when v_entry ? 'episodeNumber' then v_guest_ep_number
              else v_existing_media.episode_number
            end,
            active_run_id = coalesce((v_entry ->> 'activeRunId')::uuid, v_existing_media.active_run_id),
            run_count = greatest(1, coalesce((v_entry ->> 'runCount')::integer, v_existing_media.run_count)),
            revision = v_existing_media.revision + 1
        where id = v_existing_media.id;
        v_merged_count := v_merged_count + 1;
      else
        if (v_existing_media.score is not null and (v_entry ->> 'score') is not null and v_existing_media.score <> (v_entry ->> 'score')::integer)
          or (v_existing_media.status <> coalesce(v_entry ->> 'status', v_existing_media.status))
          or (v_existing_media.private_note is not null and (v_entry ->> 'privateNote') is not null and v_existing_media.private_note <> (v_entry ->> 'privateNote'))
          or (
            v_existing_media.episode_number is not null
            and v_guest_ep_number is not null
            and (
              v_existing_media.episode_number <> v_guest_ep_number
              or v_existing_media.episode_season_number is distinct from v_guest_ep_season
            )
          )
        then
          v_conflict_count := v_conflict_count + 1;
          v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object(
            'mediaId', v_media_id,
            'accountStatus', v_existing_media.status,
            'guestStatus', v_entry ->> 'status',
            'accountScore', v_existing_media.score,
            'guestScore', (v_entry ->> 'score')::integer,
            'accountEpisodeSeasonNumber', v_existing_media.episode_season_number,
            'accountEpisodeNumber', v_existing_media.episode_number,
            'guestEpisodeSeasonNumber', v_guest_ep_season,
            'guestEpisodeNumber', v_guest_ep_number
          ));
        else
          update public.user_media
          set score = coalesce(v_existing_media.score, (v_entry ->> 'score')::integer),
              private_note = coalesce(v_existing_media.private_note, v_entry ->> 'privateNote'),
              is_favorite = v_existing_media.is_favorite or coalesce((v_entry ->> 'isFavorite')::boolean, false),
              episode_season_number = case
                when v_existing_media.episode_number is null and v_guest_ep_number is not null
                then v_guest_ep_season
                else v_existing_media.episode_season_number
              end,
              episode_number = coalesce(v_existing_media.episode_number, v_guest_ep_number),
              revision = v_existing_media.revision + 1
          where id = v_existing_media.id;
          v_merged_count := v_merged_count + 1;
        end if;
      end if;
    end if;
  end loop;

  for v_unit in select value from jsonb_array_elements(coalesce(p_payload -> 'unitProgress', '[]'::jsonb))
  loop
    select coalesce(
      v_unit ->> 'resolution',
      (
        select e ->> 'resolution'
        from jsonb_array_elements(coalesce(p_payload -> 'entries', '[]'::jsonb)) e
        where (e ->> 'mediaId')::uuid = (v_unit ->> 'mediaId')::uuid
        limit 1
      ),
      'auto'
    )
    into v_unit_resolution;

    insert into public.user_unit_progress (
      user_id,
      media_id,
      unit_id,
      run_id,
      unit_type,
      runtime_minutes,
      runtime_is_estimate,
      completed_at,
      undone_at,
      last_action_id
    ) values (
      v_user_id,
      (v_unit ->> 'mediaId')::uuid,
      v_unit ->> 'unitId',
      (v_unit ->> 'runId')::uuid,
      coalesce(v_unit ->> 'unitType', 'episode'),
      (v_unit ->> 'runtimeMinutes')::integer,
      coalesce((v_unit ->> 'runtimeIsEstimate')::boolean, false),
      coalesce((v_unit ->> 'completedAt')::timestamptz, now()),
      (v_unit ->> 'undoneAt')::timestamptz,
      coalesce((v_unit ->> 'actionId')::uuid, gen_random_uuid())
    )
    on conflict (user_id, media_id, run_id, unit_id) do update
      set undone_at = excluded.undone_at,
          completed_at = excluded.completed_at,
          runtime_minutes = excluded.runtime_minutes,
          runtime_is_estimate = excluded.runtime_is_estimate,
          last_action_id = excluded.last_action_id
      where v_unit_resolution = 'keep_guest';
  end loop;

  perform public.recompute_user_stats(v_user_id);

  v_summary := jsonb_build_object(
    'batchId', p_batch_id,
    'mergedCount', v_merged_count,
    'conflictCount', v_conflict_count,
    'conflicts', v_conflicts,
    'idempotentReplay', false
  );

  insert into public.guest_merge_batches (
    user_id,
    batch_id,
    payload_hash,
    merged_count,
    conflict_count,
    result_summary
  ) values (
    v_user_id,
    p_batch_id,
    v_payload_hash,
    v_merged_count,
    v_conflict_count,
    v_summary
  );

  return v_summary;
end;
$$;

revoke all on function public.merge_guest_batch(uuid, jsonb) from public, anon;
grant execute on function public.merge_guest_batch(uuid, jsonb) to authenticated;
