alter table public.profiles
  add column if not exists birth_date date;

do $$
begin
  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'profiles'
      and con.conname = 'profiles_birth_date_check'
  ) then
    alter table public.profiles
      add constraint profiles_birth_date_check
      check (birth_date is null or (birth_date >= date '1900-01-01' and birth_date <= current_date));
  end if;
end $$;

create or replace function public.is_birth_date_adult(p_birth_date date)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select p_birth_date is not null and age(current_date, p_birth_date) >= interval '18 years';
$$;

revoke all on function public.is_birth_date_adult(date) from public, anon;
grant execute on function public.is_birth_date_adult(date) to authenticated, service_role;

create or replace function public.try_parse_birth_date(p_raw text)
returns date
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_trimmed text;
  v_parsed date;
begin
  v_trimmed := nullif(trim(coalesce(p_raw, '')), '');
  if v_trimmed is null or v_trimmed !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;

  v_parsed := to_date(v_trimmed, 'YYYY-MM-DD');
  if to_char(v_parsed, 'YYYY-MM-DD') <> v_trimmed then
    return null;
  end if;

  if v_parsed < date '1900-01-01' or v_parsed > current_date then
    return null;
  end if;

  return v_parsed;
exception
  when others then
    return null;
end;
$$;

revoke all on function public.try_parse_birth_date(text) from public, anon, authenticated;
grant execute on function public.try_parse_birth_date(text) to service_role;

create or replace function public.upsert_profile_birth_date(
  p_user_id uuid,
  p_birth_date date
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_default_handle text;
  v_raw_meta jsonb;
  v_email text;
  v_display_name text;
  v_is_adult boolean;
begin
  if p_user_id is null or p_birth_date is null then
    return;
  end if;

  v_default_handle := 'u_' || substr(replace(p_user_id::text, '-', ''), 1, 20);

  select u.raw_user_meta_data, u.email
  into v_raw_meta, v_email
  from auth.users u
  where u.id = p_user_id;

  v_display_name := coalesce(
    nullif(
      trim(
        left(
          coalesce(
            nullif(trim(coalesce(v_raw_meta ->> 'full_name', v_raw_meta ->> 'name', '')), ''),
            nullif(trim(split_part(coalesce(v_email, ''), '@', 1)), ''),
            'Mangux User'
          ),
          64
        )
      ),
      ''
    ),
    'Mangux User'
  );

  insert into public.profiles (
    id,
    handle,
    normalized_handle,
    display_name,
    birth_date
  ) values (
    p_user_id,
    v_default_handle,
    v_default_handle,
    v_display_name,
    p_birth_date
  )
  on conflict (id) do update
    set birth_date = excluded.birth_date;

  v_is_adult := public.is_birth_date_adult(p_birth_date);

  insert into public.user_preferences (user_id, safe_mode)
  values (p_user_id, true)
  on conflict (user_id) do update
    set safe_mode = case
      when not v_is_adult then true
      else public.user_preferences.safe_mode
    end;
end;
$$;

revoke all on function public.upsert_profile_birth_date(uuid, date) from public, anon, authenticated;
grant execute on function public.upsert_profile_birth_date(uuid, date) to service_role;

create or replace function public.enforce_user_preferences_age_policy()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_birth_date date;
begin
  select p.birth_date
  into v_birth_date
  from public.profiles p
  where p.id = new.user_id;

  if v_birth_date is not null and not public.is_birth_date_adult(v_birth_date) then
    new.safe_mode := true;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_user_preferences_age_policy on public.user_preferences;
create trigger trg_user_preferences_age_policy
before insert or update on public.user_preferences
for each row execute function public.enforce_user_preferences_age_policy();

create or replace function public.sync_safe_mode_on_profile_birth_date()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.birth_date is not null and not public.is_birth_date_adult(new.birth_date) then
    insert into public.user_preferences (user_id, safe_mode)
    values (new.id, true)
    on conflict (user_id) do update
      set safe_mode = true;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_birth_date_safe_mode on public.profiles;
create trigger trg_profiles_birth_date_safe_mode
after insert or update of birth_date on public.profiles
for each row execute function public.sync_safe_mode_on_profile_birth_date();

create or replace function public.handle_auth_user_birth_date_metadata()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_birth_date date;
begin
  v_birth_date := public.try_parse_birth_date(new.raw_user_meta_data ->> 'birth_date');
  if v_birth_date is not null then
    perform public.upsert_profile_birth_date(new.id, v_birth_date);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_auth_users_birth_date_metadata on auth.users;
create trigger trg_auth_users_birth_date_metadata
after insert or update of raw_user_meta_data on auth.users
for each row execute function public.handle_auth_user_birth_date_metadata();

create or replace function public.set_user_birth_date(p_birth_date date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_adult boolean;
  v_safe_mode boolean;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  if p_birth_date is null or p_birth_date < date '1900-01-01' or p_birth_date > current_date then
    raise exception 'INVALID_BIRTH_DATE';
  end if;

  perform public.upsert_profile_birth_date(v_user_id, p_birth_date);

  v_is_adult := public.is_birth_date_adult(p_birth_date);

  select coalesce(up.safe_mode, true)
  into v_safe_mode
  from public.user_preferences up
  where up.user_id = v_user_id;

  if not v_is_adult then
    v_safe_mode := true;
  end if;

  return jsonb_build_object(
    'birthDate', to_char(p_birth_date, 'YYYY-MM-DD'),
    'isAdult', v_is_adult,
    'safeMode', coalesce(v_safe_mode, true),
    'safeModeLocked', not v_is_adult
  );
end;
$$;

revoke all on function public.set_user_birth_date(date) from public, anon;
grant execute on function public.set_user_birth_date(date) to authenticated;

create or replace function public.get_my_age_policy()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_birth_date date;
  v_meta_birth_date date;
  v_is_adult boolean;
  v_safe_mode boolean;
  v_safe_mode_locked boolean;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if not public.is_active_account(v_user_id) then
    raise exception 'ACCOUNT_DELETED';
  end if;

  select p.birth_date
  into v_birth_date
  from public.profiles p
  where p.id = v_user_id;

  if v_birth_date is null then
    select public.try_parse_birth_date(u.raw_user_meta_data ->> 'birth_date')
    into v_meta_birth_date
    from auth.users u
    where u.id = v_user_id;

    if v_meta_birth_date is not null then
      perform public.upsert_profile_birth_date(v_user_id, v_meta_birth_date);
      v_birth_date := v_meta_birth_date;
    end if;
  end if;

  v_is_adult := public.is_birth_date_adult(v_birth_date);
  v_safe_mode_locked := v_birth_date is not null and not v_is_adult;

  select coalesce(up.safe_mode, true)
  into v_safe_mode
  from public.user_preferences up
  where up.user_id = v_user_id;

  if v_safe_mode_locked then
    v_safe_mode := true;
  end if;

  return jsonb_build_object(
    'birthDate', case when v_birth_date is not null then to_char(v_birth_date, 'YYYY-MM-DD') else null end,
    'isAdult', v_is_adult,
    'requiresBirthDate', v_birth_date is null,
    'safeMode', coalesce(v_safe_mode, true),
    'safeModeLocked', v_safe_mode_locked
  );
end;
$$;

revoke all on function public.get_my_age_policy() from public, anon;
grant execute on function public.get_my_age_policy() to authenticated;
