alter function public.upsert_catalog_media_record(jsonb, text, text, integer)
  set search_path = public, extensions, pg_temp;

alter function public.merge_guest_batch(uuid, jsonb)
  set search_path = public, extensions, pg_temp;

alter function public.request_account_deletion(text)
  set search_path = public, extensions, pg_temp;

alter function public.get_account_deletion_status(text)
  set search_path = public, extensions, pg_temp;
