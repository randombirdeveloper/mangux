alter table public.media_units
  add column if not exists source_rating_score numeric(6,2) check (source_rating_score is null or source_rating_score >= 0),
  add column if not exists source_rating_scale numeric(6,2) check (source_rating_scale is null or source_rating_scale > 0),
  add column if not exists source_rating_votes integer check (source_rating_votes is null or source_rating_votes >= 0);

create table if not exists public.media_videos (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  provider text not null,
  provider_video_id text,
  site text not null check (site in ('youtube', 'vimeo')),
  video_key text not null check (char_length(trim(video_key)) > 0),
  video_type text not null check (video_type in ('trailer', 'teaser', 'clip', 'opening', 'ending')),
  title text not null check (char_length(trim(title)) > 0),
  language text,
  is_official boolean not null default false,
  published_at timestamptz,
  thumbnail_url text,
  sort_order integer not null default 0 check (sort_order >= 0),
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (media_id, site, video_key)
);

create index if not exists idx_media_videos_media_sort
  on public.media_videos (media_id, sort_order);

drop trigger if exists trg_media_videos_updated_at on public.media_videos;
create trigger trg_media_videos_updated_at
before update on public.media_videos
for each row execute function public.set_updated_at();

create table if not exists public.media_credits (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  provider text not null,
  provider_person_id text,
  person_name text not null check (char_length(trim(person_name)) > 0),
  character_name text,
  role_kind text not null default 'cast' check (role_kind in ('cast', 'voice')),
  billing_order integer not null default 0 check (billing_order >= 0),
  profile_url text,
  voice_language text,
  episode_count integer check (episode_count is null or episode_count >= 0),
  policy_version integer not null default 1 check (policy_version >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_media_credits_media_billing
  on public.media_credits (media_id, billing_order);

drop trigger if exists trg_media_credits_updated_at on public.media_credits;
create trigger trg_media_credits_updated_at
before update on public.media_credits
for each row execute function public.set_updated_at();

alter table public.media_videos enable row level security;
alter table public.media_credits enable row level security;

revoke insert, update, delete on public.media_videos from anon, authenticated;
revoke insert, update, delete on public.media_credits from anon, authenticated;

drop policy if exists media_videos_catalog_select on public.media_videos;
create policy media_videos_catalog_select on public.media_videos
  for select to anon, authenticated
  using (
    (expires_at is null or expires_at > now())
    and exists (
      select 1 from public.media m
      where m.id = media_videos.media_id
        and m.is_manual = false
        and m.is_tombstoned = false
        and (m.expires_at is null or m.expires_at > now())
    )
  );

drop policy if exists media_videos_service_role_all on public.media_videos;
create policy media_videos_service_role_all on public.media_videos
  for all to service_role using (true) with check (true);

drop policy if exists media_credits_catalog_select on public.media_credits;
create policy media_credits_catalog_select on public.media_credits
  for select to anon, authenticated
  using (
    (expires_at is null or expires_at > now())
    and exists (
      select 1 from public.media m
      where m.id = media_credits.media_id
        and m.is_manual = false
        and m.is_tombstoned = false
        and (m.expires_at is null or m.expires_at > now())
    )
  );

drop policy if exists media_credits_service_role_all on public.media_credits;
create policy media_credits_service_role_all on public.media_credits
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
      and rel.relname = 'media_sources'
      and con.contype = 'c'
      and att.attname = 'field_group'
  loop
    execute format('alter table public.media_sources drop constraint %I', v_constraint_name);
  end loop;
end $$;

alter table public.media_sources
  add constraint media_sources_field_group_check
  check (
    field_group in (
      'core',
      'titles',
      'overview',
      'artwork',
      'ratings',
      'units',
      'external_ids',
      'relations',
      'videos',
      'credits'
    )
  );

update public.provider_policy
set field_capabilities = coalesce(field_capabilities, '{}'::jsonb) || '{"videos":"live","credits":"live"}'::jsonb
where provider = 'kitsu';

update public.provider_policy
set field_capabilities = '{"videos":"disabled","credits":"disabled"}'::jsonb || coalesce(field_capabilities, '{}'::jsonb)
where provider in ('tmdb', 'anilist', 'mal', 'mangaupdates');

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
  v_field_caps jsonb := '{}'::jsonb;
  v_ratings_allowed boolean := false;
  v_artwork_allowed boolean := false;
  v_videos_allowed boolean := false;
  v_credits_allowed boolean := false;
  v_seasons jsonb := '[]'::jsonb;
  v_units jsonb := '[]'::jsonb;
  v_trailers jsonb := '[]'::jsonb;
  v_cast jsonb := '[]'::jsonb;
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

  select coalesce(pp.field_capabilities, '{}'::jsonb)
  into v_field_caps
  from public.provider_policy pp
  where pp.provider = v_media.provider;
  v_field_caps := coalesce(v_field_caps, '{}'::jsonb);

  v_ratings_allowed := (v_media.provider = 'prototype') or (coalesce(v_field_caps ->> 'ratings', 'disabled') <> 'disabled');
  v_artwork_allowed := (v_media.provider = 'prototype') or (coalesce(v_field_caps ->> 'artwork', 'disabled') <> 'disabled');
  v_videos_allowed := (v_media.provider = 'prototype') or (coalesce(v_field_caps ->> 'videos', 'disabled') <> 'disabled');
  v_credits_allowed := (v_media.provider = 'prototype') or (coalesce(v_field_caps ->> 'credits', 'disabled') <> 'disabled');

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
        'releaseDate', mu.release_date,
        'sourceRating', case
          when v_ratings_allowed and mu.source_rating_score is not null then jsonb_build_object(
            'provider', v_media.provider,
            'score', mu.source_rating_score,
            'scale', coalesce(mu.source_rating_scale, 10),
            'voteCount', mu.source_rating_votes
          )
          else null
        end
      )
      order by mu.unit_type asc, mu.sort_key asc
    ),
    '[]'::jsonb
  )
  into v_units
  from public.media_units mu
  where mu.media_id = v_media.id
    and (mu.expires_at is null or mu.expires_at > now());

  if v_videos_allowed then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', mv.id::text,
          'site', mv.site,
          'key', mv.video_key,
          'videoType', mv.video_type,
          'title', mv.title,
          'language', mv.language,
          'isOfficial', mv.is_official,
          'publishedAt', mv.published_at,
          'thumbnailUrl', case when v_artwork_allowed then mv.thumbnail_url else null end
        )
        order by mv.is_official desc, mv.sort_order asc, mv.id asc
      ),
      '[]'::jsonb
    )
    into v_trailers
    from public.media_videos mv
    where mv.media_id = v_media.id
      and (mv.expires_at is null or mv.expires_at > now());
  end if;

  if v_credits_allowed then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', mc.id::text,
          'personId', mc.provider_person_id,
          'personName', mc.person_name,
          'characterName', mc.character_name,
          'roleKind', mc.role_kind,
          'billingOrder', mc.billing_order,
          'profileUrl', case when v_artwork_allowed then mc.profile_url else null end,
          'voiceLanguage', mc.voice_language,
          'episodeCount', mc.episode_count
        )
        order by mc.billing_order asc, mc.id asc
      ),
      '[]'::jsonb
    )
    into v_cast
    from public.media_credits mc
    where mc.media_id = v_media.id
      and (mc.expires_at is null or mc.expires_at > now());
  end if;

  return public.build_catalog_media_item_json(v_media) || jsonb_build_object(
    'seasons', v_seasons,
    'units', v_units,
    'trailers', v_trailers,
    'cast', v_cast
  );
end;
$$;

grant execute on function public.get_catalog_media_detail(uuid, text, text, boolean) to anon, authenticated, service_role;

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
  v_purged_media_ids uuid[] := '{}'::uuid[];
  v_tombstoned_media integer := 0;
  v_removed_shelves integer := 0;
  v_removed_search integer := 0;
  v_removed_highlights integer := 0;
  v_removed_videos integer := 0;
  v_removed_credits integer := 0;
  v_updated_tier_pubs integer := 0;
  v_pub record;
  v_new_items jsonb;
  v_new_pool jsonb;
  v_new_media_ids uuid[];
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
  select
    count(*)::integer,
    coalesce(array_agg(id), '{}'::uuid[])
  into
    v_tombstoned_media,
    v_purged_media_ids
  from updated_media;

  update public.media_units mu
  set source_rating_score = null,
      source_rating_scale = null,
      source_rating_votes = null
  where exists (
    select 1 from public.media m
    where m.id = mu.media_id
      and m.provider = p_provider
      and m.is_tombstoned = true
  )
    and (
      mu.source_rating_score is not null
      or mu.source_rating_scale is not null
      or mu.source_rating_votes is not null
    );

  update public.provider_items pi
  set is_tombstoned = true,
      expires_at = now()
  where pi.provider = p_provider
    and (
      pi.policy_version < p_min_policy_version
      or (pi.expires_at is not null and pi.expires_at <= now())
    );

  delete from public.media_videos mv
  where mv.provider = p_provider
    and (
      mv.policy_version < p_min_policy_version
      or (mv.expires_at is not null and mv.expires_at <= now())
      or exists (
        select 1 from public.media m
        where m.id = mv.media_id and m.is_tombstoned = true
      )
    );
  get diagnostics v_removed_videos = row_count;

  delete from public.media_credits mc
  where mc.provider = p_provider
    and (
      mc.policy_version < p_min_policy_version
      or (mc.expires_at is not null and mc.expires_at <= now())
      or exists (
        select 1 from public.media m
        where m.id = mc.media_id and m.is_tombstoned = true
      )
    );
  get diagnostics v_removed_credits = row_count;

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

  if coalesce(array_length(v_purged_media_ids, 1), 0) > 0 then
    for v_pub in
      select tp.board_id, tp.snapshot, tp.media_ids
      from public.tier_publications tp
      where tp.media_ids && v_purged_media_ids
      for update
    loop
      v_new_media_ids := array(
        select mid
        from unnest(v_pub.media_ids) as mid
        where not (mid = any(v_purged_media_ids))
      );

      if (v_pub.snapshot ->> 'kind') = 'list' then
        with kept as (
          select
            elem - 'position' as base_obj,
            (elem ->> 'tierPosition')::integer as tier_pos,
            (elem ->> 'position')::integer as old_pos,
            ord
          from jsonb_array_elements(coalesce(v_pub.snapshot -> 'items', '[]'::jsonb)) with ordinality as t(elem, ord)
          where not ((elem ->> 'mediaId')::uuid = any(v_purged_media_ids))
        ),
        renumbered as (
          select
            k.base_obj || jsonb_build_object(
              'position',
              (row_number() over (partition by k.tier_pos order by k.old_pos asc, k.ord asc) - 1)::integer
            ) as obj,
            k.tier_pos,
            k.old_pos,
            k.ord
          from kept k
        )
        select coalesce(jsonb_agg(r.obj order by r.tier_pos asc, r.old_pos asc, r.ord asc), '[]'::jsonb)
        into v_new_items
        from renumbered r;

        update public.tier_publications
        set snapshot = jsonb_set(v_pub.snapshot, '{items}', v_new_items),
            media_ids = coalesce(v_new_media_ids, '{}'::uuid[]),
            version = version + 1
        where board_id = v_pub.board_id;
      else
        with kept as (
          select
            elem - 'position' as base_obj,
            (elem ->> 'position')::integer as old_pos,
            ord
          from jsonb_array_elements(coalesce(v_pub.snapshot -> 'poolItems', '[]'::jsonb)) with ordinality as t(elem, ord)
          where not ((elem ->> 'mediaId')::uuid = any(v_purged_media_ids))
        ),
        renumbered as (
          select
            k.base_obj || jsonb_build_object(
              'position',
              (row_number() over (order by k.old_pos asc, k.ord asc) - 1)::integer
            ) as obj,
            k.old_pos,
            k.ord
          from kept k
        )
        select coalesce(jsonb_agg(r.obj order by r.old_pos asc, r.ord asc), '[]'::jsonb)
        into v_new_pool
        from renumbered r;

        update public.tier_publications
        set snapshot = jsonb_set(v_pub.snapshot, '{poolItems}', v_new_pool),
            media_ids = coalesce(v_new_media_ids, '{}'::uuid[]),
            version = version + 1
        where board_id = v_pub.board_id;
      end if;

      v_updated_tier_pubs := v_updated_tier_pubs + 1;
    end loop;
  end if;

  return jsonb_build_object(
    'provider', p_provider,
    'minPolicyVersion', p_min_policy_version,
    'tombstonedMediaCount', v_tombstoned_media,
    'removedShelfCount', v_removed_shelves,
    'removedSearchCount', v_removed_search,
    'removedHighlightCount', v_removed_highlights,
    'removedVideoCount', v_removed_videos,
    'removedCreditCount', v_removed_credits,
    'updatedTierPublicationCount', v_updated_tier_pubs
  );
end;
$$;

revoke all on function public.purge_provider_content(text, integer) from public, anon, authenticated;
grant execute on function public.purge_provider_content(text, integer) to service_role;
