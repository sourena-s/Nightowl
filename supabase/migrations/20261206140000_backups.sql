-- Each member's library backup, kept on the server: one row per member, the full backup JSON gzip-compressed and
-- base64-encoded by the app (or plain JSON when the phone cannot compress). Only its owner can read or replace it.

create table if not exists public.backups (
  id       uuid primary key references public.members (id) on delete cascade,
  data     text not null check (char_length(data) <= 8000000),
  encoding text not null default 'gzip+base64' check (encoding in ('gzip+base64', 'json')),
  papers   int not null default 0,
  updated  timestamptz not null default now()
);

alter table public.backups enable row level security;
revoke all on public.backups from anon, authenticated;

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
  if last is not null and last > now() - interval '1 minute' then
    raise exception 'A backup was saved less than a minute ago' using errcode = 'P0001';
  end if;
  insert into public.backups (id, data, encoding, papers, updated)
  values (me, save_backup.data, save_backup.encoding, greatest(coalesce(save_backup.papers, 0), 0), now())
  on conflict (id) do update set data = excluded.data, encoding = excluded.encoding, papers = excluded.papers, updated = excluded.updated;
  return jsonb_build_object('saved', true, 'at', now(), 'size', char_length(save_backup.data));
end $$;

-- When the backup was saved and how many papers it holds, without the data itself.
create or replace function public.backup_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then null else (
    select jsonb_build_object('at', b.updated, 'papers', b.papers, 'size', char_length(b.data)) from public.backups b where b.id = auth.uid()) end;
$$;

create or replace function public.my_backup() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then null else (
    select jsonb_build_object('data', b.data, 'encoding', b.encoding, 'at', b.updated, 'papers', b.papers) from public.backups b where b.id = auth.uid()) end;
$$;

revoke all on function public.save_backup(text, text, int), public.backup_info(), public.my_backup() from public, anon, authenticated;
grant execute on function public.save_backup(text, text, int), public.backup_info(), public.my_backup() to authenticated;
