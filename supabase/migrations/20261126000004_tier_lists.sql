create schema if not exists mangux_internal;
revoke all on schema mangux_internal from public, anon, authenticated;
grant usage on schema mangux_internal to service_role;

alter table public.provider_policy
  add column if not exists allow_tier_local_ref boolean not null default false,
  add column if not exists allow_tier_remote_ref boolean not null default false,
  add column if not exists allow_tier_public_text boolean not null default false,
  add column if not exists allow_tier_public_poster boolean not null default false,
  add column if not exists allow_tier_template_clone boolean not null default false;

update public.provider_policy
set allow_tier_local_ref = true,
    allow_tier_remote_ref = true,
    allow_tier_public_text = true,
    allow_tier_public_poster = true,
    allow_tier_template_clone = true
where provider = 'prototype';

create table if not exists public.tier_boards (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('list', 'template')),
  title text not null check (char_length(title) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  revision bigint not null default 1 check (revision >= 0),
  draft_revision bigint not null default 1 check (draft_revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_tier_boards_owner_active
  on public.tier_boards (owner_id, kind, updated_at desc, id)
  where deleted_at is null;

drop trigger if exists trg_tier_boards_updated_at on public.tier_boards;
create trigger trg_tier_boards_updated_at
before update on public.tier_boards
for each row execute function public.set_updated_at();

create table if not exists public.tier_rows (
  board_id uuid not null references public.tier_boards(id) on delete cascade,
  id uuid not null,
  label text not null check (char_length(label) between 1 and 24),
  color_key text not null check (color_key in ('crimson', 'coral', 'amber', 'emerald', 'sky', 'indigo', 'violet', 'slate')),
  position integer not null check (position >= 0 and position < 20),
  primary key (board_id, id),
  unique (board_id, position)
);

create table if not exists public.tier_items (
  board_id uuid not null references public.tier_boards(id) on delete cascade,
  id uuid not null,
  tier_id uuid null,
  position integer not null check (position >= 0 and position < 150),
  media_id uuid null references public.media(id) on delete set null,
  primary key (board_id, id),
  constraint tier_items_board_tier_fkey
    foreign key (board_id, tier_id)
    references public.tier_rows(board_id, id)
    on delete restrict
);

create unique index if not exists idx_tier_items_board_media_unique
  on public.tier_items (board_id, media_id)
  where media_id is not null;

create unique index if not exists idx_tier_items_board_tier_pos_unique
  on public.tier_items (board_id, tier_id, position)
  where tier_id is not null;

create unique index if not exists idx_tier_items_board_pool_pos_unique
  on public.tier_items (board_id, position)
  where tier_id is null;

create index if not exists idx_tier_items_media_id
  on public.tier_items (media_id)
  where media_id is not null;

create table if not exists public.tier_publications (
  board_id uuid primary key references public.tier_boards(id) on delete cascade,
  share_id uuid not null unique default gen_random_uuid(),
  version bigint not null default 1 check (version >= 1),
  draft_revision bigint not null check (draft_revision >= 0),
  published_at timestamptz not null default now(),
  snapshot jsonb not null,
  media_ids uuid[] not null default '{}'::uuid[]
);

create index if not exists idx_tier_publications_media_ids
  on public.tier_publications using gin (media_ids);

create table if not exists public.tier_mutation_receipts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  board_id uuid not null,
  request_hash text not null,
  operation_type text not null,
  applied_revision bigint not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, operation_id)
);

create table if not exists public.tier_profile_pins (
  owner_id uuid not null references auth.users(id) on delete cascade,
  board_id uuid not null references public.tier_boards(id) on delete cascade,
  position integer not null check (position >= 0 and position <= 2),
  primary key (owner_id, board_id),
  unique (owner_id, position)
);

create table if not exists public.tier_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_key text not null,
  board_id uuid not null references public.tier_boards(id) on delete cascade,
  publication_version bigint not null,
  reason_code text not null check (reason_code in ('spam', 'harassment', 'hate', 'nsfw', 'impersonation', 'copyright', 'other')),
  status text not null default 'open' check (status in ('open', 'triaged', 'resolved', 'dismissed')),
  operation_id uuid not null,
  created_at timestamptz not null default now(),
  unique (reporter_key, operation_id)
);

create table if not exists public.tier_author_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.tier_moderation (
  board_id uuid primary key references public.tier_boards(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'removed', 'restored')),
  reason_code text,
  decided_at timestamptz not null default now(),
  decided_by text not null,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_tier_moderation_updated_at on public.tier_moderation;
create trigger trg_tier_moderation_updated_at
before update on public.tier_moderation
for each row execute function public.set_updated_at();

create table if not exists public.tier_moderation_audit (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.tier_boards(id) on delete cascade,
  status text not null,
  reason_code text,
  decided_by text not null,
  decided_at timestamptz not null default now()
);

alter table public.tier_boards enable row level security;
alter table public.tier_rows enable row level security;
alter table public.tier_items enable row level security;
alter table public.tier_publications enable row level security;
alter table public.tier_mutation_receipts enable row level security;
alter table public.tier_profile_pins enable row level security;
alter table public.tier_reports enable row level security;
alter table public.tier_author_blocks enable row level security;
alter table public.tier_moderation enable row level security;
alter table public.tier_moderation_audit enable row level security;

revoke all on public.tier_boards from anon;
revoke all on public.tier_rows from anon;
revoke all on public.tier_items from anon;
revoke all on public.tier_profile_pins from anon;
revoke all on public.tier_author_blocks from anon;

revoke insert, update, delete on public.tier_boards from authenticated;
revoke insert, update, delete on public.tier_rows from authenticated;
revoke insert, update, delete on public.tier_items from authenticated;
revoke insert, update, delete on public.tier_profile_pins from authenticated;
revoke insert, update, delete on public.tier_author_blocks from authenticated;

revoke all on public.tier_publications from anon, authenticated;
revoke all on public.tier_mutation_receipts from anon, authenticated;
revoke all on public.tier_reports from anon, authenticated;
revoke all on public.tier_moderation from anon, authenticated;
revoke all on public.tier_moderation_audit from anon, authenticated;

drop policy if exists tier_boards_owner_select on public.tier_boards;
create policy tier_boards_owner_select on public.tier_boards
  for select to authenticated
  using (owner_id = auth.uid() and deleted_at is null and public.is_active_account(auth.uid()));

drop policy if exists tier_rows_owner_select on public.tier_rows;
create policy tier_rows_owner_select on public.tier_rows
  for select to authenticated
  using (
    exists (
      select 1
      from public.tier_boards tb
      where tb.id = tier_rows.board_id
        and tb.owner_id = auth.uid()
        and tb.deleted_at is null
        and public.is_active_account(auth.uid())
    )
  );

drop policy if exists tier_items_owner_select on public.tier_items;
create policy tier_items_owner_select on public.tier_items
  for select to authenticated
  using (
    exists (
      select 1
      from public.tier_boards tb
      where tb.id = tier_items.board_id
        and tb.owner_id = auth.uid()
        and tb.deleted_at is null
        and public.is_active_account(auth.uid())
    )
  );

drop policy if exists tier_profile_pins_owner_select on public.tier_profile_pins;
create policy tier_profile_pins_owner_select on public.tier_profile_pins
  for select to authenticated
  using (owner_id = auth.uid() and public.is_active_account(auth.uid()));

drop policy if exists tier_author_blocks_owner_select on public.tier_author_blocks;
create policy tier_author_blocks_owner_select on public.tier_author_blocks
  for select to authenticated
  using (blocker_id = auth.uid() and public.is_active_account(auth.uid()));

drop policy if exists tier_boards_service_role_all on public.tier_boards;
create policy tier_boards_service_role_all on public.tier_boards
  for all to service_role using (true) with check (true);

drop policy if exists tier_rows_service_role_all on public.tier_rows;
create policy tier_rows_service_role_all on public.tier_rows
  for all to service_role using (true) with check (true);

drop policy if exists tier_items_service_role_all on public.tier_items;
create policy tier_items_service_role_all on public.tier_items
  for all to service_role using (true) with check (true);

drop policy if exists tier_publications_service_role_all on public.tier_publications;
create policy tier_publications_service_role_all on public.tier_publications
  for all to service_role using (true) with check (true);

drop policy if exists tier_mutation_receipts_service_role_all on public.tier_mutation_receipts;
create policy tier_mutation_receipts_service_role_all on public.tier_mutation_receipts
  for all to service_role using (true) with check (true);

drop policy if exists tier_profile_pins_service_role_all on public.tier_profile_pins;
create policy tier_profile_pins_service_role_all on public.tier_profile_pins
  for all to service_role using (true) with check (true);

drop policy if exists tier_reports_service_role_all on public.tier_reports;
create policy tier_reports_service_role_all on public.tier_reports
  for all to service_role using (true) with check (true);

drop policy if exists tier_author_blocks_service_role_all on public.tier_author_blocks;
create policy tier_author_blocks_service_role_all on public.tier_author_blocks
  for all to service_role using (true) with check (true);

drop policy if exists tier_moderation_service_role_all on public.tier_moderation;
create policy tier_moderation_service_role_all on public.tier_moderation
  for all to service_role using (true) with check (true);

drop policy if exists tier_moderation_audit_service_role_all on public.tier_moderation_audit;
create policy tier_moderation_audit_service_role_all on public.tier_moderation_audit
  for all to service_role using (true) with check (true);

create or replace function mangux_internal.lock_tier_owner(p_owner_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner_id::text, 0));
end;
$$;

revoke all on function mangux_internal.lock_tier_owner(uuid) from public, anon, authenticated;
grant execute on function mangux_internal.lock_tier_owner(uuid) to service_role;

create or replace function mangux_internal.normalize_and_validate_tier_text(
  p_text text,
  p_min_len integer,
  p_max_len integer,
  p_field text
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_clean text;
  v_len integer;
begin
  if p_text is null then
    if p_min_len <= 0 then
      return '';
    end if;
    raise exception 'INVALID_INPUT: %', p_field;
  end if;

  v_clean := pg_catalog.normalize(pg_catalog.btrim(p_text), NFC);
  if v_clean ~ E'[\\x00-\\x1f\\x7f]' then
    raise exception 'INVALID_INPUT: %', p_field;
  end if;

  v_len := pg_catalog.char_length(v_clean);
  if v_len < p_min_len or v_len > p_max_len then
    raise exception 'INVALID_INPUT: %', p_field;
  end if;

  return v_clean;
end;
$$;

revoke all on function mangux_internal.normalize_and_validate_tier_text(text, integer, integer, text) from public, anon, authenticated;
grant execute on function mangux_internal.normalize_and_validate_tier_text(text, integer, integer, text) to service_role;

create or replace function mangux_internal.resolve_canonical_media_id(p_media_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_current uuid := p_media_id;
  v_next uuid;
  v_steps integer := 0;
begin
  if v_current is null then
    return null;
  end if;

  while v_steps < 16 loop
    select m.merged_into_media_id
    into v_next
    from public.media m
    where m.id = v_current;

    exit when not found or v_next is null or v_next = v_current;
    v_current := v_next;
    v_steps := v_steps + 1;
  end loop;

  return v_current;
end;
$$;

revoke all on function mangux_internal.resolve_canonical_media_id(uuid) from public, anon, authenticated;
grant execute on function mangux_internal.resolve_canonical_media_id(uuid) to service_role;

create or replace function mangux_internal.is_media_tier_public_text_eligible(
  p_media public.media,
  p_policy public.provider_policy
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    p_media.id is not null
    and p_media.is_manual = false
    and p_media.is_tombstoned = false
    and (p_media.expires_at is null or p_media.expires_at > pg_catalog.now())
    and (
      (
        p_media.provider = 'prototype'
        and (
          p_policy.provider is null
          or (
            p_policy.kill_switch = false
            and p_policy.allow_tier_public_text = true
            and p_media.policy_version >= p_policy.policy_version
          )
        )
      )
      or (
        p_policy.provider is not null
        and p_policy.kill_switch = false
        and p_policy.allow_tier_public_text = true
        and p_media.policy_version >= p_policy.policy_version
      )
    );
$$;

revoke all on function mangux_internal.is_media_tier_public_text_eligible(public.media, public.provider_policy) from public, anon, authenticated;
grant execute on function mangux_internal.is_media_tier_public_text_eligible(public.media, public.provider_policy) to service_role;

create or replace function mangux_internal.is_media_tier_public_poster_eligible(
  p_media public.media,
  p_policy public.provider_policy
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    mangux_internal.is_media_tier_public_text_eligible(p_media, p_policy)
    and p_media.poster_url is not null
    and (
      (
        p_media.provider = 'prototype'
        and p_policy.provider is null
      )
      or (
        p_policy.provider is not null
        and p_policy.allow_tier_public_poster = true
      )
    );
$$;

revoke all on function mangux_internal.is_media_tier_public_poster_eligible(public.media, public.provider_policy) from public, anon, authenticated;
grant execute on function mangux_internal.is_media_tier_public_poster_eligible(public.media, public.provider_policy) to service_role;

create or replace function mangux_internal.is_media_tier_clone_eligible(
  p_media public.media,
  p_policy public.provider_policy
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    p_media.id is not null
    and p_media.is_manual = false
    and p_media.is_tombstoned = false
    and (p_media.expires_at is null or p_media.expires_at > pg_catalog.now())
    and (
      (
        p_media.provider = 'prototype'
        and (
          p_policy.provider is null
          or (
            p_policy.kill_switch = false
            and p_policy.allow_tier_template_clone = true
            and p_media.policy_version >= p_policy.policy_version
          )
        )
      )
      or (
        p_policy.provider is not null
        and p_policy.kill_switch = false
        and p_policy.allow_tier_template_clone = true
        and p_media.policy_version >= p_policy.policy_version
      )
    );
$$;

revoke all on function mangux_internal.is_media_tier_clone_eligible(public.media, public.provider_policy) from public, anon, authenticated;
grant execute on function mangux_internal.is_media_tier_clone_eligible(public.media, public.provider_policy) to service_role;

create or replace function mangux_internal.resolve_localized_media_title(
  p_media public.media,
  p_locale text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when pg_catalog.lower(coalesce(p_locale, 'tr')) like 'tr%' then
      coalesce(nullif(p_media.titles ->> 'tr', ''), nullif(p_media.titles ->> 'en', ''), p_media.original_title)
    when pg_catalog.lower(coalesce(p_locale, 'tr')) like 'en%' then
      coalesce(nullif(p_media.titles ->> 'en', ''), nullif(p_media.titles ->> 'tr', ''), p_media.original_title)
    else
      p_media.original_title
  end;
$$;

revoke all on function mangux_internal.resolve_localized_media_title(public.media, text) from public, anon, authenticated;
grant execute on function mangux_internal.resolve_localized_media_title(public.media, text) to service_role;

create or replace function mangux_internal.build_tier_board_owner_json(p_board_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_board public.tier_boards%rowtype;
  v_tiers jsonb;
  v_items jsonb;
  v_pub jsonb;
  v_is_removed boolean := false;
begin
  select *
  into v_board
  from public.tier_boards tb
  where tb.id = p_board_id
    and tb.deleted_at is null;

  if not found then
    return null;
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', tr.id,
        'label', tr.label,
        'colorKey', tr.color_key,
        'position', tr.position
      )
      order by tr.position asc
    ),
    '[]'::jsonb
  )
  into v_tiers
  from public.tier_rows tr
  where tr.board_id = v_board.id;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', ti.id,
        'tierId', ti.tier_id,
        'position', ti.position,
        'mediaId', ti.media_id
      )
      order by tr.position asc nulls last, ti.position asc, ti.id asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.tier_items ti
  left join public.tier_rows tr on tr.board_id = ti.board_id and tr.id = ti.tier_id
  where ti.board_id = v_board.id;

  select pg_catalog.jsonb_build_object(
    'shareId', tp.share_id,
    'version', tp.version,
    'draftRevision', tp.draft_revision,
    'publishedAt', tp.published_at
  )
  into v_pub
  from public.tier_publications tp
  where tp.board_id = v_board.id;

  select exists (
    select 1
    from public.tier_moderation tm
    where tm.board_id = v_board.id
      and tm.status = 'removed'
  )
  into v_is_removed;

  return pg_catalog.jsonb_build_object(
    'boardId', v_board.id,
    'kind', v_board.kind,
    'title', v_board.title,
    'description', v_board.description,
    'revision', v_board.revision,
    'draftRevision', v_board.draft_revision,
    'createdAt', v_board.created_at,
    'updatedAt', v_board.updated_at,
    'tiers', v_tiers,
    'items', v_items,
    'publication', v_pub,
    'isModeratedRemoved', v_is_removed
  );
end;
$$;

revoke all on function mangux_internal.build_tier_board_owner_json(uuid) from public, anon, authenticated;
grant execute on function mangux_internal.build_tier_board_owner_json(uuid) to service_role;

create or replace function mangux_internal.build_tier_public_projection(
  p_board_id uuid,
  p_locale text default 'tr'
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_board public.tier_boards%rowtype;
  v_locale text;
  v_tiers jsonb := '[]'::jsonb;
  v_items jsonb := '[]'::jsonb;
  v_pool_items jsonb := '[]'::jsonb;
  v_media_ids uuid[] := '{}'::uuid[];
  v_attributions jsonb := '[]'::jsonb;
  v_excluded_manual integer := 0;
  v_excluded_unranked integer := 0;
  v_excluded_policy integer := 0;
  v_eligible_count integer := 0;
  v_snapshot jsonb;
begin
  v_locale := pg_catalog.lower(coalesce(nullif(pg_catalog.btrim(p_locale), ''), 'tr'));

  select *
  into v_board
  from public.tier_boards tb
  where tb.id = p_board_id
    and tb.deleted_at is null;

  if not found then
    return null;
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'position', tr.position,
        'label', tr.label,
        'colorKey', tr.color_key
      )
      order by tr.position asc
    ),
    '[]'::jsonb
  )
  into v_tiers
  from public.tier_rows tr
  where tr.board_id = v_board.id;

  with item_eval as (
    select
      ti.id as item_id,
      ti.tier_id,
      tr.position as tier_position,
      ti.position as raw_position,
      ti.media_id as raw_media_id,
      mangux_internal.resolve_canonical_media_id(ti.media_id) as canon_media_id
    from public.tier_items ti
    left join public.tier_rows tr on tr.board_id = ti.board_id and tr.id = ti.tier_id
    where ti.board_id = v_board.id
  ),
  resolved as (
    select
      ie.item_id,
      ie.tier_id,
      ie.tier_position,
      ie.raw_position,
      ie.canon_media_id,
      m,
      pp,
      (
        ie.canon_media_id is not null
        and m.id is not null
        and m.is_manual = false
        and (
          (v_board.kind = 'list' and ie.tier_id is not null)
          or (v_board.kind = 'template' and ie.tier_id is null)
        )
        and mangux_internal.is_media_tier_public_text_eligible(m, pp)
      ) as is_eligible,
      (ie.canon_media_id is not null and m.id is not null and m.is_manual = true) as is_manual_item,
      (v_board.kind = 'list' and ie.tier_id is null) as is_unranked_item,
      (
        ie.canon_media_id is null
        or m.id is null
        or not mangux_internal.is_media_tier_public_text_eligible(m, pp)
      ) as is_policy_excluded
    from item_eval ie
    left join public.media m on m.id = ie.canon_media_id
    left join public.provider_policy pp on pp.provider = m.provider
  ),
  counts as (
    select
      count(*) filter (where is_manual_item)::integer as manual_cnt,
      count(*) filter (where not is_manual_item and is_unranked_item)::integer as unranked_cnt,
      count(*) filter (where not is_manual_item and not is_unranked_item and is_policy_excluded)::integer as policy_cnt,
      count(*) filter (where is_eligible)::integer as eligible_cnt
    from resolved
  ),
  numbered_list as (
    select
      r.canon_media_id as media_id,
      mangux_internal.resolve_localized_media_title(r.m, v_locale) as title,
      (r.m).kind as kind,
      case
        when mangux_internal.is_media_tier_public_poster_eligible(r.m, r.pp) then (r.m).poster_url
        else null
      end as poster_url,
      r.tier_position,
      (pg_catalog.row_number() over (partition by r.tier_position order by r.raw_position asc, r.item_id asc) - 1)::integer as ord_pos,
      coalesce(nullif((r.pp).attribution_text, ''), nullif((r.m).attribution, '')) as attr_text
    from resolved r
    where v_board.kind = 'list'
      and r.is_eligible = true
  ),
  numbered_pool as (
    select
      r.canon_media_id as media_id,
      mangux_internal.resolve_localized_media_title(r.m, v_locale) as title,
      (r.m).kind as kind,
      case
        when mangux_internal.is_media_tier_public_poster_eligible(r.m, r.pp) then (r.m).poster_url
        else null
      end as poster_url,
      (pg_catalog.row_number() over (order by r.raw_position asc, r.item_id asc) - 1)::integer as ord_pos,
      coalesce(nullif((r.pp).attribution_text, ''), nullif((r.m).attribution, '')) as attr_text
    from resolved r
    where v_board.kind = 'template'
      and r.is_eligible = true
  )
  select
    c.manual_cnt,
    c.unranked_cnt,
    c.policy_cnt,
    c.eligible_cnt,
    case
      when v_board.kind = 'list' then coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'mediaId', nl.media_id,
              'title', nl.title,
              'kind', nl.kind,
              'posterUrl', nl.poster_url,
              'tierPosition', nl.tier_position,
              'position', nl.ord_pos
            )
            order by nl.tier_position asc, nl.ord_pos asc
          )
          from numbered_list nl
        ),
        '[]'::jsonb
      )
      else '[]'::jsonb
    end,
    case
      when v_board.kind = 'template' then coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'mediaId', np.media_id,
              'title', np.title,
              'kind', np.kind,
              'posterUrl', np.poster_url,
              'position', np.ord_pos
            )
            order by np.ord_pos asc
          )
          from numbered_pool np
        ),
        '[]'::jsonb
      )
      else '[]'::jsonb
    end,
    coalesce(
      case
        when v_board.kind = 'list' then array(select nl.media_id from numbered_list nl order by nl.tier_position asc, nl.ord_pos asc)
        else array(select np.media_id from numbered_pool np order by np.ord_pos asc)
      end,
      '{}'::uuid[]
    ),
    coalesce(
      case
        when v_board.kind = 'list' then (
          select pg_catalog.jsonb_agg(distinct nl.attr_text) filter (where nl.attr_text is not null)
          from numbered_list nl
        )
        else (
          select pg_catalog.jsonb_agg(distinct np.attr_text) filter (where np.attr_text is not null)
          from numbered_pool np
        )
      end,
      '[]'::jsonb
    )
  into
    v_excluded_manual,
    v_excluded_unranked,
    v_excluded_policy,
    v_eligible_count,
    v_items,
    v_pool_items,
    v_media_ids,
    v_attributions
  from counts c;

  if v_board.kind = 'list' then
    v_snapshot := pg_catalog.jsonb_build_object(
      'kind', v_board.kind,
      'title', v_board.title,
      'description', v_board.description,
      'tiers', v_tiers,
      'items', v_items,
      'attributions', v_attributions
    );
  else
    v_snapshot := pg_catalog.jsonb_build_object(
      'kind', v_board.kind,
      'title', v_board.title,
      'description', v_board.description,
      'tiers', v_tiers,
      'poolItems', v_pool_items,
      'attributions', v_attributions
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'snapshot', v_snapshot,
    'mediaIds', pg_catalog.to_jsonb(v_media_ids),
    'excludedManualCount', v_excluded_manual,
    'excludedUnrankedCount', v_excluded_unranked,
    'excludedPolicyCount', v_excluded_policy,
    'eligibleItemCount', v_eligible_count,
    'attributions', v_attributions
  );
end;
$$;

revoke all on function mangux_internal.build_tier_public_projection(uuid, text) from public, anon, authenticated;
grant execute on function mangux_internal.build_tier_public_projection(uuid, text) to service_role;

create or replace function public.get_tier_board_manifest()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_boards jsonb;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'boardId', sub.id,
        'kind', sub.kind,
        'title', sub.title,
        'revision', sub.revision,
        'draftRevision', sub.draft_revision,
        'updatedAt', sub.updated_at,
        'publication', sub.pub_json,
        'isModeratedRemoved', sub.is_removed
      )
      order by sub.updated_at desc, sub.id desc
    ),
    '[]'::jsonb
  )
  into v_boards
  from (
    select
      tb.id,
      tb.kind,
      tb.title,
      tb.revision,
      tb.draft_revision,
      tb.updated_at,
      case
        when tp.board_id is not null then
          pg_catalog.jsonb_build_object(
            'shareId', tp.share_id,
            'version', tp.version,
            'draftRevision', tp.draft_revision,
            'publishedAt', tp.published_at
          )
        else null
      end as pub_json,
      coalesce(tm.status = 'removed', false) as is_removed
    from public.tier_boards tb
    left join public.tier_publications tp on tp.board_id = tb.id
    left join public.tier_moderation tm on tm.board_id = tb.id
    where tb.owner_id = v_user_id
      and tb.deleted_at is null
    order by tb.updated_at desc, tb.id desc
    limit 70
  ) sub;

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'boards', v_boards
  );
end;
$$;

revoke all on function public.get_tier_board_manifest() from public, anon;
grant execute on function public.get_tier_board_manifest() to authenticated, service_role;

create or replace function public.get_tier_board(p_board_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_board_json jsonb;
  v_owner_id uuid;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_board_id is null then
    raise exception 'INVALID_INPUT: boardId';
  end if;

  select tb.owner_id
  into v_owner_id
  from public.tier_boards tb
  where tb.id = p_board_id
    and tb.deleted_at is null;

  if not found or v_owner_id <> v_user_id then
    raise exception 'NOT_FOUND';
  end if;

  v_board_json := mangux_internal.build_tier_board_owner_json(p_board_id);
  if v_board_json is null then
    raise exception 'NOT_FOUND';
  end if;

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'board', v_board_json
  );
end;
$$;

revoke all on function public.get_tier_board(uuid) from public, anon;
grant execute on function public.get_tier_board(uuid) to authenticated, service_role;

create or replace function public.save_tier_board(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_operation_id uuid;
  v_board_id uuid;
  v_expected_revision bigint;
  v_kind text;
  v_title text;
  v_description text;
  v_tiers jsonb;
  v_items jsonb;
  v_tier_count integer;
  v_item_count integer;
  v_request_hash text;
  v_receipt public.tier_mutation_receipts%rowtype;
  v_board public.tier_boards%rowtype;
  v_has_board boolean := false;
  v_active_count integer;
  v_new_revision bigint;
  v_new_draft_revision bigint;
  v_tier_elem jsonb;
  v_tier_id uuid;
  v_tier_label text;
  v_tier_color text;
  v_tier_pos integer;
  v_tier_ids uuid[] := '{}'::uuid[];
  v_tier_positions integer[] := '{}'::integer[];
  v_norm_tiers jsonb := '[]'::jsonb;
  v_item_elem jsonb;
  v_item_id uuid;
  v_item_tier_id uuid;
  v_item_pos integer;
  v_item_raw_media_id uuid;
  v_item_canon_media_id uuid;
  v_item_ids uuid[] := '{}'::uuid[];
  v_media_manual boolean;
  v_media_owner uuid;
  v_placeholder_exists boolean;
  v_bad_group_count integer;
  v_norm_items jsonb := '[]'::jsonb;
  v_canon_items jsonb := '[]'::jsonb;
  v_ord integer := 0;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' then
    raise exception 'INVALID_INPUT: payload';
  end if;

  if pg_catalog.octet_length(p_payload::text) > 65536 then
    raise exception 'INVALID_INPUT: payloadSize';
  end if;

  if (p_payload ? 'schemaVersion') and (p_payload ->> 'schemaVersion')::integer <> 1 then
    raise exception 'INVALID_INPUT: schemaVersion';
  end if;

  begin
    v_operation_id := (p_payload ->> 'operationId')::uuid;
    v_board_id := (p_payload ->> 'boardId')::uuid;
    v_expected_revision := (p_payload ->> 'expectedRevision')::bigint;
  exception when others then
    raise exception 'INVALID_INPUT: identifiers';
  end;

  if v_operation_id is null or v_board_id is null or v_expected_revision is null or v_expected_revision < 0 then
    raise exception 'INVALID_INPUT: identifiers';
  end if;

  v_kind := p_payload ->> 'kind';
  if v_kind is null or v_kind not in ('list', 'template') then
    raise exception 'INVALID_INPUT: kind';
  end if;

  v_title := mangux_internal.normalize_and_validate_tier_text(p_payload ->> 'title', 1, 80, 'title');
  v_description := mangux_internal.normalize_and_validate_tier_text(coalesce(p_payload ->> 'description', ''), 0, 500, 'description');

  v_tiers := p_payload -> 'tiers';
  v_items := p_payload -> 'items';
  if v_tiers is null or pg_catalog.jsonb_typeof(v_tiers) <> 'array' then
    raise exception 'INVALID_INPUT: tiers';
  end if;
  if v_items is null or pg_catalog.jsonb_typeof(v_items) <> 'array' then
    raise exception 'INVALID_INPUT: items';
  end if;

  v_tier_count := pg_catalog.jsonb_array_length(v_tiers);
  v_item_count := pg_catalog.jsonb_array_length(v_items);
  if v_tier_count < 1 then
    raise exception 'INVALID_INPUT: tiers';
  end if;
  if v_tier_count > 20 or v_item_count > 150 then
    raise exception 'LIMIT_REACHED';
  end if;

  for v_tier_elem in select value from pg_catalog.jsonb_array_elements(v_tiers)
  loop
    if pg_catalog.jsonb_typeof(v_tier_elem) <> 'object' then
      raise exception 'INVALID_INPUT: tier';
    end if;
    begin
      v_tier_id := (v_tier_elem ->> 'id')::uuid;
      v_tier_pos := (v_tier_elem ->> 'position')::integer;
    exception when others then
      raise exception 'INVALID_INPUT: tier';
    end;
    v_tier_label := mangux_internal.normalize_and_validate_tier_text(v_tier_elem ->> 'label', 1, 24, 'tierLabel');
    v_tier_color := v_tier_elem ->> 'colorKey';
    if v_tier_id is null
      or v_tier_pos is null
      or v_tier_pos < 0
      or v_tier_pos >= v_tier_count
      or v_tier_color is null
      or v_tier_color not in ('crimson', 'coral', 'amber', 'emerald', 'sky', 'indigo', 'violet', 'slate')
    then
      raise exception 'INVALID_INPUT: tier';
    end if;
    if v_tier_id = any(v_tier_ids) or v_tier_pos = any(v_tier_positions) then
      raise exception 'INVALID_INPUT: tierDuplicate';
    end if;
    v_tier_ids := pg_catalog.array_append(v_tier_ids, v_tier_id);
    v_tier_positions := pg_catalog.array_append(v_tier_positions, v_tier_pos);
    v_norm_tiers := v_norm_tiers || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'id', v_tier_id,
        'label', v_tier_label,
        'colorKey', v_tier_color,
        'position', v_tier_pos
      )
    );
  end loop;

  select pg_catalog.jsonb_agg(t order by (t ->> 'position')::integer asc)
  into v_norm_tiers
  from pg_catalog.jsonb_array_elements(v_norm_tiers) t;

  v_ord := 0;
  for v_item_elem in select value from pg_catalog.jsonb_array_elements(v_items)
  loop
    v_ord := v_ord + 1;
    if pg_catalog.jsonb_typeof(v_item_elem) <> 'object' then
      raise exception 'INVALID_INPUT: item';
    end if;
    begin
      v_item_id := (v_item_elem ->> 'id')::uuid;
      v_item_tier_id := case when (v_item_elem ->> 'tierId') is null then null else (v_item_elem ->> 'tierId')::uuid end;
      v_item_pos := (v_item_elem ->> 'position')::integer;
      v_item_raw_media_id := case when (v_item_elem ->> 'mediaId') is null then null else (v_item_elem ->> 'mediaId')::uuid end;
    exception when others then
      raise exception 'INVALID_INPUT: item';
    end;
    if v_item_id is null or v_item_pos is null or v_item_pos < 0 or v_item_pos >= 150 then
      raise exception 'INVALID_INPUT: item';
    end if;
    if v_item_id = any(v_item_ids) then
      raise exception 'INVALID_INPUT: itemDuplicate';
    end if;
    if v_kind = 'template' and v_item_tier_id is not null then
      raise exception 'INVALID_INPUT: templateItemTier';
    end if;
    if v_item_tier_id is not null and not (v_item_tier_id = any(v_tier_ids)) then
      raise exception 'INVALID_INPUT: itemTierNotFound';
    end if;
    v_item_ids := pg_catalog.array_append(v_item_ids, v_item_id);
    v_norm_items := v_norm_items || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'id', v_item_id,
        'tierId', v_item_tier_id,
        'position', v_item_pos,
        'mediaId', v_item_raw_media_id,
        'ord', v_ord
      )
    );
  end loop;

  if v_item_count > 0 then
    select count(*)
    into v_bad_group_count
    from (
      select
        (elem ->> 'tierId') as grp_key,
        count(*) as cnt,
        count(distinct (elem ->> 'position')::integer) as dist_cnt,
        min((elem ->> 'position')::integer) as min_pos,
        max((elem ->> 'position')::integer) as max_pos
      from pg_catalog.jsonb_array_elements(v_norm_items) elem
      group by (elem ->> 'tierId')
      having count(*) <> count(distinct (elem ->> 'position')::integer)
        or min((elem ->> 'position')::integer) <> 0
        or max((elem ->> 'position')::integer) <> count(*) - 1
    ) bad;
    if v_bad_group_count > 0 then
      raise exception 'INVALID_INPUT: nonContiguousPositions';
    end if;
  end if;

  v_request_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'boardId', v_board_id,
          'expectedRevision', v_expected_revision,
          'kind', v_kind,
          'title', v_title,
          'description', v_description,
          'tiers', v_norm_tiers,
          'items', v_norm_items
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  perform mangux_internal.lock_tier_owner(v_user_id);

  select *
  into v_receipt
  from public.tier_mutation_receipts tmr
  where tmr.owner_id = v_user_id
    and tmr.operation_id = v_operation_id;

  if found then
    if v_receipt.request_hash <> v_request_hash then
      raise exception 'IDEMPOTENCY_MISMATCH';
    end if;
    return pg_catalog.jsonb_build_object(
      'schemaVersion', 1,
      'status', 'applied',
      'idempotentReplay', true,
      'appliedRevision', v_receipt.applied_revision,
      'board', mangux_internal.build_tier_board_owner_json(v_board_id)
    );
  end if;

  select *
  into v_board
  from public.tier_boards tb
  where tb.id = v_board_id
  for update;

  v_has_board := found;

  if v_has_board then
    if v_board.owner_id <> v_user_id then
      raise exception 'NOT_FOUND';
    end if;
    if v_board.deleted_at is not null then
      raise exception 'NOT_FOUND';
    end if;
    if v_board.kind <> v_kind then
      raise exception 'INVALID_INPUT: kindImmutable';
    end if;
    if v_board.revision <> v_expected_revision then
      return pg_catalog.jsonb_build_object(
        'schemaVersion', 1,
        'status', 'conflict',
        'idempotentReplay', false,
        'serverRevision', v_board.revision,
        'board', mangux_internal.build_tier_board_owner_json(v_board_id)
      );
    end if;
  else
    if v_expected_revision <> 0 then
      raise exception 'NOT_FOUND';
    end if;
    select count(*)::integer
    into v_active_count
    from public.tier_boards tb
    where tb.owner_id = v_user_id
      and tb.kind = v_kind
      and tb.deleted_at is null;

    if (v_kind = 'list' and v_active_count >= 50) or (v_kind = 'template' and v_active_count >= 20) then
      raise exception 'LIMIT_REACHED';
    end if;
  end if;

  for v_item_elem in select value from pg_catalog.jsonb_array_elements(v_norm_items)
  loop
    v_item_id := (v_item_elem ->> 'id')::uuid;
    v_item_tier_id := case when (v_item_elem ->> 'tierId') is null then null else (v_item_elem ->> 'tierId')::uuid end;
    v_item_pos := (v_item_elem ->> 'position')::integer;
    v_item_raw_media_id := case when (v_item_elem ->> 'mediaId') is null then null else (v_item_elem ->> 'mediaId')::uuid end;
    v_ord := (v_item_elem ->> 'ord')::integer;

    if v_item_raw_media_id is not null then
      v_item_canon_media_id := mangux_internal.resolve_canonical_media_id(v_item_raw_media_id);
      select m.is_manual, m.owner_user_id
      into v_media_manual, v_media_owner
      from public.media m
      where m.id = v_item_canon_media_id;

      if not found then
        raise exception 'INELIGIBLE_MEDIA';
      end if;
      if v_media_manual and v_media_owner is distinct from v_user_id then
        raise exception 'INELIGIBLE_MEDIA';
      end if;
    else
      if not v_has_board then
        raise exception 'INELIGIBLE_MEDIA';
      end if;
      select exists (
        select 1
        from public.tier_items ti
        where ti.board_id = v_board_id
          and ti.id = v_item_id
          and ti.media_id is null
      )
      into v_placeholder_exists;
      if not v_placeholder_exists then
        raise exception 'INELIGIBLE_MEDIA';
      end if;
      v_item_canon_media_id := null;
    end if;

    v_canon_items := v_canon_items || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'id', v_item_id,
        'tierId', v_item_tier_id,
        'position', v_item_pos,
        'mediaId', v_item_canon_media_id,
        'ord', v_ord
      )
    );
  end loop;

  if not v_has_board then
    v_new_revision := 1;
    v_new_draft_revision := 1;
    insert into public.tier_boards (
      id,
      owner_id,
      kind,
      title,
      description,
      revision,
      draft_revision
    ) values (
      v_board_id,
      v_user_id,
      v_kind,
      v_title,
      v_description,
      v_new_revision,
      v_new_draft_revision
    );
  else
    v_new_revision := v_board.revision + 1;
    v_new_draft_revision := v_board.draft_revision + 1;
    update public.tier_boards
    set title = v_title,
        description = v_description,
        revision = v_new_revision,
        draft_revision = v_new_draft_revision
    where id = v_board_id;
  end if;

  delete from public.tier_items where board_id = v_board_id;
  delete from public.tier_rows where board_id = v_board_id;

  insert into public.tier_rows (board_id, id, label, color_key, position)
  select
    v_board_id,
    (t ->> 'id')::uuid,
    t ->> 'label',
    t ->> 'colorKey',
    (t ->> 'position')::integer
  from pg_catalog.jsonb_array_elements(v_norm_tiers) t;

  if v_item_count > 0 then
    with parsed_items as (
      select
        (elem ->> 'id')::uuid as item_id,
        case when (elem ->> 'tierId') is null then null else (elem ->> 'tierId')::uuid end as tier_id,
        (elem ->> 'position')::integer as raw_pos,
        case when (elem ->> 'mediaId') is null then null else (elem ->> 'mediaId')::uuid end as media_id,
        (elem ->> 'ord')::integer as ord
      from pg_catalog.jsonb_array_elements(v_canon_items) elem
    ),
    ranked as (
      select
        pi.*,
        tr.position as tier_pos,
        case
          when pi.media_id is null then 1
          else pg_catalog.row_number() over (
            partition by pi.media_id
            order by tr.position asc nulls last, pi.raw_pos asc, pi.ord asc
          )
        end as media_rank
      from parsed_items pi
      left join public.tier_rows tr on tr.board_id = v_board_id and tr.id = pi.tier_id
    ),
    deduped as (
      select
        r.item_id,
        r.tier_id,
        r.media_id,
        (pg_catalog.row_number() over (
          partition by r.tier_id
          order by r.raw_pos asc, r.ord asc
        ) - 1)::integer as dense_pos
      from ranked r
      where r.media_rank = 1
    )
    insert into public.tier_items (board_id, id, tier_id, position, media_id)
    select v_board_id, d.item_id, d.tier_id, d.dense_pos, d.media_id
    from deduped d;
  end if;

  insert into public.tier_mutation_receipts (
    owner_id,
    operation_id,
    board_id,
    request_hash,
    operation_type,
    applied_revision
  ) values (
    v_user_id,
    v_operation_id,
    v_board_id,
    v_request_hash,
    'save',
    v_new_revision
  );

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'status', 'applied',
    'idempotentReplay', false,
    'appliedRevision', v_new_revision,
    'board', mangux_internal.build_tier_board_owner_json(v_board_id)
  );
end;
$$;

revoke all on function public.save_tier_board(jsonb) from public, anon;
grant execute on function public.save_tier_board(jsonb) to authenticated, service_role;

create or replace function public.preview_tier_publication(
  p_board_id uuid,
  p_locale text default 'tr'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_board public.tier_boards%rowtype;
  v_projection jsonb;
  v_fingerprint text;
  v_is_removed boolean := false;
  v_eligible_count integer;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_board_id is null then
    raise exception 'INVALID_INPUT: boardId';
  end if;

  select *
  into v_board
  from public.tier_boards tb
  where tb.id = p_board_id
    and tb.owner_id = v_user_id
    and tb.deleted_at is null;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select exists (
    select 1
    from public.tier_moderation tm
    where tm.board_id = v_board.id
      and tm.status = 'removed'
  )
  into v_is_removed;

  v_projection := mangux_internal.build_tier_public_projection(v_board.id, p_locale);
  v_eligible_count := (v_projection ->> 'eligibleItemCount')::integer;

  v_fingerprint := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'boardId', v_board.id,
          'revision', v_board.revision,
          'draftRevision', v_board.draft_revision,
          'kind', v_board.kind,
          'snapshot', v_projection -> 'snapshot'
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'boardId', v_board.id,
    'kind', v_board.kind,
    'revision', v_board.revision,
    'draftRevision', v_board.draft_revision,
    'previewFingerprint', v_fingerprint,
    'eligibleItemCount', v_eligible_count,
    'excludedManualCount', (v_projection ->> 'excludedManualCount')::integer,
    'excludedUnrankedCount', (v_projection ->> 'excludedUnrankedCount')::integer,
    'excludedPolicyCount', (v_projection ->> 'excludedPolicyCount')::integer,
    'canPublish', (not v_is_removed) and (v_board.kind = 'template' or v_eligible_count >= 1),
    'isModeratedRemoved', v_is_removed,
    'snapshot', v_projection -> 'snapshot',
    'attributions', v_projection -> 'attributions'
  );
end;
$$;

revoke all on function public.preview_tier_publication(uuid, text) from public, anon;
grant execute on function public.preview_tier_publication(uuid, text) to authenticated, service_role;

create or replace function public.publish_tier_board(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_operation_id uuid;
  v_board_id uuid;
  v_expected_revision bigint;
  v_expected_fingerprint text;
  v_accepted_terms boolean;
  v_locale text;
  v_request_hash text;
  v_receipt public.tier_mutation_receipts%rowtype;
  v_board public.tier_boards%rowtype;
  v_is_removed boolean := false;
  v_projection jsonb;
  v_eligible_count integer;
  v_fingerprint text;
  v_media_ids uuid[];
  v_pub public.tier_publications%rowtype;
  v_new_revision bigint;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' then
    raise exception 'INVALID_INPUT: payload';
  end if;

  if (p_payload ? 'schemaVersion') and (p_payload ->> 'schemaVersion')::integer <> 1 then
    raise exception 'INVALID_INPUT: schemaVersion';
  end if;

  begin
    v_operation_id := (p_payload ->> 'operationId')::uuid;
    v_board_id := (p_payload ->> 'boardId')::uuid;
    v_expected_revision := (p_payload ->> 'expectedRevision')::bigint;
  exception when others then
    raise exception 'INVALID_INPUT: identifiers';
  end;

  v_expected_fingerprint := pg_catalog.btrim(coalesce(p_payload ->> 'previewFingerprint', ''));
  v_accepted_terms := coalesce((p_payload ->> 'acceptedTerms')::boolean, false);
  v_locale := pg_catalog.lower(coalesce(nullif(pg_catalog.btrim(p_payload ->> 'locale'), ''), 'tr'));

  if v_operation_id is null
    or v_board_id is null
    or v_expected_revision is null
    or v_expected_revision < 1
    or pg_catalog.char_length(v_expected_fingerprint) = 0
    or not v_accepted_terms
  then
    raise exception 'INVALID_INPUT: publishPayload';
  end if;

  v_request_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'boardId', v_board_id,
          'expectedRevision', v_expected_revision,
          'previewFingerprint', v_expected_fingerprint,
          'acceptedTerms', v_accepted_terms,
          'locale', v_locale
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  perform mangux_internal.lock_tier_owner(v_user_id);

  select *
  into v_receipt
  from public.tier_mutation_receipts tmr
  where tmr.owner_id = v_user_id
    and tmr.operation_id = v_operation_id;

  if found then
    if v_receipt.request_hash <> v_request_hash then
      raise exception 'IDEMPOTENCY_MISMATCH';
    end if;

    select *
    into v_pub
    from public.tier_publications tp
    where tp.board_id = v_board_id;

    return pg_catalog.jsonb_build_object(
      'schemaVersion', 1,
      'status', 'applied',
      'idempotentReplay', true,
      'appliedRevision', v_receipt.applied_revision,
      'boardId', v_board_id,
      'publication', case
        when v_pub.board_id is not null then
          pg_catalog.jsonb_build_object(
            'shareId', v_pub.share_id,
            'version', v_pub.version,
            'draftRevision', v_pub.draft_revision,
            'publishedAt', v_pub.published_at
          )
        else null
      end
    );
  end if;

  select *
  into v_board
  from public.tier_boards tb
  where tb.id = v_board_id
  for update;

  if not found or v_board.owner_id <> v_user_id or v_board.deleted_at is not null then
    raise exception 'NOT_FOUND';
  end if;

  select exists (
    select 1
    from public.tier_moderation tm
    where tm.board_id = v_board.id
      and tm.status = 'removed'
  )
  into v_is_removed;

  if v_is_removed then
    raise exception 'UNAVAILABLE';
  end if;

  if v_board.revision <> v_expected_revision then
    raise exception 'REVISION_CONFLICT';
  end if;

  v_projection := mangux_internal.build_tier_public_projection(v_board.id, v_locale);
  v_eligible_count := (v_projection ->> 'eligibleItemCount')::integer;

  if v_board.kind = 'list' and v_eligible_count < 1 then
    raise exception 'INELIGIBLE_MEDIA';
  end if;

  v_fingerprint := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'boardId', v_board.id,
          'revision', v_board.revision,
          'draftRevision', v_board.draft_revision,
          'kind', v_board.kind,
          'snapshot', v_projection -> 'snapshot'
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  if v_fingerprint <> v_expected_fingerprint then
    raise exception 'PREVIEW_CHANGED';
  end if;

  v_media_ids := coalesce(
    array(select (elem)::uuid from pg_catalog.jsonb_array_elements_text(v_projection -> 'mediaIds') elem),
    '{}'::uuid[]
  );

  insert into public.tier_publications (
    board_id,
    share_id,
    version,
    draft_revision,
    published_at,
    snapshot,
    media_ids
  ) values (
    v_board.id,
    pg_catalog.gen_random_uuid(),
    1,
    v_board.draft_revision,
    pg_catalog.now(),
    v_projection -> 'snapshot',
    v_media_ids
  )
  on conflict (board_id) do update
    set version = public.tier_publications.version + 1,
        draft_revision = excluded.draft_revision,
        published_at = excluded.published_at,
        snapshot = excluded.snapshot,
        media_ids = excluded.media_ids
  returning * into v_pub;

  v_new_revision := v_board.revision + 1;
  update public.tier_boards
  set revision = v_new_revision
  where id = v_board.id;

  insert into public.tier_mutation_receipts (
    owner_id,
    operation_id,
    board_id,
    request_hash,
    operation_type,
    applied_revision
  ) values (
    v_user_id,
    v_operation_id,
    v_board.id,
    v_request_hash,
    'publish',
    v_new_revision
  );

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'status', 'applied',
    'idempotentReplay', false,
    'appliedRevision', v_new_revision,
    'boardId', v_board.id,
    'publication', pg_catalog.jsonb_build_object(
      'shareId', v_pub.share_id,
      'version', v_pub.version,
      'draftRevision', v_pub.draft_revision,
      'publishedAt', v_pub.published_at
    )
  );
end;
$$;

revoke all on function public.publish_tier_board(jsonb) from public, anon;
grant execute on function public.publish_tier_board(jsonb) to authenticated, service_role;

create or replace function public.unpublish_tier_board(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_operation_id uuid;
  v_board_id uuid;
  v_expected_share_id uuid;
  v_request_hash text;
  v_receipt public.tier_mutation_receipts%rowtype;
  v_board public.tier_boards%rowtype;
  v_pub public.tier_publications%rowtype;
  v_new_revision bigint;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' then
    raise exception 'INVALID_INPUT: payload';
  end if;

  if (p_payload ? 'schemaVersion') and (p_payload ->> 'schemaVersion')::integer <> 1 then
    raise exception 'INVALID_INPUT: schemaVersion';
  end if;

  begin
    v_operation_id := (p_payload ->> 'operationId')::uuid;
    v_board_id := (p_payload ->> 'boardId')::uuid;
    v_expected_share_id := (p_payload ->> 'expectedShareId')::uuid;
  exception when others then
    raise exception 'INVALID_INPUT: identifiers';
  end;

  if v_operation_id is null or v_board_id is null or v_expected_share_id is null then
    raise exception 'INVALID_INPUT: identifiers';
  end if;

  v_request_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'boardId', v_board_id,
          'expectedShareId', v_expected_share_id
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  perform mangux_internal.lock_tier_owner(v_user_id);

  select *
  into v_receipt
  from public.tier_mutation_receipts tmr
  where tmr.owner_id = v_user_id
    and tmr.operation_id = v_operation_id;

  if found then
    if v_receipt.request_hash <> v_request_hash then
      raise exception 'IDEMPOTENCY_MISMATCH';
    end if;
    return pg_catalog.jsonb_build_object(
      'schemaVersion', 1,
      'status', 'applied',
      'idempotentReplay', true,
      'appliedRevision', v_receipt.applied_revision,
      'boardId', v_board_id
    );
  end if;

  select *
  into v_board
  from public.tier_boards tb
  where tb.id = v_board_id
  for update;

  if not found or v_board.owner_id <> v_user_id or v_board.deleted_at is not null then
    raise exception 'NOT_FOUND';
  end if;

  select *
  into v_pub
  from public.tier_publications tp
  where tp.board_id = v_board.id
  for update;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if v_pub.share_id <> v_expected_share_id then
    raise exception 'REVISION_CONFLICT';
  end if;

  delete from public.tier_publications where board_id = v_board.id;
  delete from public.tier_profile_pins where owner_id = v_user_id and board_id = v_board.id;

  v_new_revision := v_board.revision + 1;
  update public.tier_boards
  set revision = v_new_revision
  where id = v_board.id;

  insert into public.tier_mutation_receipts (
    owner_id,
    operation_id,
    board_id,
    request_hash,
    operation_type,
    applied_revision
  ) values (
    v_user_id,
    v_operation_id,
    v_board.id,
    v_request_hash,
    'unpublish',
    v_new_revision
  );

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'status', 'applied',
    'idempotentReplay', false,
    'appliedRevision', v_new_revision,
    'boardId', v_board.id
  );
end;
$$;

revoke all on function public.unpublish_tier_board(jsonb) from public, anon;
grant execute on function public.unpublish_tier_board(jsonb) to authenticated, service_role;

create or replace function public.delete_tier_board(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_operation_id uuid;
  v_board_id uuid;
  v_expected_revision bigint;
  v_request_hash text;
  v_receipt public.tier_mutation_receipts%rowtype;
  v_board public.tier_boards%rowtype;
  v_new_revision bigint;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' then
    raise exception 'INVALID_INPUT: payload';
  end if;

  if (p_payload ? 'schemaVersion') and (p_payload ->> 'schemaVersion')::integer <> 1 then
    raise exception 'INVALID_INPUT: schemaVersion';
  end if;

  begin
    v_operation_id := (p_payload ->> 'operationId')::uuid;
    v_board_id := (p_payload ->> 'boardId')::uuid;
    v_expected_revision := (p_payload ->> 'expectedRevision')::bigint;
  exception when others then
    raise exception 'INVALID_INPUT: identifiers';
  end;

  if v_operation_id is null or v_board_id is null or v_expected_revision is null or v_expected_revision < 0 then
    raise exception 'INVALID_INPUT: identifiers';
  end if;

  v_request_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'boardId', v_board_id,
          'expectedRevision', v_expected_revision
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  perform mangux_internal.lock_tier_owner(v_user_id);

  select *
  into v_receipt
  from public.tier_mutation_receipts tmr
  where tmr.owner_id = v_user_id
    and tmr.operation_id = v_operation_id;

  if found then
    if v_receipt.request_hash <> v_request_hash then
      raise exception 'IDEMPOTENCY_MISMATCH';
    end if;
    return pg_catalog.jsonb_build_object(
      'schemaVersion', 1,
      'status', 'applied',
      'idempotentReplay', true,
      'appliedRevision', v_receipt.applied_revision,
      'boardId', v_board_id
    );
  end if;

  select *
  into v_board
  from public.tier_boards tb
  where tb.id = v_board_id
  for update;

  if not found or v_board.owner_id <> v_user_id or v_board.deleted_at is not null then
    raise exception 'NOT_FOUND';
  end if;

  if v_board.revision <> v_expected_revision then
    raise exception 'REVISION_CONFLICT';
  end if;

  delete from public.tier_items where board_id = v_board.id;
  delete from public.tier_rows where board_id = v_board.id;
  delete from public.tier_publications where board_id = v_board.id;
  delete from public.tier_profile_pins where board_id = v_board.id;

  v_new_revision := v_board.revision + 1;
  update public.tier_boards
  set deleted_at = pg_catalog.now(),
      title = '[deleted]',
      description = '',
      revision = v_new_revision
  where id = v_board.id;

  insert into public.tier_mutation_receipts (
    owner_id,
    operation_id,
    board_id,
    request_hash,
    operation_type,
    applied_revision
  ) values (
    v_user_id,
    v_operation_id,
    v_board.id,
    v_request_hash,
    'delete',
    v_new_revision
  );

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'status', 'applied',
    'idempotentReplay', false,
    'appliedRevision', v_new_revision,
    'boardId', v_board.id
  );
end;
$$;

revoke all on function public.delete_tier_board(jsonb) from public, anon;
grant execute on function public.delete_tier_board(jsonb) to authenticated, service_role;

create or replace function public.clone_public_tier_template(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_operation_id uuid;
  v_share_id uuid;
  v_new_board_id uuid;
  v_expected_copy_version text;
  v_custom_title text;
  v_request_hash text;
  v_receipt public.tier_mutation_receipts%rowtype;
  v_active_list_count integer;
  v_pub public.tier_publications%rowtype;
  v_src_board public.tier_boards%rowtype;
  v_is_removed boolean := false;
  v_is_blocked boolean := false;
  v_cloneable_media_ids uuid[] := '{}'::uuid[];
  v_current_copy_version text;
  v_title text;
  v_description text;
  v_tier_elem jsonb;
  v_pool_elem jsonb;
  v_pos integer := 0;
  v_raw_media_id uuid;
  v_canon_media_id uuid;
  v_media_rec public.media%rowtype;
  v_policy_rec public.provider_policy%rowtype;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' then
    raise exception 'INVALID_INPUT: payload';
  end if;

  if (p_payload ? 'schemaVersion') and (p_payload ->> 'schemaVersion')::integer <> 1 then
    raise exception 'INVALID_INPUT: schemaVersion';
  end if;

  begin
    v_operation_id := (p_payload ->> 'operationId')::uuid;
    v_share_id := (p_payload ->> 'shareId')::uuid;
    v_new_board_id := (p_payload ->> 'newBoardId')::uuid;
  exception when others then
    raise exception 'INVALID_INPUT: identifiers';
  end;

  v_expected_copy_version := pg_catalog.btrim(coalesce(p_payload ->> 'copyVersion', ''));
  if v_operation_id is null
    or v_share_id is null
    or v_new_board_id is null
    or pg_catalog.char_length(v_expected_copy_version) = 0
  then
    raise exception 'INVALID_INPUT: clonePayload';
  end if;

  if (p_payload ? 'title') and (p_payload ->> 'title') is not null then
    v_custom_title := mangux_internal.normalize_and_validate_tier_text(p_payload ->> 'title', 1, 80, 'title');
  else
    v_custom_title := null;
  end if;

  v_request_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'shareId', v_share_id,
          'copyVersion', v_expected_copy_version,
          'newBoardId', v_new_board_id,
          'title', v_custom_title
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  perform mangux_internal.lock_tier_owner(v_user_id);

  select *
  into v_receipt
  from public.tier_mutation_receipts tmr
  where tmr.owner_id = v_user_id
    and tmr.operation_id = v_operation_id;

  if found then
    if v_receipt.request_hash <> v_request_hash then
      raise exception 'IDEMPOTENCY_MISMATCH';
    end if;
    return pg_catalog.jsonb_build_object(
      'schemaVersion', 1,
      'status', 'applied',
      'idempotentReplay', true,
      'appliedRevision', v_receipt.applied_revision,
      'boardId', v_receipt.board_id,
      'board', mangux_internal.build_tier_board_owner_json(v_receipt.board_id)
    );
  end if;

  if exists (select 1 from public.tier_boards tb where tb.id = v_new_board_id) then
    raise exception 'INVALID_INPUT: duplicateBoardId';
  end if;

  select count(*)::integer
  into v_active_list_count
  from public.tier_boards tb
  where tb.owner_id = v_user_id
    and tb.kind = 'list'
    and tb.deleted_at is null;

  if v_active_list_count >= 50 then
    raise exception 'LIMIT_REACHED';
  end if;

  select *
  into v_pub
  from public.tier_publications tp
  where tp.share_id = v_share_id;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select *
  into v_src_board
  from public.tier_boards tb
  where tb.id = v_pub.board_id
  for share;

  if not found
    or v_src_board.deleted_at is not null
    or v_src_board.kind <> 'template'
    or not public.is_active_account(v_src_board.owner_id)
  then
    raise exception 'NOT_FOUND';
  end if;

  select exists (
    select 1
    from public.tier_moderation tm
    where tm.board_id = v_src_board.id
      and tm.status = 'removed'
  )
  into v_is_removed;

  if v_is_removed then
    raise exception 'NOT_FOUND';
  end if;

  select exists (
    select 1
    from public.tier_author_blocks ab
    where (ab.blocker_id = v_user_id and ab.blocked_id = v_src_board.owner_id)
      or (ab.blocker_id = v_src_board.owner_id and ab.blocked_id = v_user_id)
  )
  into v_is_blocked;

  if v_is_blocked then
    raise exception 'NOT_FOUND';
  end if;

  for v_pool_elem in
    select value
    from pg_catalog.jsonb_array_elements(coalesce(v_pub.snapshot -> 'poolItems', '[]'::jsonb))
    order by (value ->> 'position')::integer asc
  loop
    begin
      v_raw_media_id := (v_pool_elem ->> 'mediaId')::uuid;
    exception when others then
      v_raw_media_id := null;
    end;
    if v_raw_media_id is null then
      continue;
    end if;

    v_canon_media_id := mangux_internal.resolve_canonical_media_id(v_raw_media_id);
    select * into v_media_rec from public.media m where m.id = v_canon_media_id;
    if not found then
      continue;
    end if;
    select * into v_policy_rec from public.provider_policy pp where pp.provider = v_media_rec.provider;
    if not found then
      v_policy_rec := null;
    end if;

    if mangux_internal.is_media_tier_clone_eligible(v_media_rec, v_policy_rec) then
      if not (v_canon_media_id = any(v_cloneable_media_ids)) then
        v_cloneable_media_ids := pg_catalog.array_append(v_cloneable_media_ids, v_canon_media_id);
      end if;
    end if;
  end loop;

  v_current_copy_version := v_pub.version::text || '-' || pg_catalog.substr(
    pg_catalog.encode(
      pg_catalog.sha256(
        pg_catalog.convert_to(
          coalesce(pg_catalog.array_to_string(v_cloneable_media_ids, ','), ''),
          'UTF8'
        )
      ),
      'hex'
    ),
    1,
    16
  );

  if v_current_copy_version <> v_expected_copy_version then
    raise exception 'PREVIEW_CHANGED';
  end if;

  v_title := coalesce(
    v_custom_title,
    mangux_internal.normalize_and_validate_tier_text(v_pub.snapshot ->> 'title', 1, 80, 'title')
  );
  v_description := mangux_internal.normalize_and_validate_tier_text(coalesce(v_pub.snapshot ->> 'description', ''), 0, 500, 'description');

  insert into public.tier_boards (
    id,
    owner_id,
    kind,
    title,
    description,
    revision,
    draft_revision
  ) values (
    v_new_board_id,
    v_user_id,
    'list',
    v_title,
    v_description,
    1,
    1
  );

  v_pos := 0;
  for v_tier_elem in
    select value
    from pg_catalog.jsonb_array_elements(coalesce(v_pub.snapshot -> 'tiers', '[]'::jsonb))
    order by (value ->> 'position')::integer asc
  loop
    insert into public.tier_rows (board_id, id, label, color_key, position)
    values (
      v_new_board_id,
      pg_catalog.gen_random_uuid(),
      mangux_internal.normalize_and_validate_tier_text(v_tier_elem ->> 'label', 1, 24, 'tierLabel'),
      v_tier_elem ->> 'colorKey',
      v_pos
    );
    v_pos := v_pos + 1;
  end loop;

  if v_pos < 1 then
    raise exception 'INVALID_INPUT: templateTiers';
  end if;

  v_pos := 0;
  foreach v_canon_media_id in array v_cloneable_media_ids
  loop
    if v_pos >= 150 then
      exit;
    end if;
    insert into public.tier_items (board_id, id, tier_id, position, media_id)
    values (
      v_new_board_id,
      pg_catalog.gen_random_uuid(),
      null,
      v_pos,
      v_canon_media_id
    );
    v_pos := v_pos + 1;
  end loop;

  insert into public.tier_mutation_receipts (
    owner_id,
    operation_id,
    board_id,
    request_hash,
    operation_type,
    applied_revision
  ) values (
    v_user_id,
    v_operation_id,
    v_new_board_id,
    v_request_hash,
    'clone',
    1
  );

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'status', 'applied',
    'idempotentReplay', false,
    'appliedRevision', 1,
    'boardId', v_new_board_id,
    'board', mangux_internal.build_tier_board_owner_json(v_new_board_id)
  );
end;
$$;

revoke all on function public.clone_public_tier_template(jsonb) from public, anon;
grant execute on function public.clone_public_tier_template(jsonb) to authenticated, service_role;

create or replace function public.import_guest_tier_boards(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_operation_id uuid;
  v_manual_map jsonb;
  v_boards jsonb;
  v_request_hash text;
  v_receipt public.tier_mutation_receipts%rowtype;
  v_board_elem jsonb;
  v_board_id uuid;
  v_kind text;
  v_title text;
  v_description text;
  v_tiers jsonb;
  v_items jsonb;
  v_tier_count integer;
  v_item_count integer;
  v_active_lists integer;
  v_active_templates integer;
  v_imported_ids uuid[] := '{}'::uuid[];
  v_skipped jsonb := '[]'::jsonb;
  v_skip_reason text;
  v_tier_elem jsonb;
  v_tier_id uuid;
  v_tier_pos integer;
  v_tier_color text;
  v_tier_label text;
  v_tier_ids uuid[];
  v_norm_tiers jsonb;
  v_item_elem jsonb;
  v_item_id uuid;
  v_item_tier_id uuid;
  v_item_pos integer;
  v_raw_media_id_text text;
  v_mapped_media_id_text text;
  v_raw_media_id uuid;
  v_canon_media_id uuid;
  v_media_manual boolean;
  v_media_owner uuid;
  v_norm_items jsonb;
  v_ord integer;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' then
    raise exception 'INVALID_INPUT: payload';
  end if;

  if pg_catalog.octet_length(p_payload::text) > 524288 then
    raise exception 'INVALID_INPUT: payloadSize';
  end if;

  if (p_payload ? 'schemaVersion') and (p_payload ->> 'schemaVersion')::integer <> 1 then
    raise exception 'INVALID_INPUT: schemaVersion';
  end if;

  begin
    v_operation_id := (p_payload ->> 'operationId')::uuid;
  exception when others then
    raise exception 'INVALID_INPUT: operationId';
  end;

  v_manual_map := coalesce(p_payload -> 'manualMediaIdMap', '{}'::jsonb);
  v_boards := p_payload -> 'boards';
  if v_operation_id is null
    or pg_catalog.jsonb_typeof(v_manual_map) <> 'object'
    or v_boards is null
    or pg_catalog.jsonb_typeof(v_boards) <> 'array'
  then
    raise exception 'INVALID_INPUT: importPayload';
  end if;

  v_request_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'manualMediaIdMap', v_manual_map,
          'boards', v_boards
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  perform mangux_internal.lock_tier_owner(v_user_id);

  select *
  into v_receipt
  from public.tier_mutation_receipts tmr
  where tmr.owner_id = v_user_id
    and tmr.operation_id = v_operation_id;

  if found then
    if v_receipt.request_hash <> v_request_hash then
      raise exception 'IDEMPOTENCY_MISMATCH';
    end if;
    return pg_catalog.jsonb_build_object(
      'schemaVersion', 1,
      'status', 'applied',
      'idempotentReplay', true,
      'importedBoardIds', '[]'::jsonb,
      'skippedBoards', '[]'::jsonb
    );
  end if;

  select
    count(*) filter (where tb.kind = 'list')::integer,
    count(*) filter (where tb.kind = 'template')::integer
  into
    v_active_lists,
    v_active_templates
  from public.tier_boards tb
  where tb.owner_id = v_user_id
    and tb.deleted_at is null;

  for v_board_elem in select value from pg_catalog.jsonb_array_elements(v_boards)
  loop
    v_skip_reason := null;
    begin
      v_board_id := (v_board_elem ->> 'boardId')::uuid;
    exception when others then
      v_board_id := null;
    end;
    v_kind := v_board_elem ->> 'kind';

    if v_board_id is null or v_kind is null or v_kind not in ('list', 'template') then
      raise exception 'INVALID_INPUT: guestBoard';
    end if;

    if exists (select 1 from public.tier_boards tb where tb.id = v_board_id) then
      v_skipped := v_skipped || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('boardId', v_board_id, 'reason', 'ALREADY_EXISTS')
      );
      continue;
    end if;

    if (v_kind = 'list' and v_active_lists >= 50) or (v_kind = 'template' and v_active_templates >= 20) then
      v_skipped := v_skipped || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('boardId', v_board_id, 'reason', 'LIMIT_REACHED')
      );
      continue;
    end if;

    v_title := mangux_internal.normalize_and_validate_tier_text(v_board_elem ->> 'title', 1, 80, 'title');
    v_description := mangux_internal.normalize_and_validate_tier_text(coalesce(v_board_elem ->> 'description', ''), 0, 500, 'description');
    v_tiers := coalesce(v_board_elem -> 'tiers', '[]'::jsonb);
    v_items := coalesce(v_board_elem -> 'items', '[]'::jsonb);
    v_tier_count := pg_catalog.jsonb_array_length(v_tiers);
    v_item_count := pg_catalog.jsonb_array_length(v_items);

    if v_tier_count < 1 or v_tier_count > 20 or v_item_count > 150 then
      v_skipped := v_skipped || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('boardId', v_board_id, 'reason', 'LIMIT_REACHED')
      );
      continue;
    end if;

    v_tier_ids := '{}'::uuid[];
    v_norm_tiers := '[]'::jsonb;
    for v_tier_elem in select value from pg_catalog.jsonb_array_elements(v_tiers)
    loop
      v_tier_id := (v_tier_elem ->> 'id')::uuid;
      v_tier_pos := (v_tier_elem ->> 'position')::integer;
      v_tier_label := mangux_internal.normalize_and_validate_tier_text(v_tier_elem ->> 'label', 1, 24, 'tierLabel');
      v_tier_color := v_tier_elem ->> 'colorKey';
      if v_tier_id is null
        or v_tier_pos is null
        or v_tier_pos < 0
        or v_tier_pos >= 20
        or v_tier_color not in ('crimson', 'coral', 'amber', 'emerald', 'sky', 'indigo', 'violet', 'slate')
      then
        raise exception 'INVALID_INPUT: guestTier';
      end if;
      v_tier_ids := pg_catalog.array_append(v_tier_ids, v_tier_id);
      v_norm_tiers := v_norm_tiers || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'id', v_tier_id,
          'label', v_tier_label,
          'colorKey', v_tier_color,
          'position', v_tier_pos
        )
      );
    end loop;

    v_norm_items := '[]'::jsonb;
    v_ord := 0;
    for v_item_elem in select value from pg_catalog.jsonb_array_elements(v_items)
    loop
      v_ord := v_ord + 1;
      v_item_id := (v_item_elem ->> 'id')::uuid;
      v_item_tier_id := case when (v_item_elem ->> 'tierId') is null then null else (v_item_elem ->> 'tierId')::uuid end;
      v_item_pos := (v_item_elem ->> 'position')::integer;
      v_raw_media_id_text := v_item_elem ->> 'mediaId';

      if v_kind = 'template' and v_item_tier_id is not null then
        raise exception 'INVALID_INPUT: guestTemplateItemTier';
      end if;
      if v_item_tier_id is not null and not (v_item_tier_id = any(v_tier_ids)) then
        raise exception 'INVALID_INPUT: guestItemTierNotFound';
      end if;

      if v_raw_media_id_text is null then
        v_skip_reason := 'MISSING_MEDIA_MAPPING';
        exit;
      end if;

      if v_manual_map ? v_raw_media_id_text then
        v_mapped_media_id_text := v_manual_map ->> v_raw_media_id_text;
      else
        v_mapped_media_id_text := v_raw_media_id_text;
      end if;

      begin
        v_raw_media_id := v_mapped_media_id_text::uuid;
      exception when others then
        v_skip_reason := 'MISSING_MEDIA_MAPPING';
        exit;
      end;

      v_canon_media_id := mangux_internal.resolve_canonical_media_id(v_raw_media_id);
      select m.is_manual, m.owner_user_id
      into v_media_manual, v_media_owner
      from public.media m
      where m.id = v_canon_media_id;

      if not found or (v_media_manual and v_media_owner is distinct from v_user_id) then
        v_skip_reason := 'MISSING_MEDIA_MAPPING';
        exit;
      end if;

      v_norm_items := v_norm_items || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'id', v_item_id,
          'tierId', v_item_tier_id,
          'position', v_item_pos,
          'mediaId', v_canon_media_id,
          'ord', v_ord
        )
      );
    end loop;

    if v_skip_reason is not null then
      v_skipped := v_skipped || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('boardId', v_board_id, 'reason', v_skip_reason)
      );
      continue;
    end if;

    insert into public.tier_boards (
      id,
      owner_id,
      kind,
      title,
      description,
      revision,
      draft_revision
    ) values (
      v_board_id,
      v_user_id,
      v_kind,
      v_title,
      v_description,
      1,
      1
    );

    insert into public.tier_rows (board_id, id, label, color_key, position)
    select
      v_board_id,
      (t ->> 'id')::uuid,
      t ->> 'label',
      t ->> 'colorKey',
      (pg_catalog.row_number() over (order by (t ->> 'position')::integer asc) - 1)::integer
    from pg_catalog.jsonb_array_elements(v_norm_tiers) t;

    if pg_catalog.jsonb_array_length(v_norm_items) > 0 then
      with parsed_items as (
        select
          (elem ->> 'id')::uuid as item_id,
          case when (elem ->> 'tierId') is null then null else (elem ->> 'tierId')::uuid end as tier_id,
          (elem ->> 'position')::integer as raw_pos,
          (elem ->> 'mediaId')::uuid as media_id,
          (elem ->> 'ord')::integer as ord
        from pg_catalog.jsonb_array_elements(v_norm_items) elem
      ),
      ranked as (
        select
          pi.*,
          tr.position as tier_pos,
          pg_catalog.row_number() over (
            partition by pi.media_id
            order by tr.position asc nulls last, pi.raw_pos asc, pi.ord asc
          ) as media_rank
        from parsed_items pi
        left join public.tier_rows tr on tr.board_id = v_board_id and tr.id = pi.tier_id
      ),
      deduped as (
        select
          r.item_id,
          r.tier_id,
          r.media_id,
          (pg_catalog.row_number() over (
            partition by r.tier_id
            order by r.raw_pos asc, r.ord asc
          ) - 1)::integer as dense_pos
        from ranked r
        where r.media_rank = 1
      )
      insert into public.tier_items (board_id, id, tier_id, position, media_id)
      select v_board_id, d.item_id, d.tier_id, d.dense_pos, d.media_id
      from deduped d;
    end if;

    if v_kind = 'list' then
      v_active_lists := v_active_lists + 1;
    else
      v_active_templates := v_active_templates + 1;
    end if;
    v_imported_ids := pg_catalog.array_append(v_imported_ids, v_board_id);
  end loop;

  insert into public.tier_mutation_receipts (
    owner_id,
    operation_id,
    board_id,
    request_hash,
    operation_type,
    applied_revision
  ) values (
    v_user_id,
    v_operation_id,
    coalesce(v_imported_ids[1], v_operation_id),
    v_request_hash,
    'import_guest',
    1
  );

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'status', 'applied',
    'idempotentReplay', false,
    'importedBoardIds', pg_catalog.to_jsonb(v_imported_ids),
    'skippedBoards', v_skipped
  );
end;
$$;

revoke all on function public.import_guest_tier_boards(jsonb) from public, anon;
grant execute on function public.import_guest_tier_boards(jsonb) to authenticated, service_role;

create or replace function public.set_profile_tier_pins(p_board_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_deduped_ids uuid[];
  v_eligible_count integer := 0;
  v_board_id uuid;
  v_pos integer := 0;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  with raw_ids as (
    select val as board_id, ord
    from pg_catalog.unnest(coalesce(p_board_ids, '{}'::uuid[])) with ordinality as t(val, ord)
    where val is not null
  ),
  deduped as (
    select board_id, min(ord) as first_ord
    from raw_ids
    group by board_id
  )
  select coalesce(pg_catalog.array_agg(board_id order by first_ord asc), '{}'::uuid[])
  into v_deduped_ids
  from deduped;

  if coalesce(pg_catalog.array_length(v_deduped_ids, 1), 0) > 3 then
    raise exception 'LIMIT_REACHED';
  end if;

  perform mangux_internal.lock_tier_owner(v_user_id);

  if coalesce(pg_catalog.array_length(v_deduped_ids, 1), 0) > 0 then
    select count(*)::integer
    into v_eligible_count
    from public.tier_boards tb
    join public.tier_publications tp on tp.board_id = tb.id
    left join public.tier_moderation tm on tm.board_id = tb.id
    where tb.id = any(v_deduped_ids)
      and tb.owner_id = v_user_id
      and tb.deleted_at is null
      and (tm.board_id is null or tm.status <> 'removed');

    if v_eligible_count <> pg_catalog.array_length(v_deduped_ids, 1) then
      raise exception 'INVALID_INPUT: ineligiblePinBoard';
    end if;
  end if;

  delete from public.tier_profile_pins where owner_id = v_user_id;

  foreach v_board_id in array v_deduped_ids
  loop
    insert into public.tier_profile_pins (owner_id, board_id, position)
    values (v_user_id, v_board_id, v_pos);
    v_pos := v_pos + 1;
  end loop;

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'pinnedBoardIds', pg_catalog.to_jsonb(v_deduped_ids)
  );
end;
$$;

revoke all on function public.set_profile_tier_pins(uuid[]) from public, anon;
grant execute on function public.set_profile_tier_pins(uuid[]) to authenticated, service_role;

create or replace function public.get_public_tier_board(
  p_share_id uuid,
  p_expected_kind text,
  p_locale text default 'tr',
  p_viewer_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_locale text;
  v_pub public.tier_publications%rowtype;
  v_board public.tier_boards%rowtype;
  v_is_removed boolean := false;
  v_is_blocked boolean := false;
  v_tiers jsonb;
  v_items jsonb := '[]'::jsonb;
  v_pool_items jsonb := '[]'::jsonb;
  v_attributions jsonb := '[]'::jsonb;
  v_raw_card_count integer := 0;
  v_filtered_card_count integer := 0;
  v_cloneable_media_ids uuid[] := '{}'::uuid[];
  v_copy_version text;
begin
  if pg_catalog.current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  if p_share_id is null or p_expected_kind is null or p_expected_kind not in ('list', 'template') then
    return null;
  end if;

  v_locale := pg_catalog.lower(coalesce(nullif(pg_catalog.btrim(p_locale), ''), 'tr'));

  select *
  into v_pub
  from public.tier_publications tp
  where tp.share_id = p_share_id;

  if not found then
    return null;
  end if;

  select *
  into v_board
  from public.tier_boards tb
  where tb.id = v_pub.board_id;

  if not found
    or v_board.deleted_at is not null
    or v_board.kind <> p_expected_kind
    or not public.is_active_account(v_board.owner_id)
  then
    return null;
  end if;

  select exists (
    select 1
    from public.tier_moderation tm
    where tm.board_id = v_board.id
      and tm.status = 'removed'
  )
  into v_is_removed;

  if v_is_removed then
    return null;
  end if;

  if p_viewer_id is not null then
    select exists (
      select 1
      from public.tier_author_blocks ab
      where (ab.blocker_id = p_viewer_id and ab.blocked_id = v_board.owner_id)
        or (ab.blocker_id = v_board.owner_id and ab.blocked_id = p_viewer_id)
    )
    into v_is_blocked;

    if v_is_blocked then
      return null;
    end if;
  end if;

  v_tiers := coalesce(v_pub.snapshot -> 'tiers', '[]'::jsonb);

  if p_expected_kind = 'list' then
    v_raw_card_count := pg_catalog.jsonb_array_length(coalesce(v_pub.snapshot -> 'items', '[]'::jsonb));

    with raw_cards as (
      select
        (elem ->> 'mediaId')::uuid as raw_media_id,
        (elem ->> 'tierPosition')::integer as tier_position,
        (elem ->> 'position')::integer as raw_position,
        ord
      from pg_catalog.jsonb_array_elements(coalesce(v_pub.snapshot -> 'items', '[]'::jsonb)) with ordinality as t(elem, ord)
    ),
    live_cards as (
      select
        mangux_internal.resolve_canonical_media_id(rc.raw_media_id) as media_id,
        rc.tier_position,
        rc.raw_position,
        rc.ord,
        m,
        pp
      from raw_cards rc
      left join public.media m on m.id = mangux_internal.resolve_canonical_media_id(rc.raw_media_id)
      left join public.provider_policy pp on pp.provider = m.provider
      where m.id is not null
        and mangux_internal.is_media_tier_public_text_eligible(m, pp)
    ),
    numbered as (
      select
        lc.media_id,
        mangux_internal.resolve_localized_media_title(lc.m, v_locale) as title,
        (lc.m).kind as kind,
        case
          when mangux_internal.is_media_tier_public_poster_eligible(lc.m, lc.pp) then (lc.m).poster_url
          else null
        end as poster_url,
        lc.tier_position,
        (pg_catalog.row_number() over (partition by lc.tier_position order by lc.raw_position asc, lc.ord asc) - 1)::integer as dense_pos,
        coalesce(nullif((lc.pp).attribution_text, ''), nullif((lc.m).attribution, '')) as attr_text
      from live_cards lc
    )
    select
      count(*)::integer,
      coalesce(
        pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'mediaId', n.media_id,
            'title', n.title,
            'kind', n.kind,
            'posterUrl', n.poster_url,
            'tierPosition', n.tier_position,
            'position', n.dense_pos
          )
          order by n.tier_position asc, n.dense_pos asc
        ),
        '[]'::jsonb
      ),
      coalesce(
        pg_catalog.jsonb_agg(distinct n.attr_text) filter (where n.attr_text is not null),
        '[]'::jsonb
      )
    into
      v_filtered_card_count,
      v_items,
      v_attributions
    from numbered n;

    return pg_catalog.jsonb_build_object(
      'schemaVersion', 1,
      'shareId', v_pub.share_id,
      'kind', 'list',
      'version', v_pub.version,
      'title', coalesce(v_pub.snapshot ->> 'title', v_board.title),
      'description', coalesce(v_pub.snapshot ->> 'description', ''),
      'tiers', v_tiers,
      'items', v_items,
      'attributions', v_attributions,
      'publishedAt', v_pub.published_at,
      'allCardsFiltered', (v_raw_card_count > 0 and v_filtered_card_count = 0) or (v_filtered_card_count = 0)
    );
  end if;

  v_raw_card_count := pg_catalog.jsonb_array_length(coalesce(v_pub.snapshot -> 'poolItems', '[]'::jsonb));

  with raw_cards as (
    select
      (elem ->> 'mediaId')::uuid as raw_media_id,
      (elem ->> 'position')::integer as raw_position,
      ord
    from pg_catalog.jsonb_array_elements(coalesce(v_pub.snapshot -> 'poolItems', '[]'::jsonb)) with ordinality as t(elem, ord)
  ),
  live_cards as (
    select
      mangux_internal.resolve_canonical_media_id(rc.raw_media_id) as media_id,
      rc.raw_position,
      rc.ord,
      m,
      pp
    from raw_cards rc
    left join public.media m on m.id = mangux_internal.resolve_canonical_media_id(rc.raw_media_id)
    left join public.provider_policy pp on pp.provider = m.provider
    where m.id is not null
      and mangux_internal.is_media_tier_public_text_eligible(m, pp)
  ),
  numbered as (
    select
      lc.media_id,
      mangux_internal.resolve_localized_media_title(lc.m, v_locale) as title,
      (lc.m).kind as kind,
      case
        when mangux_internal.is_media_tier_public_poster_eligible(lc.m, lc.pp) then (lc.m).poster_url
        else null
      end as poster_url,
      (pg_catalog.row_number() over (order by lc.raw_position asc, lc.ord asc) - 1)::integer as dense_pos,
      mangux_internal.is_media_tier_clone_eligible(lc.m, lc.pp) as is_cloneable,
      coalesce(nullif((lc.pp).attribution_text, ''), nullif((lc.m).attribution, '')) as attr_text
    from live_cards lc
  )
  select
    count(*)::integer,
    coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'mediaId', n.media_id,
          'title', n.title,
          'kind', n.kind,
          'posterUrl', n.poster_url,
          'position', n.dense_pos
        )
        order by n.dense_pos asc
      ),
      '[]'::jsonb
    ),
    coalesce(
      array(
        select n2.media_id
        from numbered n2
        where n2.is_cloneable = true
        order by n2.dense_pos asc
      ),
      '{}'::uuid[]
    ),
    coalesce(
      pg_catalog.jsonb_agg(distinct n.attr_text) filter (where n.attr_text is not null),
      '[]'::jsonb
    )
  into
    v_filtered_card_count,
    v_pool_items,
    v_cloneable_media_ids,
    v_attributions
  from numbered n;

  v_copy_version := v_pub.version::text || '-' || pg_catalog.substr(
    pg_catalog.encode(
      pg_catalog.sha256(
        pg_catalog.convert_to(
          coalesce(pg_catalog.array_to_string(v_cloneable_media_ids, ','), ''),
          'UTF8'
        )
      ),
      'hex'
    ),
    1,
    16
  );

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'shareId', v_pub.share_id,
    'kind', 'template',
    'version', v_pub.version,
    'copyVersion', v_copy_version,
    'title', coalesce(v_pub.snapshot ->> 'title', v_board.title),
    'description', coalesce(v_pub.snapshot ->> 'description', ''),
    'tiers', v_tiers,
    'poolItems', v_pool_items,
    'attributions', v_attributions,
    'publishedAt', v_pub.published_at,
    'allCardsFiltered', (v_raw_card_count > 0 and v_filtered_card_count = 0)
  );
end;
$$;

revoke all on function public.get_public_tier_board(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.get_public_tier_board(uuid, text, text, uuid) to service_role;

create or replace function public.report_public_tier_board(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share_id uuid;
  v_reporter_key text;
  v_reason_code text;
  v_operation_id uuid;
  v_existing public.tier_reports%rowtype;
  v_pub public.tier_publications%rowtype;
  v_board public.tier_boards%rowtype;
  v_is_removed boolean := false;
  v_inserted public.tier_reports%rowtype;
begin
  if pg_catalog.current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' then
    raise exception 'INVALID_INPUT: payload';
  end if;

  begin
    v_share_id := (p_payload ->> 'shareId')::uuid;
    v_operation_id := (p_payload ->> 'operationId')::uuid;
  exception when others then
    raise exception 'INVALID_INPUT: identifiers';
  end;

  v_reporter_key := pg_catalog.btrim(coalesce(p_payload ->> 'reporterKey', ''));
  v_reason_code := p_payload ->> 'reasonCode';

  if v_share_id is null
    or v_operation_id is null
    or pg_catalog.char_length(v_reporter_key) = 0
    or v_reason_code is null
    or v_reason_code not in ('spam', 'harassment', 'hate', 'nsfw', 'impersonation', 'copyright', 'other')
  then
    raise exception 'INVALID_INPUT: reportPayload';
  end if;

  select *
  into v_existing
  from public.tier_reports tr
  where tr.reporter_key = v_reporter_key
    and tr.operation_id = v_operation_id;

  if found then
    return pg_catalog.jsonb_build_object(
      'schemaVersion', 1,
      'found', true,
      'reportId', v_existing.id,
      'status', v_existing.status,
      'idempotentReplay', true
    );
  end if;

  select *
  into v_pub
  from public.tier_publications tp
  where tp.share_id = v_share_id;

  if not found then
    return pg_catalog.jsonb_build_object('schemaVersion', 1, 'found', false);
  end if;

  select *
  into v_board
  from public.tier_boards tb
  where tb.id = v_pub.board_id;

  if not found
    or v_board.deleted_at is not null
    or not public.is_active_account(v_board.owner_id)
  then
    return pg_catalog.jsonb_build_object('schemaVersion', 1, 'found', false);
  end if;

  select exists (
    select 1
    from public.tier_moderation tm
    where tm.board_id = v_board.id
      and tm.status = 'removed'
  )
  into v_is_removed;

  if v_is_removed then
    return pg_catalog.jsonb_build_object('schemaVersion', 1, 'found', false);
  end if;

  insert into public.tier_reports (
    reporter_key,
    board_id,
    publication_version,
    reason_code,
    status,
    operation_id
  ) values (
    v_reporter_key,
    v_board.id,
    v_pub.version,
    v_reason_code,
    'open',
    v_operation_id
  )
  on conflict (reporter_key, operation_id) do nothing
  returning * into v_inserted;

  if v_inserted.id is null then
    select *
    into v_existing
    from public.tier_reports tr
    where tr.reporter_key = v_reporter_key
      and tr.operation_id = v_operation_id;
    return pg_catalog.jsonb_build_object(
      'schemaVersion', 1,
      'found', true,
      'reportId', v_existing.id,
      'status', v_existing.status,
      'idempotentReplay', true
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'found', true,
    'reportId', v_inserted.id,
    'status', v_inserted.status,
    'idempotentReplay', false
  );
end;
$$;

revoke all on function public.report_public_tier_board(jsonb) from public, anon, authenticated;
grant execute on function public.report_public_tier_board(jsonb) to service_role;

create or replace function public.block_tier_author_by_share(p_share_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_owner_id uuid;
  v_board_id uuid;
  v_is_removed boolean := false;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_share_id is null then
    raise exception 'INVALID_INPUT: shareId';
  end if;

  select tb.id, tb.owner_id
  into v_board_id, v_owner_id
  from public.tier_publications tp
  join public.tier_boards tb on tb.id = tp.board_id
  where tp.share_id = p_share_id
    and tb.deleted_at is null
    and public.is_active_account(tb.owner_id);

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  select exists (
    select 1
    from public.tier_moderation tm
    where tm.board_id = v_board_id
      and tm.status = 'removed'
  )
  into v_is_removed;

  if v_is_removed then
    raise exception 'NOT_FOUND';
  end if;

  if v_owner_id = v_user_id then
    raise exception 'INVALID_INPUT: cannotBlockSelf';
  end if;

  insert into public.tier_author_blocks (blocker_id, blocked_id)
  values (v_user_id, v_owner_id)
  on conflict (blocker_id, blocked_id) do nothing;

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'blocked', true
  );
end;
$$;

revoke all on function public.block_tier_author_by_share(uuid) from public, anon;
grant execute on function public.block_tier_author_by_share(uuid) to authenticated, service_role;

create or replace function public.unblock_tier_author(p_blocked_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_blocked_id is null then
    raise exception 'INVALID_INPUT: blockedId';
  end if;

  delete from public.tier_author_blocks
  where blocker_id = v_user_id
    and blocked_id = p_blocked_id;

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'unblocked', true
  );
end;
$$;

revoke all on function public.unblock_tier_author(uuid) from public, anon;
grant execute on function public.unblock_tier_author(uuid) to authenticated, service_role;

create or replace function public.moderate_tier_board(
  p_board_id uuid,
  p_status text,
  p_reason_code text,
  p_actor text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text;
begin
  if pg_catalog.current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
    and current_user <> 'postgres'
    and current_user <> 'service_role'
  then
    raise exception 'FORBIDDEN_SERVICE_ROLE_REQUIRED';
  end if;

  v_actor := pg_catalog.btrim(coalesce(p_actor, ''));
  if p_board_id is null
    or p_status is null
    or p_status not in ('active', 'removed', 'restored')
    or pg_catalog.char_length(v_actor) = 0
  then
    raise exception 'INVALID_INPUT: moderationPayload';
  end if;

  if not exists (select 1 from public.tier_boards tb where tb.id = p_board_id) then
    raise exception 'NOT_FOUND';
  end if;

  insert into public.tier_moderation (
    board_id,
    status,
    reason_code,
    decided_at,
    decided_by,
    updated_at
  ) values (
    p_board_id,
    p_status,
    p_reason_code,
    pg_catalog.now(),
    v_actor,
    pg_catalog.now()
  )
  on conflict (board_id) do update
    set status = excluded.status,
        reason_code = excluded.reason_code,
        decided_at = excluded.decided_at,
        decided_by = excluded.decided_by,
        updated_at = excluded.updated_at;

  insert into public.tier_moderation_audit (
    board_id,
    status,
    reason_code,
    decided_by,
    decided_at
  ) values (
    p_board_id,
    p_status,
    p_reason_code,
    v_actor,
    pg_catalog.now()
  );

  if p_status = 'removed' then
    delete from public.tier_profile_pins where board_id = p_board_id;
    delete from public.tier_publications where board_id = p_board_id;
  end if;

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'boardId', p_board_id,
    'status', p_status,
    'reasonCode', p_reason_code,
    'decidedBy', v_actor
  );
end;
$$;

revoke all on function public.moderate_tier_board(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.moderate_tier_board(uuid, text, text, text) to service_role;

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
    'updatedTierPublicationCount', v_updated_tier_pubs
  );
end;
$$;

revoke all on function public.purge_provider_content(text, integer) from public, anon, authenticated;
grant execute on function public.purge_provider_content(text, integer) to service_role;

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
  v_pinned_tiers jsonb;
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

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'shareId', sub.share_id,
        'kind', sub.kind,
        'title', sub.title,
        'version', sub.version,
        'position', sub.position
      )
      order by sub.position asc
    ),
    '[]'::jsonb
  )
  into v_pinned_tiers
  from (
    select
      tp.share_id,
      tb.kind,
      coalesce(tp.snapshot ->> 'title', tb.title) as title,
      tp.version,
      tpp.position
    from public.tier_profile_pins tpp
    join public.tier_boards tb on tb.id = tpp.board_id
    join public.tier_publications tp on tp.board_id = tb.id
    left join public.tier_moderation tm on tm.board_id = tb.id
    where tpp.owner_id = v_profile.id
      and tb.deleted_at is null
      and (tm.board_id is null or tm.status <> 'removed')
    order by tpp.position asc
    limit 3
  ) sub;

  return jsonb_build_object(
    'handle', v_profile.normalized_handle,
    'displayName', v_profile.display_name,
    'bio', v_profile.bio,
    'avatarUrl', v_profile.public_avatar_url,
    'showStats', v_profile.show_stats,
    'showShowcase', v_profile.show_showcase,
    'showcaseItems', v_showcase,
    'pinnedTierBoards', v_pinned_tiers,
    'stats', v_stats,
    'attributions', v_attributions,
    'updatedAt', v_profile.updated_at
  );
end;
$$;

grant execute on function public.get_public_profile_by_handle(text, text) to anon, authenticated, service_role;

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
  v_tier_boards jsonb;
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

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'boardId', tb.id,
        'kind', tb.kind,
        'title', tb.title,
        'description', tb.description,
        'revision', tb.revision,
        'draftRevision', tb.draft_revision,
        'createdAt', tb.created_at,
        'updatedAt', tb.updated_at,
        'pinPosition', tpp.position,
        'tiers', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'id', tr.id,
                'label', tr.label,
                'colorKey', tr.color_key,
                'position', tr.position
              )
              order by tr.position asc
            )
            from public.tier_rows tr
            where tr.board_id = tb.id
          ),
          '[]'::jsonb
        ),
        'items', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'id', ti.id,
                'tierId', ti.tier_id,
                'position', ti.position,
                'mediaId', ti.media_id
              )
              order by ti.position asc
            )
            from public.tier_items ti
            where ti.board_id = tb.id
          ),
          '[]'::jsonb
        ),
        'publication', (
          select jsonb_build_object(
            'shareId', tp.share_id,
            'version', tp.version,
            'draftRevision', tp.draft_revision,
            'publishedAt', tp.published_at
          )
          from public.tier_publications tp
          where tp.board_id = tb.id
        )
      )
      order by tb.updated_at desc
    ),
    '[]'::jsonb
  )
  into v_tier_boards
  from public.tier_boards tb
  left join public.tier_profile_pins tpp on tpp.owner_id = tb.owner_id and tpp.board_id = tb.id
  where tb.owner_id = p_user_id
    and tb.deleted_at is null;

  return jsonb_build_object(
    'profile', v_profile,
    'preferences', v_preferences,
    'entries', v_entries,
    'unitProgress', v_unit_progress,
    'manualMedia', v_manual_media,
    'stats', v_stats,
    'tierBoards', v_tier_boards
  );
end;
$$;

revoke all on function public.get_user_export_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.get_user_export_snapshot(uuid) to service_role;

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

  delete from public.tier_profile_pins
  where owner_id = v_user_id;

  delete from public.tier_publications tp
  using public.tier_boards tb
  where tp.board_id = tb.id
    and tb.owner_id = v_user_id;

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
    delete from public.tier_profile_pins where owner_id = v_rec.deleted_user_id;
    delete from public.tier_author_blocks where blocker_id = v_rec.deleted_user_id or blocked_id = v_rec.deleted_user_id;
    delete from public.tier_mutation_receipts where owner_id = v_rec.deleted_user_id;
    delete from public.tier_boards where owner_id = v_rec.deleted_user_id;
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
