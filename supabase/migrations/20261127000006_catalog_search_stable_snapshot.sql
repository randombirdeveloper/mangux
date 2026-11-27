create or replace function public.preserve_catalog_search_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if (to_jsonb(new) - 'expires_at' - 'updated_at') = (to_jsonb(old) - 'expires_at' - 'updated_at') then
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_zz_catalog_search_preserve_updated_at on public.catalog_search;

create trigger trg_zz_catalog_search_preserve_updated_at
  before update on public.catalog_search
  for each row
  execute function public.preserve_catalog_search_updated_at();
