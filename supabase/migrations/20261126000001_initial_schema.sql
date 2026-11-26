create extension if not exists pgcrypto;
create extension if not exists pg_trgm;
create extension if not exists unaccent;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create table if not exists public.media (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('movie', 'series', 'anime', 'manga', 'manhwa', 'manhua')),
  tracking_format text not null check (tracking_format in ('movie', 'episode', 'chapter')),
  original_title text not null check (char_length(trim(original_title)) > 0),
  titles jsonb not null default '{}'::jsonb,
  overview jsonb not null default '{}'::jsonb,
  poster_url text,
  backdrop_url text,
  release_date date,
  release_date_precision text not null default 'unknown' check (release_date_precision in ('day', 'month', 'year', 'unknown')),
  release_year integer check (release_year is null or (release_year >= 1800 and release_year <= 2200)),
  release_status text not null default 'unknown' check (release_status in ('ongoing', 'completed', 'hiatus', 'upcoming', 'unknown')),
  genres text[] not null default '{}'::text[],
  origin_country text,
  original_language text,
  age_rating text,
  total_units integer check (total_units is null or total_units >= 0),
  total_volumes integer check (total_volumes is null or total_volumes >= 0),
  runtime_minutes integer check (runtime_minutes is null or runtime_minutes >= 0),
  average_unit_runtime_minutes integer check (average_unit_runtime_minutes is null or average_unit_runtime_minutes >= 0),
  source_rating_provider text,
  source_rating_score numeric(6,2) check (source_rating_score is null or source_rating_score >= 0),
  source_rating_scale numeric(6,2) check (source_rating_scale is null or source_rating_scale > 0),
  source_rating_votes integer check (source_rating_votes is null or source_rating_votes >= 0),
  provider text not null,
  attribution text,
  is_manual boolean not null default false,
  owner_user_id uuid references auth.users(id) on delete cascade,
  is_tombstoned boolean not null default false,
  tombstoned_at timestamptz,
  merged_into_media_id uuid references public.media(id) on delete set null,
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint media_manual_owner_check check (
    (is_manual = false and owner_user_id is null) or
    (is_manual = true and owner_user_id is not null)
  )
);

create index if not exists idx_media_kind_provider on public.media (kind, provider) where is_tombstoned = false;
create index if not exists idx_media_owner_manual on public.media (owner_user_id) where is_manual = true;
create index if not exists idx_media_expires_at on public.media (expires_at) where expires_at is not null;
create index if not exists idx_media_merged_into on public.media (merged_into_media_id) where merged_into_media_id is not null;

create trigger trg_media_updated_at
before update on public.media
for each row execute function public.set_updated_at();

create table if not exists public.media_aliases (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  alias text not null check (char_length(trim(alias)) > 0),
  normalized_alias text not null check (char_length(trim(normalized_alias)) > 0),
  locale text,
  is_primary boolean not null default false,
  source_provider text not null,
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (media_id, normalized_alias, source_provider)
);

create index if not exists idx_media_aliases_media_id on public.media_aliases (media_id);
create index if not exists idx_media_aliases_trgm on public.media_aliases using gin (normalized_alias gin_trgm_ops);

create table if not exists public.media_relations (
  id uuid primary key default gen_random_uuid(),
  source_media_id uuid not null references public.media(id) on delete cascade,
  target_media_id uuid not null references public.media(id) on delete cascade,
  relation_type text not null check (relation_type in ('adaptation', 'sequel', 'prequel', 'spinoff', 'side_story', 'remake', 'alternative', 'parent')),
  source_provider text not null,
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  check (source_media_id <> target_media_id),
  unique (source_media_id, target_media_id, relation_type)
);

create index if not exists idx_media_relations_source on public.media_relations (source_media_id);
create index if not exists idx_media_relations_target on public.media_relations (target_media_id);

create table if not exists public.provider_items (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  provider text not null,
  namespace text not null,
  external_id text not null check (char_length(trim(external_id)) > 0),
  fetched_at timestamptz not null default now(),
  last_checked_at timestamptz not null default now(),
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  content_hash text not null,
  match_confidence numeric(4,3) not null default 1.000 check (match_confidence >= 0 and match_confidence <= 1),
  is_tombstoned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, namespace, external_id)
);

create index if not exists idx_provider_items_media_id on public.provider_items (media_id);
create index if not exists idx_provider_items_expires on public.provider_items (provider, expires_at);

create trigger trg_provider_items_updated_at
before update on public.provider_items
for each row execute function public.set_updated_at();

create table if not exists public.media_sources (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  field_group text not null check (field_group in ('core', 'titles', 'overview', 'artwork', 'ratings', 'units', 'external_ids', 'relations')),
  provider text not null,
  namespace text not null,
  external_id text not null check (char_length(trim(external_id)) > 0),
  fetched_at timestamptz not null default now(),
  last_checked_at timestamptz not null default now(),
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  content_hash text not null,
  match_confidence numeric(4,3) not null default 1.000 check (match_confidence >= 0 and match_confidence <= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, namespace, external_id, field_group),
  unique (media_id, field_group, provider)
);

create index if not exists idx_media_sources_media_id on public.media_sources (media_id);
create index if not exists idx_media_sources_provider_policy on public.media_sources (provider, policy_version);

create trigger trg_media_sources_updated_at
before update on public.media_sources
for each row execute function public.set_updated_at();

create table if not exists public.media_seasons (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  season_number integer not null check (season_number >= 0),
  provider_season_id text,
  title text,
  is_special boolean not null default false,
  unit_count integer check (unit_count is null or unit_count >= 0),
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (media_id, season_number)
);

create index if not exists idx_media_seasons_media_id on public.media_seasons (media_id);

create trigger trg_media_seasons_updated_at
before update on public.media_seasons
for each row execute function public.set_updated_at();

create table if not exists public.media_units (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  season_id uuid references public.media_seasons(id) on delete cascade,
  unit_type text not null check (unit_type in ('episode', 'chapter', 'volume')),
  provider_unit_id text,
  number_label text not null check (char_length(trim(number_label)) > 0),
  sort_key numeric(14,4) not null,
  title text,
  overview text,
  runtime_minutes integer check (runtime_minutes is null or runtime_minutes >= 0),
  runtime_is_estimate boolean not null default false,
  is_special boolean not null default false,
  is_released boolean not null default true,
  release_date date,
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_media_units_provider_unit_unique
  on public.media_units (media_id, unit_type, provider_unit_id)
  where provider_unit_id is not null;

create index if not exists idx_media_units_media_sort
  on public.media_units (media_id, unit_type, is_special, is_released, sort_key);

create trigger trg_media_units_updated_at
before update on public.media_units
for each row execute function public.set_updated_at();

create table if not exists public.user_media (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  media_id uuid not null references public.media(id) on delete restrict,
  media_kind text not null check (media_kind in ('movie', 'series', 'anime', 'manga', 'manhwa', 'manhua')),
  tracking_format text not null check (tracking_format in ('movie', 'episode', 'chapter')),
  status text not null default 'planned' check (status in ('planned', 'inProgress', 'completed', 'paused', 'dropped')),
  score integer check (score is null or (score >= 0 and score <= 100)),
  is_favorite boolean not null default false,
  private_note text,
  show_in_showcase boolean not null default false,
  active_run_id uuid not null default gen_random_uuid(),
  run_count integer not null default 1 check (run_count >= 1),
  chapter_progress_mode text not null default 'units' check (chapter_progress_mode in ('units', 'counter', 'label')),
  chapter_counter numeric(14,4) not null default 0 check (chapter_counter >= 0),
  chapter_last_label text,
  volume_count integer not null default 0 check (volume_count >= 0),
  is_manual boolean not null default false,
  snapshot_title text not null,
  snapshot_poster_url text,
  revision integer not null default 1 check (revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, media_id)
);

create index if not exists idx_user_media_user_status on public.user_media (user_id, status, updated_at desc);

create trigger trg_user_media_updated_at
before update on public.user_media
for each row execute function public.set_updated_at();

create table if not exists public.user_unit_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  media_id uuid not null references public.media(id) on delete restrict,
  unit_id text not null check (char_length(trim(unit_id)) > 0),
  run_id uuid not null,
  unit_type text not null check (unit_type in ('movie', 'episode', 'chapter', 'volume')),
  runtime_minutes integer check (runtime_minutes is null or runtime_minutes >= 0),
  runtime_is_estimate boolean not null default false,
  completed_at timestamptz not null default now(),
  undone_at timestamptz,
  last_action_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, media_id, run_id, unit_id)
);

create index if not exists idx_user_unit_progress_user_media
  on public.user_unit_progress (user_id, media_id, run_id)
  where undone_at is null;

create trigger trg_user_unit_progress_updated_at
before update on public.user_unit_progress
for each row execute function public.set_updated_at();

create table if not exists public.tracking_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action_id uuid not null,
  media_id uuid not null references public.media(id) on delete restrict,
  run_id uuid not null,
  event_type text not null check (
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
      'delete_entry'
    )
  ),
  payload jsonb not null,
  payload_hash text not null check (char_length(trim(payload_hash)) > 0),
  expected_revision integer not null check (expected_revision >= 0),
  resulting_revision integer not null check (resulting_revision >= 0),
  result_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, action_id)
);

create index if not exists idx_tracking_events_user_media on public.tracking_events (user_id, media_id, created_at desc);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  handle text not null,
  normalized_handle text not null unique,
  display_name text not null check (char_length(trim(display_name)) between 1 and 64),
  bio text check (bio is null or char_length(bio) <= 280),
  avatar_path text,
  public_avatar_url text,
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  show_stats boolean not null default false,
  show_showcase boolean not null default false,
  is_deleted boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_handle_normalized_check check (normalized_handle = lower(handle)),
  constraint profiles_handle_format_check check (normalized_handle ~ '^[a-z0-9][a-z0-9_-]{1,30}[a-z0-9]$')
);

create trigger trg_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create table if not exists public.reserved_handles (
  normalized_handle text primary key check (normalized_handle = lower(normalized_handle)),
  reason text not null default 'system_reserved',
  created_at timestamptz not null default now()
);

create table if not exists public.retired_handles (
  normalized_handle text primary key check (normalized_handle = lower(normalized_handle)),
  previous_user_id uuid not null references auth.users(id) on delete cascade,
  retired_at timestamptz not null default now()
);

create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  ui_language text not null default 'tr' check (ui_language in ('tr', 'en')),
  content_language text not null default 'tr',
  discover_region text not null default 'TR',
  theme_mode text not null default 'dark' check (theme_mode in ('dark', 'light', 'system')),
  dark_surface text not null default 'black' check (dark_surface in ('black', 'graphite')),
  light_surface text not null default 'light' check (light_surface in ('cloud', 'light')),
  accent_color text not null default 'red' check (accent_color in ('red', 'blue', 'cyan', 'orange')),
  safe_mode boolean not null default true,
  updated_at timestamptz not null default now()
);

create trigger trg_user_preferences_updated_at
before update on public.user_preferences
for each row execute function public.set_updated_at();

create table if not exists public.profile_highlights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  media_id uuid not null references public.media(id) on delete cascade,
  position integer not null check (position >= 0 and position <= 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, position),
  unique (user_id, media_id)
);

create or replace function public.validate_profile_highlight_media()
returns trigger
language plpgsql
as $$
declare
  v_is_manual boolean;
  v_is_tombstoned boolean;
begin
  select m.is_manual, m.is_tombstoned
  into v_is_manual, v_is_tombstoned
  from public.media m
  where m.id = new.media_id;

  if not found then
    raise exception 'HIGHLIGHT_MEDIA_NOT_FOUND';
  end if;

  if v_is_manual or v_is_tombstoned then
    raise exception 'HIGHLIGHT_MEDIA_NOT_PUBLIC_ELIGIBLE';
  end if;

  return new;
end;
$$;

create trigger trg_profile_highlights_validate_media
before insert or update on public.profile_highlights
for each row execute function public.validate_profile_highlight_media();

create trigger trg_profile_highlights_updated_at
before update on public.profile_highlights
for each row execute function public.set_updated_at();

create table if not exists public.user_stats (
  user_id uuid primary key references auth.users(id) on delete cascade,
  total_watch_minutes integer not null default 0 check (total_watch_minutes >= 0),
  estimated_watch_minutes integer not null default 0 check (estimated_watch_minutes >= 0),
  watch_runtime_coverage_ratio numeric(5,4) not null default 0 check (watch_runtime_coverage_ratio >= 0 and watch_runtime_coverage_ratio <= 1),
  completed_movies integer not null default 0 check (completed_movies >= 0),
  completed_episodes integer not null default 0 check (completed_episodes >= 0),
  chapters_read numeric(14,4) not null default 0 check (chapters_read >= 0),
  volumes_read integer not null default 0 check (volumes_read >= 0),
  counts_by_kind jsonb not null default '{"movie":0,"series":0,"anime":0,"manga":0,"manhwa":0,"manhua":0}'::jsonb,
  average_score_out_of_ten numeric(4,2) check (average_score_out_of_ten is null or (average_score_out_of_ten >= 0 and average_score_out_of_ten <= 10)),
  computed_revision integer not null default 0 check (computed_revision >= 0),
  updated_at timestamptz not null default now()
);

create trigger trg_user_stats_updated_at
before update on public.user_stats
for each row execute function public.set_updated_at();

create table if not exists public.catalog_search (
  media_id uuid primary key references public.media(id) on delete cascade,
  kind text not null check (kind in ('movie', 'series', 'anime', 'manga', 'manhwa', 'manhua')),
  provider text not null,
  normalized_title text not null,
  normalized_aliases text not null default '',
  external_id_tokens text[] not null default '{}'::text[],
  search_vector tsvector not null,
  release_year integer,
  genres text[] not null default '{}'::text[],
  popularity_score numeric(12,4) not null default 0,
  source_rating_score numeric(6,2),
  is_adult boolean not null default false,
  is_tombstoned boolean not null default false,
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_catalog_search_fts on public.catalog_search using gin (search_vector);
create index if not exists idx_catalog_search_title_trgm on public.catalog_search using gin (normalized_title gin_trgm_ops);
create index if not exists idx_catalog_search_aliases_trgm on public.catalog_search using gin (normalized_aliases gin_trgm_ops);
create index if not exists idx_catalog_search_external_ids on public.catalog_search using gin (external_id_tokens);
create index if not exists idx_catalog_search_genres on public.catalog_search using gin (genres);
create index if not exists idx_catalog_search_kind_pop on public.catalog_search (kind, popularity_score desc, media_id asc) where is_tombstoned = false;

create trigger trg_catalog_search_updated_at
before update on public.catalog_search
for each row execute function public.set_updated_at();

create table if not exists public.discovery_shelves (
  id uuid primary key default gen_random_uuid(),
  shelf_key text not null,
  kind text check (kind is null or kind in ('movie', 'series', 'anime', 'manga', 'manhwa', 'manhua')),
  locale text not null,
  region text not null,
  sort_mode text not null check (sort_mode in ('popular', 'trending', 'releaseDate', 'topRated')),
  time_window text,
  provider text not null,
  media_id uuid not null references public.media(id) on delete cascade,
  rank_position integer not null check (rank_position >= 0),
  snapshot_version text not null,
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (shelf_key, locale, region, media_id)
);

create index if not exists idx_discovery_shelves_lookup
  on public.discovery_shelves (shelf_key, locale, region, rank_position asc, media_id asc);

create trigger trg_discovery_shelves_updated_at
before update on public.discovery_shelves
for each row execute function public.set_updated_at();

create table if not exists public.provider_policy (
  provider text primary key,
  policy_version integer not null default 1 check (policy_version >= 1),
  kill_switch boolean not null default true,
  default_mode text not null default 'disabled' check (default_mode in ('disabled', 'live', 'cache', 'index')),
  field_capabilities jsonb not null default '{}'::jsonb,
  allowed_kinds text[] not null default '{}'::text[],
  allow_public_profile boolean not null default false,
  allow_client_storage boolean not null default false,
  allow_image_cache boolean not null default false,
  no_store boolean not null default true,
  max_ttl_seconds integer not null default 0 check (max_ttl_seconds >= 0),
  attribution_text text,
  terms_url text,
  verified_at timestamptz,
  recheck_due_at timestamptz,
  updated_at timestamptz not null default now()
);

create trigger trg_provider_policy_updated_at
before update on public.provider_policy
for each row execute function public.set_updated_at();

create table if not exists public.provider_checkpoints (
  id uuid primary key default gen_random_uuid(),
  provider text not null references public.provider_policy(provider) on delete cascade,
  operation text not null,
  locale text not null default 'en',
  region text not null default 'US',
  cursor_value text,
  window_start timestamptz,
  window_end timestamptz,
  last_content_hash text,
  policy_version integer not null default 1 check (policy_version >= 1),
  status text not null default 'idle' check (status in ('idle', 'running', 'succeeded', 'failed')),
  retry_count integer not null default 0 check (retry_count >= 0),
  next_retry_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (provider, operation, locale, region)
);

create trigger trg_provider_checkpoints_updated_at
before update on public.provider_checkpoints
for each row execute function public.set_updated_at();

create table if not exists public.catalog_dead_letter_jobs (
  id uuid primary key default gen_random_uuid(),
  job_key text not null,
  provider text not null,
  operation text not null,
  job_payload jsonb not null,
  error_code text not null,
  error_message text not null,
  attempt_count integer not null default 1 check (attempt_count >= 1),
  failed_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists idx_catalog_dlq_unresolved on public.catalog_dead_letter_jobs (provider, failed_at desc) where resolved_at is null;

create table if not exists public.merge_candidates (
  id uuid primary key default gen_random_uuid(),
  left_media_id uuid not null references public.media(id) on delete cascade,
  right_media_id uuid not null references public.media(id) on delete cascade,
  confidence numeric(4,3) not null check (confidence >= 0 and confidence <= 1),
  match_reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'reverted')),
  reviewed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (left_media_id <> right_media_id),
  unique (left_media_id, right_media_id)
);

create trigger trg_merge_candidates_updated_at
before update on public.merge_candidates
for each row execute function public.set_updated_at();

create table if not exists public.guest_merge_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  batch_id uuid not null,
  payload_hash text not null,
  merged_count integer not null default 0 check (merged_count >= 0),
  conflict_count integer not null default 0 check (conflict_count >= 0),
  result_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, batch_id)
);

create table if not exists public.account_export_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'processing', 'ready', 'failed', 'expired')),
  storage_object_path text,
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz
);

create index if not exists idx_account_export_requests_user on public.account_export_requests (user_id, requested_at desc);

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed')),
  confirmation_token_hash text not null,
  requested_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_account_deletion_requests_user on public.account_deletion_requests (user_id, requested_at desc);

insert into public.reserved_handles (normalized_handle, reason) values
  ('admin', 'system_reserved'),
  ('support', 'system_reserved'),
  ('mangux', 'brand_reserved'),
  ('settings', 'route_reserved'),
  ('profile', 'route_reserved'),
  ('auth', 'route_reserved'),
  ('media', 'route_reserved'),
  ('search', 'route_reserved'),
  ('discover', 'route_reserved'),
  ('library', 'route_reserved'),
  ('api', 'route_reserved'),
  ('u', 'route_reserved'),
  ('well-known', 'protocol_reserved')
on conflict (normalized_handle) do nothing;

insert into public.provider_policy (
  provider,
  policy_version,
  kill_switch,
  default_mode,
  field_capabilities,
  allowed_kinds,
  allow_public_profile,
  allow_client_storage,
  allow_image_cache,
  no_store,
  max_ttl_seconds,
  attribution_text,
  terms_url
) values
  (
    'tmdb',
    1,
    true,
    'disabled',
    '{"core":"disabled","titles":"disabled","overview":"disabled","artwork":"disabled","ratings":"disabled","units":"disabled","external_ids":"disabled"}'::jsonb,
    array['movie', 'series'],
    false,
    false,
    false,
    true,
    0,
    'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    'https://developer.themoviedb.org/docs/faq'
  ),
  (
    'anilist',
    1,
    true,
    'disabled',
    '{"core":"disabled","titles":"disabled","overview":"disabled","artwork":"disabled","ratings":"disabled","units":"disabled","external_ids":"disabled"}'::jsonb,
    array['anime', 'manga'],
    false,
    false,
    false,
    true,
    0,
    null,
    'https://anilist.gitbook.io/anilist-apiv2-docs/docs/guide/terms-of-use'
  ),
  (
    'kitsu',
    1,
    true,
    'disabled',
    '{"core":"disabled","titles":"disabled","overview":"disabled","artwork":"disabled","ratings":"disabled","units":"disabled","external_ids":"disabled"}'::jsonb,
    array['anime', 'manga', 'manhwa'],
    false,
    false,
    false,
    true,
    0,
    null,
    'https://hummingbird-me.github.io/api-docs/'
  ),
  (
    'mal',
    1,
    true,
    'disabled',
    '{"core":"disabled","titles":"disabled","overview":"disabled","artwork":"disabled","ratings":"disabled","units":"disabled","external_ids":"disabled"}'::jsonb,
    array['anime', 'manga', 'manhwa'],
    false,
    false,
    false,
    true,
    0,
    null,
    'https://myanimelist.net/static/apiagreement.html'
  ),
  (
    'mangaupdates',
    1,
    true,
    'disabled',
    '{"core":"disabled","titles":"disabled","overview":"disabled","artwork":"disabled","ratings":"disabled","units":"disabled","external_ids":"disabled"}'::jsonb,
    array['manga', 'manhwa'],
    false,
    false,
    false,
    true,
    0,
    null,
    'https://mangaupdates.apidocumentation.com/'
  )
on conflict (provider) do nothing;
