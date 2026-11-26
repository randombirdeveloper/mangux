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
    ]) {
      expect(pgTapSql).toContain(token);
    }
  });
});
