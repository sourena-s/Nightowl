-- Change or remove the note on a paper you shared (an empty note removes it).
create or replace function public.set_share_note(share_id bigint, note text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare
  n text := nullif(btrim(coalesce(note, '')), '');
begin
  if n is not null and char_length(n) > 280 then raise exception 'Notes are limited to 280 characters' using errcode = 'P0001'; end if;
  update public.shares set note = n where id = share_id and sharer = auth.uid();
  return found;
end $$;

revoke all on function public.set_share_note(bigint, text) from public, anon, authenticated;
grant execute on function public.set_share_note(bigint, text) to authenticated;
