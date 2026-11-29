create table public.catalog_response_cache (
  cache_key text primary key check (length(cache_key) between 1 and 2048),
  provider text not null check (provider in ('prototype', 'tmdb', 'omdb', 'kitsu', 'anilist', 'mal', 'mangaupdates')),
  media_id text not null,
  policy_version integer not null check (policy_version >= 0),
  payload jsonb not null,
  fetched_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > fetched_at)
);

create index catalog_response_cache_expiry_idx on public.catalog_response_cache (expires_at);
create index catalog_response_cache_media_idx on public.catalog_response_cache (media_id);
alter table public.catalog_response_cache enable row level security;
revoke all on public.catalog_response_cache from public, anon, authenticated;
grant all on public.catalog_response_cache to service_role;

create function public.read_catalog_response_cache(p_cache_key text)
returns jsonb
language sql security definer set search_path = public, pg_temp
as $$
  select to_jsonb(c)
  from public.catalog_response_cache c
  join public.provider_policy p on p.provider = case when c.provider = 'omdb' then 'tmdb' else c.provider end
  where c.cache_key = p_cache_key
    and c.expires_at > now()
    and c.fetched_at <= now()
    and not p.kill_switch and not p.no_store
    and p.default_mode in ('cache', 'index')
    and c.policy_version = p.policy_version
    and p.max_ttl_seconds > 0
    and not exists (select 1 from public.media m where m.id::text = c.media_id and m.is_tombstoned)
    and c.fetched_at + make_interval(secs => p.max_ttl_seconds) > now();
$$;

create function public.write_catalog_response_cache(
  p_cache_key text, p_provider text, p_media_id text, p_policy_version integer,
  p_payload jsonb, p_fetched_at timestamptz, p_expires_at timestamptz
)
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  policy public.provider_policy;
  expiry timestamptz;
begin
  select * into policy from public.provider_policy
    where provider = case when p_provider = 'omdb' then 'tmdb' else p_provider end
    for share;
  if not found or policy.kill_switch or policy.no_store
    or policy.default_mode not in ('cache', 'index')
    or policy.policy_version <> p_policy_version or policy.max_ttl_seconds <= 0
    or p_fetched_at > now() or p_payload is null or p_media_id is null
    or octet_length(p_payload::text) > 2097152
    or exists (select 1 from public.media m where m.id::text = p_media_id and m.is_tombstoned) then
    return false;
  end if;
  expiry := least(p_expires_at, p_fetched_at + make_interval(secs => least(
    policy.max_ttl_seconds, case when p_provider = 'omdb' then 3600 else 86400 end
  )));
  if expiry <= now() or p_fetched_at >= expiry then return false; end if;
  delete from public.catalog_response_cache where expires_at <= now();
  insert into public.catalog_response_cache as c
    (cache_key, provider, media_id, policy_version, payload, fetched_at, expires_at)
  values (p_cache_key, p_provider, p_media_id, p_policy_version, p_payload, p_fetched_at, expiry)
  on conflict (cache_key) do update set
    provider = excluded.provider, media_id = excluded.media_id,
    policy_version = excluded.policy_version, payload = excluded.payload,
    fetched_at = excluded.fetched_at, expires_at = excluded.expires_at
  where c.fetched_at < excluded.fetched_at;
  return true;
end;
$$;

create function public.invalidate_catalog_response_cache()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if tg_table_name = 'provider_policy' then
    delete from public.catalog_response_cache
      where provider = old.provider or (old.provider = 'tmdb' and provider = 'omdb');
  else
    delete from public.catalog_response_cache where media_id = old.id::text;
  end if;
  return old;
end;
$$;

create trigger catalog_cache_policy_change after update or delete on public.provider_policy
for each row execute function public.invalidate_catalog_response_cache();
create trigger catalog_cache_media_tombstone after update of is_tombstoned on public.media
for each row when (new.is_tombstoned) execute function public.invalidate_catalog_response_cache();
create trigger catalog_cache_media_delete before delete on public.media
for each row execute function public.invalidate_catalog_response_cache();

revoke all on function public.read_catalog_response_cache(text) from public, anon, authenticated;
revoke all on function public.write_catalog_response_cache(text, text, text, integer, jsonb, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.invalidate_catalog_response_cache() from public, anon, authenticated;
grant execute on function public.read_catalog_response_cache(text) to service_role;
grant execute on function public.write_catalog_response_cache(text, text, text, integer, jsonb, timestamptz, timestamptz) to service_role;
