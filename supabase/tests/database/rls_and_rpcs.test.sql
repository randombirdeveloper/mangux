begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;

select plan(133);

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
values ('11111111-1111-4111-8111-111111111111', 'expired');

insert into public.account_deletion_requests (user_id, status, confirmation_token_hash)
values ('11111111-1111-4111-8111-111111111111', 'failed', 'fixture-token-hash');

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

insert into pg_temp.rpc_results (step_key, payload)
values (
  'set_ep_progress_1',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555555'::uuid,
    'hash-ep-prog-1',
    0,
    jsonb_build_object(
      'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      'eventType', 'set_episode_progress',
      'mediaKind', 'anime',
      'trackingFormat', 'episode',
      'snapshotTitle', 'Public Fixture Series',
      'nextEpisodeProgress', jsonb_build_object('seasonNumber', 2, 'episodeNumber', 5),
      'completedUnitPayloads', jsonb_build_array(
        jsonb_build_object('unitId', 's2e4', 'unitType', 'episode', 'runtimeMinutes', 24, 'runtimeIsEstimate', false),
        jsonb_build_object('unitId', 's2e5', 'unitType', 'episode', 'runtimeMinutes', 24, 'runtimeIsEstimate', false)
      ),
      'undoneUnitIds', jsonb_build_array()
    )
  )
);

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'set_ep_progress_1'),
  'applied',
  'apply_tracking_action set_episode_progress applies forward progress'
);

select ok(
  (
    select um.episode_season_number = 2
      and um.episode_number = 5
      and um.status = 'inProgress'
      and (
        select count(*) from public.user_unit_progress uup
        where uup.user_id = '11111111-1111-4111-8111-111111111111'
          and uup.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
          and uup.undone_at is null
      ) = 2
    from public.user_media um
    where um.user_id = '11111111-1111-4111-8111-111111111111'
      and um.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
  ),
  'set_episode_progress persists episode position, promotes planned to inProgress, and upserts episode units'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'set_ep_progress_2',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555556'::uuid,
    'hash-ep-prog-2',
    1,
    jsonb_build_object(
      'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      'eventType', 'set_episode_progress',
      'nextEpisodeProgress', jsonb_build_object('seasonNumber', 2, 'episodeNumber', 4),
      'completedUnitPayloads', jsonb_build_array(),
      'undoneUnitIds', jsonb_build_array('s2e5')
    )
  )
);

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'set_ep_progress_2'),
  'applied',
  'apply_tracking_action set_episode_progress applies downward range adjustment'
);

select ok(
  (
    select um.episode_season_number = 2
      and um.episode_number = 4
      and (
        select count(*) from public.user_unit_progress uup
        where uup.user_id = '11111111-1111-4111-8111-111111111111'
          and uup.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
          and uup.undone_at is null
      ) = 1
      and exists (
        select 1 from public.user_unit_progress uup
        where uup.user_id = '11111111-1111-4111-8111-111111111111'
          and uup.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
          and uup.unit_id = 's2e5'
          and uup.undone_at is not null
      )
    from public.user_media um
    where um.user_id = '11111111-1111-4111-8111-111111111111'
      and um.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
  ),
  'set_episode_progress downward adjustment updates episode position and marks undoneUnitIds'
);

select ok(
  (
    select (res ->> 'status') = 'conflict'
      and (res -> 'authoritativeState' ->> 'episodeSeasonNumber')::integer = 2
      and (res -> 'authoritativeState' ->> 'episodeNumber')::numeric = 4
    from (
      select public.apply_tracking_action(
        '55555555-5555-4555-8555-555555555557'::uuid,
        'hash-ep-conflict',
        0,
        jsonb_build_object(
          'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
          'eventType', 'status_change',
          'status', 'completed'
        )
      ) as res
    ) s
  ),
  'apply_tracking_action conflict authoritativeState includes episodeSeasonNumber and episodeNumber'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'set_ch_units_1',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555558'::uuid,
    'hash-ch-units-1',
    0,
    jsonb_build_object(
      'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      'eventType', 'set_chapter_units',
      'mediaKind', 'manga',
      'trackingFormat', 'chapter',
      'snapshotTitle', 'Manual Fixture Manga',
      'nextChapterProgress', jsonb_build_object('mode', 'units', 'volumeCount', 3),
      'completedUnits', jsonb_build_array('ch-1', 'ch-2', 'ch-3'),
      'undoneUnitIds', jsonb_build_array()
    )
  )
);

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'set_ch_units_1'),
  'applied',
  'apply_tracking_action set_chapter_units applies forward chapter range'
);

select ok(
  (
    select um.chapter_progress_mode = 'units'
      and um.volume_count = 3
      and um.status = 'inProgress'
      and (
        select count(*) from public.user_unit_progress uup
        where uup.user_id = '11111111-1111-4111-8111-111111111111'
          and uup.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'
          and uup.unit_type = 'chapter'
          and uup.undone_at is null
      ) = 3
    from public.user_media um
    where um.user_id = '11111111-1111-4111-8111-111111111111'
      and um.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'
  ),
  'set_chapter_units sets units mode, updates volume_count, promotes planned to inProgress, and inserts chapter units'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'set_ch_units_2',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555559'::uuid,
    'hash-ch-units-2',
    1,
    jsonb_build_object(
      'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
      'eventType', 'set_chapter_units',
      'nextChapterProgress', jsonb_build_object('mode', 'units', 'volumeCount', 2),
      'completedUnits', jsonb_build_array(),
      'undoneUnitIds', jsonb_build_array('ch-3')
    )
  )
);

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'set_ch_units_2'),
  'applied',
  'apply_tracking_action set_chapter_units applies downward chapter range'
);

select ok(
  (
    select um.volume_count = 2
      and (
        select count(*) from public.user_unit_progress uup
        where uup.user_id = '11111111-1111-4111-8111-111111111111'
          and uup.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'
          and uup.unit_type = 'chapter'
          and uup.undone_at is null
      ) = 2
      and exists (
        select 1 from public.user_unit_progress uup
        where uup.user_id = '11111111-1111-4111-8111-111111111111'
          and uup.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'
          and uup.unit_id = 'ch-3'
          and uup.undone_at is not null
      )
    from public.user_media um
    where um.user_id = '11111111-1111-4111-8111-111111111111'
      and um.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'
  ),
  'set_chapter_units downward adjustment updates volume_count and marks undoneUnitIds'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'start_rewatch_ep_1',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-55555555555a'::uuid,
    'hash-rewatch-ep',
    2,
    jsonb_build_object(
      'mediaId', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      'eventType', 'start_rewatch',
      'nextRunId', '77777777-7777-4777-8777-777777777779'
    )
  )
);

select ok(
  (
    select (
      select payload ->> 'status' from pg_temp.rpc_results where step_key = 'start_rewatch_ep_1'
    ) = 'applied'
      and exists (
        select 1 from public.user_media um
        where um.user_id = '11111111-1111-4111-8111-111111111111'
          and um.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
          and um.episode_season_number is null
          and um.episode_number is null
          and um.run_count = 2
      )
  ),
  'start_rewatch resets episode_season_number and episode_number to null'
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
          'episodeSeasonNumber', 1,
          'episodeNumber', 3,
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

select ok(
  (
    select um.episode_season_number = 1 and um.episode_number = 3
    from public.user_media um
    where um.user_id = '11111111-1111-4111-8111-111111111111'
      and um.media_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7'
  ),
  'merge_guest_batch persists episode_season_number and episode_number'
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
          'episodeSeasonNumber', 1,
          'episodeNumber', 3,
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

-- 7. P0 RLS hardening, stats projection, localized public profile, and lifecycle RPCs
reset role;

update public.provider_policy
set kill_switch = false,
    default_mode = 'index',
    allow_public_profile = true,
    policy_version = 2
where provider = 'tmdb';

insert into public.media (
  id,
  kind,
  tracking_format,
  original_title,
  titles,
  provider,
  is_manual,
  is_tombstoned,
  policy_version,
  expires_at
) values
  (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    'movie',
    'movie',
    'Original Highlight Title',
    '{"tr":"Turkce Baslik","en":"English Title"}'::jsonb,
    'tmdb',
    false,
    false,
    2,
    now() + interval '1 day'
  ),
  (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
    'movie',
    'movie',
    'Stale Policy Highlight',
    '{"en":"Stale Policy Highlight"}'::jsonb,
    'tmdb',
    false,
    false,
    1,
    now() + interval '1 day'
  );

set local role anon;
set local request.jwt.claim.role = 'anon';
set local request.jwt.claims = '{"role":"anon"}';

select throws_ok($$select count(*) from public.deletion_status_records$$, '42501', null, 'anon cannot select deletion_status_records');
select throws_ok($$select count(*) from public.account_deletion_ledger$$, '42501', null, 'anon cannot select account_deletion_ledger');

set local role authenticated;
set local request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select throws_ok(
  $$insert into public.user_stats (user_id) values ('22222222-2222-4222-8222-222222222222')$$,
  '42501',
  null,
  'authenticated cannot insert user_stats directly'
);
select throws_ok(
  $$insert into public.account_export_requests (user_id) values ('22222222-2222-4222-8222-222222222222')$$,
  '42501',
  null,
  'authenticated cannot insert account_export_requests directly'
);
select throws_ok(
  $$insert into public.account_deletion_requests (user_id, confirmation_token_hash) values ('22222222-2222-4222-8222-222222222222', 'x')$$,
  '42501',
  null,
  'authenticated cannot insert account_deletion_requests directly'
);
select throws_ok($$select count(*) from public.deletion_status_records$$, '42501', null, 'authenticated cannot select deletion_status_records');
select throws_ok($$select count(*) from public.account_deletion_ledger$$, '42501', null, 'authenticated cannot select account_deletion_ledger');

insert into pg_temp.rpc_results (step_key, payload)
values (
  'manual_add_b',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555561'::uuid,
    'hash-manual-b-1',
    0,
    jsonb_build_object(
      'mediaId', 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
      'eventType', 'add',
      'mediaKind', 'manga',
      'trackingFormat', 'chapter',
      'status', 'inProgress',
      'isManual', true,
      'snapshotTitle', 'User B Manual Manga'
    )
  )
);

select is(
  (select count(*) from public.media where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1' and is_manual = true and owner_user_id = '22222222-2222-4222-8222-222222222222'),
  1::bigint,
  'apply_tracking_action with isManual auto-creates owner manual media'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'resolve_conflict_b',
  public.apply_tracking_action(
    '55555555-5555-4555-8555-555555555562'::uuid,
    'hash-resolve-b-1',
    1,
    jsonb_build_object(
      'mediaId', 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
      'eventType', 'resolve_conflict',
      'status', 'completed',
      'score', 90,
      'privateNote', 'Resolved note',
      'isFavorite', true,
      'showInShowcase', true,
      'chapterProgressMode', 'counter',
      'chapterCounter', 42,
      'volumeCount', 5
    )
  )
);

select ok(
  (
    select status = 'completed'
      and score = 90
      and private_note = 'Resolved note'
      and is_favorite = true
      and chapter_progress_mode = 'counter'
      and chapter_counter = 42
      and volume_count = 5
      and revision = 2
    from public.user_media
    where user_id = '22222222-2222-4222-8222-222222222222'
      and media_id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'
  ),
  'apply_tracking_action resolve_conflict updates resolved fields and increments revision'
);

select ok(
  (
    select chapters_read = 42 and volumes_read = 5 and average_score_out_of_ten = 8.75
    from public.user_stats
    where user_id = '22222222-2222-4222-8222-222222222222'
  ),
  'recompute_user_stats updates authoritative user_stats row'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'merge_batch_b',
  public.merge_guest_batch(
    '66666666-6666-4666-8666-666666666662'::uuid,
    jsonb_build_object(
      'manualMedia', jsonb_build_array(
        jsonb_build_object(
          'id', 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2',
          'kind', 'anime',
          'trackingFormat', 'episode',
          'title', 'Guest Manual Anime'
        )
      ),
      'entries', jsonb_build_array(
        jsonb_build_object(
          'mediaId', 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2',
          'mediaKind', 'anime',
          'trackingFormat', 'episode',
          'status', 'inProgress',
          'isManual', true,
          'snapshotTitle', 'Guest Manual Anime',
          'activeRunId', '77777777-7777-4777-8777-777777777772',
          'resolution', 'keep_guest'
        ),
        jsonb_build_object(
          'mediaId', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
          'mediaKind', 'movie',
          'trackingFormat', 'movie',
          'status', 'completed',
          'score', 95,
          'privateNote', 'Merged guest movie note',
          'isFavorite', true,
          'activeRunId', '99999999-9999-4999-8999-999999999991',
          'resolution', 'keep_guest'
        )
      ),
      'unitProgress', jsonb_build_array(
        jsonb_build_object(
          'mediaId', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
          'unitId', 'movie-run-1',
          'runId', '99999999-9999-4999-8999-999999999991',
          'unitType', 'movie',
          'undoneAt', '2026-11-26T12:00:00Z',
          'actionId', '88888888-8888-4888-8888-888888888882'
        )
      )
    )
  )
);

select ok(
  (
    select exists (
      select 1 from public.media
      where id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2' and is_manual = true
    ) and exists (
      select 1 from public.user_media
      where user_id = '22222222-2222-4222-8222-222222222222'
        and media_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
        and score = 95
        and private_note = 'Merged guest movie note'
    ) and exists (
      select 1 from public.user_unit_progress
      where user_id = '22222222-2222-4222-8222-222222222222'
        and media_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
        and unit_id = 'movie-run-1'
        and undone_at is not null
    )
  ),
  'merge_guest_batch with manualMedia and keep_guest updates all fields and unit undone_at'
);

select throws_ok(
  $$select public.update_public_profile('User B', 'user_gamma', null, 'public', true, true, array['cccccccc-cccc-4ccc-8ccc-ccccccccccc2']::uuid[])$$,
  'P0001',
  'HIGHLIGHT_MEDIA_NOT_PUBLIC_ELIGIBLE',
  'update_public_profile rejects stale policy_version highlight media'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'profile_dedup_b',
  public.update_public_profile(
    'User Gamma',
    'user_gamma',
    'Public bio',
    'public',
    true,
    true,
    array['cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8']::uuid[]
  )
);

select is(
  (select (payload ->> 'highlightCount')::integer from pg_temp.rpc_results where step_key = 'profile_dedup_b'),
  2,
  'update_public_profile deduplicates highlight media ids preserving order'
);

select is(
  (select public.get_public_profile_by_handle('user_gamma', 'tr') -> 'showcaseItems' -> 0 ->> 'title'),
  'Turkce Baslik',
  'get_public_profile_by_handle resolves localized tr title'
);

select is(
  (select public.get_public_profile_by_handle('user_gamma', 'en') -> 'showcaseItems' -> 0 ->> 'title'),
  'English Title',
  'get_public_profile_by_handle resolves localized en title'
);

select ok(
  (
    select (meta ->> 'isDeleted')::boolean = false
      and (meta ->> 'entryCount')::integer >= 3
      and (meta ->> 'maxRevision')::integer >= 2
    from (select public.get_account_sync_snapshot_meta() as meta) s
  ),
  'get_account_sync_snapshot_meta returns active sync metadata'
);

insert into pg_temp.rpc_results (step_key, payload)
values ('export_b_1', public.request_account_export());

select is(
  (select (payload ->> 'reused')::boolean from pg_temp.rpc_results where step_key = 'export_b_1'),
  false,
  'request_account_export first call returns reused = false'
);

insert into pg_temp.rpc_results (step_key, payload)
values ('export_b_2', public.request_account_export());

select ok(
  (
    select (p2.payload ->> 'reused')::boolean = true
      and (p2.payload ->> 'requestId') = (p1.payload ->> 'requestId')
    from pg_temp.rpc_results p1, pg_temp.rpc_results p2
    where p1.step_key = 'export_b_1' and p2.step_key = 'export_b_2'
  ),
  'request_account_export second active call returns reused = true with same requestId'
);

insert into pg_temp.rpc_results (step_key, payload)
values ('delete_b_1', public.request_account_deletion('DELETE'));

reset role;

select is(
  (select count(*) from public.retired_handles where normalized_handle = 'user_gamma'),
  1::bigint,
  'request_account_deletion retires user handle immediately'
);

set local role authenticated;

insert into pg_temp.rpc_results (step_key, payload)
values ('delete_b_2', public.request_account_deletion('DELETE'));

select is(
  (select (payload ->> 'reused')::boolean from pg_temp.rpc_results where step_key = 'delete_b_2'),
  true,
  'request_account_deletion second active call returns reused = true'
);

set local role anon;
set local request.jwt.claim.role = 'anon';
set local request.jwt.claims = '{"role":"anon"}';

select ok(
  (
    select (res ->> 'found')::boolean = true
      and (res ->> 'status') = 'pending'
      and not (res ? 'userId')
      and not (res ? 'email')
    from (
      select public.get_account_deletion_status(
        (select payload ->> 'statusToken' from pg_temp.rpc_results where step_key = 'delete_b_1')
      ) as res
    ) s
  ),
  'get_account_deletion_status returns pending status with zero PII for valid token'
);

select is(
  (select (public.get_account_deletion_status('invalid-status-token') ->> 'found')::boolean),
  false,
  'get_account_deletion_status returns found = false for invalid token'
);

-- 8. Deleted account write guards
set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select throws_ok(
  $$insert into public.user_media (user_id, media_id, media_kind, tracking_format, snapshot_title) values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'anime', 'episode', 'Blocked')$$,
  '42501',
  null,
  'deleted user cannot insert user_media directly via RLS'
);

update public.profiles
set bio = 'Should fail'
where id = '11111111-1111-4111-8111-111111111111';

reset role;

select is(
  (select bio from public.profiles where id = '11111111-1111-4111-8111-111111111111'),
  'Public again before deletion',
  'deleted user cannot update profiles directly via RLS'
);

set local role authenticated;

select throws_ok(
  $$select public.apply_tracking_action('55555555-5555-4555-8555-555555555599'::uuid, 'hash-deleted', 0, '{"mediaId":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5","eventType":"add"}'::jsonb)$$,
  'P0001',
  'ACCOUNT_DELETED',
  'deleted user apply_tracking_action raises ACCOUNT_DELETED'
);

select throws_ok(
  $$select public.merge_guest_batch('66666666-6666-4666-8666-666666666699'::uuid, '{"entries":[]}'::jsonb)$$,
  'P0001',
  'ACCOUNT_DELETED',
  'deleted user merge_guest_batch raises ACCOUNT_DELETED'
);

select throws_ok(
  $$select public.update_public_profile('Deleted User', 'deleted_user', null, 'private', false, false, '{}'::uuid[])$$,
  'P0001',
  'ACCOUNT_DELETED',
  'deleted user update_public_profile raises ACCOUNT_DELETED'
);

select throws_ok(
  $$select public.request_account_export()$$,
  'P0001',
  'ACCOUNT_DELETED',
  'deleted user request_account_export raises ACCOUNT_DELETED'
);

select is(
  (select (public.get_account_sync_snapshot_meta() ->> 'isDeleted')::boolean),
  true,
  'get_account_sync_snapshot_meta returns isDeleted = true for deleted user'
);

select throws_ok(
  $$select public.get_user_export_snapshot('22222222-2222-4222-8222-222222222222')$$,
  '42501',
  null,
  'authenticated cannot call get_user_export_snapshot'
);

select throws_ok(
  $$select public.claim_next_account_export_job('w1')$$,
  '42501',
  null,
  'authenticated cannot call claim_next_account_export_job'
);

select throws_ok(
  $$select public.claim_next_account_deletion_job('w1')$$,
  '42501',
  null,
  'authenticated cannot call claim_next_account_deletion_job'
);

select throws_ok(
  $$select public.reapply_post_backup_deletions()$$,
  '42501',
  null,
  'authenticated cannot call reapply_post_backup_deletions'
);

-- 9. Service-role worker claims, export snapshot, restore ledger, retired handles, and catalog RPCs
set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local request.jwt.claims = '{"role":"service_role"}';

insert into pg_temp.rpc_results (step_key, payload)
values ('claim_export', public.claim_next_account_export_job('worker-export-1'));

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'claim_export'),
  'processing',
  'claim_next_account_export_job claims pending job with skip locked'
);

insert into pg_temp.rpc_results (step_key, payload)
values ('claim_deletion', public.claim_next_account_deletion_job('worker-del-1'));

select is(
  (select payload ->> 'status' from pg_temp.rpc_results where step_key = 'claim_deletion'),
  'processing',
  'claim_next_account_deletion_job claims pending job and updates deletion_status_records'
);

insert into pg_temp.rpc_results (step_key, payload)
values ('export_snapshot_b', public.get_user_export_snapshot('22222222-2222-4222-8222-222222222222'));

select ok(
  (
    select jsonb_array_length(payload -> 'entries') >= 3
      and jsonb_array_length(payload -> 'manualMedia') >= 2
      and (payload -> 'stats') is not null
    from pg_temp.rpc_results
    where step_key = 'export_snapshot_b'
  ),
  'get_user_export_snapshot returns complete export snapshot JSON'
);

reset role;

delete from auth.users where id = '11111111-1111-4111-8111-111111111111';

select ok(
  (
    select exists (
      select 1
      from public.retired_handles rh
      where rh.normalized_handle = 'user_alpha'
        and rh.previous_user_id is null
    )
  ),
  'retired_handles row survives auth.users deletion with null previous_user_id'
);

insert into public.account_deletion_ledger (deleted_user_id)
values ('22222222-2222-4222-8222-222222222222');

set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local request.jwt.claims = '{"role":"service_role"}';

insert into pg_temp.rpc_results (step_key, payload)
values ('reapply_ledger', public.reapply_post_backup_deletions());

select ok(
  (
    select (payload ->> 'reappliedCount')::integer >= 1
      and not exists (select 1 from public.user_media where user_id = '22222222-2222-4222-8222-222222222222')
      and exists (
        select 1 from public.account_deletion_ledger
        where deleted_user_id = '22222222-2222-4222-8222-222222222222'
          and reapplied_after_restore_at is not null
      )
    from pg_temp.rpc_results
    where step_key = 'reapply_ledger'
  ),
  'reapply_post_backup_deletions purges restored data and stamps reapplied_after_restore_at'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'commit_discover',
  public.commit_catalog_discover_batch(
    jsonb_build_array(
      jsonb_build_object(
        'contentHash', 'hash-cat-1',
        'item', jsonb_build_object(
          'id', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
          'kind', 'series',
          'trackingFormat', 'episode',
          'titles', jsonb_build_object('tr', 'Bilim Kurgu Dizisi', 'en', 'Sci-Fi Series', 'original', 'Sci-Fi Series'),
          'aliases', jsonb_build_array('SFS'),
          'overview', jsonb_build_object('en', 'Space adventure'),
          'releaseYear', 2025,
          'releaseStatus', 'ongoing',
          'genres', jsonb_build_array('scifi'),
          'externalIds', jsonb_build_array(jsonb_build_object('namespace', 'tmdb', 'value', '9001')),
          'provider', 'tmdb',
          'providerExternalId', '9001',
          'policyVersion', 2,
          'isTombstoned', false
        )
      )
    ),
    'tmdb:series:popular',
    'popular',
    jsonb_build_object(
      'provider', 'tmdb',
      'operation', 'discover_slice:series:popular',
      'locale', 'tr',
      'region', 'TR',
      'cursorValue', '1',
      'lastContentHash', 'batch-hash-1',
      'policyVersion', 2
    )
  )
);

select is(
  (select (payload ->> 'upsertedCount')::integer from pg_temp.rpc_results where step_key = 'commit_discover'),
  1,
  'commit_catalog_discover_batch upserts items and checkpoint'
);

insert into pg_temp.rpc_results (step_key, payload)
values (
  'commit_detail',
  public.commit_catalog_detail_batch(
    jsonb_build_array(
      jsonb_build_object(
        'contentHash', 'hash-cat-detail-1',
        'detail', jsonb_build_object(
          'id', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
          'kind', 'series',
          'trackingFormat', 'episode',
          'titles', jsonb_build_object('tr', 'Bilim Kurgu Dizisi', 'en', 'Sci-Fi Series', 'original', 'Sci-Fi Series'),
          'aliases', jsonb_build_array('SFS'),
          'overview', jsonb_build_object('en', 'Space adventure'),
          'releaseYear', 2025,
          'releaseStatus', 'ongoing',
          'genres', jsonb_build_array('scifi'),
          'externalIds', jsonb_build_array(jsonb_build_object('namespace', 'tmdb', 'value', '9001')),
          'provider', 'tmdb',
          'providerExternalId', '9001',
          'policyVersion', 2,
          'isTombstoned', false,
          'seasons', jsonb_build_array(
            jsonb_build_object(
              'id', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
              'mediaId', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
              'seasonNumber', 1,
              'providerSeasonId', 's1',
              'title', 'Season 1',
              'isSpecial', false,
              'unitCount', 1
            )
          ),
          'units', jsonb_build_array(
            jsonb_build_object(
              'id', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3',
              'mediaId', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
              'seasonId', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
              'unitType', 'episode',
              'providerUnitId', 'ep1',
              'numberLabel', '1',
              'sortKey', 1,
              'title', 'Pilot',
              'overview', 'First episode',
              'runtimeMinutes', 45,
              'runtimeIsEstimate', false,
              'isSpecial', false,
              'isReleased', true,
              'releaseDate', '2025-01-15'
            )
          )
        )
      )
    ),
    jsonb_build_object(
      'provider', 'tmdb',
      'operation', 'changes_sync:series',
      'locale', 'tr',
      'region', 'TR',
      'cursorValue', '2025-01-15',
      'lastContentHash', 'detail-batch-hash-1',
      'policyVersion', 2
    )
  )
);

select is(
  (select (payload ->> 'upsertedCount')::integer from pg_temp.rpc_results where step_key = 'commit_detail'),
  1,
  'commit_catalog_detail_batch upserts seasons and units'
);

select is(
  (select (public.search_catalog_index('Bilim Kurgu', 'series', 'tr', 'TR', true, 0, 10) ->> 'totalCount')::integer),
  1,
  'search_catalog_index returns matching catalog item'
);

select is(
  (select (public.get_discovery_shelf_page('series', null, null, 'popular', 'tr', 'TR', true, 0, 10, 'tmdb:series:popular') ->> 'totalCount')::integer),
  1,
  'get_discovery_shelf_page returns shelf items'
);

select is(
  (select jsonb_array_length(public.get_catalog_media_detail('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'::uuid, 'tr', 'TR', true) -> 'units')),
  1,
  'get_catalog_media_detail returns detail with seasons and units'
);

update public.provider_checkpoints
set status = 'idle',
    next_retry_at = null
where provider = 'tmdb'
  and operation = 'discover_slice:series:popular';

select is(
  (select public.claim_catalog_worker_job('worker-cat-1', 'tmdb') ->> 'provider'),
  'tmdb',
  'claim_catalog_worker_job claims idle checkpoint for enabled provider'
);

-- 10. Media detail enrichment: media_videos, media_credits, episode ratings, RLS, and purge
select ok(
  (
    select
      (select field_capabilities ->> 'videos' from public.provider_policy where provider = 'kitsu') = 'live'
      and (select field_capabilities ->> 'credits' from public.provider_policy where provider = 'kitsu') = 'live'
      and (select field_capabilities ->> 'videos' from public.provider_policy where provider = 'tmdb') = 'disabled'
      and (select field_capabilities ->> 'credits' from public.provider_policy where provider = 'tmdb') = 'disabled'
      and (select field_capabilities ->> 'videos' from public.provider_policy where provider = 'mangaupdates') = 'disabled'
      and (select field_capabilities ->> 'credits' from public.provider_policy where provider = 'mangaupdates') = 'disabled'
  ),
  'provider_policy includes videos and credits capabilities (kitsu live, others disabled)'
);

update public.media_units
set source_rating_score = 8.70,
    source_rating_scale = 10.00,
    source_rating_votes = 420
where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3';

insert into public.media_videos (
  media_id,
  provider,
  provider_video_id,
  site,
  video_key,
  video_type,
  title,
  language,
  is_official,
  published_at,
  thumbnail_url,
  sort_order,
  policy_version,
  expires_at
) values
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    'tmdb',
    'vid-teaser',
    'youtube',
    'teaserKey01',
    'teaser',
    'Teaser Clip',
    'en',
    false,
    now() - interval '2 days',
    'https://img.youtube.com/vi/teaserKey01/hqdefault.jpg',
    0,
    2,
    now() + interval '1 day'
  ),
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    'tmdb',
    'vid-official',
    'youtube',
    'officialKey01',
    'trailer',
    'Official Trailer',
    'en',
    true,
    now() - interval '1 day',
    'https://img.youtube.com/vi/officialKey01/hqdefault.jpg',
    1,
    2,
    now() + interval '1 day'
  ),
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    'tmdb',
    'vid-expired',
    'vimeo',
    'expiredKey01',
    'clip',
    'Expired Clip',
    'en',
    true,
    now() - interval '10 days',
    'https://i.vimeocdn.com/video/expiredKey01.jpg',
    2,
    2,
    now() - interval '1 hour'
  );

insert into public.media_credits (
  media_id,
  provider,
  provider_person_id,
  person_name,
  character_name,
  role_kind,
  billing_order,
  profile_url,
  voice_language,
  episode_count,
  policy_version,
  expires_at
) values
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    'tmdb',
    'p-2',
    'Second Actor',
    'Navigator',
    'cast',
    1,
    'https://image.tmdb.org/t/p/w185/second.jpg',
    null,
    8,
    2,
    now() + interval '1 day'
  ),
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    'tmdb',
    'p-1',
    'Lead Actor',
    'Captain',
    'cast',
    0,
    'https://image.tmdb.org/t/p/w185/lead.jpg',
    null,
    10,
    2,
    now() + interval '1 day'
  ),
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    'tmdb',
    'p-expired',
    'Expired Actor',
    'Guest',
    'cast',
    2,
    'https://image.tmdb.org/t/p/w185/expired.jpg',
    null,
    1,
    2,
    now() - interval '1 hour'
  );

select ok(
  (
    select
      jsonb_array_length(detail -> 'trailers') = 0
      and jsonb_array_length(detail -> 'cast') = 0
      and (detail -> 'units' -> 0 -> 'sourceRating') = 'null'::jsonb
    from (
      select public.get_catalog_media_detail('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'::uuid, 'tr', 'TR', true) as detail
    ) s
  ),
  'get_catalog_media_detail strips trailers, cast, and unit sourceRating when capabilities are disabled'
);

update public.provider_policy
set field_capabilities = field_capabilities || '{"videos":"index","credits":"index","ratings":"index","artwork":"disabled"}'::jsonb
where provider = 'tmdb';

select ok(
  (
    select
      jsonb_array_length(detail -> 'trailers') = 2
      and (detail -> 'trailers' -> 0 ->> 'key') = 'officialKey01'
      and (detail -> 'trailers' -> 0 -> 'thumbnailUrl') = 'null'::jsonb
      and jsonb_array_length(detail -> 'cast') = 2
      and (detail -> 'cast' -> 0 ->> 'personName') = 'Lead Actor'
      and (detail -> 'cast' -> 0 -> 'profileUrl') = 'null'::jsonb
      and (detail -> 'units' -> 0 -> 'sourceRating' ->> 'provider') = 'tmdb'
      and (detail -> 'units' -> 0 -> 'sourceRating' ->> 'score')::numeric = 8.70
      and (detail -> 'units' -> 0 -> 'sourceRating' ->> 'scale')::numeric = 10.00
      and (detail -> 'units' -> 0 -> 'sourceRating' ->> 'voteCount')::integer = 420
    from (
      select public.get_catalog_media_detail('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'::uuid, 'tr', 'TR', true) as detail
    ) s
  ),
  'get_catalog_media_detail returns ordered non-expired trailers, cast, and unit sourceRating while stripping artwork URLs when artwork is disabled'
);

update public.provider_policy
set field_capabilities = field_capabilities || '{"artwork":"index"}'::jsonb
where provider = 'tmdb';

select ok(
  (
    select
      (detail -> 'trailers' -> 0 ->> 'thumbnailUrl') = 'https://img.youtube.com/vi/officialKey01/hqdefault.jpg'
      and (detail -> 'cast' -> 0 ->> 'profileUrl') = 'https://image.tmdb.org/t/p/w185/lead.jpg'
    from (
      select public.get_catalog_media_detail('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'::uuid, 'tr', 'TR', true) as detail
    ) s
  ),
  'get_catalog_media_detail includes trailer thumbnailUrl and cast profileUrl when artwork capability is enabled'
);

set local role anon;
set local request.jwt.claim.role = 'anon';
set local request.jwt.claims = '{"role":"anon"}';

select is(
  (select count(*) from public.media_videos where media_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'),
  2::bigint,
  'anon can select only non-expired media_videos for active non-manual media'
);

select is(
  (select count(*) from public.media_credits where media_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'),
  2::bigint,
  'anon can select only non-expired media_credits for active non-manual media'
);

select throws_ok(
  $$insert into public.media_videos (media_id, provider, site, video_key, video_type, title) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', 'tmdb', 'youtube', 'badKey', 'trailer', 'Blocked')$$,
  '42501',
  null,
  'anon cannot insert into media_videos'
);

select throws_ok(
  $$insert into public.media_credits (media_id, provider, person_name) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', 'tmdb', 'Blocked')$$,
  '42501',
  null,
  'anon cannot insert into media_credits'
);

set local role authenticated;
set local request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select throws_ok(
  $$insert into public.media_videos (media_id, provider, site, video_key, video_type, title) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', 'tmdb', 'youtube', 'badKeyAuth', 'trailer', 'Blocked')$$,
  '42501',
  null,
  'authenticated cannot insert into media_videos'
);

select throws_ok(
  $$delete from public.media_credits where media_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'$$,
  '42501',
  null,
  'authenticated cannot delete from media_credits'
);

set local role service_role;
set local request.jwt.claim.role = 'service_role';
set local request.jwt.claims = '{"role":"service_role"}';

insert into pg_temp.rpc_results (step_key, payload)
values ('purge_tmdb_enrichment', public.purge_provider_content('tmdb', 3));

select ok(
  (
    select
      (payload ->> 'removedVideoCount')::integer >= 3
      and (payload ->> 'removedCreditCount')::integer >= 3
      and not exists (select 1 from public.media_videos where media_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1')
      and not exists (select 1 from public.media_credits where media_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1')
      and exists (
        select 1
        from public.media_units mu
        where mu.id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3'
          and mu.source_rating_score is null
          and mu.source_rating_scale is null
          and mu.source_rating_votes is null
      )
    from pg_temp.rpc_results
    where step_key = 'purge_tmdb_enrichment'
  ),
  'purge_provider_content deletes media_videos and media_credits and nulls media_units source ratings'
);

select * from finish();

rollback;
