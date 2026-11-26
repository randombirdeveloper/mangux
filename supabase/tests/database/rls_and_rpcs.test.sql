begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;

select plan(67);

create temp table pg_temp.rpc_results (
  step_key text primary key,
  payload jsonb not null
);

grant all on table pg_temp.rpc_results to anon, authenticated, service_role;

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
    '11111111-1111-4111-8111-111111111111',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'user-a@mangux.test',
    crypt('test-password-a', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'user-b@mangux.test',
    crypt('test-password-b', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  );

insert into public.media (
  id,
  kind,
  tracking_format,
  original_title,
  titles,
  provider,
  is_manual,
  owner_user_id,
  is_tombstoned,
  policy_version,
  expires_at
) values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    'movie',
    'movie',
    'Public Fixture Movie',
    '{"en":"Public Fixture Movie"}'::jsonb,
    'kitsu',
    false,
    null,
    false,
    1,
    now() + interval '1 day'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    'anime',
    'episode',
    'Public Fixture Series',
    '{"en":"Public Fixture Series"}'::jsonb,
    'kitsu',
    false,
    null,
    false,
    1,
    now() + interval '1 day'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    'movie',
    'movie',
    'Expired Fixture Movie',
    '{"en":"Expired Fixture Movie"}'::jsonb,
    'kitsu',
    false,
    null,
    false,
    1,
    now() - interval '1 hour'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
    'manga',
    'chapter',
    'Manual Fixture Manga',
    '{"en":"Manual Fixture Manga"}'::jsonb,
    'manual',
    true,
    '11111111-1111-4111-8111-111111111111',
    false,
    1,
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
    'movie',
    'movie',
    'Tracking Action Movie',
    '{"en":"Tracking Action Movie"}'::jsonb,
    'kitsu',
    false,
    null,
    false,
    1,
    now() + interval '1 day'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
    'anime',
    'episode',
    'Tracking Action Series',
    '{"en":"Tracking Action Series"}'::jsonb,
    'kitsu',
    false,
    null,
    false,
    1,
    now() + interval '1 day'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
    'series',
    'episode',
    'Merge Batch Series',
    '{"en":"Merge Batch Series"}'::jsonb,
    'kitsu',
    false,
    null,
    false,
    1,
    now() + interval '1 day'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
    'anime',
    'episode',
    'Prototype Showcase Anime',
    '{"en":"Prototype Showcase Anime"}'::jsonb,
    'prototype',
    false,
    null,
    false,
    1,
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
    'movie',
    'movie',
    'Tombstoned Movie',
    '{"en":"Tombstoned Movie"}'::jsonb,
    'kitsu',
    false,
    null,
    true,
    1,
    now() + interval '1 day'
  );

insert into public.profiles (
  id,
  handle,
  normalized_handle,
  display_name,
  bio,
  visibility,
  show_stats,
  show_showcase
) values (
  '11111111-1111-4111-8111-111111111111',
  'user_alpha',
  'user_alpha',
  'User Alpha',
  'Fixture bio',
  'private',
  false,
  false
);

insert into public.profile_highlights (user_id, media_id, position)
values (
  '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
  0
);

insert into public.user_preferences (user_id, ui_language, content_language, discover_region)
values ('11111111-1111-4111-8111-111111111111', 'tr', 'tr', 'TR');

insert into public.user_media (
  user_id,
  media_id,
  media_kind,
  tracking_format,
  status,
  active_run_id,
  snapshot_title
) values (
  '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'movie',
  'movie',
  'planned',
  '33333333-3333-4333-8333-333333333331',
  'Public Fixture Movie'
);

insert into public.user_unit_progress (
  user_id,
  media_id,
  unit_id,
  run_id,
  unit_type,
  last_action_id
) values (
  '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'movie-run-1',
  '33333333-3333-4333-8333-333333333331',
  'movie',
  '44444444-4444-4444-8444-444444444441'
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
  resulting_revision
) values (
  '11111111-1111-4111-8111-111111111111',
  '44444444-4444-4444-8444-444444444441',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  '33333333-3333-4333-8333-333333333331',
  'add',
  '{"eventType":"add"}'::jsonb,
  'fixture-hash-1',
  0,
  1
);

insert into public.account_export_requests (user_id, status)
values ('11111111-1111-4111-8111-111111111111', 'pending');

insert into public.account_deletion_requests (user_id, status, confirmation_token_hash)
values ('11111111-1111-4111-8111-111111111111', 'pending', 'fixture-token-hash');

-- 1. Anon & cross-user RLS isolation
set local role anon;
set local request.jwt.claim.role = 'anon';
set local request.jwt.claims = '{"role":"anon"}';

select throws_ok($$select count(*) from public.user_media$$, '42501', null, 'anon cannot select user_media');
select throws_ok($$select count(*) from public.user_unit_progress$$, '42501', null, 'anon cannot select user_unit_progress');
select throws_ok($$select count(*) from public.tracking_events$$, '42501', null, 'anon cannot select tracking_events');
select throws_ok($$select count(*) from public.profiles$$, '42501', null, 'anon cannot select profiles');
select throws_ok($$select count(*) from public.profile_highlights$$, '42501', null, 'anon cannot select profile_highlights');
select throws_ok($$select count(*) from public.user_preferences$$, '42501', null, 'anon cannot select user_preferences');
select throws_ok($$select count(*) from public.account_export_requests$$, '42501', null, 'anon cannot select account_export_requests');
select throws_ok($$select count(*) from public.account_deletion_requests$$, '42501', null, 'anon cannot select account_deletion_requests');

select is(
  (select count(*) from public.media where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'),
  0::bigint,
  'anon cannot view manual media'
);

select is(
  (select count(*) from public.media where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  1::bigint,
  'anon can view active non-manual catalog media'
);

set local role authenticated;
set local request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is(
  (select count(*) from public.user_media where user_id = '11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'user_b cannot read user_a user_media'
);

select is(
  (select count(*) from public.user_unit_progress where user_id = '11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'user_b cannot read user_a user_unit_progress'
);

select is(
  (select count(*) from public.tracking_events where user_id = '11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'user_b cannot read user_a tracking_events'
);

select is(
  (select count(*) from public.profiles where id = '11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'user_b cannot read user_a profiles'
);

select is(
  (select count(*) from public.profile_highlights where user_id = '11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'user_b cannot read user_a profile_highlights'
);

select is(
  (select count(*) from public.user_preferences where user_id = '11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'user_b cannot read user_a user_preferences'
);

select is(
  (select count(*) from public.account_export_requests where user_id = '11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'user_b cannot read user_a account_export_requests'
);

select is(
  (select count(*) from public.account_deletion_requests where user_id = '11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'user_b cannot read user_a account_deletion_requests'
);

select throws_ok(
  $$insert into public.user_media (user_id, media_id, media_kind, tracking_format, snapshot_title) values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5', 'movie', 'movie', 'Spoof')$$,
  '42501',
  null,
  'user_b cannot insert user_media for user_a'
);

select throws_ok(
  $$insert into public.user_preferences (user_id) values ('11111111-1111-4111-8111-111111111111')$$,
  '42501',
  null,
  'user_b cannot insert user_preferences for user_a'
);

select is(
  (select count(*) from public.media where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'),
  0::bigint,
  'user_b cannot read user_a manual media'
);

set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (select count(*) from public.user_media where user_id = '11111111-1111-4111-8111-111111111111'),
  1::bigint,
  'user_a can read own user_media'
);

-- 2. apply_tracking_action
insert into pg_temp.rpc_results (step_key, payload)
values (
  'apply_add',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555551'::uuid,
    'hash-add-1',
    0,
    jsonb_build_object(
      'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
      'eventType', 'add',
      'mediaKind', 'movie',
      'trackingFormat', 'movie',
      'status', 'planned',
      'snapshotTitle', 'Tracking Action Movie'
    )
  )
);

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'apply_add'),
  'applied',
  'apply_tracking_action applies new entry insert'
);

select is(
  (select (payload ->> 'idempotentReplay')::boolean from pg_temp.rpc_results where step_key = 'apply_add'),
  false,
  'apply_tracking_action initial insert has idempotentReplay = false'
);

select is(
  (select (payload ->> 'revision')::integer from pg_temp.rpc_results where step_key = 'apply_add'),
  1,
  'apply_tracking_action initial insert sets revision = 1'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'apply_add_replay',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555551'::uuid,
    'hash-add-1',
    0,
    jsonb_build_object(
      'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
      'eventType', 'add',
      'mediaKind', 'movie',
      'trackingFormat', 'movie',
      'status', 'planned',
      'snapshotTitle', 'Tracking Action Movie'
    )
  )
);

select is(
  (select (payload ->> 'idempotentReplay')::boolean from pg_temp.rpc_results where step_key = 'apply_add_replay'),
  true,
  'apply_tracking_action replays idempotently when action_id and payload_hash match'
);

select is(
  (select (payload ->> 'revision')::integer from pg_temp.rpc_results where step_key = 'apply_add_replay'),
  1,
  'apply_tracking_action idempotent replay preserves revision = 1'
);

select throws_ok(
  $$select public.apply_tracking_action('55555555-5555-4555-8555-555555555551'::uuid, 'hash-mismatch', 0, '{"mediaId":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5","eventType":"add"}'::jsonb)$$,
  'P0001',
  'ACTION_ID_PAYLOAD_MISMATCH',
  'apply_tracking_action rejects reused action_id with mismatched payload_hash'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'apply_conflict',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555552'::uuid,
    'hash-status-stale',
    0,
    jsonb_build_object(
      'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
      'eventType', 'status_change',
      'status', 'completed'
    )
  )
);

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'apply_conflict'),
  'conflict',
  'apply_tracking_action returns conflict on stale expected_revision'
);

select is(
  (select payload -> 'authoritativeState' ->> 'status' from pg_temp.rpc_results where step_key = 'apply_conflict'),
  'planned',
  'apply_tracking_action conflict returns authoritativeState status'
);

select is(
  (select (payload -> 'authoritativeState' ->> 'revision')::integer from pg_temp.rpc_results where step_key = 'apply_conflict'),
  1,
  'apply_tracking_action conflict returns authoritativeState revision'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'complete_unit_1',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555553'::uuid,
    'hash-unit-1',
    0,
    jsonb_build_object(
      'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
      'eventType', 'complete_unit',
      'mediaKind', 'anime',
      'trackingFormat', 'episode',
      'snapshotTitle', 'Tracking Action Series',
      'unitId', 'ep-1',
      'unitType', 'episode',
      'runtimeMinutes', 24
    )
  )
);

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'complete_unit_1'),
  'applied',
  'apply_tracking_action complete_unit applies first episode'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'complete_unit_2',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555554'::uuid,
    'hash-unit-2',
    0,
    jsonb_build_object(
      'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
      'eventType', 'complete_unit',
      'unitId', 'ep-2',
      'unitType', 'episode',
      'runtimeMinutes', 24
    )
  )
);

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'complete_unit_2'),
  'applied',
  'apply_tracking_action complete_unit allows concurrent unit completion despite stale revision'
);

select is(
  (select (payload ->> 'revision')::integer from pg_temp.rpc_results where step_key = 'complete_unit_2'),
  2,
  'apply_tracking_action concurrent complete_unit increments server revision'
);

select is(
  (select count(*) from public.user_unit_progress where user_id = '11111111-1111-4111-8111-111111111111' and media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6' and undone_at is null),
  2::bigint,
  'both concurrently completed units are recorded in user_unit_progress'
);

-- 3. merge_guest_batch
insert into pg_temp.rpc_results (step_key, payload)
values (
  'merge_batch_1',
  public.merge_guest_batch(
    '66666666-6666-4666-8666-666666666661'::uuid,
    jsonb_build_object(
      'entries', jsonb_build_array(
        jsonb_build_object(
          'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
          'mediaKind', 'series',
          'trackingFormat', 'episode',
          'status', 'inProgress',
          'activeRunId', '77777777-7777-4777-8777-777777777771',
          'snapshotTitle', 'Merge Batch Series'
        )
      ),
      'unitProgress', jsonb_build_array(
        jsonb_build_object(
          'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
          'unitId', 's1e1',
          'runId', '77777777-7777-4777-8777-777777777771',
          'unitType', 'episode',
          'runtimeMinutes', 45,
          'actionId', '88888888-8888-4888-8888-888888888881'
        )
      )
    )
  )
);

select is(
  (select (payload ->> 'idempotentReplay')::boolean from pg_temp.rpc_results where step_key = 'merge_batch_1'),
  false,
  'merge_guest_batch initial merge has idempotentReplay = false'
);

select is(
  (select (payload ->> 'mergedCount')::integer from pg_temp.rpc_results where step_key = 'merge_batch_1'),
  1,
  'merge_guest_batch merges 1 guest entry'
);

select is(
  (select count(*) from public.user_media where user_id = '11111111-1111-4111-8111-111111111111' and media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7'),
  1::bigint,
  'merge_guest_batch atomically inserts user_media'
);

select is(
  (select count(*) from public.user_unit_progress where user_id = '11111111-1111-4111-8111-111111111111' and media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7'),
  1::bigint,
  'merge_guest_batch atomically inserts user_unit_progress'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'merge_batch_replay',
  public.merge_guest_batch(
    '66666666-6666-4666-8666-666666666661'::uuid,
    jsonb_build_object(
      'entries', jsonb_build_array(
        jsonb_build_object(
          'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
          'mediaKind', 'series',
          'trackingFormat', 'episode',
          'status', 'inProgress',
          'activeRunId', '77777777-7777-4777-8777-777777777771',
          'snapshotTitle', 'Merge Batch Series'
        )
      ),
      'unitProgress', jsonb_build_array(
        jsonb_build_object(
          'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
          'unitId', 's1e1',
          'runId', '77777777-7777-4777-8777-777777777771',
          'unitType', 'episode',
          'runtimeMinutes', 45,
          'actionId', '88888888-8888-4888-8888-888888888881'
        )
      )
    )
  )
);

select is(
  (select (payload ->> 'idempotentReplay')::boolean from pg_temp.rpc_results where step_key = 'merge_batch_replay'),
  true,
  'merge_guest_batch replays idempotently on identical batch_id and payload'
);

select throws_ok(
  $$select public.merge_guest_batch('66666666-6666-4666-8666-666666666661'::uuid, '{"entries":[]}'::jsonb)$$,
  'P0001',
  'BATCH_ID_PAYLOAD_MISMATCH',
  'merge_guest_batch rejects reused batch_id with mismatched payload'
);

-- 4. update_public_profile & get_public_profile_by_handle
select throws_ok(
  $$select public.update_public_profile('User Alpha', 'admin', null, 'public', false, false, '{}'::uuid[])$$,
  'P0001',
  'HANDLE_RESERVED',
  'update_public_profile rejects reserved handle admin'
);

select throws_ok(
  $$select public.update_public_profile('User Alpha', 'system', null, 'public', false, false, '{}'::uuid[])$$,
  'P0001',
  'HANDLE_RESERVED',
  'update_public_profile rejects seeded reserved handle system'
);

select throws_ok(
  $$select public.update_public_profile('User Alpha', 'user_beta', null, 'public', false, true, array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4']::uuid[])$$,
  'P0001',
  'HIGHLIGHT_MEDIA_NOT_PUBLIC_ELIGIBLE',
  'update_public_profile rejects manual media in highlights'
);

select throws_ok(
  $$select public.update_public_profile('User Alpha', 'user_beta', null, 'public', false, true, array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9']::uuid[])$$,
  'P0001',
  'HIGHLIGHT_MEDIA_NOT_PUBLIC_ELIGIBLE',
  'update_public_profile rejects tombstoned media in highlights'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'profile_rename',
  public.update_public_profile(
    'User Beta',
    'user_beta',
    'Updated public bio',
    'public',
    false,
    true,
    array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8']::uuid[]
  )
);

select is(
  (select payload ->> 'handle' from pg_temp.rpc_results where step_key = 'profile_rename'),
  'user_beta',
  'update_public_profile updates handle to user_beta'
);

reset role;

select is(
  (select count(*) from public.retired_handles where normalized_handle = 'user_alpha' and previous_user_id = '11111111-1111-4111-8111-111111111111'),
  1::bigint,
  'update_public_profile retires previous handle into retired_handles'
);

set local role authenticated;
set local request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select throws_ok(
  $$select public.update_public_profile('User B', 'user_alpha', null, 'public', false, false, '{}'::uuid[])$$,
  'P0001',
  'HANDLE_RETIRED',
  'other users cannot claim a retired handle'
);

set local role anon;
set local request.jwt.claim.role = 'anon';
set local request.jwt.claims = '{"role":"anon"}';

select is(
  (select public.get_public_profile_by_handle('user_beta') ->> 'handle'),
  'user_beta',
  'anon can resolve public profile via get_public_profile_by_handle'
);

select is(
  (select jsonb_array_length(public.get_public_profile_by_handle('user_beta') -> 'showcaseItems')),
  1,
  'get_public_profile_by_handle returns eligible showcase items'
);

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select pg_catalog.set_config('mangux.discard', (
  public.update_public_profile(
    'User Beta',
    'user_beta',
    'Updated public bio',
    'private',
    false,
    false,
    '{}'::uuid[]
  )::text
), true);

set local role anon;
set local request.jwt.claim.role = 'anon';
set local request.jwt.claims = '{"role":"anon"}';

select is(
  (select public.get_public_profile_by_handle('user_beta')),
  null::jsonb,
  'private profile is invisible to anon via get_public_profile_by_handle'
);

-- 5. request_account_export & request_account_deletion
set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select pg_catalog.set_config('mangux.discard', (
  public.update_public_profile(
    'User Beta',
    'user_beta',
    'Public again before deletion',
    'public',
    false,
    true,
    array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8']::uuid[]
  )::text
), true);

insert into pg_temp.rpc_results (step_key, payload)
values ('export_req', public.request_account_export());

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'export_req'),
  'pending',
  'request_account_export creates pending export request'
);

select throws_ok(
  $$select public.request_account_deletion('CANCEL')$$,
  'P0001',
  'INVALID_DELETION_CONFIRMATION',
  'request_account_deletion rejects invalid confirmation text'
);

insert into pg_temp.rpc_results (step_key, payload)
values ('delete_req', public.request_account_deletion('DELETE'));

select is(
  (select (payload ->> 'profileClosed')::boolean from pg_temp.rpc_results where step_key = 'delete_req'),
  true,
  'request_account_deletion returns profileClosed = true for DELETE confirmation'
);

select ok(
  (
    select visibility = 'private' and is_deleted = true and deleted_at is not null
    from public.profiles
    where id = '11111111-1111-4111-8111-111111111111'
  ),
  'request_account_deletion marks profile private and is_deleted = true'
);

select is(
  (select count(*) from public.profile_highlights where user_id = '11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'request_account_deletion clears profile_highlights'
);

set local role anon;
set local request.jwt.claim.role = 'anon';
set local request.jwt.claims = '{"role":"anon"}';

select is(
  (select public.get_public_profile_by_handle('user_beta')),
  null::jsonb,
  'deleted profile is invisible to anon via get_public_profile_by_handle'
);

-- 6. purge_provider_content
reset role;

insert into public.media (
  id,
  kind,
  tracking_format,
  original_title,
  titles,
  overview,
  poster_url,
  provider,
  is_manual,
  is_tombstoned,
  policy_version,
  expires_at
) values
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    'movie',
    'movie',
    'Purge Old Policy Version',
    '{"en":"Purge Old Policy Version"}'::jsonb,
    '{"en":"To be purged"}'::jsonb,
    'https://img.example/old-policy.jpg',
    'tmdb',
    false,
    false,
    1,
    now() + interval '1 day'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
    'movie',
    'movie',
    'Purge Expired Content',
    '{"en":"Purge Expired Content"}'::jsonb,
    '{"en":"Expired"}'::jsonb,
    'https://img.example/expired.jpg',
    'tmdb',
    false,
    false,
    2,
    now() - interval '10 minutes'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
    'movie',
    'movie',
    'Keep Valid Content',
    '{"en":"Keep Valid Content"}'::jsonb,
    '{"en":"Valid"}'::jsonb,
    'https://img.example/keep.jpg',
    'tmdb',
    false,
    false,
    2,
    now() + interval '1 day'
  );

insert into public.provider_items (
  media_id,
  provider,
  namespace,
  external_id,
  policy_version,
  expires_at,
  content_hash
) values (
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  'tmdb',
  'movie',
  'tmdb-101',
  1,
  now() + interval '1 day',
  'hash-tmdb-101'
);

insert into public.discovery_shelves (
  shelf_key,
  kind,
  locale,
  region,
  sort_mode,
  provider,
  media_id,
  rank_position,
  snapshot_version,
  policy_version
) values (
  'popular-movies',
  'movie',
  'en',
  'US',
  'popular',
  'tmdb',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  0,
  'snap-1',
  1
);

insert into public.catalog_search (
  media_id,
  kind,
  provider,
  normalized_title,
  search_vector,
  policy_version
) values (
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  'movie',
  'tmdb',
  'purge old policy version',
  to_tsvector('simple', 'purge old policy version'),
  1
);

insert into public.profile_highlights (user_id, media_id, position)
values (
  '22222222-2222-4222-8222-222222222222',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  0
);

insert into public.user_media (
  user_id,
  media_id,
  media_kind,
  tracking_format,
  status,
  score,
  private_note,
  active_run_id,
  snapshot_title
) values (
  '22222222-2222-4222-8222-222222222222',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  'movie',
  'movie',
  'completed',
  85,
  'User B personal note preserved on tombstone',
  '99999999-9999-4999-8999-999999999991',
  'Purge Old Policy Version'
);

insert into public.user_unit_progress (
  user_id,
  media_id,
  unit_id,
  run_id,
  unit_type,
  last_action_id
) values (
  '22222222-2222-4222-8222-222222222222',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  'movie-run-1',
  '99999999-9999-4999-8999-999999999991',
  'movie',
  '99999999-9999-4999-8999-999999999992'
);

set local role authenticated;
set local request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select throws_ok(
  $$select public.purge_provider_content('tmdb', 2)$$,
  '42501',
  null,
  'authenticated role cannot execute purge_provider_content'
);

set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local request.jwt.claims = '{"role":"service_role"}';

insert into pg_temp.rpc_results (step_key, payload)
values ('purge_tmdb', public.purge_provider_content('tmdb', 2));

select is(
  (select (payload ->> 'tombstonedMediaCount')::integer from pg_temp.rpc_results where step_key = 'purge_tmdb'),
  2,
  'purge_provider_content tombstones both low-policy-version and expired media'
);

reset role;

select ok(
  (
    select is_tombstoned = true and poster_url is null and overview = '{}'::jsonb
    from public.media
    where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
  ),
  'purge_provider_content tombstones low-policy-version media and strips provider fields'
);

select is(
  (select is_tombstoned from public.media where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'),
  true,
  'purge_provider_content tombstones expired media'
);

select ok(
  (
    select is_tombstoned = false and poster_url = 'https://img.example/keep.jpg'
    from public.media
    where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'
  ),
  'purge_provider_content preserves valid non-expired high-policy-version media'
);

select is(
  (select count(*) from public.discovery_shelves where media_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'),
  0::bigint,
  'purge_provider_content removes discovery_shelves for purged media'
);

select is(
  (select count(*) from public.catalog_search where media_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'),
  0::bigint,
  'purge_provider_content removes catalog_search for purged media'
);

select is(
  (select count(*) from public.profile_highlights where user_id = '22222222-2222-4222-8222-222222222222' and media_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'),
  0::bigint,
  'purge_provider_content removes profile_highlights for tombstoned media'
);

select is(
  (select count(*) from public.user_media where user_id = '22222222-2222-4222-8222-222222222222' and media_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'),
  1::bigint,
  'purge_provider_content preserves user_media tracking state'
);

select is(
  (select count(*) from public.user_unit_progress where user_id = '22222222-2222-4222-8222-222222222222' and media_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'),
  1::bigint,
  'purge_provider_content preserves user_unit_progress'
);

select * from finish();

rollback;
