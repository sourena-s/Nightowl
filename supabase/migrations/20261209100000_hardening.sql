-- Hardening after the December review:
--  * members can no longer read the members table directly (every column, photos included); the functions below are
--    the only way in, and they apply blocks and deactivated networks;
--  * lists (timeline, search, network, inbox, conversations) no longer carry photos: they say has_photo, and the app
--    asks photos(ids) once per person; a single profile (me, member) still carries its photo;
--  * member search is helped by a trigram index;
--  * the library copy on your account is saved only over the copy this device last saw (base), and the copy from
--    a day before is kept as well, so one bad save can be undone;
--  * lookups before sign-up are limited per connection and their answers cached (tables used by the server function).

-- ------------------------------------------------------------------ members: functions only
revoke select on public.members from authenticated;

-- ------------------------------------------------------------------ photos out of lists
create or replace function public.person_row(m public.members) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', m.id, 'name', m.name, 'affiliation', m.affiliation, 'route', m.route, 'pmids', to_jsonb(m.pmids),
    'endorsed_by', m.endorsed_by, 'domain', m.email_domain, 'orcid', m.orcid, 'scholar', m.scholar, 'has_photo', m.photo is not null,
    'messages_on', m.messages_on, 'network_off', m.network_off,
    'i_follow', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id),
    'reading_shares', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id and f.shares),
    'follows_me', exists (select 1 from public.follows f where f.follower = m.id and f.followee = auth.uid()));
$$;

create or replace function public.sender_row(m public.members) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'name', m.name, 'has_photo', m.photo is not null, 'affiliation', m.affiliation, 'domain', m.email_domain,
                            'orcid', m.orcid, 'messages_on', m.messages_on);
$$;

create or replace function public.me() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when m.id is null then null else public.person_row(m) || jsonb_build_object('photo', m.photo) end
  from (select 1) x left join public.members m on m.id = auth.uid();
$$;

create or replace function public.member(who uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() or public.blocked_between(auth.uid(), who) or not public.visible_member(who) then null else
    (select public.person_row(m) || jsonb_build_object('photo', m.photo) from public.members m where m.id = who) end;
$$;

-- Photos of up to 100 members, { id: photo }, for those the signed-in member may see.
create or replace function public.photos(ids uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then '{}'::jsonb else coalesce((
    select jsonb_object_agg(m.id, m.photo) from public.members m
    where m.id = any (ids[1:100]) and m.photo is not null
      and not public.blocked_between(auth.uid(), m.id) and public.visible_member(m.id)), '{}'::jsonb) end;
$$;

revoke all on function public.person_row(public.members), public.sender_row(public.members), public.me(), public.member(uuid), public.photos(uuid[])
  from public, anon, authenticated;
grant execute on function public.me(), public.member(uuid), public.photos(uuid[]) to authenticated;

-- ------------------------------------------------------------------ member search
do $$ begin
  create extension if not exists pg_trgm with schema extensions;
exception when others then
  begin create extension if not exists pg_trgm; exception when others then null; end;
end $$;
do $$ begin
  execute 'create index if not exists members_name_trgm on public.members using gin (name_key ' ||
    (select case when n.nspname = 'public' then '' else quote_ident(n.nspname) || '.' end
     from pg_opclass o join pg_namespace n on n.oid = o.opcnamespace where o.opcname = 'gin_trgm_ops' limit 1) || 'gin_trgm_ops)';
exception when others then null;   -- no pg_trgm here: search works, only slower
end $$;

-- ------------------------------------------------------------------ the library copy: saved over what you saw, with yesterday's kept
alter table public.backups add column if not exists prev_data text check (prev_data is null or char_length(prev_data) <= 8000000);
alter table public.backups add column if not exists prev_encoding text;
alter table public.backups add column if not exists prev_papers int;
alter table public.backups add column if not exists prev_at timestamptz;

drop function if exists public.save_backup(text, text, int);
create or replace function public.save_backup(data text, encoding text default 'gzip+base64', papers int default 0, base timestamptz default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  cur public.backups;
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  if data is null or char_length(data) = 0 then raise exception 'Empty backup' using errcode = 'P0001'; end if;
  if char_length(data) > 8000000 then raise exception 'The backup is too large for the server' using errcode = 'P0001'; end if;
  if save_backup.encoding not in ('gzip+base64', 'json') then raise exception 'Unknown encoding' using errcode = 'P0001'; end if;
  select * into cur from public.backups b where b.id = me for update;
  if cur.id is not null and cur.updated > now() - interval '5 seconds' then
    raise exception 'A backup was saved less than 5 seconds ago' using errcode = 'P0001';
  end if;
  -- another device saved since this one last looked: it must bring that copy in first (old apps send no base)
  if cur.id is not null and base is not null and date_trunc('milliseconds', cur.updated) <> date_trunc('milliseconds', base) then
    raise exception 'conflict: the copy on your account changed on another device' using errcode = 'P0001';
  end if;
  if cur.id is null then
    insert into public.backups (id, data, encoding, papers, updated)
    values (me, save_backup.data, save_backup.encoding, greatest(coalesce(save_backup.papers, 0), 0), now());
  else
    update public.backups b set
      -- the copy from at least a day before stays as the previous one
      prev_data = case when b.prev_at is null or b.prev_at < now() - interval '1 day' then b.data else b.prev_data end,
      prev_encoding = case when b.prev_at is null or b.prev_at < now() - interval '1 day' then b.encoding else b.prev_encoding end,
      prev_papers = case when b.prev_at is null or b.prev_at < now() - interval '1 day' then b.papers else b.prev_papers end,
      prev_at = case when b.prev_at is null or b.prev_at < now() - interval '1 day' then b.updated else b.prev_at end,
      data = save_backup.data, encoding = save_backup.encoding, papers = greatest(coalesce(save_backup.papers, 0), 0), updated = now()
    where b.id = me;
  end if;
  return jsonb_build_object('saved', true, 'at', now(), 'size', char_length(save_backup.data));
end $$;

create or replace function public.backup_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then null else (
    select jsonb_build_object('at', b.updated, 'papers', b.papers, 'size', char_length(b.data), 'prev_at', b.prev_at, 'prev_papers', b.prev_papers)
    from public.backups b where b.id = auth.uid()) end;
$$;

drop function if exists public.my_backup();
create or replace function public.my_backup(previous boolean default false) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then null else (
    select case when coalesce(previous, false)
      then case when b.prev_data is null then null else jsonb_build_object('data', b.prev_data, 'encoding', b.prev_encoding, 'at', b.prev_at, 'papers', b.prev_papers) end
      else jsonb_build_object('data', b.data, 'encoding', b.encoding, 'at', b.updated, 'papers', b.papers) end
    from public.backups b where b.id = auth.uid()) end;
$$;

revoke all on function public.save_backup(text, text, int, timestamptz), public.backup_info(), public.my_backup(boolean) from public, anon, authenticated;
grant execute on function public.save_backup(text, text, int, timestamptz), public.backup_info(), public.my_backup(boolean) to authenticated;

-- ------------------------------------------------------------------ lookups before sign-up (server function only)
create table if not exists public.lookup_hits (
  ip  text not null,
  at  timestamptz not null default now()
);
create index if not exists lookup_hits_ip on public.lookup_hits (ip, at);

create table if not exists public.lookup_cache (
  key  text primary key check (char_length(key) <= 400),
  data jsonb not null,
  at   timestamptz not null default now()
);

alter table public.lookup_hits enable row level security;
alter table public.lookup_cache enable row level security;
revoke all on public.lookup_hits, public.lookup_cache from anon, authenticated;
