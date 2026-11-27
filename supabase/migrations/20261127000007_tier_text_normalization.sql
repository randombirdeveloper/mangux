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

  v_clean := pg_catalog.normalize(pg_catalog.btrim(p_text), 'NFC');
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
