import fs from 'node:fs';
import path from 'node:path';

const schemaSql = fs.readFileSync(
  path.join(process.cwd(), 'supabase', 'migrations', '20261126000001_initial_schema.sql'),
  'utf8',
);

const rlsSql = fs.readFileSync(
  path.join(process.cwd(), 'supabase', 'migrations', '20261126000002_rls_and_rpcs.sql'),
  'utf8',
);

const hardeningSql = fs.readFileSync(
  path.join(process.cwd(), 'supabase', 'migrations', '20261126000003_p0_production_hardening.sql'),
  'utf8',
);

const tierListsSql = fs.readFileSync(
  path.join(process.cwd(), 'supabase', 'migrations', '20261126000004_tier_lists.sql'),
  'utf8',
);

const episodeProgressSql = fs.readFileSync(
  path.join(
    process.cwd(),
    'supabase',
    'migrations',
    '20261127000008_episode_and_range_progress.sql',
  ),
  'utf8',
);

const multicategorySql = fs
  .readFileSync(
    path.join(
      process.cwd(),
      'supabase',
      'migrations',
      '20261127000009_multicategory_tracking_and_policies.sql',
    ),
    'utf8',
  )
  .replace(/\r\n/g, '\n');

const detailEnrichmentSql = fs
  .readFileSync(
    path.join(
      process.cwd(),
      'supabase',
      'migrations',
      '20261128000010_media_detail_enrichment.sql',
    ),
    'utf8',
  )
  .replace(/\r\n/g, '\n');

const REQUIRED_TABLES = [
  'media',
  'media_aliases',
  'media_relations',
  'provider_items',
  'media_sources',
  'media_seasons',
  'media_units',
  'user_media',
  'user_unit_progress',
  'tracking_events',
  'profiles',
  'reserved_handles',
  'retired_handles',
  'user_preferences',
  'profile_highlights',
  'user_stats',
  'catalog_search',
  'discovery_shelves',
  'provider_policy',
  'provider_checkpoints',
  'catalog_dead_letter_jobs',
  'merge_candidates',
  'guest_merge_batches',
  'account_export_requests',
  'account_deletion_requests',
];

const PERSONAL_TABLES = [
  'user_media',
  'user_unit_progress',
  'tracking_events',
  'user_preferences',
  'profile_highlights',
  'user_stats',
  'guest_merge_batches',
  'account_export_requests',
  'account_deletion_requests',
];

const SERVICE_ONLY_TABLES = [
  'provider_items',
  'media_sources',
  'provider_policy',
  'provider_checkpoints',
  'catalog_dead_letter_jobs',
  'merge_candidates',
];

describe('Postgres initial schema migration invariants', () => {
  it('enables pgcrypto, pg_trgm, and unaccent extensions', () => {
    expect(schemaSql).toContain('create extension if not exists pgcrypto;');
    expect(schemaSql).toContain('create extension if not exists pg_trgm;');
    expect(schemaSql).toContain('create extension if not exists unaccent;');
  });

  it('creates all required catalog, tracking, profile, and governance tables', () => {
    for (const table of REQUIRED_TABLES) {
      expect(schemaSql).toContain(`create table if not exists public.${table}`);
    }
  });

  it('enforces no raw payload storage and provider identity constraints', () => {
    expect(schemaSql).not.toMatch(/raw_payload/i);
    expect(schemaSql).toContain('unique (provider, namespace, external_id)');
    expect(schemaSql).toContain('unique (user_id, media_id)');
    expect(schemaSql).toContain('unique (user_id, action_id)');
    expect(schemaSql).toContain('score >= 0 and score <= 100');
    expect(schemaSql).toContain('position >= 0 and position <= 5');
    expect(schemaSql).toContain('using gin (search_vector)');
    expect(schemaSql).toContain('using gin (normalized_title gin_trgm_ops)');
  });

  it('seeds reserved handles and gates all external providers as disabled by default', () => {
    const reserved = [
      'admin',
      'support',
      'mangux',
      'settings',
      'profile',
      'auth',
      'media',
      'search',
      'discover',
      'library',
      'api',
      'u',
      'well-known',
    ];
    for (const handle of reserved) {
      expect(schemaSql).toContain(`('${handle}'`);
    }

    for (const provider of ['tmdb', 'anilist', 'kitsu', 'mal', 'mangaupdates']) {
      expect(schemaSql).toContain(`'${provider}'`);
    }
    expect(schemaSql).toContain("default_mode text not null default 'disabled'");
    expect(schemaSql).toContain('kill_switch boolean not null default true');
  });
});

describe('RLS policies and atomic RPC migration invariants', () => {
  it('enables Row Level Security on every single table', () => {
    for (const table of REQUIRED_TABLES) {
      expect(rlsSql).toContain(`alter table public.${table} enable row level security;`);
    }
  });

  it('isolates all personal tables with auth.uid() and revokes anon access', () => {
    for (const table of PERSONAL_TABLES) {
      expect(rlsSql).toContain(`revoke all on public.${table} from anon;`);
      expect(rlsSql).toContain(`create policy ${table}_owner_select on public.${table}`);
      expect(rlsSql).toContain('using (auth.uid() = user_id)');
    }
  });

  it('denies direct anon profile table access and enforces filtered public profile RPC', () => {
    expect(rlsSql).toContain('revoke all on public.profiles from anon;');
    expect(rlsSql).not.toMatch(/create policy [^;]* on public\.profiles[^;]*to anon/);
    expect(rlsSql).toContain('create or replace function public.get_public_profile_by_handle');
    expect(rlsSql).toContain("p.visibility = 'public'");
    expect(rlsSql).toContain('p.is_deleted = false');
    expect(rlsSql).toContain('m.is_manual = false');
    expect(rlsSql).toContain('m.is_tombstoned = false');
    expect(rlsSql).toContain('v_profile.public_avatar_url');
  });

  it('restricts internal provider and governance tables strictly to service_role', () => {
    for (const table of SERVICE_ONLY_TABLES) {
      expect(rlsSql).toContain(`revoke all on public.${table} from anon, authenticated;`);
      expect(rlsSql).toContain(`create policy ${table}_service_role_all on public.${table}`);
      expect(rlsSql).toContain('for all to service_role using (true) with check (true);');
    }
  });

  it('defines atomic idempotent RPCs and preserves user progress during provider purge', () => {
    expect(rlsSql).toContain('create or replace function public.apply_tracking_action');
    expect(rlsSql).toContain('ACTION_ID_PAYLOAD_MISMATCH');
    expect(rlsSql).toContain('create or replace function public.merge_guest_batch');
    expect(rlsSql).toContain('BATCH_ID_PAYLOAD_MISMATCH');
    expect(rlsSql).toContain('create or replace function public.update_public_profile');
    expect(rlsSql).toContain('insert into public.retired_handles');
    expect(rlsSql).toContain('HANDLE_RETIRED');
    expect(rlsSql).toContain('HANDLE_RESERVED');
    expect(rlsSql).toContain('create or replace function public.request_account_export');
    expect(rlsSql).toContain('create or replace function public.request_account_deletion');
    expect(rlsSql).toContain('is_deleted = true');
    expect(rlsSql).toContain('create or replace function public.purge_provider_content');

    const purgeStart = rlsSql.indexOf('create or replace function public.purge_provider_content');
    const purgeBody = rlsSql.slice(purgeStart);
    expect(purgeBody).toContain('delete from public.discovery_shelves');
    expect(purgeBody).toContain('delete from public.catalog_search');
    expect(purgeBody).toContain('delete from public.profile_highlights');
    expect(purgeBody).not.toContain('delete from public.user_media');
    expect(purgeBody).not.toContain('delete from public.user_unit_progress');
  });
});

describe('Supabase local config, seed, and pgTAP RLS/RPC test suite', () => {
  const configPath = path.join(process.cwd(), 'supabase', 'config.toml');
  const seedPath = path.join(process.cwd(), 'supabase', 'seed.sql');
  const pgTapPath = path.join(process.cwd(), 'supabase', 'tests', 'database', 'rls_and_rpcs.test.sql');

  it('provides supabase/config.toml with mangux project, Postgres 15, auth redirects, and seed enabled', () => {
    expect(fs.existsSync(configPath)).toBe(true);
    const configToml = fs.readFileSync(configPath, 'utf8');

    expect(configToml).toContain('project_id = "mangux"');
    expect(configToml).toContain('major_version = 15');
    expect(configToml).toContain('site_url = "https://mangux.app"');
    expect(configToml).toContain('"mangux://auth/callback"');
    expect(configToml).toContain('"https://mangux.app/auth/callback"');
    expect(configToml).toContain('[db.migrations]');
    expect(configToml).toContain('[db.seed]');
    expect(configToml).toContain('enabled = true');
    expect(configToml).toContain('sql_paths = ["./seed.sql"]');
  });

  it('provides idempotent supabase/seed.sql with baseline provider_policy and reserved_handles', () => {
    expect(fs.existsSync(seedPath)).toBe(true);
    const seedSql = fs.readFileSync(seedPath, 'utf8');

    expect(seedSql).toContain('insert into public.provider_policy');
    expect(seedSql).toContain('on conflict (provider) do');
    for (const provider of ['tmdb', 'anilist', 'kitsu', 'mal', 'mangaupdates']) {
      expect(seedSql).toContain(`'${provider}'`);
    }
    expect(seedSql).toContain("'manual'");
    expect(seedSql).toContain("'index'");

    expect(seedSql).toContain('insert into public.reserved_handles');
    expect(seedSql).toContain('on conflict (normalized_handle) do');
    for (const handle of [
      'admin',
      'support',
      'mangux',
      'api',
      'auth',
      'u',
      'media',
      'settings',
      'profile',
      'null',
      'undefined',
      'system',
    ]) {
      expect(seedSql).toContain(`('${handle}'`);
    }
  });

  it('provides pgTAP rls_and_rpcs.test.sql with exact plan count and full RLS/RPC coverage', () => {
    expect(fs.existsSync(pgTapPath)).toBe(true);
    const pgTapSql = fs.readFileSync(pgTapPath, 'utf8');

    expect(pgTapSql).toMatch(/^\s*begin;/m);
    expect(pgTapSql).toContain('select * from finish();');
    expect(pgTapSql).toMatch(/^\s*rollback;\s*$/m);

    const planMatch = /select\s+plan\((\d+)\);/.exec(pgTapSql);
    expect(planMatch).not.toBeNull();
    const plannedCount = Number(planMatch?.[1] ?? '0');
    const assertionMatches = pgTapSql.match(/^\s*select\s+(?:is|isnt|ok|throws_ok|lives_ok)\(/gm) ?? [];
    expect(plannedCount).toBeGreaterThan(0);
    expect(assertionMatches.length).toBe(plannedCount);

    for (const token of [
      'auth.users',
      'set local role anon',
      'set local role authenticated',
      'set local role service_role',
      'request.jwt.claims',
      'public.user_media',
      'public.user_unit_progress',
      'public.tracking_events',
      'public.profiles',
      'public.profile_highlights',
      'public.user_preferences',
      'public.account_export_requests',
      'public.account_deletion_requests',
      'apply_tracking_action',
      'ACTION_ID_PAYLOAD_MISMATCH',
      'authoritativeState',
      'complete_unit',
      'merge_guest_batch',
      'BATCH_ID_PAYLOAD_MISMATCH',
      'update_public_profile',
      'get_public_profile_by_handle',
      'retired_handles',
      'HANDLE_RESERVED',
      'HANDLE_RETIRED',
      'HIGHLIGHT_MEDIA_NOT_PUBLIC_ELIGIBLE',
      'request_account_export',
      'request_account_deletion',
      'INVALID_DELETION_CONFIRMATION',
      'purge_provider_content',
      'ACCOUNT_DELETED',
      'resolve_conflict',
      'recompute_user_stats',
      'get_account_deletion_status',
      'get_account_sync_snapshot_meta',
      'get_user_export_snapshot',
      'claim_next_account_export_job',
      'claim_next_account_deletion_job',
      'reapply_post_backup_deletions',
      'search_catalog_index',
      'get_discovery_shelf_page',
      'get_catalog_media_detail',
      'claim_catalog_worker_job',
      'commit_catalog_discover_batch',
      'commit_catalog_detail_batch',
    ]) {
      expect(pgTapSql).toContain(token);
    }
  });
});

describe('P0 production hardening migration and config invariants', () => {
  it('defines active account guard and hardens RLS write policies', () => {
    expect(hardeningSql).toContain('create or replace function public.is_active_account(p_user_id uuid)');
    expect(hardeningSql).toContain("adr.status in ('pending', 'processing', 'completed')");

    for (const table of [
      'user_media',
      'user_unit_progress',
      'tracking_events',
      'user_preferences',
      'profile_highlights',
      'profiles',
      'guest_merge_batches',
    ]) {
      expect(hardeningSql).toContain(`create policy ${table}_owner_insert on public.${table}`);
      expect(hardeningSql).toContain(`create policy ${table}_owner_update on public.${table}`);
      expect(hardeningSql).toContain(`create policy ${table}_owner_delete on public.${table}`);
    }

    expect(hardeningSql).toContain('create policy media_owner_manual_insert on public.media');
    expect(hardeningSql).toContain('public.is_active_account(auth.uid())');

    for (const restricted of [
      'user_stats',
      'account_export_requests',
      'account_deletion_requests',
    ]) {
      expect(hardeningSql).toContain(`drop policy if exists ${restricted}_owner_insert on public.${restricted};`);
      expect(hardeningSql).toContain(`drop policy if exists ${restricted}_owner_update on public.${restricted};`);
      expect(hardeningSql).toContain(`drop policy if exists ${restricted}_owner_delete on public.${restricted};`);
      expect(hardeningSql).toContain(`revoke insert, update, delete on public.${restricted} from authenticated;`);
    }
  });

  it('creates cascade-safe retired handles, deletion status/restore ledger, and partial unique indexes', () => {
    expect(hardeningSql).toContain('alter column previous_user_id drop not null');
    expect(hardeningSql).toContain('foreign key (previous_user_id) references auth.users(id) on delete set null');
    expect(hardeningSql).toContain('create table if not exists public.deletion_status_records');
    expect(hardeningSql).toContain('revoke all on public.deletion_status_records from anon, authenticated;');
    expect(hardeningSql).toContain('create table if not exists public.account_deletion_ledger');
    expect(hardeningSql).toContain('revoke all on public.account_deletion_ledger from anon, authenticated;');
    expect(hardeningSql).toContain('create unique index if not exists idx_account_deletion_active_user');
    expect(hardeningSql).toContain('create unique index if not exists idx_account_export_active_user');
    expect(hardeningSql).toContain('create unique index if not exists idx_catalog_dlq_unresolved_job_key');
    expect(hardeningSql).toContain("'account-exports'");
    expect(hardeningSql).toContain("'avatars'");
  });

  it('defines authoritative stats projection, lifecycle RPCs, and catalog index/worker RPCs', () => {
    for (const fn of [
      'recompute_user_stats',
      'apply_tracking_action',
      'merge_guest_batch',
      'update_public_profile',
      'get_public_profile_by_handle',
      'request_account_export',
      'request_account_deletion',
      'get_account_deletion_status',
      'get_account_sync_snapshot_meta',
      'get_user_export_snapshot',
      'claim_next_account_export_job',
      'claim_next_account_deletion_job',
      'reapply_post_backup_deletions',
      'search_catalog_index',
      'get_discovery_shelf_page',
      'get_catalog_media_detail',
      'claim_catalog_worker_job',
      'commit_catalog_discover_batch',
      'commit_catalog_detail_batch',
    ]) {
      expect(hardeningSql).toContain(`create or replace function public.${fn}`);
    }

    expect(hardeningSql).toContain('drop function if exists public.get_public_profile_by_handle(text);');
    expect(hardeningSql).toContain("'resolve_conflict'");
    expect(hardeningSql).toContain('for update skip locked');
    expect(hardeningSql).toContain('reapplied_after_restore_at = now()');
  });

  it('configures staging redirect URLs and edge function JWT verification flags in supabase/config.toml', () => {
    const configToml = fs.readFileSync(path.join(process.cwd(), 'supabase', 'config.toml'), 'utf8');
    expect(configToml).toContain('"mangux-staging://auth/callback"');
    expect(configToml).toContain('"https://staging.mangux.app/auth/callback"');
    expect(configToml).toContain('[functions.catalog-api]');
    expect(configToml).toContain('[functions.catalog-worker]');
    expect(configToml).toContain('[functions.public-profile]');
    expect(configToml).toContain('[functions.account-lifecycle]');
    expect(configToml).toContain('[functions.public-tiers]');
    expect(configToml).toContain('verify_jwt = false');
  });
});

describe('Tier lists schema, RLS, RPCs, and pgTAP suite', () => {
  const TIER_TABLES = [
    'tier_boards',
    'tier_rows',
    'tier_items',
    'tier_publications',
    'tier_mutation_receipts',
    'tier_profile_pins',
    'tier_reports',
    'tier_author_blocks',
    'tier_moderation',
    'tier_moderation_audit',
  ];

  it('creates mangux_internal schema, 5 provider_policy tier flags, and all 10 tier tables with RLS', () => {
    expect(tierListsSql).toContain('create schema if not exists mangux_internal;');
    expect(tierListsSql).toContain('revoke all on schema mangux_internal from public, anon, authenticated;');

    for (const col of [
      'allow_tier_local_ref',
      'allow_tier_remote_ref',
      'allow_tier_public_text',
      'allow_tier_public_poster',
      'allow_tier_template_clone',
    ]) {
      expect(tierListsSql).toContain(col);
    }

    for (const table of TIER_TABLES) {
      expect(tierListsSql).toContain(`create table if not exists public.${table}`);
      expect(tierListsSql).toContain(`alter table public.${table} enable row level security;`);
      expect(tierListsSql).toContain(`create policy ${table}_service_role_all on public.${table}`);
    }

    for (const restricted of [
      'tier_publications',
      'tier_mutation_receipts',
      'tier_reports',
      'tier_moderation',
      'tier_moderation_audit',
    ]) {
      expect(tierListsSql).toContain(`revoke all on public.${restricted} from anon, authenticated;`);
    }
  });

  it('defines all tier list RPCs and lifecycle/purge/profile updates', () => {
    for (const fn of [
      'get_tier_board_manifest',
      'get_tier_board',
      'save_tier_board',
      'preview_tier_publication',
      'publish_tier_board',
      'unpublish_tier_board',
      'delete_tier_board',
      'clone_public_tier_template',
      'import_guest_tier_boards',
      'set_profile_tier_pins',
      'get_public_tier_board',
      'report_public_tier_board',
      'block_tier_author_by_share',
      'unblock_tier_author',
      'moderate_tier_board',
      'purge_provider_content',
      'get_public_profile_by_handle',
      'get_user_export_snapshot',
      'request_account_deletion',
      'reapply_post_backup_deletions',
    ]) {
      expect(tierListsSql).toContain(`create or replace function public.${fn}`);
    }
  });

  it('provides pgTAP tier_lists_rls_and_rpcs.test.sql with exact plan count', () => {
    const pgTapPath = path.join(
      process.cwd(),
      'supabase',
      'tests',
      'database',
      'tier_lists_rls_and_rpcs.test.sql',
    );
    expect(fs.existsSync(pgTapPath)).toBe(true);
    const pgTapSql = fs.readFileSync(pgTapPath, 'utf8');

    expect(pgTapSql).toMatch(/^\s*begin;/m);
    expect(pgTapSql).toContain('select * from finish();');
    expect(pgTapSql).toMatch(/^\s*rollback;\s*$/m);

    const planMatch = /select\s+plan\((\d+)\);/.exec(pgTapSql);
    expect(planMatch).not.toBeNull();
    const plannedCount = Number(planMatch?.[1] ?? '0');
    const assertionMatches =
      pgTapSql.match(/^\s*select\s+(?:is|isnt|ok|throws_ok|lives_ok)\(/gm) ?? [];
    expect(plannedCount).toBeGreaterThan(0);
    expect(assertionMatches.length).toBe(plannedCount);
  });
});

describe('Episode and range progress migration invariants', () => {
  it('adds episode columns, expands tracking_events check constraint, and updates tracking and merge RPCs', () => {
    expect(episodeProgressSql).toContain('alter table public.user_media');
    expect(episodeProgressSql).toContain('episode_season_number integer');
    expect(episodeProgressSql).toContain('episode_number numeric(14,4)');
    expect(episodeProgressSql).toContain('add constraint tracking_events_event_type_check');
    expect(episodeProgressSql).toContain("'set_episode_progress'");
    expect(episodeProgressSql).toContain("'set_chapter_units'");

    expect(episodeProgressSql).toContain('create or replace function public.apply_tracking_action');
    expect(episodeProgressSql).toContain('set search_path = public, pg_temp');
    expect(episodeProgressSql).toContain('public.is_active_account(v_user_id)');
    expect(episodeProgressSql).toContain("'episodeSeasonNumber', v_existing.episode_season_number");
    expect(episodeProgressSql).toContain("'episodeNumber', v_existing.episode_number");
    expect(episodeProgressSql).toContain("elsif v_event_type = 'set_episode_progress' then");
    expect(episodeProgressSql).toContain("elsif v_event_type = 'set_chapter_units' then");
    expect(episodeProgressSql).toContain('completedUnitPayloads');
    expect(episodeProgressSql).toContain('undoneUnitIds');
    expect(episodeProgressSql).toContain('perform public.recompute_user_stats(v_user_id);');

    expect(episodeProgressSql).toContain('create or replace function public.merge_guest_batch');
    expect(episodeProgressSql).toContain('set search_path = public, extensions, pg_temp');
    expect(episodeProgressSql).toContain('episode_season_number');
    expect(episodeProgressSql).toContain('episode_number');
    expect(episodeProgressSql).toContain("'accountEpisodeNumber'");
    expect(episodeProgressSql).toContain("'guestEpisodeNumber'");

    const pgTapSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'tests', 'database', 'rls_and_rpcs.test.sql'),
      'utf8',
    );
    expect(pgTapSql).toContain('set_episode_progress');
    expect(pgTapSql).toContain('set_chapter_units');
  });
});

describe('Multicategory tracking and policies migration invariants', () => {
  it('updates provider_policy for kitsu, mangaupdates, and anilist across all 6 kinds with strict no_store', () => {
    expect(multicategorySql).toContain('insert into public.provider_policy');
    expect(multicategorySql).toContain("'mangaupdates'");
    expect(multicategorySql).toContain("array['manga', 'manhwa', 'manhua']");
    expect(multicategorySql).toContain("'kitsu'");
    expect(multicategorySql).toContain("array['anime', 'manga', 'manhwa', 'manhua']");
    expect(multicategorySql).toContain("'anilist'");

    const policySectionEnd = multicategorySql.indexOf('create or replace function public.apply_tracking_action');
    expect(policySectionEnd).toBeGreaterThan(0);
    const policySql = multicategorySql.slice(0, policySectionEnd);

    expect(policySql).toContain('allow_public_profile');
    expect(policySql).toContain('allow_client_storage');
    expect(policySql).toContain('allow_image_cache');
    expect(policySql).toContain('no_store');
    expect(policySql).not.toMatch(/no_store\s*=\s*false/i);
    expect(policySql).not.toMatch(/allow_client_storage\s*=\s*true/i);
    expect(policySql).not.toMatch(/allow_public_profile\s*=\s*true/i);

    const kitsuSectionStart = policySql.indexOf("'kitsu'");
    const anilistSectionStart = policySql.indexOf("'anilist'");
    expect(kitsuSectionStart).toBeGreaterThan(0);
    expect(anilistSectionStart).toBeGreaterThan(kitsuSectionStart);

    const muBlock = policySql.slice(0, kitsuSectionStart);
    expect(muBlock).toContain("'live'");
    expect(muBlock).toContain('false,\n    false,\n    false,\n    true,\n    0,');

    const kitsuBlock = policySql.slice(kitsuSectionStart, anilistSectionStart);
    expect(kitsuBlock).toContain("'live'");
    expect(kitsuBlock).toContain('false,\n    false,\n    false,\n    true,\n    0,');

    const anilistBlock = policySql.slice(anilistSectionStart);
    expect(anilistBlock).toContain('true,\n  \'disabled\'');
    expect(anilistBlock).toContain('false,\n  false,\n  false,\n  true,\n  0,');
  });

  it('creates live-ref tracking anchors in apply_tracking_action and merge_guest_batch without touching search or shelf indexes', () => {
    const applyStart = multicategorySql.indexOf('create or replace function public.apply_tracking_action');
    const mergeStart = multicategorySql.indexOf('create or replace function public.merge_guest_batch');
    expect(applyStart).toBeGreaterThan(0);
    expect(mergeStart).toBeGreaterThan(applyStart);

    const applySql = multicategorySql.slice(applyStart, mergeStart);
    const mergeSql = multicategorySql.slice(mergeStart);

    expect(multicategorySql).not.toContain('catalog_search');
    expect(multicategorySql).not.toContain('discovery_shelves');

    for (const fnSql of [applySql, mergeSql]) {
      expect(fnSql).toContain('public.is_active_account(v_user_id)');
      expect(fnSql).toContain('ACCOUNT_DELETED');
      expect(fnSql).toContain('perform public.recompute_user_stats(v_user_id);');
      expect(fnSql).toContain("('movie', 'series', 'anime', 'manga', 'manhwa', 'manhua')");
      expect(fnSql).toContain("('tmdb', 'anilist', 'kitsu', 'mal', 'mangaupdates', 'prototype')");
      expect(fnSql).toContain("else 'live_ref'");
      expect(fnSql).toContain('elsif not exists (select 1 from public.media m where m.id = v_media_id) then');
      expect(fnSql).toContain("'idempotentReplay', true");
      expect(fnSql).toContain('poster_url');
      expect(fnSql).toContain('is_manual');
      expect(fnSql).toContain('owner_user_id');
      expect(fnSql).toMatch(/false,\s+null,\s+false,\s+1/);
    }

    expect(applySql).toContain('set search_path = public, pg_temp');
    expect(applySql).toContain('ACTION_ID_PAYLOAD_MISMATCH');
    expect(applySql).toContain("elsif v_event_type = 'set_episode_progress' then");
    expect(applySql).toContain("elsif v_event_type = 'set_chapter_units' then");
    expect(applySql).toContain("p_action ->> 'externalRef'");

    expect(mergeSql).toContain('set search_path = public, extensions, pg_temp');
    expect(mergeSql).toContain('BATCH_ID_PAYLOAD_MISMATCH');
    expect(mergeSql).toContain("v_entry ->> 'externalRef'");
    expect(mergeSql).toContain('episode_season_number');
    expect(mergeSql).toContain('episode_number');
  });
});

describe('Media detail enrichment migration invariants', () => {
  it('adds media_units rating columns, creates media_videos and media_credits with RLS and write revocations', () => {
    expect(detailEnrichmentSql).toContain('alter table public.media_units');
    expect(detailEnrichmentSql).toContain('add column if not exists source_rating_score numeric(6,2)');
    expect(detailEnrichmentSql).toContain('add column if not exists source_rating_scale numeric(6,2)');
    expect(detailEnrichmentSql).toContain('add column if not exists source_rating_votes integer');

    for (const table of ['media_videos', 'media_credits']) {
      expect(detailEnrichmentSql).toContain(`create table if not exists public.${table}`);
      expect(detailEnrichmentSql).toContain(`alter table public.${table} enable row level security;`);
      expect(detailEnrichmentSql).toContain(`revoke insert, update, delete on public.${table} from anon, authenticated;`);
      expect(detailEnrichmentSql).toContain(`create policy ${table}_catalog_select on public.${table}`);
      expect(detailEnrichmentSql).toContain(`create policy ${table}_service_role_all on public.${table}`);
      expect(detailEnrichmentSql).toContain(`trg_${table}_updated_at`);
    }

    expect(detailEnrichmentSql).toContain("site text not null check (site in ('youtube', 'vimeo'))");
    expect(detailEnrichmentSql).toContain(
      "video_type text not null check (video_type in ('trailer', 'teaser', 'clip', 'opening', 'ending'))",
    );
    expect(detailEnrichmentSql).toContain('unique (media_id, site, video_key)');
    expect(detailEnrichmentSql).toContain("role_kind text not null default 'cast' check (role_kind in ('cast', 'voice'))");
    expect(detailEnrichmentSql).toContain('add constraint media_sources_field_group_check');
    expect(detailEnrichmentSql).toContain("'videos'");
    expect(detailEnrichmentSql).toContain("'credits'");
  });

  it('merges videos and credits provider_policy capabilities fail-closed and updates detail and purge RPCs', () => {
    expect(detailEnrichmentSql).toContain(`'{"videos":"live","credits":"live"}'::jsonb`);
    expect(detailEnrichmentSql).toContain("where provider = 'kitsu'");
    expect(detailEnrichmentSql).toContain(`'{"videos":"disabled","credits":"disabled"}'::jsonb`);
    expect(detailEnrichmentSql).toContain("where provider in ('tmdb', 'anilist', 'mal', 'mangaupdates')");

    const detailStart = detailEnrichmentSql.indexOf('create or replace function public.get_catalog_media_detail');
    const purgeStart = detailEnrichmentSql.indexOf('create or replace function public.purge_provider_content');
    expect(detailStart).toBeGreaterThan(0);
    expect(purgeStart).toBeGreaterThan(detailStart);

    const detailSql = detailEnrichmentSql.slice(detailStart, purgeStart);
    const purgeSql = detailEnrichmentSql.slice(purgeStart);

    expect(detailSql).toContain('set search_path = public, pg_temp');
    expect(detailSql).toContain("'sourceRating'");
    expect(detailSql).toContain("'trailers', v_trailers");
    expect(detailSql).toContain("'cast', v_cast");
    expect(detailSql).toContain('order by mv.is_official desc, mv.sort_order asc, mv.id asc');
    expect(detailSql).toContain('order by mc.billing_order asc, mc.id asc');
    expect(detailSql).toContain('case when v_artwork_allowed then mv.thumbnail_url else null end');
    expect(detailSql).toContain('case when v_artwork_allowed then mc.profile_url else null end');

    expect(purgeSql).toContain('set search_path = public, pg_temp');
    expect(purgeSql).toContain('update public.media_units mu');
    expect(purgeSql).toContain('set source_rating_score = null');
    expect(purgeSql).toContain('delete from public.media_videos mv');
    expect(purgeSql).toContain('delete from public.media_credits mc');
    expect(purgeSql).toContain('public.tier_publications');
    expect(purgeSql).toContain("'removedVideoCount', v_removed_videos");
    expect(purgeSql).toContain("'removedCreditCount', v_removed_credits");
    expect(purgeSql).toContain("'updatedTierPublicationCount', v_updated_tier_pubs");
    expect(purgeSql).not.toContain('delete from public.user_media');
    expect(purgeSql).not.toContain('delete from public.user_unit_progress');

    const pgTapSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase', 'tests', 'database', 'rls_and_rpcs.test.sql'),
      'utf8',
    );
    for (const token of [
      'public.media_videos',
      'public.media_credits',
      'source_rating_score',
      'removedVideoCount',
      'removedCreditCount',
    ]) {
      expect(pgTapSql).toContain(token);
    }
  });
});
