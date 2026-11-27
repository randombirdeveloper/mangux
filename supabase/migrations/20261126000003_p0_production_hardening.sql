create or replace function public.is_active_account(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p_user_id is not null
    and not exists (
      select 1
      from public.profiles p
      where p.id = p_user_id
        and p.is_deleted = true
    )
    and not exists (
      select 1
      from public.account_deletion_requests adr
      where adr.user_id = p_user_id
        and adr.status in ('pending', 'processing', 'completed')
    );
$$;

revoke all on function public.is_active_account(uuid) from public, anon;
grant execute on function public.is_active_account(uuid) to authenticated, service_role;

drop policy if exists user_media_owner_insert on public.user_media;
drop policy if exists user_media_owner_update on public.user_media;
drop policy if exists user_media_owner_delete on public.user_media;
create policy user_media_owner_insert on public.user_media
  for insert to authenticated
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy user_media_owner_update on public.user_media
  for update to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()))
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy user_media_owner_delete on public.user_media
  for delete to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()));
drop policy if exists user_media_service_role_all on public.user_media;
create policy user_media_service_role_all on public.user_media
  for all to service_role using (true) with check (true);

drop policy if exists user_unit_progress_owner_insert on public.user_unit_progress;
drop policy if exists user_unit_progress_owner_update on public.user_unit_progress;
drop policy if exists user_unit_progress_owner_delete on public.user_unit_progress;
create policy user_unit_progress_owner_insert on public.user_unit_progress
  for insert to authenticated
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy user_unit_progress_owner_update on public.user_unit_progress
  for update to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()))
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy user_unit_progress_owner_delete on public.user_unit_progress
  for delete to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()));
drop policy if exists user_unit_progress_service_role_all on public.user_unit_progress;
create policy user_unit_progress_service_role_all on public.user_unit_progress
  for all to service_role using (true) with check (true);

drop policy if exists tracking_events_owner_insert on public.tracking_events;
drop policy if exists tracking_events_owner_update on public.tracking_events;
drop policy if exists tracking_events_owner_delete on public.tracking_events;
create policy tracking_events_owner_insert on public.tracking_events
  for insert to authenticated
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy tracking_events_owner_update on public.tracking_events
  for update to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()))
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy tracking_events_owner_delete on public.tracking_events
  for delete to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()));
drop policy if exists tracking_events_service_role_all on public.tracking_events;
create policy tracking_events_service_role_all on public.tracking_events
  for all to service_role using (true) with check (true);

drop policy if exists user_preferences_owner_insert on public.user_preferences;
drop policy if exists user_preferences_owner_update on public.user_preferences;
drop policy if exists user_preferences_owner_delete on public.user_preferences;
create policy user_preferences_owner_insert on public.user_preferences
  for insert to authenticated
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy user_preferences_owner_update on public.user_preferences
  for update to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()))
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy user_preferences_owner_delete on public.user_preferences
  for delete to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()));
drop policy if exists user_preferences_service_role_all on public.user_preferences;
create policy user_preferences_service_role_all on public.user_preferences
  for all to service_role using (true) with check (true);

drop policy if exists profile_highlights_owner_insert on public.profile_highlights;
drop policy if exists profile_highlights_owner_update on public.profile_highlights;
drop policy if exists profile_highlights_owner_delete on public.profile_highlights;
create policy profile_highlights_owner_insert on public.profile_highlights
  for insert to authenticated
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy profile_highlights_owner_update on public.profile_highlights
  for update to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()))
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy profile_highlights_owner_delete on public.profile_highlights
  for delete to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()));
drop policy if exists profile_highlights_service_role_all on public.profile_highlights;
create policy profile_highlights_service_role_all on public.profile_highlights
  for all to service_role using (true) with check (true);

drop policy if exists profiles_owner_insert on public.profiles;
drop policy if exists profiles_owner_update on public.profiles;
drop policy if exists profiles_owner_delete on public.profiles;
create policy profiles_owner_insert on public.profiles
  for insert to authenticated
  with check (auth.uid() = id and public.is_active_account(auth.uid()));
create policy profiles_owner_update on public.profiles
  for update to authenticated
  using (auth.uid() = id and public.is_active_account(auth.uid()))
  with check (auth.uid() = id and public.is_active_account(auth.uid()));
create policy profiles_owner_delete on public.profiles
  for delete to authenticated
  using (auth.uid() = id and public.is_active_account(auth.uid()));
drop policy if exists profiles_service_role_all on public.profiles;
create policy profiles_service_role_all on public.profiles
  for all to service_role using (true) with check (true);

drop policy if exists guest_merge_batches_owner_insert on public.guest_merge_batches;
drop policy if exists guest_merge_batches_owner_update on public.guest_merge_batches;
drop policy if exists guest_merge_batches_owner_delete on public.guest_merge_batches;
create policy guest_merge_batches_owner_insert on public.guest_merge_batches
  for insert to authenticated
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy guest_merge_batches_owner_update on public.guest_merge_batches
  for update to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()))
  with check (auth.uid() = user_id and public.is_active_account(auth.uid()));
create policy guest_merge_batches_owner_delete on public.guest_merge_batches
  for delete to authenticated
  using (auth.uid() = user_id and public.is_active_account(auth.uid()));
drop policy if exists guest_merge_batches_service_role_all on public.guest_merge_batches;
create policy guest_merge_batches_service_role_all on public.guest_merge_batches
  for all to service_role using (true) with check (true);

drop policy if exists media_owner_manual_insert on public.media;
drop policy if exists media_owner_manual_update on public.media;
drop policy if exists media_owner_manual_delete on public.media;
create policy media_owner_manual_insert on public.media
  for insert to authenticated
  with check (is_manual = true and owner_user_id = auth.uid() and public.is_active_account(auth.uid()));
create policy media_owner_manual_update on public.media
  for update to authenticated
  using (is_manual = true and owner_user_id = auth.uid() and public.is_active_account(auth.uid()))
  with check (is_manual = true and owner_user_id = auth.uid() and public.is_active_account(auth.uid()));
create policy media_owner_manual_delete on public.media
  for delete to authenticated
  using (is_manual = true and owner_user_id = auth.uid() and public.is_active_account(auth.uid()));

drop policy if exists user_stats_owner_insert on public.user_stats;
drop policy if exists user_stats_owner_update on public.user_stats;
drop policy if exists user_stats_owner_delete on public.user_stats;
revoke insert, update, delete on public.user_stats from authenticated;
drop policy if exists user_stats_service_role_all on public.user_stats;
create policy user_stats_service_role_all on public.user_stats
  for all to service_role using (true) with check (true);

drop policy if exists account_export_requests_owner_insert on public.account_export_requests;
drop policy if exists account_export_requests_owner_update on public.account_export_requests;
drop policy if exists account_export_requests_owner_delete on public.account_export_requests;
revoke insert, update, delete on public.account_export_requests from authenticated;
drop policy if exists account_export_requests_service_role_all on public.account_export_requests;
create policy account_export_requests_service_role_all on public.account_export_requests
  for all to service_role using (true) with check (true);

drop policy if exists account_deletion_requests_owner_insert on public.account_deletion_requests;
drop policy if exists account_deletion_requests_owner_update on public.account_deletion_requests;
drop policy if exists account_deletion_requests_owner_delete on public.account_deletion_requests;
revoke insert, update, delete on public.account_deletion_requests from authenticated;
drop policy if exists account_deletion_requests_service_role_all on public.account_deletion_requests;
create policy account_deletion_requests_service_role_all on public.account_deletion_requests
  for all to service_role using (true) with check (true);

do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(con.conkey)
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

alter table public.retired_handles
  alter column previous_user_id drop not null;

do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(con.conkey)
    where nsp.nspname = 'public'
      and rel.relname = 'retired_handles'
      and con.contype = 'f'
      and att.attname = 'previous_user_id'
  loop
    execute format('alter table public.retired_handles drop constraint %I', v_constraint_name);
  end loop;
end $$;

alter table public.retired_handles
  add constraint retired_handles_previous_user_id_fkey
  foreign key (previous_user_id) references auth.users(id) on delete set null;

create table if not exists public.deletion_status_records (
  id uuid primary key default gen_random_uuid(),
  status_token_hash text not null unique,
  user_id_hash text not null,
  status text not null check (status in ('pending', 'processing', 'completed', 'failed')),
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz not null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error_code text
);

create index if not exists idx_deletion_status_records_user_hash
  on public.deletion_status_records (user_id_hash, requested_at desc);

alter table public.deletion_status_records enable row level security;
revoke all on public.deletion_status_records from anon, authenticated;
drop policy if exists deletion_status_records_service_role_all on public.deletion_status_records;
create policy deletion_status_records_service_role_all on public.deletion_status_records
  for all to service_role using (true) with check (true);

create table if not exists public.account_deletion_ledger (
  deleted_user_id uuid primary key,
  completed_at timestamptz not null default now(),
  reapplied_after_restore_at timestamptz
);

alter table public.account_deletion_ledger enable row level security;
revoke all on public.account_deletion_ledger from anon, authenticated;
drop policy if exists account_deletion_ledger_service_role_all on public.account_deletion_ledger;
create policy account_deletion_ledger_service_role_all on public.account_deletion_ledger
  for all to service_role using (true) with check (true);

alter table public.account_deletion_requests
  add column if not exists claimed_at timestamptz,
  add column if not exists claimed_by text,
  add column if not exists attempt_count integer not null default 0,
  add column if not exists max_attempts integer not null default 5,
  add column if not exists next_retry_at timestamptz,
  add column if not exists last_error text,
  add column if not exists status_token_hash text;

create unique index if not exists idx_account_deletion_active_user
  on public.account_deletion_requests (user_id)
  where status in ('pending', 'processing');

alter table public.account_export_requests
  add column if not exists claimed_at timestamptz,
  add column if not exists claimed_by text,
  add column if not exists attempt_count integer not null default 0,
  add column if not exists max_attempts integer not null default 5,
  add column if not exists next_retry_at timestamptz,
  add column if not exists schema_version integer not null default 1,
  add column if not exists snapshot_revision integer not null default 0;

create unique index if not exists idx_account_export_active_user
  on public.account_export_requests (user_id)
  where status in ('pending', 'processing');

create unique index if not exists idx_catalog_dlq_unresolved_job_key
  on public.catalog_dead_letter_jobs (job_key)
  where resolved_at is null;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public)
    values
      ('account-exports', 'account-exports', false),
      ('avatars', 'avatars', false)
    on conflict (id) do update
      set public = false;
  end if;

  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists account_exports_service_role_all on storage.objects';
    execute 'create policy account_exports_service_role_all on storage.objects for all to service_role using (bucket_id = ''account-exports'') with check (bucket_id = ''account-exports'')';

    execute 'drop policy if exists account_exports_owner_select on storage.objects';
    execute 'create policy account_exports_owner_select on storage.objects for select to authenticated using (bucket_id = ''account-exports'' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_account(auth.uid()))';

    execute 'drop policy if exists avatars_service_role_all on storage.objects';
    execute 'create policy avatars_service_role_all on storage.objects for all to service_role using (bucket_id = ''avatars'') with check (bucket_id = ''avatars'')';

    execute 'drop policy if exists avatars_owner_select on storage.objects';
    execute 'create policy avatars_owner_select on storage.objects for select to authenticated using (bucket_id = ''avatars'' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_account(auth.uid()))';

    execute 'drop policy if exists avatars_owner_insert on storage.objects';
    execute 'create policy avatars_owner_insert on storage.objects for insert to authenticated with check (bucket_id = ''avatars'' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_account(auth.uid()))';

    execute 'drop policy if exists avatars_owner_update on storage.objects';
    execute 'create policy avatars_owner_update on storage.objects for update to authenticated using (bucket_id = ''avatars'' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_account(auth.uid())) with check (bucket_id = ''avatars'' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_account(auth.uid()))';

    execute 'drop policy if exists avatars_owner_delete on storage.objects';
    execute 'create policy avatars_owner_delete on storage.objects for delete to authenticated using (bucket_id = ''avatars'' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_account(auth.uid()))';
  end if;
exception
  when undefined_table then null;
  when insufficient_privilege then null;
end $$;

create or replace function public.recompute_user_stats(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_completed_movies integer := 0;
  v_completed_episodes integer := 0;
  v_total_watch_minutes integer := 0;
  v_estimated_watch_minutes integer := 0;
  v_known_runtime_units integer := 0;
  v_total_watch_units integer := 0;
  v_coverage_ratio numeric(5,4) := 1.0000;
  v_chapters_read numeric(14,4) := 0;
  v_volumes_read integer := 0;
  v_counts_by_kind jsonb;
  v_avg_score numeric(4,2);
begin
  if p_user_id is null or not exists (select 1 from auth.users u where u.id = p_user_id) then
    return;
  end if;

  select
    coalesce(count(*) filter (where uup.unit_type = 'movie'), 0)::integer,
    coalesce(count(*) filter (where uup.unit_type = 'episode'), 0)::integer,
    coalesce(sum(uup.runtime_minutes) filter (where uup.unit_type in ('movie', 'episode') and uup.runtime_minutes is not null), 0)::integer,
    coalesce(sum(uup.runtime_minutes) filter (where uup.unit_type in ('movie', 'episode') and uup.runtime_is_estimate = true and uup.runtime_minutes is not null), 0)::integer,
    coalesce(count(*) filter (where uup.unit_type in ('movie', 'episode') and uup.runtime_minutes is not null), 0)::integer,
    coalesce(count(*) filter (where uup.unit_type in ('movie', 'episode')), 0)::integer
  into
    v_completed_movies,
    v_completed_episodes,
    v_total_watch_minutes,
    v_estimated_watch_minutes,
    v_known_runtime_units,
    v_total_watch_units
  from public.user_unit_progress uup
  where uup.user_id = p_user_id
    and uup.undone_at is null;

  if v_total_watch_units = 0 then
    v_coverage_ratio := 1.0000;
  else
    v_coverage_ratio := round(v_known_runtime_units::numeric / v_total_watch_units::numeric, 4);
  end if;

  select
    coalesce(sum(
      case
        when um.chapter_progress_mode = 'units' then (
          select count(*)::numeric(14,4)
          from public.user_unit_progress uup
          where uup.user_id = p_user_id
            and uup.media_id = um.media_id
            and uup.unit_type = 'chapter'
            and uup.undone_at is null
        )
        when um.chapter_progress_mode = 'counter' then um.chapter_counter
        else 0::numeric(14,4)
      end
    ), 0::numeric(14,4)),
    coalesce(sum(um.volume_count), 0)::integer,
    jsonb_build_object(
      'movie', coalesce(count(*) filter (where um.media_kind = 'movie'), 0),
      'series', coalesce(count(*) filter (where um.media_kind = 'series'), 0),
      'anime', coalesce(count(*) filter (where um.media_kind = 'anime'), 0),
      'manga', coalesce(count(*) filter (where um.media_kind = 'manga'), 0),
      'manhwa', coalesce(count(*) filter (where um.media_kind = 'manhwa'), 0),
      'manhua', coalesce(count(*) filter (where um.media_kind = 'manhua'), 0)
    ),
    round(avg(um.score::numeric) filter (where um.score is not null) / 10.0, 2)
  into
    v_chapters_read,
    v_volumes_read,
    v_counts_by_kind,
    v_avg_score
  from public.user_media um
  where um.user_id = p_user_id;

  insert into public.user_stats (
    user_id,
    total_watch_minutes,
    estimated_watch_minutes,
    watch_runtime_coverage_ratio,
    completed_movies,
    completed_episodes,
    chapters_read,
    volumes_read,
    counts_by_kind,
    average_score_out_of_ten,
    computed_revision,
    updated_at
  ) values (
    p_user_id,
    v_total_watch_minutes,
    v_estimated_watch_minutes,
    v_coverage_ratio,
    v_completed_movies,
    v_completed_episodes,
    v_chapters_read,
    v_volumes_read,
    coalesce(v_counts_by_kind, '{"movie":0,"series":0,"anime":0,"manga":0,"manhwa":0,"manhua":0}'::jsonb),
    v_avg_score,
    1,
    now()
  )
  on conflict (user_id) do update
    set total_watch_minutes = excluded.total_watch_minutes,
        estimated_watch_minutes = excluded.estimated_watch_minutes,
        watch_runtime_coverage_ratio = excluded.watch_runtime_coverage_ratio,
        completed_movies = excluded.completed_movies,
        completed_episodes = excluded.completed_episodes,
        chapters_read = excluded.chapters_read,
        volumes_read = excluded.volumes_read,
        counts_by_kind = excluded.counts_by_kind,
        average_score_out_of_ten = excluded.average_score_out_of_ten,
        computed_revision = public.user_stats.computed_revision + 1,
        updated_at = now();
end;
$$;

revoke all on function public.recompute_user_stats(uuid) from public, anon, authenticated;
grant execute on function public.recompute_user_stats(uuid) to service_role;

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
  v_is_manual boolean;
  v_manual_title text;
  v_manual_kind text;
  v_manual_format text;
  v_manual_release_status text;
  v_existing_media_owner uuid;
  v_existing_media_manual boolean;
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
set search_path = public, pg_temp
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
            active_run_id = coalesce((v_entry ->> 'activeRunId')::uuid, v_existing_media.active_run_id),
            run_count = greatest(1, coalesce((v_entry ->> 'runCount')::integer, v_existing_media.run_count)),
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
  v_deduped_ids uuid[];
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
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

  with raw_ids as (
    select val as media_id, ord
    from unnest(coalesce(p_highlight_media_ids, '{}'::uuid[])) with ordinality as t(val, ord)
    where val is not null
  ),
  deduped as (
    select media_id, min(ord) as first_ord
    from raw_ids
    group by media_id
  )
  select coalesce(array_agg(media_id order by first_ord asc), '{}'::uuid[])
  into v_deduped_ids
  from deduped;

  if coalesce(array_length(v_deduped_ids, 1), 0) > 6 then
    raise exception 'HIGHLIGHT_LIMIT_EXCEEDED';
  end if;

  if coalesce(array_length(v_deduped_ids, 1), 0) > 0 then
    select count(*)
    into v_valid_media_count
    from public.media m
    left join public.provider_policy pp on pp.provider = m.provider
    where m.id = any(v_deduped_ids)
      and m.is_manual = false
      and m.is_tombstoned = false
      and (m.expires_at is null or m.expires_at > now())
      and (
        m.provider = 'prototype'
        or (
          pp.provider is not null
          and pp.kill_switch = false
          and pp.allow_public_profile = true
          and m.policy_version >= pp.policy_version
        )
      );

    if v_valid_media_count <> array_length(v_deduped_ids, 1) then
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

  foreach v_media_id in array v_deduped_ids
  loop
    insert into public.profile_highlights (user_id, media_id, position)
    values (v_user_id, v_media_id, v_pos);
    v_pos := v_pos + 1;
  end loop;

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

revoke all on function public.update_public_profile(text, text, text, text, boolean, boolean, uuid[]) from public, anon;
grant execute on function public.update_public_profile(text, text, text, text, boolean, boolean, uuid[]) to authenticated;

drop function if exists public.get_public_profile_by_handle(text);

create or replace function public.get_public_profile_by_handle(
  p_handle text,
  p_locale text default 'tr'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_normalized text;
  v_locale text;
  v_profile public.profiles%rowtype;
  v_showcase jsonb;
  v_stats jsonb;
  v_attributions jsonb;
begin
  if p_handle is null or char_length(trim(p_handle)) = 0 then
    return null;
  end if;

  v_normalized := lower(trim(p_handle));
  v_locale := lower(coalesce(nullif(trim(p_locale), ''), 'tr'));

  select *
  into v_profile
  from public.profiles p
  where p.normalized_handle = v_normalized
    and p.visibility = 'public'
    and p.is_deleted = false
    and not exists (
      select 1
      from public.account_deletion_requests adr
      where adr.user_id = p.id
        and adr.status in ('pending', 'processing', 'completed')
    );

  if not found then
    return null;
  end if;

  if v_profile.show_showcase then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'mediaId', m.id,
          'title', case
            when v_locale like 'tr%' then coalesce(nullif(m.titles ->> 'tr', ''), nullif(m.titles ->> 'en', ''), m.original_title)
            when v_locale like 'en%' then coalesce(nullif(m.titles ->> 'en', ''), nullif(m.titles ->> 'tr', ''), m.original_title)
            else m.original_title
          end,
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
        or (
          pp.provider is not null
          and pp.kill_switch = false
          and pp.allow_public_profile = true
          and m.policy_version >= pp.policy_version
        )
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
        or (
          pp.provider is not null
          and pp.kill_switch = false
          and pp.allow_public_profile = true
          and m.policy_version >= pp.policy_version
        )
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

grant execute on function public.get_public_profile_by_handle(text, text) to anon, authenticated, service_role;

create or replace function public.request_account_export()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_req public.account_export_requests%rowtype;
  v_snapshot_rev integer := 0;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  select *
  into v_req
  from public.account_export_requests aer
  where aer.user_id = v_user_id
    and aer.status in ('pending', 'processing')
  order by aer.requested_at desc
  limit 1;

  if found then
    return jsonb_build_object(
      'requestId', v_req.id,
      'status', v_req.status,
      'requestedAt', v_req.requested_at,
      'schemaVersion', v_req.schema_version,
      'snapshotRevision', v_req.snapshot_revision,
      'reused', true
    );
  end if;

  select coalesce(max(um.revision), 0)
  into v_snapshot_rev
  from public.user_media um
  where um.user_id = v_user_id;

  insert into public.account_export_requests (
    user_id,
    status,
    schema_version,
    snapshot_revision
  ) values (
    v_user_id,
    'pending',
    1,
    v_snapshot_rev
  )
  returning * into v_req;

  return jsonb_build_object(
    'requestId', v_req.id,
    'status', v_req.status,
    'requestedAt', v_req.requested_at,
    'schemaVersion', v_req.schema_version,
    'snapshotRevision', v_req.snapshot_revision,
    'reused', false
  );
end;
$$;

revoke all on function public.request_account_export() from public, anon;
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
  v_existing_handle text;
  v_status_token text;
  v_status_token_hash text;
  v_user_id_hash text;
  v_status_expires_at timestamptz;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if trim(coalesce(p_confirmation, '')) <> 'DELETE' then
    raise exception 'INVALID_DELETION_CONFIRMATION';
  end if;

  select *
  into v_req
  from public.account_deletion_requests adr
  where adr.user_id = v_user_id
    and adr.status in ('pending', 'processing')
  order by adr.requested_at desc
  limit 1;

  if found then
    select dsr.expires_at
    into v_status_expires_at
    from public.deletion_status_records dsr
    where dsr.status_token_hash = v_req.status_token_hash;

    return jsonb_build_object(
      'requestId', v_req.id,
      'status', v_req.status,
      'profileClosed', true,
      'requestedAt', v_req.requested_at,
      'statusToken', null,
      'statusExpiresAt', v_status_expires_at,
      'reused', true
    );
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  select p.normalized_handle
  into v_existing_handle
  from public.profiles p
  where p.id = v_user_id
  for update;

  if found and v_existing_handle is not null then
    insert into public.retired_handles (normalized_handle, previous_user_id)
    values (v_existing_handle, v_user_id)
    on conflict (normalized_handle) do nothing;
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

  v_status_token := encode(gen_random_bytes(24), 'hex');
  v_status_token_hash := encode(digest(v_status_token, 'sha256'), 'hex');
  v_user_id_hash := encode(digest(v_user_id::text, 'sha256'), 'hex');
  v_status_expires_at := now() + interval '30 days';

  insert into public.deletion_status_records (
    status_token_hash,
    user_id_hash,
    status,
    requested_at,
    expires_at
  ) values (
    v_status_token_hash,
    v_user_id_hash,
    'pending',
    now(),
    v_status_expires_at
  );

  insert into public.account_deletion_requests (
    user_id,
    status,
    confirmation_token_hash,
    status_token_hash
  ) values (
    v_user_id,
    'pending',
    encode(digest(p_confirmation, 'sha256'), 'hex'),
    v_status_token_hash
  )
  returning * into v_req;

  return jsonb_build_object(
    'requestId', v_req.id,
    'status', v_req.status,
    'profileClosed', true,
    'requestedAt', v_req.requested_at,
    'statusToken', v_status_token,
    'statusExpiresAt', v_status_expires_at,
    'reused', false
  );
end;
$$;

revoke all on function public.request_account_deletion(text) from public, anon;
grant execute on function public.request_account_deletion(text) to authenticated;

create or replace function public.get_account_deletion_status(p_status_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_token text;
  v_hash text;
  v_record public.deletion_status_records%rowtype;
begin
  v_token := trim(coalesce(p_status_token, ''));
  if char_length(v_token) = 0 then
    return jsonb_build_object('found', false);
  end if;

  v_hash := encode(digest(v_token, 'sha256'), 'hex');

  select *
  into v_record
  from public.deletion_status_records dsr
  where dsr.status_token_hash = v_hash
    and dsr.expires_at > now();

  if not found then
    return jsonb_build_object('found', false);
  end if;

  return jsonb_build_object(
    'found', true,
    'status', v_record.status,
    'requestedAt', v_record.requested_at,
    'completedAt', v_record.completed_at,
    'expiresAt', v_record.expires_at
  );
end;
$$;

grant execute on function public.get_account_deletion_status(text) to anon, authenticated, service_role;

create or replace function public.get_account_sync_snapshot_meta()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_deleted boolean;
  v_server_epoch bigint := 0;
  v_max_revision integer := 0;
  v_entry_count integer := 0;
  v_unit_progress_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  v_is_deleted := not public.is_active_account(v_user_id);

  select coalesce(floor(extract(epoch from u.created_at))::bigint, 0)
  into v_server_epoch
  from auth.users u
  where u.id = v_user_id;

  select
    coalesce(max(um.revision), 0)::integer,
    count(*)::integer
  into
    v_max_revision,
    v_entry_count
  from public.user_media um
  where um.user_id = v_user_id;

  select count(*)::integer
  into v_unit_progress_count
  from public.user_unit_progress uup
  where uup.user_id = v_user_id;

  return jsonb_build_object(
    'isDeleted', v_is_deleted,
    'serverEpoch', coalesce(v_server_epoch, 0),
    'maxRevision', v_max_revision,
    'entryCount', v_entry_count,
    'unitProgressCount', v_unit_progress_count
  );
end;
$$;

revoke all on function public.get_account_sync_snapshot_meta() from public, anon;
grant execute on function public.get_account_sync_snapshot_meta() to authenticated;

create or replace function public.get_user_export_snapshot(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile jsonb;
  v_preferences jsonb;
  v_entries jsonb;
  v_unit_progress jsonb;
  v_manual_media jsonb;
  v_stats jsonb;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  if p_user_id is null then
    raise exception 'INVALID_USER_ID';
  end if;

  perform public.recompute_user_stats(p_user_id);

  select jsonb_build_object(
    'id', p.id,
    'handle', p.handle,
    'normalizedHandle', p.normalized_handle,
    'displayName', p.display_name,
    'bio', p.bio,
    'visibility', p.visibility,
    'showStats', p.show_stats,
    'showShowcase', p.show_showcase,
    'isDeleted', p.is_deleted,
    'createdAt', p.created_at,
    'updatedAt', p.updated_at
  )
  into v_profile
  from public.profiles p
  where p.id = p_user_id;

  select jsonb_build_object(
    'uiLanguage', up.ui_language,
    'contentLanguage', up.content_language,
    'discoverRegion', up.discover_region,
    'themeMode', up.theme_mode,
    'darkSurface', up.dark_surface,
    'lightSurface', up.light_surface,
    'accentColor', up.accent_color,
    'safeMode', up.safe_mode,
    'updatedAt', up.updated_at
  )
  into v_preferences
  from public.user_preferences up
  where up.user_id = p_user_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', um.id,
        'mediaId', um.media_id,
        'mediaKind', um.media_kind,
        'trackingFormat', um.tracking_format,
        'status', um.status,
        'score', um.score,
        'isFavorite', um.is_favorite,
        'privateNote', um.private_note,
        'showInShowcase', um.show_in_showcase,
        'activeRunId', um.active_run_id,
        'runCount', um.run_count,
        'chapterProgressMode', um.chapter_progress_mode,
        'chapterCounter', um.chapter_counter,
        'chapterLastLabel', um.chapter_last_label,
        'volumeCount', um.volume_count,
        'isManual', um.is_manual,
        'snapshotTitle', um.snapshot_title,
        'snapshotPosterUrl', um.snapshot_poster_url,
        'revision', um.revision,
        'createdAt', um.created_at,
        'updatedAt', um.updated_at
      )
      order by um.updated_at desc
    ),
    '[]'::jsonb
  )
  into v_entries
  from public.user_media um
  where um.user_id = p_user_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', uup.id,
        'mediaId', uup.media_id,
        'unitId', uup.unit_id,
        'runId', uup.run_id,
        'unitType', uup.unit_type,
        'runtimeMinutes', uup.runtime_minutes,
        'runtimeIsEstimate', uup.runtime_is_estimate,
        'completedAt', uup.completed_at,
        'undoneAt', uup.undone_at,
        'lastActionId', uup.last_action_id
      )
      order by uup.completed_at asc
    ),
    '[]'::jsonb
  )
  into v_unit_progress
  from public.user_unit_progress uup
  where uup.user_id = p_user_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'kind', m.kind,
        'trackingFormat', m.tracking_format,
        'originalTitle', m.original_title,
        'titles', m.titles,
        'totalUnits', m.total_units,
        'runtimeMinutes', m.runtime_minutes,
        'releaseStatus', m.release_status,
        'createdAt', m.created_at,
        'updatedAt', m.updated_at
      )
      order by m.created_at asc
    ),
    '[]'::jsonb
  )
  into v_manual_media
  from public.media m
  where m.is_manual = true
    and m.owner_user_id = p_user_id;

  select jsonb_build_object(
    'totalWatchMinutes', us.total_watch_minutes,
    'estimatedWatchMinutes', us.estimated_watch_minutes,
    'watchRuntimeCoverageRatio', us.watch_runtime_coverage_ratio,
    'completedMovies', us.completed_movies,
    'completedEpisodes', us.completed_episodes,
    'chaptersRead', us.chapters_read,
    'volumesRead', us.volumes_read,
    'countsByKind', us.counts_by_kind,
    'averageScoreOutOfTen', us.average_score_out_of_ten,
    'computedRevision', us.computed_revision,
    'updatedAt', us.updated_at
  )
  into v_stats
  from public.user_stats us
  where us.user_id = p_user_id;

  return jsonb_build_object(
    'profile', v_profile,
    'preferences', v_preferences,
    'entries', v_entries,
    'unitProgress', v_unit_progress,
    'manualMedia', v_manual_media,
    'stats', v_stats
  );
end;
$$;

revoke all on function public.get_user_export_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.get_user_export_snapshot(uuid) to service_role;

create or replace function public.claim_next_account_export_job(p_worker_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.account_export_requests%rowtype;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  with next_job as (
    select aer.id
    from public.account_export_requests aer
    where (
      aer.status = 'pending'
      or (aer.status = 'processing' and aer.claimed_at < now() - interval '15 minutes')
    )
      and aer.attempt_count < aer.max_attempts
      and (aer.next_retry_at is null or aer.next_retry_at <= now())
    order by aer.requested_at asc
    limit 1
    for update skip locked
  )
  update public.account_export_requests aer
  set status = 'processing',
      claimed_at = now(),
      claimed_by = coalesce(nullif(trim(p_worker_id), ''), 'worker'),
      attempt_count = aer.attempt_count + 1
  from next_job nj
  where aer.id = nj.id
  returning aer.* into v_job;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'id', v_job.id,
    'userId', v_job.user_id,
    'status', v_job.status,
    'attemptCount', v_job.attempt_count,
    'maxAttempts', v_job.max_attempts,
    'schemaVersion', v_job.schema_version,
    'snapshotRevision', v_job.snapshot_revision,
    'requestedAt', v_job.requested_at,
    'claimedAt', v_job.claimed_at,
    'claimedBy', v_job.claimed_by
  );
end;
$$;

revoke all on function public.claim_next_account_export_job(text) from public, anon, authenticated;
grant execute on function public.claim_next_account_export_job(text) to service_role;

create or replace function public.claim_next_account_deletion_job(p_worker_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.account_deletion_requests%rowtype;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  with next_job as (
    select adr.id
    from public.account_deletion_requests adr
    where (
      adr.status = 'pending'
      or (adr.status = 'processing' and adr.claimed_at < now() - interval '15 minutes')
    )
      and adr.attempt_count < adr.max_attempts
      and (adr.next_retry_at is null or adr.next_retry_at <= now())
    order by adr.requested_at asc
    limit 1
    for update skip locked
  )
  update public.account_deletion_requests adr
  set status = 'processing',
      claimed_at = now(),
      claimed_by = coalesce(nullif(trim(p_worker_id), ''), 'worker'),
      attempt_count = adr.attempt_count + 1
  from next_job nj
  where adr.id = nj.id
  returning adr.* into v_job;

  if not found then
    return null;
  end if;

  if v_job.status_token_hash is not null then
    update public.deletion_status_records dsr
    set status = 'processing',
        attempt_count = v_job.attempt_count
    where dsr.status_token_hash = v_job.status_token_hash;
  end if;

  return jsonb_build_object(
    'id', v_job.id,
    'userId', v_job.user_id,
    'status', v_job.status,
    'attemptCount', v_job.attempt_count,
    'maxAttempts', v_job.max_attempts,
    'statusTokenHash', v_job.status_token_hash,
    'requestedAt', v_job.requested_at,
    'claimedAt', v_job.claimed_at,
    'claimedBy', v_job.claimed_by
  );
end;
$$;

revoke all on function public.claim_next_account_deletion_job(text) from public, anon, authenticated;
grant execute on function public.claim_next_account_deletion_job(text) to service_role;

create or replace function public.reapply_post_backup_deletions()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rec record;
  v_reapplied_count integer := 0;
  v_affected_user_ids uuid[] := '{}'::uuid[];
  v_handle text;
  v_has_auth_user boolean;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  for v_rec in
    select adl.deleted_user_id, adl.completed_at
    from public.account_deletion_ledger adl
  loop
    select p.normalized_handle
    into v_handle
    from public.profiles p
    where p.id = v_rec.deleted_user_id;

    if found and v_handle is not null then
      select exists (select 1 from auth.users u where u.id = v_rec.deleted_user_id)
      into v_has_auth_user;

      insert into public.retired_handles (normalized_handle, previous_user_id)
      values (
        v_handle,
        case when v_has_auth_user then v_rec.deleted_user_id else null end
      )
      on conflict (normalized_handle) do nothing;
    end if;

    update public.profiles
    set visibility = 'private',
        public_avatar_url = null,
        show_stats = false,
        show_showcase = false,
        is_deleted = true,
        deleted_at = coalesce(deleted_at, v_rec.completed_at)
    where id = v_rec.deleted_user_id;

    delete from public.profile_highlights where user_id = v_rec.deleted_user_id;
    delete from public.user_unit_progress where user_id = v_rec.deleted_user_id;
    delete from public.tracking_events where user_id = v_rec.deleted_user_id;
    delete from public.user_media where user_id = v_rec.deleted_user_id;
    delete from public.user_preferences where user_id = v_rec.deleted_user_id;
    delete from public.user_stats where user_id = v_rec.deleted_user_id;
    delete from public.guest_merge_batches where user_id = v_rec.deleted_user_id;
    delete from public.account_export_requests where user_id = v_rec.deleted_user_id;
    delete from public.media where is_manual = true and owner_user_id = v_rec.deleted_user_id;

    update public.account_deletion_requests
    set status = 'completed',
        completed_at = coalesce(completed_at, v_rec.completed_at)
    where user_id = v_rec.deleted_user_id
      and status <> 'completed';

    update public.account_deletion_ledger
    set reapplied_after_restore_at = now()
    where deleted_user_id = v_rec.deleted_user_id;

    v_reapplied_count := v_reapplied_count + 1;
    v_affected_user_ids := array_append(v_affected_user_ids, v_rec.deleted_user_id);
  end loop;

  return jsonb_build_object(
    'reappliedCount', v_reapplied_count,
    'affectedUserIds', to_jsonb(v_affected_user_ids)
  );
end;
$$;

revoke all on function public.reapply_post_backup_deletions() from public, anon, authenticated;
grant execute on function public.reapply_post_backup_deletions() to service_role;

create or replace function public.build_catalog_media_item_json(p_media public.media)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', p_media.id::text,
    'kind', p_media.kind,
    'trackingFormat', p_media.tracking_format,
    'titles', jsonb_strip_nulls(
      jsonb_build_object(
        'tr', nullif(p_media.titles ->> 'tr', ''),
        'en', nullif(p_media.titles ->> 'en', ''),
        'original', p_media.original_title
      )
    ),
    'aliases', coalesce(
      (
        select jsonb_agg(ma.alias order by ma.is_primary desc, ma.alias asc)
        from public.media_aliases ma
        where ma.media_id = p_media.id
          and (ma.expires_at is null or ma.expires_at > now())
      ),
      '[]'::jsonb
    ),
    'overview', jsonb_strip_nulls(
      jsonb_build_object(
        'tr', nullif(p_media.overview ->> 'tr', ''),
        'en', nullif(p_media.overview ->> 'en', '')
      )
    ),
    'posterUrl', p_media.poster_url,
    'backdropUrl', p_media.backdrop_url,
    'releaseYear', p_media.release_year,
    'releaseStatus', p_media.release_status,
    'genres', to_jsonb(coalesce(p_media.genres, '{}'::text[])),
    'originCountry', p_media.origin_country,
    'originalLanguage', p_media.original_language,
    'totalUnits', p_media.total_units,
    'totalVolumes', p_media.total_volumes,
    'runtimeMinutes', p_media.runtime_minutes,
    'averageUnitRuntimeMinutes', p_media.average_unit_runtime_minutes,
    'sourceRating', case
      when p_media.source_rating_score is not null and p_media.source_rating_scale is not null then
        jsonb_build_object(
          'provider', coalesce(p_media.source_rating_provider, p_media.provider),
          'score', p_media.source_rating_score,
          'scale', p_media.source_rating_scale,
          'voteCount', p_media.source_rating_votes
        )
      else null
    end,
    'externalIds', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'namespace', pi.namespace,
            'value', pi.external_id
          )
          order by pi.namespace asc, pi.external_id asc
        )
        from public.provider_items pi
        where pi.media_id = p_media.id
          and pi.is_tombstoned = false
          and (pi.expires_at is null or pi.expires_at > now())
          and pi.namespace in ('tmdb', 'imdb', 'anilist', 'kitsu', 'mal', 'mangaupdates')
      ),
      '[]'::jsonb
    ),
    'provider', p_media.provider,
    'providerExternalId', coalesce(
      (
        select pi.external_id
        from public.provider_items pi
        where pi.media_id = p_media.id
          and pi.provider = p_media.provider
          and pi.is_tombstoned = false
        order by pi.updated_at desc
        limit 1
      ),
      p_media.id::text
    ),
    'policyVersion', p_media.policy_version,
    'expiresAt', p_media.expires_at,
    'attribution', p_media.attribution,
    'isTombstoned', p_media.is_tombstoned
  );
$$;

revoke all on function public.build_catalog_media_item_json(public.media) from public, anon, authenticated;
grant execute on function public.build_catalog_media_item_json(public.media) to service_role;

create or replace function public.search_catalog_index(
  p_query text,
  p_kind text default null,
  p_locale text default 'tr',
  p_region text default 'TR',
  p_safe_mode boolean default true,
  p_offset integer default 0,
  p_limit integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_norm_query text;
  v_offset integer;
  v_limit integer;
  v_total_count integer := 0;
  v_items jsonb := '[]'::jsonb;
  v_snapshot_version text := 'v0';
begin
  v_norm_query := lower(unaccent(trim(coalesce(p_query, ''))));
  v_offset := greatest(0, coalesce(p_offset, 0));
  v_limit := least(40, greatest(1, coalesce(p_limit, 20)));

  if char_length(v_norm_query) = 0 then
    return jsonb_build_object(
      'items', '[]'::jsonb,
      'totalCount', 0,
      'snapshotVersion', 'v0',
      'partial', false
    );
  end if;

  with eligible as (
    select
      m,
      cs,
      (v_norm_query = any(cs.external_id_tokens)) as is_exact_ext,
      ts_rank(cs.search_vector, plainto_tsquery('simple', v_norm_query)) as fts_rank,
      greatest(
        similarity(cs.normalized_title, v_norm_query),
        similarity(cs.normalized_aliases, v_norm_query)
      ) as trgm_sim
    from public.catalog_search cs
    join public.media m on m.id = cs.media_id
    left join public.provider_policy pp on pp.provider = m.provider
    where m.is_manual = false
      and m.is_tombstoned = false
      and cs.is_tombstoned = false
      and (m.expires_at is null or m.expires_at > now())
      and (cs.expires_at is null or cs.expires_at > now())
      and (
        m.provider = 'prototype'
        or (
          pp.provider is not null
          and pp.kill_switch = false
          and m.policy_version >= pp.policy_version
        )
      )
      and (p_kind is null or cs.kind = p_kind)
      and (not coalesce(p_safe_mode, true) or cs.is_adult = false)
      and (
        v_norm_query = any(cs.external_id_tokens)
        or cs.search_vector @@ plainto_tsquery('simple', v_norm_query)
        or cs.normalized_title % v_norm_query
        or cs.normalized_aliases % v_norm_query
        or cs.normalized_title ilike '%' || v_norm_query || '%'
        or cs.normalized_aliases ilike '%' || v_norm_query || '%'
      )
  ),
  meta as (
    select
      count(*)::integer as total_count,
      coalesce(to_char(max((cs).updated_at) at time zone 'UTC', 'YYYYMMDDHH24MISS'), 'v0') as snapshot_version
    from eligible
  ),
  paged as (
    select
      m,
      row_number() over (
        order by
          is_exact_ext desc,
          fts_rank desc,
          trgm_sim desc,
          (cs).popularity_score desc,
          (cs).media_id asc
      ) as sort_ord
    from eligible
    order by
      is_exact_ext desc,
      fts_rank desc,
      trgm_sim desc,
      (cs).popularity_score desc,
      (cs).media_id asc
    offset v_offset
    limit v_limit
  )
  select
    meta.total_count,
    meta.snapshot_version,
    coalesce(
      (select jsonb_agg(public.build_catalog_media_item_json(p.m) order by p.sort_ord asc) from paged p),
      '[]'::jsonb
    )
  into
    v_total_count,
    v_snapshot_version,
    v_items
  from meta;

  return jsonb_build_object(
    'items', coalesce(v_items, '[]'::jsonb),
    'totalCount', coalesce(v_total_count, 0),
    'snapshotVersion', coalesce(v_snapshot_version, 'v0'),
    'partial', false
  );
end;
$$;

grant execute on function public.search_catalog_index(text, text, text, text, boolean, integer, integer) to anon, authenticated, service_role;

create or replace function public.get_discovery_shelf_page(
  p_kind text default null,
  p_genre text default null,
  p_year integer default null,
  p_sort text default 'popular',
  p_locale text default 'tr',
  p_region text default 'TR',
  p_safe_mode boolean default true,
  p_offset integer default 0,
  p_limit integer default 20,
  p_shelf_key text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_offset integer;
  v_limit integer;
  v_sort text;
  v_locale text;
  v_region text;
  v_total_count integer := 0;
  v_items jsonb := '[]'::jsonb;
  v_snapshot_version text := 'v0';
begin
  v_offset := greatest(0, coalesce(p_offset, 0));
  v_limit := least(40, greatest(1, coalesce(p_limit, 20)));
  v_sort := coalesce(nullif(trim(p_sort), ''), 'popular');
  v_locale := lower(coalesce(nullif(trim(p_locale), ''), 'tr'));
  v_region := upper(coalesce(nullif(trim(p_region), ''), 'TR'));

  if p_shelf_key is not null and char_length(trim(p_shelf_key)) > 0 then
    with eligible_shelf as (
      select m, ds
      from public.discovery_shelves ds
      join public.media m on m.id = ds.media_id
      left join public.provider_policy pp on pp.provider = m.provider
      left join public.catalog_search cs on cs.media_id = m.id
      where ds.shelf_key = p_shelf_key
        and ds.locale = v_locale
        and ds.region = v_region
        and (ds.expires_at is null or ds.expires_at > now())
        and m.is_manual = false
        and m.is_tombstoned = false
        and (m.expires_at is null or m.expires_at > now())
        and (
          m.provider = 'prototype'
          or (
            pp.provider is not null
            and pp.kill_switch = false
            and m.policy_version >= pp.policy_version
          )
        )
        and (p_kind is null or m.kind = p_kind)
        and (p_genre is null or p_genre = any(m.genres))
        and (p_year is null or m.release_year = p_year)
        and (not coalesce(p_safe_mode, true) or coalesce(cs.is_adult, false) = false)
    ),
    meta as (
      select
        count(*)::integer as total_count,
        coalesce(max((ds).snapshot_version), 'v0') as snapshot_version
      from eligible_shelf
    ),
    paged as (
      select
        m,
        row_number() over (order by (ds).rank_position asc, (ds).media_id asc) as sort_ord
      from eligible_shelf
      order by (ds).rank_position asc, (ds).media_id asc
      offset v_offset
      limit v_limit
    )
    select
      meta.total_count,
      meta.snapshot_version,
      coalesce(
        (select jsonb_agg(public.build_catalog_media_item_json(p.m) order by p.sort_ord asc) from paged p),
        '[]'::jsonb
      )
    into
      v_total_count,
      v_snapshot_version,
      v_items
    from meta;
  else
    with eligible_index as (
      select m, cs
      from public.catalog_search cs
      join public.media m on m.id = cs.media_id
      left join public.provider_policy pp on pp.provider = m.provider
      where m.is_manual = false
        and m.is_tombstoned = false
        and cs.is_tombstoned = false
        and (m.expires_at is null or m.expires_at > now())
        and (cs.expires_at is null or cs.expires_at > now())
        and (
          m.provider = 'prototype'
          or (
            pp.provider is not null
            and pp.kill_switch = false
            and m.policy_version >= pp.policy_version
          )
        )
        and (p_kind is null or cs.kind = p_kind)
        and (p_genre is null or p_genre = any(cs.genres))
        and (p_year is null or cs.release_year = p_year)
        and (not coalesce(p_safe_mode, true) or cs.is_adult = false)
    ),
    meta as (
      select
        count(*)::integer as total_count,
        coalesce(to_char(max((cs).updated_at) at time zone 'UTC', 'YYYYMMDDHH24MISS'), 'v0') as snapshot_version
      from eligible_index
    ),
    paged as (
      select
        m,
        row_number() over (
          order by
            case when v_sort = 'popular' then (cs).popularity_score end desc nulls last,
            case when v_sort = 'trending' then (cs).popularity_score end desc nulls last,
            case when v_sort = 'trending' then (cs).updated_at end desc nulls last,
            case when v_sort = 'releaseDate' then (cs).release_year end desc nulls last,
            case when v_sort = 'releaseDate' then (m).release_date end desc nulls last,
            case when v_sort = 'topRated' then (cs).source_rating_score end desc nulls last,
            (cs).popularity_score desc,
            (cs).media_id asc
        ) as sort_ord
      from eligible_index
      order by
        case when v_sort = 'popular' then (cs).popularity_score end desc nulls last,
        case when v_sort = 'trending' then (cs).popularity_score end desc nulls last,
        case when v_sort = 'trending' then (cs).updated_at end desc nulls last,
        case when v_sort = 'releaseDate' then (cs).release_year end desc nulls last,
        case when v_sort = 'releaseDate' then (m).release_date end desc nulls last,
        case when v_sort = 'topRated' then (cs).source_rating_score end desc nulls last,
        (cs).popularity_score desc,
        (cs).media_id asc
      offset v_offset
      limit v_limit
    )
    select
      meta.total_count,
      meta.snapshot_version,
      coalesce(
        (select jsonb_agg(public.build_catalog_media_item_json(p.m) order by p.sort_ord asc) from paged p),
        '[]'::jsonb
      )
    into
      v_total_count,
      v_snapshot_version,
      v_items
    from meta;
  end if;

  return jsonb_build_object(
    'items', coalesce(v_items, '[]'::jsonb),
    'totalCount', coalesce(v_total_count, 0),
    'snapshotVersion', coalesce(v_snapshot_version, 'v0'),
    'partial', false
  );
end;
$$;

grant execute on function public.get_discovery_shelf_page(text, text, integer, text, text, text, boolean, integer, integer, text) to anon, authenticated, service_role;

create or replace function public.get_catalog_media_detail(
  p_media_id uuid,
  p_locale text default 'tr',
  p_region text default 'TR',
  p_safe_mode boolean default true
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_media public.media%rowtype;
  v_seasons jsonb := '[]'::jsonb;
  v_units jsonb := '[]'::jsonb;
begin
  if p_media_id is null then
    return null;
  end if;

  select m.*
  into v_media
  from public.media m
  left join public.provider_policy pp on pp.provider = m.provider
  left join public.catalog_search cs on cs.media_id = m.id
  where m.id = p_media_id
    and m.is_manual = false
    and m.is_tombstoned = false
    and (m.expires_at is null or m.expires_at > now())
    and (
      m.provider = 'prototype'
      or (
        pp.provider is not null
        and pp.kill_switch = false
        and m.policy_version >= pp.policy_version
      )
    )
    and (not coalesce(p_safe_mode, true) or coalesce(cs.is_adult, false) = false);

  if not found then
    return null;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', ms.id::text,
        'mediaId', ms.media_id::text,
        'seasonNumber', ms.season_number,
        'providerSeasonId', ms.provider_season_id,
        'title', ms.title,
        'isSpecial', ms.is_special,
        'unitCount', ms.unit_count
      )
      order by ms.season_number asc
    ),
    '[]'::jsonb
  )
  into v_seasons
  from public.media_seasons ms
  where ms.media_id = v_media.id
    and (ms.expires_at is null or ms.expires_at > now());

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', mu.id::text,
        'mediaId', mu.media_id::text,
        'seasonId', mu.season_id::text,
        'unitType', mu.unit_type,
        'providerUnitId', mu.provider_unit_id,
        'numberLabel', mu.number_label,
        'sortKey', mu.sort_key,
        'title', mu.title,
        'overview', mu.overview,
        'runtimeMinutes', mu.runtime_minutes,
        'runtimeIsEstimate', mu.runtime_is_estimate,
        'isSpecial', mu.is_special,
        'isReleased', mu.is_released,
        'releaseDate', mu.release_date
      )
      order by mu.unit_type asc, mu.sort_key asc
    ),
    '[]'::jsonb
  )
  into v_units
  from public.media_units mu
  where mu.media_id = v_media.id
    and (mu.expires_at is null or mu.expires_at > now());

  return public.build_catalog_media_item_json(v_media) || jsonb_build_object(
    'seasons', v_seasons,
    'units', v_units
  );
end;
$$;

grant execute on function public.get_catalog_media_detail(uuid, text, text, boolean) to anon, authenticated, service_role;

create or replace function public.claim_catalog_worker_job(
  p_worker_id text default 'worker',
  p_provider text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cp public.provider_checkpoints%rowtype;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  with next_cp as (
    select pc.id
    from public.provider_checkpoints pc
    join public.provider_policy pp on pp.provider = pc.provider
    where pp.kill_switch = false
      and pp.default_mode in ('index', 'cache')
      and (p_provider is null or pc.provider = p_provider)
      and (
        pc.status in ('idle', 'failed')
        or (pc.status = 'running' and pc.updated_at < now() - interval '15 minutes')
      )
      and (pc.next_retry_at is null or pc.next_retry_at <= now())
    order by pc.updated_at asc
    limit 1
    for update of pc skip locked
  )
  update public.provider_checkpoints pc
  set status = 'running',
      updated_at = now()
  from next_cp nc
  where pc.id = nc.id
  returning pc.* into v_cp;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'checkpointId', v_cp.id,
    'provider', v_cp.provider,
    'operation', v_cp.operation,
    'locale', v_cp.locale,
    'region', v_cp.region,
    'cursorValue', v_cp.cursor_value,
    'windowStartIso', v_cp.window_start,
    'windowEndIso', v_cp.window_end,
    'lastContentHash', v_cp.last_content_hash,
    'policyVersion', v_cp.policy_version,
    'retryCount', v_cp.retry_count
  );
end;
$$;

revoke all on function public.claim_catalog_worker_job(text, text) from public, anon, authenticated;
grant execute on function public.claim_catalog_worker_job(text, text) to service_role;

create or replace function public.upsert_catalog_media_record(
  p_item jsonb,
  p_content_hash text,
  p_default_provider text,
  p_default_policy_version integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_provider text;
  v_ext_id text;
  v_namespace text;
  v_media_id uuid;
  v_kind text;
  v_tracking_format text;
  v_original_title text;
  v_titles jsonb;
  v_overview jsonb;
  v_genres text[];
  v_aliases text[];
  v_ext_tokens text[];
  v_alias text;
  v_norm_alias text;
  v_norm_title text;
  v_norm_aliases text;
  v_policy_version integer;
  v_expires_at timestamptz;
  v_is_tombstoned boolean;
  v_source_rating jsonb;
  v_ext_ref jsonb;
begin
  v_provider := coalesce(nullif(p_item ->> 'provider', ''), p_default_provider);
  v_kind := coalesce(nullif(p_item ->> 'kind', ''), 'movie');
  v_tracking_format := coalesce(nullif(p_item ->> 'trackingFormat', ''), 'movie');
  v_ext_id := coalesce(nullif(trim(coalesce(p_item ->> 'providerExternalId', '')), ''), p_item ->> 'id');
  v_namespace := coalesce(
    (
      select ref ->> 'namespace'
      from jsonb_array_elements(coalesce(p_item -> 'externalIds', '[]'::jsonb)) ref
      where ref ->> 'namespace' = v_provider
      limit 1
    ),
    v_kind
  );

  select pi.media_id
  into v_media_id
  from public.provider_items pi
  where pi.provider = v_provider
    and pi.namespace = v_namespace
    and pi.external_id = v_ext_id
  limit 1;

  if v_media_id is null then
    begin
      v_media_id := (p_item ->> 'id')::uuid;
    exception when invalid_text_representation then
      v_media_id := null;
    end;
  end if;

  if v_media_id is null then
    v_media_id := gen_random_uuid();
  end if;

  v_titles := coalesce(p_item -> 'titles', '{}'::jsonb);
  v_original_title := coalesce(
    nullif(trim(coalesce(v_titles ->> 'original', v_titles ->> 'en', v_titles ->> 'tr', '')), ''),
    'Untitled'
  );
  v_overview := coalesce(p_item -> 'overview', '{}'::jsonb);
  v_genres := coalesce(
    array(select jsonb_array_elements_text(coalesce(p_item -> 'genres', '[]'::jsonb))),
    '{}'::text[]
  );
  v_aliases := coalesce(
    array(select jsonb_array_elements_text(coalesce(p_item -> 'aliases', '[]'::jsonb))),
    '{}'::text[]
  );
  v_policy_version := coalesce((p_item ->> 'policyVersion')::integer, p_default_policy_version, 1);
  v_expires_at := (p_item ->> 'expiresAt')::timestamptz;
  v_is_tombstoned := coalesce((p_item ->> 'isTombstoned')::boolean, false);
  v_source_rating := p_item -> 'sourceRating';

  insert into public.media (
    id,
    kind,
    tracking_format,
    original_title,
    titles,
    overview,
    poster_url,
    backdrop_url,
    release_year,
    release_status,
    genres,
    origin_country,
    original_language,
    total_units,
    total_volumes,
    runtime_minutes,
    average_unit_runtime_minutes,
    source_rating_provider,
    source_rating_score,
    source_rating_scale,
    source_rating_votes,
    provider,
    attribution,
    is_manual,
    owner_user_id,
    is_tombstoned,
    policy_version,
    expires_at
  ) values (
    v_media_id,
    v_kind,
    v_tracking_format,
    v_original_title,
    v_titles,
    v_overview,
    p_item ->> 'posterUrl',
    p_item ->> 'backdropUrl',
    (p_item ->> 'releaseYear')::integer,
    coalesce(nullif(p_item ->> 'releaseStatus', ''), 'unknown'),
    v_genres,
    p_item ->> 'originCountry',
    p_item ->> 'originalLanguage',
    (p_item ->> 'totalUnits')::integer,
    (p_item ->> 'totalVolumes')::integer,
    (p_item ->> 'runtimeMinutes')::integer,
    (p_item ->> 'averageUnitRuntimeMinutes')::integer,
    case when v_source_rating is not null and jsonb_typeof(v_source_rating) = 'object' then v_source_rating ->> 'provider' else null end,
    case when v_source_rating is not null and jsonb_typeof(v_source_rating) = 'object' then (v_source_rating ->> 'score')::numeric else null end,
    case when v_source_rating is not null and jsonb_typeof(v_source_rating) = 'object' then (v_source_rating ->> 'scale')::numeric else null end,
    case when v_source_rating is not null and jsonb_typeof(v_source_rating) = 'object' then (v_source_rating ->> 'voteCount')::integer else null end,
    v_provider,
    p_item ->> 'attribution',
    false,
    null,
    v_is_tombstoned,
    v_policy_version,
    v_expires_at
  )
  on conflict (id) do update
    set kind = excluded.kind,
        tracking_format = excluded.tracking_format,
        original_title = excluded.original_title,
        titles = excluded.titles,
        overview = excluded.overview,
        poster_url = excluded.poster_url,
        backdrop_url = excluded.backdrop_url,
        release_year = excluded.release_year,
        release_status = excluded.release_status,
        genres = excluded.genres,
        origin_country = excluded.origin_country,
        original_language = excluded.original_language,
        total_units = excluded.total_units,
        total_volumes = excluded.total_volumes,
        runtime_minutes = excluded.runtime_minutes,
        average_unit_runtime_minutes = excluded.average_unit_runtime_minutes,
        source_rating_provider = excluded.source_rating_provider,
        source_rating_score = excluded.source_rating_score,
        source_rating_scale = excluded.source_rating_scale,
        source_rating_votes = excluded.source_rating_votes,
        provider = excluded.provider,
        attribution = excluded.attribution,
        is_tombstoned = excluded.is_tombstoned,
        policy_version = excluded.policy_version,
        expires_at = excluded.expires_at;

  insert into public.provider_items (
    media_id,
    provider,
    namespace,
    external_id,
    fetched_at,
    last_checked_at,
    policy_version,
    expires_at,
    content_hash,
    is_tombstoned
  ) values (
    v_media_id,
    v_provider,
    v_namespace,
    v_ext_id,
    now(),
    now(),
    v_policy_version,
    v_expires_at,
    coalesce(nullif(p_content_hash, ''), encode(digest(p_item::text, 'sha256'), 'hex')),
    v_is_tombstoned
  )
  on conflict (provider, namespace, external_id) do update
    set media_id = excluded.media_id,
        last_checked_at = now(),
        policy_version = excluded.policy_version,
        expires_at = excluded.expires_at,
        content_hash = excluded.content_hash,
        is_tombstoned = excluded.is_tombstoned;

  for v_ext_ref in select value from jsonb_array_elements(coalesce(p_item -> 'externalIds', '[]'::jsonb))
  loop
    v_ext_tokens := array_append(
      coalesce(v_ext_tokens, '{}'::text[]),
      lower(coalesce(v_ext_ref ->> 'value', ''))
    );
    v_ext_tokens := array_append(
      v_ext_tokens,
      lower(coalesce(v_ext_ref ->> 'namespace', '') || ':' || coalesce(v_ext_ref ->> 'value', ''))
    );
  end loop;
  v_ext_tokens := array_append(coalesce(v_ext_tokens, '{}'::text[]), lower(v_ext_id));

  foreach v_alias in array v_aliases
  loop
    v_norm_alias := lower(unaccent(trim(coalesce(v_alias, ''))));
    if char_length(v_norm_alias) > 0 then
      insert into public.media_aliases (
        media_id,
        alias,
        normalized_alias,
        source_provider,
        policy_version,
        expires_at
      ) values (
        v_media_id,
        trim(v_alias),
        v_norm_alias,
        v_provider,
        v_policy_version,
        v_expires_at
      )
      on conflict (media_id, normalized_alias, source_provider) do update
        set alias = excluded.alias,
            policy_version = excluded.policy_version,
            expires_at = excluded.expires_at;
    end if;
  end loop;

  v_norm_title := lower(unaccent(trim(coalesce(v_titles ->> 'tr', v_titles ->> 'en', v_original_title))));
  v_norm_aliases := lower(unaccent(trim(
    concat_ws(
      ' ',
      v_original_title,
      v_titles ->> 'tr',
      v_titles ->> 'en',
      array_to_string(v_aliases, ' ')
    )
  )));

  insert into public.catalog_search (
    media_id,
    kind,
    provider,
    normalized_title,
    normalized_aliases,
    external_id_tokens,
    search_vector,
    release_year,
    genres,
    popularity_score,
    source_rating_score,
    is_adult,
    is_tombstoned,
    policy_version,
    expires_at
  ) values (
    v_media_id,
    v_kind,
    v_provider,
    v_norm_title,
    v_norm_aliases,
    coalesce(v_ext_tokens, '{}'::text[]),
    to_tsvector('simple', v_norm_title || ' ' || v_norm_aliases),
    (p_item ->> 'releaseYear')::integer,
    v_genres,
    coalesce((p_item ->> 'popularityScore')::numeric, coalesce((v_source_rating ->> 'voteCount')::numeric, 0)),
    case when v_source_rating is not null and jsonb_typeof(v_source_rating) = 'object' then (v_source_rating ->> 'score')::numeric else null end,
    coalesce((p_item ->> 'isAdult')::boolean, false),
    v_is_tombstoned,
    v_policy_version,
    v_expires_at
  )
  on conflict (media_id) do update
    set kind = excluded.kind,
        provider = excluded.provider,
        normalized_title = excluded.normalized_title,
        normalized_aliases = excluded.normalized_aliases,
        external_id_tokens = excluded.external_id_tokens,
        search_vector = excluded.search_vector,
        release_year = excluded.release_year,
        genres = excluded.genres,
        popularity_score = excluded.popularity_score,
        source_rating_score = excluded.source_rating_score,
        is_adult = excluded.is_adult,
        is_tombstoned = excluded.is_tombstoned,
        policy_version = excluded.policy_version,
        expires_at = excluded.expires_at;

  return v_media_id;
end;
$$;

revoke all on function public.upsert_catalog_media_record(jsonb, text, text, integer) from public, anon, authenticated;
grant execute on function public.upsert_catalog_media_record(jsonb, text, text, integer) to service_role;

create or replace function public.commit_catalog_discover_batch(
  p_items jsonb,
  p_shelf_key text,
  p_sort text,
  p_checkpoint jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_provider text;
  v_operation text;
  v_locale text;
  v_region text;
  v_policy_version integer;
  v_snapshot_version text;
  v_entry jsonb;
  v_item jsonb;
  v_media_id uuid;
  v_rank integer := 0;
  v_upserted_count integer := 0;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  v_provider := p_checkpoint ->> 'provider';
  v_operation := p_checkpoint ->> 'operation';
  v_locale := lower(coalesce(nullif(p_checkpoint ->> 'locale', ''), 'en'));
  v_region := upper(coalesce(nullif(p_checkpoint ->> 'region', ''), 'US'));
  v_policy_version := coalesce((p_checkpoint ->> 'policyVersion')::integer, 1);
  v_snapshot_version := coalesce(
    nullif(p_checkpoint ->> 'lastContentHash', ''),
    to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MISS')
  );

  for v_entry in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_item := coalesce(v_entry -> 'item', v_entry);
    v_media_id := public.upsert_catalog_media_record(
      v_item,
      coalesce(v_entry ->> 'contentHash', ''),
      v_provider,
      v_policy_version
    );

    if p_shelf_key is not null and char_length(trim(p_shelf_key)) > 0 then
      insert into public.discovery_shelves (
        shelf_key,
        kind,
        locale,
        region,
        sort_mode,
        time_window,
        provider,
        media_id,
        rank_position,
        snapshot_version,
        policy_version,
        expires_at
      ) values (
        p_shelf_key,
        nullif(v_item ->> 'kind', ''),
        v_locale,
        v_region,
        coalesce(nullif(p_sort, ''), 'popular'),
        p_checkpoint ->> 'timeWindow',
        coalesce(nullif(v_item ->> 'provider', ''), v_provider),
        v_media_id,
        v_rank,
        v_snapshot_version,
        coalesce((v_item ->> 'policyVersion')::integer, v_policy_version),
        (v_item ->> 'expiresAt')::timestamptz
      )
      on conflict (shelf_key, locale, region, media_id) do update
        set kind = excluded.kind,
            sort_mode = excluded.sort_mode,
            provider = excluded.provider,
            rank_position = excluded.rank_position,
            snapshot_version = excluded.snapshot_version,
            policy_version = excluded.policy_version,
            expires_at = excluded.expires_at;
    end if;

    v_rank := v_rank + 1;
    v_upserted_count := v_upserted_count + 1;
  end loop;

  if v_provider is not null and v_operation is not null then
    insert into public.provider_checkpoints (
      provider,
      operation,
      locale,
      region,
      cursor_value,
      window_start,
      window_end,
      last_content_hash,
      policy_version,
      status,
      retry_count,
      next_retry_at
    ) values (
      v_provider,
      v_operation,
      v_locale,
      v_region,
      p_checkpoint ->> 'cursorValue',
      (p_checkpoint ->> 'windowStartIso')::timestamptz,
      (p_checkpoint ->> 'windowEndIso')::timestamptz,
      p_checkpoint ->> 'lastContentHash',
      v_policy_version,
      'succeeded',
      0,
      null
    )
    on conflict (provider, operation, locale, region) do update
      set cursor_value = excluded.cursor_value,
          window_start = excluded.window_start,
          window_end = excluded.window_end,
          last_content_hash = excluded.last_content_hash,
          policy_version = excluded.policy_version,
          status = 'succeeded',
          retry_count = 0,
          next_retry_at = null;
  end if;

  return jsonb_build_object('upsertedCount', v_upserted_count);
end;
$$;

revoke all on function public.commit_catalog_discover_batch(jsonb, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.commit_catalog_discover_batch(jsonb, text, text, jsonb) to service_role;

create or replace function public.commit_catalog_detail_batch(
  p_details jsonb,
  p_checkpoint jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_provider text;
  v_operation text;
  v_locale text;
  v_region text;
  v_policy_version integer;
  v_entry jsonb;
  v_detail jsonb;
  v_season jsonb;
  v_unit jsonb;
  v_media_id uuid;
  v_season_id uuid;
  v_item_policy integer;
  v_item_expires timestamptz;
  v_upserted_count integer := 0;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  v_provider := p_checkpoint ->> 'provider';
  v_operation := p_checkpoint ->> 'operation';
  v_locale := lower(coalesce(nullif(p_checkpoint ->> 'locale', ''), 'en'));
  v_region := upper(coalesce(nullif(p_checkpoint ->> 'region', ''), 'US'));
  v_policy_version := coalesce((p_checkpoint ->> 'policyVersion')::integer, 1);

  for v_entry in select value from jsonb_array_elements(coalesce(p_details, '[]'::jsonb))
  loop
    v_detail := coalesce(v_entry -> 'detail', v_entry);
    v_media_id := public.upsert_catalog_media_record(
      v_detail,
      coalesce(v_entry ->> 'contentHash', ''),
      v_provider,
      v_policy_version
    );
    v_item_policy := coalesce((v_detail ->> 'policyVersion')::integer, v_policy_version, 1);
    v_item_expires := (v_detail ->> 'expiresAt')::timestamptz;

    for v_season in select value from jsonb_array_elements(coalesce(v_detail -> 'seasons', '[]'::jsonb))
    loop
      begin
        v_season_id := (v_season ->> 'id')::uuid;
      exception when invalid_text_representation then
        v_season_id := null;
      end;

      insert into public.media_seasons (
        id,
        media_id,
        season_number,
        provider_season_id,
        title,
        is_special,
        unit_count,
        policy_version,
        expires_at
      ) values (
        coalesce(v_season_id, gen_random_uuid()),
        v_media_id,
        coalesce((v_season ->> 'seasonNumber')::integer, 0),
        v_season ->> 'providerSeasonId',
        v_season ->> 'title',
        coalesce((v_season ->> 'isSpecial')::boolean, false),
        (v_season ->> 'unitCount')::integer,
        v_item_policy,
        v_item_expires
      )
      on conflict (media_id, season_number) do update
        set provider_season_id = excluded.provider_season_id,
            title = excluded.title,
            is_special = excluded.is_special,
            unit_count = excluded.unit_count,
            policy_version = excluded.policy_version,
            expires_at = excluded.expires_at;
    end loop;

    for v_unit in select value from jsonb_array_elements(coalesce(v_detail -> 'units', '[]'::jsonb))
    loop
      begin
        v_season_id := (v_unit ->> 'seasonId')::uuid;
      exception when invalid_text_representation then
        v_season_id := null;
      end;

      if v_season_id is not null and not exists (select 1 from public.media_seasons ms where ms.id = v_season_id) then
        v_season_id := null;
      end if;

      insert into public.media_units (
        media_id,
        season_id,
        unit_type,
        provider_unit_id,
        number_label,
        sort_key,
        title,
        overview,
        runtime_minutes,
        runtime_is_estimate,
        is_special,
        is_released,
        release_date,
        policy_version,
        expires_at
      ) values (
        v_media_id,
        v_season_id,
        coalesce(v_unit ->> 'unitType', 'episode'),
        coalesce(nullif(v_unit ->> 'providerUnitId', ''), v_unit ->> 'id'),
        coalesce(nullif(v_unit ->> 'numberLabel', ''), '1'),
        coalesce((v_unit ->> 'sortKey')::numeric, 1),
        v_unit ->> 'title',
        v_unit ->> 'overview',
        (v_unit ->> 'runtimeMinutes')::integer,
        coalesce((v_unit ->> 'runtimeIsEstimate')::boolean, false),
        coalesce((v_unit ->> 'isSpecial')::boolean, false),
        coalesce((v_unit ->> 'isReleased')::boolean, true),
        (v_unit ->> 'releaseDate')::date,
        v_item_policy,
        v_item_expires
      )
      on conflict (media_id, unit_type, provider_unit_id) where provider_unit_id is not null do update
        set season_id = excluded.season_id,
            number_label = excluded.number_label,
            sort_key = excluded.sort_key,
            title = excluded.title,
            overview = excluded.overview,
            runtime_minutes = excluded.runtime_minutes,
            runtime_is_estimate = excluded.runtime_is_estimate,
            is_special = excluded.is_special,
            is_released = excluded.is_released,
            release_date = excluded.release_date,
            policy_version = excluded.policy_version,
            expires_at = excluded.expires_at;
    end loop;

    v_upserted_count := v_upserted_count + 1;
  end loop;

  if v_provider is not null and v_operation is not null then
    insert into public.provider_checkpoints (
      provider,
      operation,
      locale,
      region,
      cursor_value,
      window_start,
      window_end,
      last_content_hash,
      policy_version,
      status,
      retry_count,
      next_retry_at
    ) values (
      v_provider,
      v_operation,
      v_locale,
      v_region,
      p_checkpoint ->> 'cursorValue',
      (p_checkpoint ->> 'windowStartIso')::timestamptz,
      (p_checkpoint ->> 'windowEndIso')::timestamptz,
      p_checkpoint ->> 'lastContentHash',
      v_policy_version,
      'succeeded',
      0,
      null
    )
    on conflict (provider, operation, locale, region) do update
      set cursor_value = excluded.cursor_value,
          window_start = excluded.window_start,
          window_end = excluded.window_end,
          last_content_hash = excluded.last_content_hash,
          policy_version = excluded.policy_version,
          status = 'succeeded',
          retry_count = 0,
          next_retry_at = null;
  end if;

  return jsonb_build_object('upsertedCount', v_upserted_count);
end;
$$;

revoke all on function public.commit_catalog_detail_batch(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.commit_catalog_detail_batch(jsonb, jsonb) to service_role;
