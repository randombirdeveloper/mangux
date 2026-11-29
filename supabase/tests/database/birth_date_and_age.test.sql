begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_temp;

select plan(25);

select has_column('public', 'profiles', 'birth_date', 'profiles has birth_date column');
select ok(not public.is_birth_date_adult(null), 'null birth_date is not adult');
select ok(not public.is_birth_date_adult((current_date - interval '17 years')::date), '17yo is not adult');
select ok(public.is_birth_date_adult((current_date - interval '18 years')::date), '18yo is adult');
select ok(public.is_birth_date_adult((current_date - interval '25 years')::date), '25yo is adult');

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
    'a1111111-1111-4111-8111-111111111111',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'minor@mangux.test',
    crypt('test-password-a', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'b2222222-2222-4222-8222-222222222222',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'adult@mangux.test',
    crypt('test-password-b', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'c3333333-3333-4333-8333-333333333333',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'meta-minor@mangux.test',
    crypt('test-password-c', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"birth_date":"2012-03-10"}'::jsonb,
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
  'b2222222-2222-4222-8222-222222222222',
  'public_adult_user',
  'public_adult_user',
  'Public Adult User',
  'public'
);

select throws_ok(
  $$insert into public.profiles (id, handle, normalized_handle, display_name, birth_date) values ('a1111111-1111-4111-8111-111111111111', 'too_old_user', 'too_old_user', 'Too Old', date '1899-12-31')$$,
  '23514',
  null,
  'profiles rejects birth_date before 1900-01-01'
);

select throws_ok(
  $$insert into public.profiles (id, handle, normalized_handle, display_name, birth_date) values ('a1111111-1111-4111-8111-111111111111', 'future_user', 'future_user', 'Future', (current_date + interval '1 day')::date)$$,
  '23514',
  null,
  'profiles rejects future birth_date'
);

select ok(not has_function_privilege('anon', 'public.set_user_birth_date(date)', 'EXECUTE'), 'anon cannot execute set_user_birth_date');
select ok(not has_function_privilege('anon', 'public.get_my_age_policy()', 'EXECUTE'), 'anon cannot execute get_my_age_policy');

set local role anon;
set local request.jwt.claim.role = 'anon';
set local request.jwt.claims = '{"role":"anon"}';

select throws_ok($$select birth_date from public.profiles$$, '42501', null, 'anon cannot read profiles birth_date');

set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"a1111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (public.get_my_age_policy() ->> 'requiresBirthDate')::boolean,
  true,
  'user without birth_date has requiresBirthDate = true'
);

create temp table pg_temp.age_results (
  step_key text primary key,
  payload jsonb not null
);

insert into pg_temp.age_results (step_key, payload)
values ('minor_set_dob', public.set_user_birth_date((current_date - interval '16 years')::date));

select is(
  ((select payload ->> 'isAdult' from pg_temp.age_results where step_key = 'minor_set_dob'))::boolean,
  false,
  'minor user has isAdult = false'
);

select is(
  ((select payload ->> 'safeModeLocked' from pg_temp.age_results where step_key = 'minor_set_dob'))::boolean,
  true,
  'minor user has safeModeLocked = true'
);

select is(
  ((select payload ->> 'safeMode' from pg_temp.age_results where step_key = 'minor_set_dob'))::boolean,
  true,
  'minor user has safeMode = true'
);

update public.user_preferences
set safe_mode = false
where user_id = 'a1111111-1111-4111-8111-111111111111';

select is(
  (select safe_mode from public.user_preferences where user_id = 'a1111111-1111-4111-8111-111111111111'),
  true,
  'minor cannot turn safe_mode off in user_preferences'
);

select is(
  (public.get_my_age_policy() ->> 'safeMode')::boolean and (public.get_my_age_policy() ->> 'safeModeLocked')::boolean,
  true,
  'minor get_my_age_policy keeps safeMode locked on'
);

set local role authenticated;
set local request.jwt.claim.sub = 'b2222222-2222-4222-8222-222222222222';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"b2222222-2222-4222-8222-222222222222","role":"authenticated"}';

insert into pg_temp.age_results (step_key, payload)
values ('adult_set_dob', public.set_user_birth_date((current_date - interval '25 years')::date));

select is(
  ((select payload ->> 'isAdult' from pg_temp.age_results where step_key = 'adult_set_dob'))::boolean,
  true,
  'adult user has isAdult = true'
);

select is(
  ((select payload ->> 'safeModeLocked' from pg_temp.age_results where step_key = 'adult_set_dob'))::boolean,
  false,
  'adult user has safeModeLocked = false'
);

update public.user_preferences
set safe_mode = false
where user_id = 'b2222222-2222-4222-8222-222222222222';

select is(
  (select safe_mode from public.user_preferences where user_id = 'b2222222-2222-4222-8222-222222222222'),
  false,
  'adult user can disable safe_mode'
);

select is(
  (public.get_my_age_policy() ->> 'safeMode')::boolean,
  false,
  'adult get_my_age_policy reflects safeMode = false'
);

update public.user_preferences
set safe_mode = true
where user_id = 'b2222222-2222-4222-8222-222222222222';

select is(
  (select safe_mode from public.user_preferences where user_id = 'b2222222-2222-4222-8222-222222222222'),
  true,
  'adult user can re-enable safe_mode'
);

select is(
  (select count(*) from public.profiles where id = 'a1111111-1111-4111-8111-111111111111'),
  0::bigint,
  'other authenticated user cannot read another user birth_date via profiles'
);

set local role authenticated;
set local request.jwt.claim.sub = 'c3333333-3333-4333-8333-333333333333';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claims = '{"sub":"c3333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  (public.get_my_age_policy() ->> 'birthDate'),
  '2012-03-10',
  'metadata birth_date syncs to profiles and get_my_age_policy'
);

set local role anon;
set local request.jwt.claim.role = 'anon';
set local request.jwt.claims = '{"role":"anon"}';

select ok(
  not (public.get_public_profile_by_handle('public_adult_user', 'en') ? 'birthDate')
  and not (public.get_public_profile_by_handle('public_adult_user', 'en') ? 'birth_date'),
  'get_public_profile_by_handle omits birth_date'
);

select is(
  public.get_public_profile_by_handle('public_adult_user', 'en') ->> 'handle',
  'public_adult_user',
  'get_public_profile_by_handle returns public profile without exposing birth_date'
);

select * from finish();

rollback;
