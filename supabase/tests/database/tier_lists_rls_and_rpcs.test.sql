begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;

select plan(50);

create temp table pg_temp.tier_results (
  step_key text primary key,
  payload jsonb not null
);

grant all on table pg_temp.tier_results to anon, authenticated, service_role;

insert into auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
) values
  (
    '10000000-0000-4000-8000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'tier-owner-a@mangux.test',
    crypt('pw-a', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    '10000000-0000-4000-8000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'tier-owner-b@mangux.test',
    crypt('pw-b', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  );

insert into public.profiles (
  id,
  handle,
  normalized_handle,
  display_name,
  visibility
) values (
  '10000000-0000-4000-8000-000000000001',
  'tier_alpha',
  'tier_alpha',
  'Tier Alpha',
  'public'
);

insert into public.media (
  id,
  kind,
  tracking_format,
  original_title,
  titles,
  poster_url,
  provider,
  is_manual,
  owner_user_id,
  is_tombstoned,
  policy_version,
  expires_at
) values
  (
    '20000000-0000-4000-8000-000000000001',
    'anime',
    'episode',
    'Prototype Anime One',
    '{"tr":"Prototip Anime 1","en":"Prototype Anime 1"}'::jsonb,
    'https://cdn.mangux.app/p1.jpg',
    'prototype',
    false,
    null,
    false,
    1,
    null
  ),
  (
    '20000000-0000-4000-8000-000000000002',
    'movie',
    'movie',
    'Prototype Movie Two',
    '{"tr":"Prototip Film 2","en":"Prototype Movie 2"}'::jsonb,
    'https://cdn.mangux.app/p2.jpg',
    'prototype',
    false,
    null,
    false,
    1,
    null
  ),
  (
    '20000000-0000-4000-8000-000000000003',
    'movie',
    'movie',
    'Merged Source Movie',
    '{"en":"Merged Source Movie"}'::jsonb,
    null,
    'prototype',
    false,
    null,
    false,
    1,
    null
  ),
  (
    '20000000-0000-4000-8000-000000000004',
    'manga',
    'chapter',
    'Owner A Manual Manga',
    '{"en":"Owner A Manual Manga"}'::jsonb,
    null,
    'manual',
    true,
    '10000000-0000-4000-8000-000000000001',
    false,
    1,
    null
  ),
  (
    '20000000-0000-4000-8000-000000000005',
    'manga',
    'chapter',
    'Owner B Manual Manga',
    '{"en":"Owner B Manual Manga"}'::jsonb,
    null,
    'manual',
    true,
    '10000000-0000-4000-8000-000000000002',
    false,
    1,
    null
  ),
  (
    '20000000-0000-4000-8000-000000000006',
    'series',
    'episode',
    'Disabled Provider Series',
    '{"en":"Disabled Provider Series"}'::jsonb,
    'https://image.tmdb.org/t/p/w500/x.jpg',
    'kitsu',
    false,
    null,
    false,
    1,
    now() + interval '1 day'
  );

update public.media
set merged_into_media_id = '20000000-0000-4000-8000-000000000001'
where id = '20000000-0000-4000-8000-000000000003';

-- 1. Anon and direct DML isolation
set local role anon;
select throws_ok(
  $$select * from public.tier_boards$$,
  '42501',
  null,
  'anon cannot select public.tier_boards'
);
select throws_ok(
  $$select * from public.tier_publications$$,
  '42501',
  null,
  'anon cannot select public.tier_publications'
);
select throws_ok(
  $$select public.get_tier_board_manifest()$$,
  '42501',
  null,
  'anon cannot execute get_tier_board_manifest'
);

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';

select throws_ok(
  $$insert into public.tier_boards (id, owner_id, kind, title) values ('30000000-0000-4000-8000-000000000099', '10000000-0000-4000-8000-000000000001', 'list', 'Direct')$$,
  '42501',
  null,
  'authenticated cannot insert directly into tier_boards'
);
select throws_ok(
  $$select * from public.tier_publications$$,
  '42501',
  null,
  'authenticated cannot select directly from tier_publications'
);
select throws_ok(
  $$select * from public.tier_mutation_receipts$$,
  '42501',
  null,
  'authenticated cannot select directly from tier_mutation_receipts'
);
select throws_ok(
  $$select * from public.tier_moderation$$,
  '42501',
  null,
  'authenticated cannot select directly from tier_moderation'
);
select throws_ok(
  $$select public.get_public_tier_board('11111111-1111-4111-8111-111111111111'::uuid, 'list', 'tr', null)$$,
  '42501',
  null,
  'authenticated cannot execute service_role get_public_tier_board'
);

-- 2. Save list with canonical merge dedup, manual item, and unranked item
insert into pg_temp.tier_results (step_key, payload)
values (
  'save_a_1',
  public.save_tier_board(
    jsonb_build_object(
      'schemaVersion', 1,
      'operationId', '40000000-0000-4000-8000-000000000001',
      'boardId', '30000000-0000-4000-8000-000000000001',
      'expectedRevision', 0,
      'kind', 'list',
      'title', '  My Anime List  ',
      'description', 'Top rankings',
      'tiers', jsonb_build_array(
        jsonb_build_object('id', '31000000-0000-4000-8000-000000000001', 'label', 'S', 'colorKey', 'crimson', 'position', 0),
        jsonb_build_object('id', '31000000-0000-4000-8000-000000000002', 'label', 'A', 'colorKey', 'amber', 'position', 1)
      ),
      'items', jsonb_build_array(
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000001', 'tierId', '31000000-0000-4000-8000-000000000001', 'position', 0, 'mediaId', '20000000-0000-4000-8000-000000000001'),
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000002', 'tierId', '31000000-0000-4000-8000-000000000002', 'position', 0, 'mediaId', '20000000-0000-4000-8000-000000000003'),
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000003', 'tierId', '31000000-0000-4000-8000-000000000002', 'position', 1, 'mediaId', '20000000-0000-4000-8000-000000000004'),
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000004', 'tierId', null, 'position', 0, 'mediaId', '20000000-0000-4000-8000-000000000002'),
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000005', 'tierId', '31000000-0000-4000-8000-000000000002', 'position', 2, 'mediaId', '20000000-0000-4000-8000-000000000006')
      )
    )
  )
);

select is(
  (select payload ->> 'status' from pg_temp.tier_results where step_key = 'save_a_1'),
  'applied',
  'save_tier_board creates new list board with applied status'
);
select is(
  (select jsonb_array_length(payload -> 'board' -> 'items') from pg_temp.tier_results where step_key = 'save_a_1'),
  4,
  'save_tier_board canonicalizes merged media_id and keeps highest placement'
);
select is(
  (select (public.save_tier_board(
    jsonb_build_object(
      'schemaVersion', 1,
      'operationId', '40000000-0000-4000-8000-000000000001',
      'boardId', '30000000-0000-4000-8000-000000000001',
      'expectedRevision', 0,
      'kind', 'list',
      'title', '  My Anime List  ',
      'description', 'Top rankings',
      'tiers', jsonb_build_array(
        jsonb_build_object('id', '31000000-0000-4000-8000-000000000001', 'label', 'S', 'colorKey', 'crimson', 'position', 0),
        jsonb_build_object('id', '31000000-0000-4000-8000-000000000002', 'label', 'A', 'colorKey', 'amber', 'position', 1)
      ),
      'items', jsonb_build_array(
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000001', 'tierId', '31000000-0000-4000-8000-000000000001', 'position', 0, 'mediaId', '20000000-0000-4000-8000-000000000001'),
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000002', 'tierId', '31000000-0000-4000-8000-000000000002', 'position', 0, 'mediaId', '20000000-0000-4000-8000-000000000003'),
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000003', 'tierId', '31000000-0000-4000-8000-000000000002', 'position', 1, 'mediaId', '20000000-0000-4000-8000-000000000004'),
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000004', 'tierId', null, 'position', 0, 'mediaId', '20000000-0000-4000-8000-000000000002'),
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000005', 'tierId', '31000000-0000-4000-8000-000000000002', 'position', 2, 'mediaId', '20000000-0000-4000-8000-000000000006')
      )
    )
  ) ->> 'idempotentReplay')::boolean),
  true,
  'save_tier_board replays identically for same operationId and payload'
);
select throws_ok(
  $$select public.save_tier_board(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000001', 'boardId', '30000000-0000-4000-8000-000000000001', 'expectedRevision', 0, 'kind', 'list', 'title', 'Changed Title', 'description', '', 'tiers', jsonb_build_array(jsonb_build_object('id', '31000000-0000-4000-8000-000000000001', 'label', 'S', 'colorKey', 'crimson', 'position', 0)), 'items', '[]'::jsonb))$$,
  'P0001',
  'IDEMPOTENCY_MISMATCH',
  'save_tier_board raises IDEMPOTENCY_MISMATCH on different payload with same operationId'
);
select is(
  (select public.save_tier_board(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000002', 'boardId', '30000000-0000-4000-8000-000000000001', 'expectedRevision', 99, 'kind', 'list', 'title', 'Conflict', 'description', '', 'tiers', jsonb_build_array(jsonb_build_object('id', '31000000-0000-4000-8000-000000000001', 'label', 'S', 'colorKey', 'crimson', 'position', 0)), 'items', '[]'::jsonb)) ->> 'status'),
  'conflict',
  'save_tier_board returns conflict on stale expectedRevision'
);
select throws_ok(
  $$select public.save_tier_board(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000003', 'boardId', '30000000-0000-4000-8000-000000000002', 'expectedRevision', 0, 'kind', 'list', 'title', 'Bad Manual', 'description', '', 'tiers', jsonb_build_array(jsonb_build_object('id', '31000000-0000-4000-8000-000000000011', 'label', 'S', 'colorKey', 'crimson', 'position', 0)), 'items', jsonb_build_array(jsonb_build_object('id', '32000000-0000-4000-8000-000000000011', 'tierId', '31000000-0000-4000-8000-000000000011', 'position', 0, 'mediaId', '20000000-0000-4000-8000-000000000005'))))$$,
  'P0001',
  'INELIGIBLE_MEDIA',
  'save_tier_board rejects other user manual media'
);
select throws_ok(
  $$select public.save_tier_board(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000004', 'boardId', '30000000-0000-4000-8000-000000000002', 'expectedRevision', 0, 'kind', 'list', 'title', 'Bad Placeholder', 'description', '', 'tiers', jsonb_build_array(jsonb_build_object('id', '31000000-0000-4000-8000-000000000011', 'label', 'S', 'colorKey', 'crimson', 'position', 0)), 'items', jsonb_build_array(jsonb_build_object('id', '32000000-0000-4000-8000-000000000012', 'tierId', '31000000-0000-4000-8000-000000000011', 'position', 0, 'mediaId', null))))$$,
  'P0001',
  'INELIGIBLE_MEDIA',
  'save_tier_board rejects newly fabricated null placeholder mediaId'
);

-- 3. Preview, Publish, Pin, Unpublish + Republish new shareId
insert into pg_temp.tier_results (step_key, payload)
values ('preview_a_1', public.preview_tier_publication('30000000-0000-4000-8000-000000000001'::uuid, 'tr'));

select ok(
  (
    select (payload ->> 'eligibleItemCount')::integer = 1
      and (payload ->> 'excludedManualCount')::integer = 1
      and (payload ->> 'excludedUnrankedCount')::integer = 1
      and (payload ->> 'excludedPolicyCount')::integer = 1
      and (payload ->> 'canPublish')::boolean = true
    from pg_temp.tier_results
    where step_key = 'preview_a_1'
  ),
  'preview_tier_publication filters manual, unranked, and disabled-provider items'
);

select throws_ok(
  $$select public.publish_tier_board(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000005', 'boardId', '30000000-0000-4000-8000-000000000001', 'expectedRevision', 1, 'previewFingerprint', 'stale-fingerprint', 'acceptedTerms', true, 'locale', 'tr'))$$,
  'P0001',
  'PREVIEW_CHANGED',
  'publish_tier_board rejects mismatched previewFingerprint with PREVIEW_CHANGED'
);

insert into pg_temp.tier_results (step_key, payload)
values (
  'publish_a_1',
  public.publish_tier_board(
    jsonb_build_object(
      'schemaVersion', 1,
      'operationId', '40000000-0000-4000-8000-000000000006',
      'boardId', '30000000-0000-4000-8000-000000000001',
      'expectedRevision', 1,
      'previewFingerprint', (select payload ->> 'previewFingerprint' from pg_temp.tier_results where step_key = 'preview_a_1'),
      'acceptedTerms', true,
      'locale', 'tr'
    )
  )
);

select is(
  (select (payload -> 'publication' ->> 'version')::integer from pg_temp.tier_results where step_key = 'publish_a_1'),
  1,
  'publish_tier_board creates first publication with version 1'
);

select is(
  (select jsonb_array_length(public.set_profile_tier_pins(array['30000000-0000-4000-8000-000000000001'::uuid]) -> 'pinnedBoardIds')),
  1,
  'set_profile_tier_pins pins published board'
);

select is(
  (select jsonb_array_length(public.get_public_profile_by_handle('tier_alpha', 'tr') -> 'pinnedTierBoards')),
  1,
  'get_public_profile_by_handle includes pinnedTierBoards'
);

insert into pg_temp.tier_results (step_key, payload)
values (
  'unpublish_a_1',
  public.unpublish_tier_board(
    jsonb_build_object(
      'schemaVersion', 1,
      'operationId', '40000000-0000-4000-8000-000000000007',
      'boardId', '30000000-0000-4000-8000-000000000001',
      'expectedShareId', (select payload -> 'publication' ->> 'shareId' from pg_temp.tier_results where step_key = 'publish_a_1')
    )
  )
);

select is(
  (select jsonb_array_length(public.get_public_profile_by_handle('tier_alpha', 'tr') -> 'pinnedTierBoards')),
  0,
  'unpublish_tier_board clears profile pin'
);

insert into pg_temp.tier_results (step_key, payload)
values ('preview_a_2', public.preview_tier_publication('30000000-0000-4000-8000-000000000001'::uuid, 'tr'));

insert into pg_temp.tier_results (step_key, payload)
values (
  'publish_a_2',
  public.publish_tier_board(
    jsonb_build_object(
      'schemaVersion', 1,
      'operationId', '40000000-0000-4000-8000-000000000008',
      'boardId', '30000000-0000-4000-8000-000000000001',
      'expectedRevision', 3,
      'previewFingerprint', (select payload ->> 'previewFingerprint' from pg_temp.tier_results where step_key = 'preview_a_2'),
      'acceptedTerms', true,
      'locale', 'tr'
    )
  )
);

select isnt(
  (select payload -> 'publication' ->> 'shareId' from pg_temp.tier_results where step_key = 'publish_a_2'),
  (select payload -> 'publication' ->> 'shareId' from pg_temp.tier_results where step_key = 'publish_a_1'),
  'republishing after unpublish generates a new shareId'
);

-- 4. Publish template by Owner A, read and clone by Owner B, then block and moderation
insert into pg_temp.tier_results (step_key, payload)
values (
  'save_tmpl_a',
  public.save_tier_board(
    jsonb_build_object(
      'schemaVersion', 1,
      'operationId', '40000000-0000-4000-8000-000000000009',
      'boardId', '30000000-0000-4000-8000-000000000010',
      'expectedRevision', 0,
      'kind', 'template',
      'title', 'Starter Template',
      'description', 'Use this template',
      'tiers', jsonb_build_array(
        jsonb_build_object('id', '31000000-0000-4000-8000-000000000021', 'label', 'Top', 'colorKey', 'emerald', 'position', 0)
      ),
      'items', jsonb_build_array(
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000021', 'tierId', null, 'position', 0, 'mediaId', '20000000-0000-4000-8000-000000000001'),
        jsonb_build_object('id', '32000000-0000-4000-8000-000000000022', 'tierId', null, 'position', 1, 'mediaId', '20000000-0000-4000-8000-000000000002')
      )
    )
  )
);

insert into pg_temp.tier_results (step_key, payload)
values ('preview_tmpl_a', public.preview_tier_publication('30000000-0000-4000-8000-000000000010'::uuid, 'tr'));

insert into pg_temp.tier_results (step_key, payload)
values (
  'publish_tmpl_a',
  public.publish_tier_board(
    jsonb_build_object(
      'schemaVersion', 1,
      'operationId', '40000000-0000-4000-8000-000000000010',
      'boardId', '30000000-0000-4000-8000-000000000010',
      'expectedRevision', 1,
      'previewFingerprint', (select payload ->> 'previewFingerprint' from pg_temp.tier_results where step_key = 'preview_tmpl_a'),
      'acceptedTerms', true,
      'locale', 'tr'
    )
  )
);

select is(
  (select jsonb_array_length(public.get_tier_board_manifest() -> 'boards')),
  2,
  'get_tier_board_manifest returns active boards for owner'
);

-- Service role reads public DTO + reports
set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local request.jwt.claims = '{"role":"service_role"}';

insert into pg_temp.tier_results (step_key, payload)
values (
  'public_list_dto',
  public.get_public_tier_board(
    (select (payload -> 'publication' ->> 'shareId')::uuid from pg_temp.tier_results where step_key = 'publish_a_2'),
    'list',
    'en',
    null
  )
);

select ok(
  (
    select payload ->> 'kind' = 'list'
      and jsonb_array_length(payload -> 'items') = 1
      and not (payload ? 'ownerId')
      and not (payload ? 'boardId')
    from pg_temp.tier_results
    where step_key = 'public_list_dto'
  ),
  'get_public_tier_board returns sanitized list DTO without internal IDs'
);

select is(
  public.get_public_tier_board(
    (select (payload -> 'publication' ->> 'shareId')::uuid from pg_temp.tier_results where step_key = 'publish_a_2'),
    'template',
    'en',
    null
  ),
  null,
  'get_public_tier_board returns null for wrong expected kind'
);

insert into pg_temp.tier_results (step_key, payload)
values (
  'public_tmpl_dto',
  public.get_public_tier_board(
    (select (payload -> 'publication' ->> 'shareId')::uuid from pg_temp.tier_results where step_key = 'publish_tmpl_a'),
    'template',
    'en',
    '10000000-0000-4000-8000-000000000002'::uuid
  )
);

select ok(
  (
    select payload ->> 'kind' = 'template'
      and jsonb_array_length(payload -> 'poolItems') = 2
      and length(payload ->> 'copyVersion') > 0
    from pg_temp.tier_results
    where step_key = 'public_tmpl_dto'
  ),
  'get_public_tier_board returns template DTO with copyVersion and poolItems'
);

insert into pg_temp.tier_results (step_key, payload)
values (
  'report_1',
  public.report_public_tier_board(
    jsonb_build_object(
      'shareId', (select payload -> 'publication' ->> 'shareId' from pg_temp.tier_results where step_key = 'publish_a_2'),
      'reporterKey', 'anon-hash-1',
      'reasonCode', 'spam',
      'operationId', '40000000-0000-4000-8000-000000000099'
    )
  )
);

select is(
  (select (payload ->> 'found')::boolean and not (payload ->> 'idempotentReplay')::boolean from pg_temp.tier_results where step_key = 'report_1'),
  true,
  'report_public_tier_board creates report'
);

select is(
  (select (public.report_public_tier_board(
    jsonb_build_object(
      'shareId', (select payload -> 'publication' ->> 'shareId' from pg_temp.tier_results where step_key = 'publish_a_2'),
      'reporterKey', 'anon-hash-1',
      'reasonCode', 'spam',
      'operationId', '40000000-0000-4000-8000-000000000099'
    )
  ) ->> 'idempotentReplay')::boolean),
  true,
  'report_public_tier_board replays idempotently'
);

-- Cross-board FK check as postgres
reset role;
select throws_ok(
  $$insert into public.tier_items (board_id, id, tier_id, position, media_id) values ('30000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000099', '31000000-0000-4000-8000-000000000021', 99, '20000000-0000-4000-8000-000000000005')$$,
  '23503',
  null,
  'cross-board tier_id FK rejects item referencing another board tier row'
);

-- Owner B clones template, imports guest boards, checks quota, blocks Owner A
set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';

select throws_ok(
  $$select public.get_tier_board('30000000-0000-4000-8000-000000000001'::uuid)$$,
  'P0001',
  'NOT_FOUND',
  'other user cannot read Owner A board via get_tier_board'
);

select throws_ok(
  $$select public.clone_public_tier_template(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000011', 'shareId', (select payload -> 'publication' ->> 'shareId' from pg_temp.tier_results where step_key = 'publish_tmpl_a'), 'copyVersion', 'stale-copy-version', 'newBoardId', '30000000-0000-4000-8000-000000000020'))$$,
  'P0001',
  'PREVIEW_CHANGED',
  'clone_public_tier_template raises PREVIEW_CHANGED on copyVersion mismatch'
);

insert into pg_temp.tier_results (step_key, payload)
values (
  'clone_b_1',
  public.clone_public_tier_template(
    jsonb_build_object(
      'schemaVersion', 1,
      'operationId', '40000000-0000-4000-8000-000000000012',
      'shareId', (select payload -> 'publication' ->> 'shareId' from pg_temp.tier_results where step_key = 'publish_tmpl_a'),
      'copyVersion', (select payload ->> 'copyVersion' from pg_temp.tier_results where step_key = 'public_tmpl_dto'),
      'newBoardId', '30000000-0000-4000-8000-000000000020'
    )
  )
);

select ok(
  (
    select payload ->> 'status' = 'applied'
      and payload -> 'board' ->> 'kind' = 'list'
      and jsonb_array_length(payload -> 'board' -> 'items') = 2
      and (payload -> 'board' -> 'items' -> 0 ->> 'tierId') is null
    from pg_temp.tier_results
    where step_key = 'clone_b_1'
  ),
  'clone_public_tier_template creates private list with pool items'
);

insert into pg_temp.tier_results (step_key, payload)
values (
  'import_b_1',
  public.import_guest_tier_boards(
    jsonb_build_object(
      'schemaVersion', 1,
      'operationId', '40000000-0000-4000-8000-000000000013',
      'manualMediaIdMap', jsonb_build_object('guest-manual-1', '20000000-0000-4000-8000-000000000005'),
      'boards', jsonb_build_array(
        jsonb_build_object(
          'boardId', '30000000-0000-4000-8000-000000000021',
          'kind', 'list',
          'title', 'Imported Guest List',
          'description', '',
          'tiers', jsonb_build_array(
            jsonb_build_object('id', '31000000-0000-4000-8000-000000000031', 'label', 'S', 'colorKey', 'sky', 'position', 0)
          ),
          'items', jsonb_build_array(
            jsonb_build_object('id', '32000000-0000-4000-8000-000000000031', 'tierId', '31000000-0000-4000-8000-000000000031', 'position', 0, 'mediaId', 'guest-manual-1')
          )
        ),
        jsonb_build_object(
          'boardId', '30000000-0000-4000-8000-000000000022',
          'kind', 'list',
          'title', 'Unmapped Guest List',
          'description', '',
          'tiers', jsonb_build_array(
            jsonb_build_object('id', '31000000-0000-4000-8000-000000000032', 'label', 'S', 'colorKey', 'sky', 'position', 0)
          ),
          'items', jsonb_build_array(
            jsonb_build_object('id', '32000000-0000-4000-8000-000000000032', 'tierId', '31000000-0000-4000-8000-000000000032', 'position', 0, 'mediaId', 'unmapped-manual')
          )
        )
      )
    )
  )
);

select ok(
  (
    select jsonb_array_length(payload -> 'importedBoardIds') = 1
      and jsonb_array_length(payload -> 'skippedBoards') = 1
    from pg_temp.tier_results
    where step_key = 'import_b_1'
  ),
  'import_guest_tier_boards imports mapped guest boards and skips unmapped boards'
);

select is(
  (select (public.block_tier_author_by_share(
    (select (payload -> 'publication' ->> 'shareId')::uuid from pg_temp.tier_results where step_key = 'publish_tmpl_a')
  ) ->> 'blocked')::boolean),
  true,
  'block_tier_author_by_share blocks template author'
);

select throws_ok(
  $$select public.clone_public_tier_template(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000014', 'shareId', (select payload -> 'publication' ->> 'shareId' from pg_temp.tier_results where step_key = 'publish_tmpl_a'), 'copyVersion', (select payload ->> 'copyVersion' from pg_temp.tier_results where step_key = 'public_tmpl_dto'), 'newBoardId', '30000000-0000-4000-8000-000000000023'))$$,
  'P0001',
  'NOT_FOUND',
  'blocked user cannot clone blocked author template'
);

set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local request.jwt.claims = '{"role":"service_role"}';

select is(
  public.get_public_tier_board(
    (select (payload -> 'publication' ->> 'shareId')::uuid from pg_temp.tier_results where step_key = 'publish_tmpl_a'),
    'template',
    'en',
    '10000000-0000-4000-8000-000000000002'::uuid
  ),
  null,
  'get_public_tier_board hides blocked author template for blocker'
);

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select (public.unblock_tier_author('10000000-0000-4000-8000-000000000001'::uuid) ->> 'unblocked')::boolean),
  true,
  'unblock_tier_author removes block'
);

-- 5. Quota enforcement (20 templates limit)
reset role;
insert into public.tier_boards (id, owner_id, kind, title)
select
  ('33000000-0000-4000-8000-' || lpad(gs::text, 12, '0'))::uuid,
  '10000000-0000-4000-8000-000000000002'::uuid,
  'template',
  'Quota Template ' || gs::text
from generate_series(1, 20) as gs;

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';

select throws_ok(
  $$select public.save_tier_board(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000015', 'boardId', '30000000-0000-4000-8000-000000000088', 'expectedRevision', 0, 'kind', 'template', 'title', 'Over Quota', 'description', '', 'tiers', jsonb_build_array(jsonb_build_object('id', '31000000-0000-4000-8000-000000000088', 'label', 'S', 'colorKey', 'crimson', 'position', 0)), 'items', '[]'::jsonb))$$,
  'P0001',
  'LIMIT_REACHED',
  'save_tier_board enforces 20 active templates quota'
);

-- 6. Moderation removal, live media purge, tombstone non-recreate, export, and account deletion
set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local request.jwt.claims = '{"role":"service_role"}';

select is(
  (select public.moderate_tier_board('30000000-0000-4000-8000-000000000010'::uuid, 'removed', 'spam', 'mod-1') ->> 'status'),
  'removed',
  'moderate_tier_board marks board removed'
);

select is(
  public.get_public_tier_board(
    (select (payload -> 'publication' ->> 'shareId')::uuid from pg_temp.tier_results where step_key = 'publish_tmpl_a'),
    'template',
    'en',
    null
  ),
  null,
  'get_public_tier_board returns null after moderation removal'
);

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';

select throws_ok(
  $$select public.publish_tier_board(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000016', 'boardId', '30000000-0000-4000-8000-000000000010', 'expectedRevision', 2, 'previewFingerprint', 'any', 'acceptedTerms', true))$$,
  'P0001',
  'UNAVAILABLE',
  'owner cannot republish moderation-removed board'
);

-- Delete cloned board as Owner B and verify tombstone cannot be recreated
set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';

select is(
  (select public.delete_tier_board(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000017', 'boardId', '30000000-0000-4000-8000-000000000020', 'expectedRevision', 1)) ->> 'status'),
  'applied',
  'delete_tier_board tombstones active board'
);

select throws_ok(
  $$select public.save_tier_board(jsonb_build_object('schemaVersion', 1, 'operationId', '40000000-0000-4000-8000-000000000018', 'boardId', '30000000-0000-4000-8000-000000000020', 'expectedRevision', 0, 'kind', 'list', 'title', 'Revive', 'description', '', 'tiers', jsonb_build_array(jsonb_build_object('id', '31000000-0000-4000-8000-000000000089', 'label', 'S', 'colorKey', 'crimson', 'position', 0)), 'items', '[]'::jsonb))$$,
  'P0001',
  'NOT_FOUND',
  'deleted board UUID tombstone cannot be recreated'
);

-- Export snapshot & purge & account deletion for Owner A
set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local request.jwt.claims = '{"role":"service_role"}';

select ok(
  (select jsonb_array_length(public.get_user_export_snapshot('10000000-0000-4000-8000-000000000001'::uuid) -> 'tierBoards') >= 2),
  'get_user_export_snapshot includes tierBoards'
);

update public.media set expires_at = now() - interval '1 minute' where id = '20000000-0000-4000-8000-000000000001';

select ok(
  (select (public.purge_provider_content('prototype', 1) ->> 'updatedTierPublicationCount')::integer >= 1),
  'purge_provider_content cleans expired media from tier_publications'
);

select is(
  (select jsonb_array_length(public.get_public_tier_board(
    (select (payload -> 'publication' ->> 'shareId')::uuid from pg_temp.tier_results where step_key = 'publish_a_2'),
    'list',
    'en',
    null
  ) -> 'items')),
  0,
  'get_public_tier_board omits tombstoned cards after purge'
);

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (select (public.request_account_deletion('DELETE') ->> 'profileClosed')::boolean),
  true,
  'request_account_deletion closes profile and tier shares'
);

select throws_ok(
  $$select public.get_tier_board_manifest()$$,
  'P0001',
  'ACCOUNT_DELETED',
  'deleting account cannot read tier board manifest'
);

set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local request.jwt.claims = '{"role":"service_role"}';

select is(
  public.get_public_tier_board(
    (select (payload -> 'publication' ->> 'shareId')::uuid from pg_temp.tier_results where step_key = 'publish_a_2'),
    'list',
    'en',
    null
  ),
  null,
  'get_public_tier_board returns null for deleting account'
);

reset role;
insert into public.account_deletion_ledger (deleted_user_id)
values ('10000000-0000-4000-8000-000000000001');

set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local request.jwt.claims = '{"role":"service_role"}';

insert into pg_temp.tier_results (step_key, payload)
values ('reapply_deleted_account', public.reapply_post_backup_deletions());

select ok(
  (
    select (payload ->> 'reappliedCount')::integer >= 1
    from pg_temp.tier_results
    where step_key = 'reapply_deleted_account'
  )
    and not exists (
      select 1 from public.tier_boards where owner_id = '10000000-0000-4000-8000-000000000001'
    ),
  'reapply_post_backup_deletions purges tier_boards for deleted account'
);

select * from finish();

rollback;
