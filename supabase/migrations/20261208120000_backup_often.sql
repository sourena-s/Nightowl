-- The app now sends its library copy a few seconds after each change (and at once when it is put away), so the
-- server takes one every 5 seconds instead of once a minute. Same function otherwise.

create or replace function public.save_backup(data text, encoding text default 'gzip+base64', papers int default 0) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  last timestamptz;
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  if data is null or char_length(data) = 0 then raise exception 'Empty backup' using errcode = 'P0001'; end if;
  if char_length(data) > 8000000 then raise exception 'The backup is too large for the server' using errcode = 'P0001'; end if;
  if save_backup.encoding not in ('gzip+base64', 'json') then raise exception 'Unknown encoding' using errcode = 'P0001'; end if;
  select b.updated into last from public.backups b where b.id = me;
  if last is not null and last > now() - interval '5 seconds' then
    raise exception 'A backup was saved less than 5 seconds ago' using errcode = 'P0001';
  end if;
  insert into public.backups (id, data, encoding, papers, updated)
  values (me, save_backup.data, save_backup.encoding, greatest(coalesce(save_backup.papers, 0), 0), now())
  on conflict (id) do update set data = excluded.data, encoding = excluded.encoding, papers = excluded.papers, updated = excluded.updated;
  return jsonb_build_object('saved', true, 'at', now(), 'size', char_length(save_backup.data));
end $$;
