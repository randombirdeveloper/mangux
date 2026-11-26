alter table public.media enable row level security;
alter table public.media_aliases enable row level security;
alter table public.media_relations enable row level security;
alter table public.provider_items enable row level security;
alter table public.media_sources enable row level security;
alter table public.media_seasons enable row level security;
alter table public.media_units enable row level security;
alter table public.user_media enable row level security;
alter table public.user_unit_progress enable row level security;
alter table public.tracking_events enable row level security;
alter table public.profiles enable row level security;
alter table public.reserved_handles enable row level security;
alter table public.retired_handles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.profile_highlights enable row level security;
alter table public.user_stats enable row level security;
alter table public.catalog_search enable row level security;
alter table public.discovery_shelves enable row level security;
alter table public.provider_policy enable row level security;
alter table public.provider_checkpoints enable row level security;
alter table public.catalog_dead_letter_jobs enable row level security;
alter table public.merge_candidates enable row level security;
alter table public.guest_merge_batches enable row level security;
alter table public.account_export_requests enable row level security;
alter table public.account_deletion_requests enable row level security;

revoke all on public.profiles from anon;
revoke all on public.user_media from anon;
revoke all on public.user_unit_progress from anon;
revoke all on public.tracking_events from anon;
revoke all on public.user_preferences from anon;
revoke all on public.profile_highlights from anon;
revoke all on public.user_stats from anon;
revoke all on public.guest_merge_batches from anon;
revoke all on public.account_export_requests from anon;
revoke all on public.account_deletion_requests from anon;
revoke all on public.provider_items from anon, authenticated;
revoke all on public.media_sources from anon, authenticated;
revoke all on public.provider_policy from anon, authenticated;
revoke all on public.provider_checkpoints from anon, authenticated;
revoke all on public.catalog_dead_letter_jobs from anon, authenticated;
revoke all on public.merge_candidates from anon, authenticated;
revoke all on public.reserved_handles from anon, authenticated;
revoke all on public.retired_handles from anon, authenticated;

create policy user_media_owner_select on public.user_media
  for select to authenticated using (auth.uid() = user_id);
create policy user_media_owner_insert on public.user_media
  for insert to authenticated with check (auth.uid() = user_id);
create policy user_media_owner_update on public.user_media
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy user_media_owner_delete on public.user_media
  for delete to authenticated using (auth.uid() = user_id);

create policy user_unit_progress_owner_select on public.user_unit_progress
  for select to authenticated using (auth.uid() = user_id);
create policy user_unit_progress_owner_insert on public.user_unit_progress
  for insert to authenticated with check (auth.uid() = user_id);
create policy user_unit_progress_owner_update on public.user_unit_progress
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy user_unit_progress_owner_delete on public.user_unit_progress
  for delete to authenticated using (auth.uid() = user_id);

create policy tracking_events_owner_select on public.tracking_events
  for select to authenticated using (auth.uid() = user_id);
create policy tracking_events_owner_insert on public.tracking_events
  for insert to authenticated with check (auth.uid() = user_id);
create policy tracking_events_owner_update on public.tracking_events
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy tracking_events_owner_delete on public.tracking_events
  for delete to authenticated using (auth.uid() = user_id);

create policy user_preferences_owner_select on public.user_preferences
  for select to authenticated using (auth.uid() = user_id);
create policy user_preferences_owner_insert on public.user_preferences
  for insert to authenticated with check (auth.uid() = user_id);
create policy user_preferences_owner_update on public.user_preferences
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy user_preferences_owner_delete on public.user_preferences
  for delete to authenticated using (auth.uid() = user_id);

create policy profile_highlights_owner_select on public.profile_highlights
  for select to authenticated using (auth.uid() = user_id);
create policy profile_highlights_owner_insert on public.profile_highlights
  for insert to authenticated with check (auth.uid() = user_id);
create policy profile_highlights_owner_update on public.profile_highlights
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy profile_highlights_owner_delete on public.profile_highlights
  for delete to authenticated using (auth.uid() = user_id);

create policy user_stats_owner_select on public.user_stats
  for select to authenticated using (auth.uid() = user_id);
create policy user_stats_owner_insert on public.user_stats
  for insert to authenticated with check (auth.uid() = user_id);
create policy user_stats_owner_update on public.user_stats
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy user_stats_owner_delete on public.user_stats
  for delete to authenticated using (auth.uid() = user_id);

create policy guest_merge_batches_owner_select on public.guest_merge_batches
  for select to authenticated using (auth.uid() = user_id);
create policy guest_merge_batches_owner_insert on public.guest_merge_batches
  for insert to authenticated with check (auth.uid() = user_id);
create policy guest_merge_batches_owner_update on public.guest_merge_batches
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy guest_merge_batches_owner_delete on public.guest_merge_batches
  for delete to authenticated using (auth.uid() = user_id);

create policy account_export_requests_owner_select on public.account_export_requests
  for select to authenticated using (auth.uid() = user_id);
create policy account_export_requests_owner_insert on public.account_export_requests
  for insert to authenticated with check (auth.uid() = user_id);
create policy account_export_requests_owner_update on public.account_export_requests
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy account_export_requests_owner_delete on public.account_export_requests
  for delete to authenticated using (auth.uid() = user_id);

create policy account_deletion_requests_owner_select on public.account_deletion_requests
  for select to authenticated using (auth.uid() = user_id);
create policy account_deletion_requests_owner_insert on public.account_deletion_requests
  for insert to authenticated with check (auth.uid() = user_id);
create policy account_deletion_requests_owner_update on public.account_deletion_requests
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy account_deletion_requests_owner_delete on public.account_deletion_requests
  for delete to authenticated using (auth.uid() = user_id);

create policy profiles_owner_select on public.profiles
  for select to authenticated using (auth.uid() = id);
create policy profiles_owner_insert on public.profiles
  for insert to authenticated with check (auth.uid() = id);
create policy profiles_owner_update on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy profiles_owner_delete on public.profiles
  for delete to authenticated using (auth.uid() = id);

create policy media_public_catalog_select on public.media
  for select to anon, authenticated
  using (
    is_manual = false
    and is_tombstoned = false
    and (expires_at is null or expires_at > now())
  );

create policy media_owner_manual_select on public.media
  for select to authenticated
  using (is_manual = true and owner_user_id = auth.uid());

create policy media_owner_manual_insert on public.media
  for insert to authenticated
  with check (is_manual = true and owner_user_id = auth.uid());

create policy media_owner_manual_update on public.media
  for update to authenticated
  using (is_manual = true and owner_user_id = auth.uid())
  with check (is_manual = true and owner_user_id = auth.uid());

create policy media_owner_manual_delete on public.media
  for delete to authenticated
  using (is_manual = true and owner_user_id = auth.uid());

create policy media_service_role_all on public.media
  for all to service_role using (true) with check (true);

create policy media_aliases_catalog_select on public.media_aliases
  for select to anon, authenticated
  using (
    (expires_at is null or expires_at > now())
    and exists (
      select 1 from public.media m
      where m.id = media_aliases.media_id
        and m.is_manual = false
        and m.is_tombstoned = false
        and (m.expires_at is null or m.expires_at > now())
    )
  );

create policy media_aliases_service_role_all on public.media_aliases
  for all to service_role using (true) with check (true);

create policy media_relations_catalog_select on public.media_relations
  for select to anon, authenticated
  using (
    (expires_at is null or expires_at > now())
    and exists (
      select 1 from public.media m
      where m.id = media_relations.source_media_id
        and m.is_manual = false
        and m.is_tombstoned = false
        and (m.expires_at is null or m.expires_at > now())
    )
  );

create policy media_relations_service_role_all on public.media_relations
  for all to service_role using (true) with check (true);

create policy media_seasons_catalog_select on public.media_seasons
  for select to anon, authenticated
  using (
    (expires_at is null or expires_at > now())
    and exists (
      select 1 from public.media m
      where m.id = media_seasons.media_id
        and m.is_manual = false
        and m.is_tombstoned = false
        and (m.expires_at is null or m.expires_at > now())
    )
  );

create policy media_seasons_service_role_all on public.media_seasons
  for all to service_role using (true) with check (true);

create policy media_units_catalog_select on public.media_units
  for select to anon, authenticated
  using (
    (expires_at is null or expires_at > now())
    and exists (
      select 1 from public.media m
      where m.id = media_units.media_id
        and m.is_manual = false
        and m.is_tombstoned = false
        and (m.expires_at is null or m.expires_at > now())
    )
  );

create policy media_units_service_role_all on public.media_units
  for all to service_role using (true) with check (true);

create policy catalog_search_public_select on public.catalog_search
  for select to anon, authenticated
  using (
    is_tombstoned = false
    and (expires_at is null or expires_at > now())
  );

create policy catalog_search_service_role_all on public.catalog_search
  for all to service_role using (true) with check (true);

create policy discovery_shelves_public_select on public.discovery_shelves
  for select to anon, authenticated
  using (
    (expires_at is null or expires_at > now())
    and exists (
      select 1 from public.media m
      where m.id = discovery_shelves.media_id
        and m.is_manual = false
        and m.is_tombstoned = false
        and (m.expires_at is null or m.expires_at > now())
    )
  );

create policy discovery_shelves_service_role_all on public.discovery_shelves
  for all to service_role using (true) with check (true);

create policy provider_items_service_role_all on public.provider_items
  for all to service_role using (true) with check (true);

create policy media_sources_service_role_all on public.media_sources
  for all to service_role using (true) with check (true);

create policy provider_policy_service_role_all on public.provider_policy
  for all to service_role using (true) with check (true);

create policy provider_checkpoints_service_role_all on public.provider_checkpoints
  for all to service_role using (true) with check (true);

create policy catalog_dead_letter_jobs_service_role_all on public.catalog_dead_letter_jobs
  for all to service_role using (true) with check (true);

create policy merge_candidates_service_role_all on public.merge_candidates
  for all to service_role using (true) with check (true);

create policy reserved_handles_service_role_all on public.reserved_handles
  for all to service_role using (true) with check (true);

create policy retired_handles_service_role_all on public.retired_handles
  for all to service_role using (true) with check (true);

create or replace function public.get_public_profile_by_handle(p_handle text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_normalized text;
  v_profile public.profiles%rowtype;
  v_showcase jsonb;
  v_stats jsonb;
  v_attributions jsonb;
begin
  if p_handle is null or char_length(trim(p_handle)) = 0 then
    return null;
  end if;

  v_normalized := lower(trim(p_handle));

  select *
  into v_profile
  from public.profiles p
  where p.normalized_handle = v_normalized
    and p.visibility = 'public'
    and p.is_deleted = false;

  if not found then
    return null;
  end if;

  if v_profile.show_showcase then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'mediaId', m.id,
          'title', coalesce(m.titles ->> 'en', m.titles ->> 'tr', m.original_title),
          'kind', m.kind,
          'posterUrl', m.poster_url,
          'position', ph.position
        )
        order by ph.position asc
      ),
      '[]'::jsonb
    )
    into v_showcase
    from public.profile_highlights ph
    join public.media m on m.id = ph.media_id
    left join public.provider_policy pp on pp.provider = m.provider
    where ph.user_id = v_profile.id
      and m.is_manual = false
      and m.is_tombstoned = false
      and (m.expires_at is null or m.expires_at > now())
      and (
        m.provider = 'prototype'
        or (pp.provider is not null and pp.kill_switch = false and pp.allow_public_profile = true)
      );

    select coalesce(
      jsonb_agg(distinct m.attribution) filter (where m.attribution is not null),
      '[]'::jsonb
    )
    into v_attributions
    from public.profile_highlights ph
    join public.media m on m.id = ph.media_id
    left join public.provider_policy pp on pp.provider = m.provider
    where ph.user_id = v_profile.id
      and m.is_manual = false
      and m.is_tombstoned = false
      and (m.expires_at is null or m.expires_at > now())
      and (
        m.provider = 'prototype'
        or (pp.provider is not null and pp.kill_switch = false and pp.allow_public_profile = true)
      );
  else
    v_showcase := '[]'::jsonb;
    v_attributions := '[]'::jsonb;
  end if;

  if v_profile.show_stats then
    select jsonb_build_object(
      'totalWatchMinutes', us.total_watch_minutes,
      'estimatedWatchMinutes', us.estimated_watch_minutes,
      'watchRuntimeCoverageRatio', us.watch_runtime_coverage_ratio,
      'completedMovies', us.completed_movies,
      'completedEpisodes', us.completed_episodes,
      'chaptersRead', us.chapters_read,
      'volumesRead', us.volumes_read,
      'countsByKind', us.counts_by_kind,
      'averageScoreOutOfTen', us.average_score_out_of_ten
    )
    into v_stats
    from public.user_stats us
    where us.user_id = v_profile.id;
  else
    v_stats := null;
  end if;

  return jsonb_build_object(
    'handle', v_profile.normalized_handle,
    'displayName', v_profile.display_name,
    'bio', v_profile.bio,
    'avatarUrl', v_profile.public_avatar_url,
    'showStats', v_profile.show_stats,
    'showShowcase', v_profile.show_showcase,
    'showcaseItems', v_showcase,
    'stats', v_stats,
    'attributions', v_attributions,
    'updatedAt', v_profile.updated_at
  );
end;
$$;

grant execute on function public.get_public_profile_by_handle(text) to anon, authenticated, service_role;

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
  v_new_revision integer;
  v_result jsonb;
  v_unit_id text;
  v_unit_type text;
  v_runtime_minutes integer;
  v_runtime_is_estimate boolean;
  v_next_status text;
  v_next_score integer;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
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

  if v_media_id is null or v_event_type is null then
    raise exception 'INVALID_TRACKING_ACTION';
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
          'revision', v_existing.revision,
          'updatedAt', v_existing.updated_at
        )
      );
    end if;
  end if;

  if not v_has_existing then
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
      coalesce(p_action ->> 'mediaKind', 'movie'),
      coalesce(p_action ->> 'trackingFormat', 'movie'),
      coalesce(p_action ->> 'status', 'planned'),
      v_run_id,
      1,
      coalesce((p_action ->> 'isManual')::boolean, false),
      coalesce(p_action ->> 'snapshotTitle', 'Untitled'),
      p_action ->> 'snapshotPosterUrl',
      1
    )
    returning * into v_existing;
    v_new_revision := v_existing.revision;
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
          last_action_id = p_action_id;

    v_next_status := case
      when v_event_type = 'complete_movie' then 'completed'
      when v_existing.status = 'planned' then 'inProgress'
      else v_existing.status
    end;

    update public.user_media
    set status = v_next_status,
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
        chapter_counter = coalesce((p_action ->> 'chapterCount')::numeric, v_existing.chapter_counter),
        volume_count = coalesce((p_action ->> 'volumeCount')::integer, v_existing.volume_count),
        status = case when v_existing.status = 'planned' then 'inProgress' else v_existing.status end,
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'set_label' then
    update public.user_media
    set chapter_progress_mode = 'label',
        chapter_last_label = p_action ->> 'lastLabel',
        volume_count = coalesce((p_action ->> 'volumeCount')::integer, v_existing.volume_count),
        status = case when v_existing.status = 'planned' then 'inProgress' else v_existing.status end,
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'start_rewatch' then
    update public.user_media
    set active_run_id = coalesce((p_action ->> 'nextRunId')::uuid, gen_random_uuid()),
        run_count = v_existing.run_count + 1,
        status = 'inProgress',
        revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;

  elsif v_event_type = 'delete_entry' then
    delete from public.user_unit_progress
    where user_id = v_user_id and media_id = v_media_id;

    delete from public.user_media
    where id = v_existing.id;
  else
    update public.user_media
    set revision = v_new_revision
    where id = v_existing.id
    returning * into v_existing;
  end if;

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

grant execute on function public.apply_tracking_action(uuid, text, integer, jsonb) to authenticated;

create or replace function public.merge_guest_batch(
  p_batch_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_payload_hash text;
  v_existing_batch public.guest_merge_batches%rowtype;
  v_entry jsonb;
  v_unit jsonb;
  v_media_id uuid;
  v_existing_media public.user_media%rowtype;
  v_resolution text;
  v_merged_count integer := 0;
  v_conflict_count integer := 0;
  v_conflicts jsonb := '[]'::jsonb;
  v_summary jsonb;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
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

  for v_entry in select value from jsonb_array_elements(coalesce(p_payload -> 'entries', '[]'::jsonb))
  loop
    v_media_id := (v_entry ->> 'mediaId')::uuid;
    v_resolution := coalesce(v_entry ->> 'resolution', 'auto');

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
            score = coalesce((v_entry ->> 'score')::integer, v_existing_media.score),
            private_note = coalesce(v_entry ->> 'privateNote', v_existing_media.private_note),
            is_favorite = coalesce((v_entry ->> 'isFavorite')::boolean, v_existing_media.is_favorite),
            revision = v_existing_media.revision + 1
        where id = v_existing_media.id;
        v_merged_count := v_merged_count + 1;
      else
        if (v_existing_media.score is not null and (v_entry ->> 'score') is not null and v_existing_media.score <> (v_entry ->> 'score')::integer)
          or (v_existing_media.status <> coalesce(v_entry ->> 'status', v_existing_media.status))
          or (v_existing_media.private_note is not null and (v_entry ->> 'privateNote') is not null and v_existing_media.private_note <> (v_entry ->> 'privateNote'))
        then
          v_conflict_count := v_conflict_count + 1;
          v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object(
            'mediaId', v_media_id,
            'accountStatus', v_existing_media.status,
            'guestStatus', v_entry ->> 'status',
            'accountScore', v_existing_media.score,
            'guestScore', (v_entry ->> 'score')::integer
          ));
        else
          update public.user_media
          set score = coalesce(v_existing_media.score, (v_entry ->> 'score')::integer),
              private_note = coalesce(v_existing_media.private_note, v_entry ->> 'privateNote'),
              is_favorite = v_existing_media.is_favorite or coalesce((v_entry ->> 'isFavorite')::boolean, false),
              revision = v_existing_media.revision + 1
          where id = v_existing_media.id;
          v_merged_count := v_merged_count + 1;
        end if;
      end if;
    end if;
  end loop;

  for v_unit in select value from jsonb_array_elements(coalesce(p_payload -> 'unitProgress', '[]'::jsonb))
  loop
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
    on conflict (user_id, media_id, run_id, unit_id) do nothing;
  end loop;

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

grant execute on function public.merge_guest_batch(uuid, jsonb) to authenticated;

create or replace function public.update_public_profile(
  p_display_name text,
  p_handle text,
  p_bio text,
  p_visibility text,
  p_show_stats boolean,
  p_show_showcase boolean,
  p_highlight_media_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_normalized text;
  v_prev_profile public.profiles%rowtype;
  v_has_prev boolean := false;
  v_media_id uuid;
  v_pos integer := 0;
  v_valid_media_count integer;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_visibility not in ('private', 'public') then
    raise exception 'INVALID_VISIBILITY';
  end if;

  v_normalized := lower(trim(coalesce(p_handle, '')));
  if v_normalized !~ '^[a-z0-9][a-z0-9_-]{1,30}[a-z0-9]$' then
    raise exception 'INVALID_HANDLE_FORMAT';
  end if;

  if exists (select 1 from public.reserved_handles rh where rh.normalized_handle = v_normalized) then
    raise exception 'HANDLE_RESERVED';
  end if;

  if exists (select 1 from public.retired_handles ret where ret.normalized_handle = v_normalized) then
    raise exception 'HANDLE_RETIRED';
  end if;

  if exists (
    select 1 from public.profiles p
    where p.normalized_handle = v_normalized
      and p.id <> v_user_id
  ) then
    raise exception 'HANDLE_TAKEN';
  end if;

  if p_highlight_media_ids is not null and coalesce(array_length(p_highlight_media_ids, 1), 0) > 6 then
    raise exception 'HIGHLIGHT_LIMIT_EXCEEDED';
  end if;

  if p_highlight_media_ids is not null and coalesce(array_length(p_highlight_media_ids, 1), 0) > 0 then
    select count(*)
    into v_valid_media_count
    from public.media m
    where m.id = any(p_highlight_media_ids)
      and m.is_manual = false
      and m.is_tombstoned = false
      and (m.expires_at is null or m.expires_at > now());

    if v_valid_media_count <> array_length(p_highlight_media_ids, 1) then
      raise exception 'HIGHLIGHT_MEDIA_NOT_PUBLIC_ELIGIBLE';
    end if;
  end if;

  select *
  into v_prev_profile
  from public.profiles p
  where p.id = v_user_id
  for update;

  v_has_prev := found;

  if v_has_prev and v_prev_profile.normalized_handle <> v_normalized then
    insert into public.retired_handles (normalized_handle, previous_user_id)
    values (v_prev_profile.normalized_handle, v_user_id)
    on conflict (normalized_handle) do nothing;
  end if;

  insert into public.profiles (
    id,
    handle,
    normalized_handle,
    display_name,
    bio,
    visibility,
    show_stats,
    show_showcase,
    public_avatar_url,
    is_deleted
  ) values (
    v_user_id,
    v_normalized,
    v_normalized,
    trim(p_display_name),
    p_bio,
    p_visibility,
    coalesce(p_show_stats, false),
    coalesce(p_show_showcase, false),
    null,
    false
  )
  on conflict (id) do update
    set handle = excluded.handle,
        normalized_handle = excluded.normalized_handle,
        display_name = excluded.display_name,
        bio = excluded.bio,
        visibility = excluded.visibility,
        show_stats = excluded.show_stats,
        show_showcase = excluded.show_showcase,
        public_avatar_url = case
          when excluded.visibility = 'private' then null
          else public.profiles.public_avatar_url
        end;

  delete from public.profile_highlights where user_id = v_user_id;

  if p_highlight_media_ids is not null then
    foreach v_media_id in array p_highlight_media_ids
    loop
      insert into public.profile_highlights (user_id, media_id, position)
      values (v_user_id, v_media_id, v_pos);
      v_pos := v_pos + 1;
    end loop;
  end if;

  return jsonb_build_object(
    'handle', v_normalized,
    'displayName', trim(p_display_name),
    'bio', p_bio,
    'visibility', p_visibility,
    'showStats', coalesce(p_show_stats, false),
    'showShowcase', coalesce(p_show_showcase, false),
    'highlightCount', v_pos
  );
end;
$$;

grant execute on function public.update_public_profile(text, text, text, text, boolean, boolean, uuid[]) to authenticated;

create or replace function public.request_account_export()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_req public.account_export_requests%rowtype;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  insert into public.account_export_requests (user_id, status)
  values (v_user_id, 'pending')
  returning * into v_req;

  return jsonb_build_object(
    'requestId', v_req.id,
    'status', v_req.status,
    'requestedAt', v_req.requested_at
  );
end;
$$;

grant execute on function public.request_account_export() to authenticated;

create or replace function public.request_account_deletion(p_confirmation text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_req public.account_deletion_requests%rowtype;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if trim(coalesce(p_confirmation, '')) <> 'DELETE' then
    raise exception 'INVALID_DELETION_CONFIRMATION';
  end if;

  update public.profiles
  set visibility = 'private',
      public_avatar_url = null,
      show_stats = false,
      show_showcase = false,
      is_deleted = true,
      deleted_at = now()
  where id = v_user_id;

  delete from public.profile_highlights
  where user_id = v_user_id;

  insert into public.account_deletion_requests (
    user_id,
    status,
    confirmation_token_hash
  ) values (
    v_user_id,
    'pending',
    encode(digest(p_confirmation, 'sha256'), 'hex')
  )
  returning * into v_req;

  return jsonb_build_object(
    'requestId', v_req.id,
    'status', v_req.status,
    'profileClosed', true,
    'requestedAt', v_req.requested_at
  );
end;
$$;

grant execute on function public.request_account_deletion(text) to authenticated;

create or replace function public.purge_provider_content(
  p_provider text,
  p_min_policy_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tombstoned_media integer := 0;
  v_removed_shelves integer := 0;
  v_removed_search integer := 0;
  v_removed_highlights integer := 0;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  with target_media as (
    select m.id
    from public.media m
    where m.provider = p_provider
      and m.is_manual = false
      and (
        m.policy_version < p_min_policy_version
        or (m.expires_at is not null and m.expires_at <= now())
      )
  ),
  updated_media as (
    update public.media m
    set is_tombstoned = true,
        tombstoned_at = coalesce(m.tombstoned_at, now()),
        poster_url = null,
        backdrop_url = null,
        overview = '{}'::jsonb,
        source_rating_score = null,
        source_rating_votes = null,
        expires_at = now()
    from target_media tm
    where m.id = tm.id
    returning m.id
  )
  select count(*) into v_tombstoned_media from updated_media;

  update public.provider_items pi
  set is_tombstoned = true,
      expires_at = now()
  where pi.provider = p_provider
    and (
      pi.policy_version < p_min_policy_version
      or (pi.expires_at is not null and pi.expires_at <= now())
    );

  delete from public.discovery_shelves ds
  where ds.provider = p_provider
    and (
      ds.policy_version < p_min_policy_version
      or (ds.expires_at is not null and ds.expires_at <= now())
      or exists (
        select 1 from public.media m
        where m.id = ds.media_id and m.is_tombstoned = true
      )
    );
  get diagnostics v_removed_shelves = row_count;

  delete from public.catalog_search cs
  where cs.provider = p_provider
    and (
      cs.policy_version < p_min_policy_version
      or (cs.expires_at is not null and cs.expires_at <= now())
      or exists (
        select 1 from public.media m
        where m.id = cs.media_id and m.is_tombstoned = true
      )
    );
  get diagnostics v_removed_search = row_count;

  delete from public.profile_highlights ph
  where exists (
    select 1 from public.media m
    where m.id = ph.media_id
      and m.provider = p_provider
      and m.is_tombstoned = true
  );
  get diagnostics v_removed_highlights = row_count;

  return jsonb_build_object(
    'provider', p_provider,
    'minPolicyVersion', p_min_policy_version,
    'tombstonedMediaCount', v_tombstoned_media,
    'removedShelfCount', v_removed_shelves,
    'removedSearchCount', v_removed_search,
    'removedHighlightCount', v_removed_highlights
  );
end;
$$;

revoke all on function public.purge_provider_content(text, integer) from public, anon, authenticated;
grant execute on function public.purge_provider_content(text, integer) to service_role;
