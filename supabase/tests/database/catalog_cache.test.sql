begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;
select plan(15);

select has_table('public', 'catalog_response_cache', 'catalog response cache exists');
select ok((select relrowsecurity from pg_class where oid = 'public.catalog_response_cache'::regclass), 'cache has RLS');
select ok(not has_table_privilege('anon', 'public.catalog_response_cache', 'SELECT'), 'anonymous cannot read cache');
select ok(not has_table_privilege('authenticated', 'public.catalog_response_cache', 'SELECT'), 'accounts cannot read cache');
select ok(not has_function_privilege('anon', 'public.read_catalog_response_cache(text)', 'EXECUTE'), 'anonymous cannot call cache RPC');
select ok(not has_function_privilege('authenticated', 'public.write_catalog_response_cache(text,text,text,integer,jsonb,timestamptz,timestamptz)', 'EXECUTE'), 'accounts cannot write cache');
select ok(has_function_privilege('service_role', 'public.read_catalog_response_cache(text)', 'EXECUTE'), 'service can read cache');

update public.provider_policy set kill_switch = false, no_store = false,
  default_mode = 'index', max_ttl_seconds = 86400 where provider = 'tmdb';

select ok(public.write_catalog_response_cache(
  'cache-test', 'tmdb', 'cache-test-media', (select policy_version from public.provider_policy where provider = 'tmdb'),
  '{"value":2}', now() - interval '1 second', now() + interval '30 days'
), 'service writes fresh cache');
select is(public.read_catalog_response_cache('cache-test')->'payload'->>'value', '2', 'cache returns payload');
select ok((select expires_at <= fetched_at + interval '1 day' from public.catalog_response_cache where cache_key = 'cache-test'), 'detail TTL is capped');
do $$ begin perform public.write_catalog_response_cache(
  'cache-test', 'tmdb', 'cache-test-media', (select policy_version from public.provider_policy where provider = 'tmdb'),
  '{"value":1}', now() - interval '10 seconds', now() + interval '1 hour'
); end; $$;
select is(public.read_catalog_response_cache('cache-test')->'payload'->>'value', '2', 'late older response cannot overwrite fresh cache');

update public.provider_policy set kill_switch = true where provider = 'tmdb';
select is(public.read_catalog_response_cache('cache-test'), null::jsonb, 'disabled provider cannot serve cache');
select is((select count(*) from public.catalog_response_cache where cache_key = 'cache-test'), 0::bigint, 'policy changes purge stored payload');
select ok(not public.write_catalog_response_cache(
  'disabled-test', 'tmdb', 'cache-test-media', (select policy_version from public.provider_policy where provider = 'tmdb'),
  '{}', now() - interval '1 second', now() + interval '1 hour'
), 'disabled provider cannot write cache');
update public.provider_policy set kill_switch = false, no_store = true where provider = 'tmdb';
select ok(not public.write_catalog_response_cache(
  'no-store-test', 'omdb', 'cache-test-media', (select policy_version from public.provider_policy where provider = 'tmdb'),
  '{}', now() - interval '1 second', now() + interval '1 hour'
), 'no-store policy also prevents OMDb persistence');

select * from finish();
rollback;
