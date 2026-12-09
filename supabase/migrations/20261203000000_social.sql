-- Tesseract social layer: verified members, follows, short private messages, blocks and reports.
--
-- Who is a member: only someone the "nightowl" server function has verified, either
--   * route 'author'   - their sign-in email is the corresponding-author email of a PubMed journal article, or
--   * route 'endorsed' - a coauthor whose institutional email shares the corresponding author's domain and
--                        whom that corresponding author approved by email.
-- Signed-in but unverified accounts can read and write nothing here. Email addresses never appear in the
-- tables other members can read.

create table if not exists public.members (
  id            uuid primary key references auth.users (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 200),
  name_key      text not null,                       -- lower-case, accents removed, for search
  route         text not null check (route in ('author', 'endorsed')),
  email_domain  text not null,
  affiliation   text check (affiliation is null or char_length(affiliation) <= 400),
  pmids         bigint[] not null default '{}',      -- the papers that verified them
  endorsed_by   text,                                -- the corresponding author's name, for endorsed members
  verified_at   timestamptz not null default now()
);
create index if not exists members_name_key on public.members (name_key text_pattern_ops);
create index if not exists members_pmids on public.members using gin (pmids);

create table if not exists public.follows (
  follower  uuid not null references public.members (id) on delete cascade,
  followee  uuid not null references public.members (id) on delete cascade,
  created   timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
create index if not exists follows_followee on public.follows (followee, created);

create table if not exists public.blocks (
  blocker  uuid not null references public.members (id) on delete cascade,
  blocked  uuid not null references public.members (id) on delete cascade,
  created  timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create table if not exists public.messages (
  id         bigint generated always as identity primary key,
  sender     uuid not null references public.members (id) on delete cascade,
  recipient  uuid not null references public.members (id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 500),
  created    timestamptz not null default now(),
  read_at    timestamptz,
  check (sender <> recipient)
);
create index if not exists messages_recipient on public.messages (recipient, created);
create index if not exists messages_sender on public.messages (sender, created);

create table if not exists public.reports (
  id          bigint generated always as identity primary key,
  reporter    uuid not null references public.members (id) on delete cascade,
  target      uuid not null references public.members (id) on delete cascade,
  message_id  bigint references public.messages (id) on delete set null,
  body        text,                                  -- copy of the reported message, kept for review
  reason      text check (reason is null or char_length(reason) <= 500),
  created     timestamptz not null default now()
);

-- Endorsement requests. Only the server function (service role) touches this table.
create table if not exists public.endorsements (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  user_email     text not null,
  pmid           bigint not null,
  title          text,
  claimed_name   text not null,
  endorser_name  text not null,
  endorser_email text not null,
  token_hash     text not null unique,
  status         text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'expired')),
  created        timestamptz not null default now(),
  decided        timestamptz
);
create index if not exists endorsements_user on public.endorsements (user_id, created);

alter table public.members      enable row level security;
alter table public.follows      enable row level security;
alter table public.blocks       enable row level security;
alter table public.messages     enable row level security;
alter table public.reports      enable row level security;
alter table public.endorsements enable row level security;

-- Nobody signed out gets anything; signed-in users only what the policies and functions below allow.
revoke all on public.members, public.follows, public.blocks, public.messages, public.reports, public.endorsements from anon;
revoke all on public.members, public.follows, public.blocks, public.messages, public.reports, public.endorsements from authenticated;
-- every column except the email domain
grant select (id, name, name_key, route, affiliation, pmids, endorsed_by, verified_at) on public.members to authenticated;
grant select, insert, delete on public.follows to authenticated;
grant select, insert, delete on public.blocks to authenticated;
grant select on public.messages to authenticated;
grant usage on schema public to authenticated;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where id = auth.uid());
$$;

-- true when either of the two has blocked the other
create or replace function public.blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;

-- the same, between the signed-in member and someone else (the only form the policies need)
create or replace function public.blocked_with(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.blocked_between(auth.uid(), other);
$$;

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated
  using (public.is_member() and not public.blocked_with(id));

drop policy if exists follows_read on public.follows;
create policy follows_read on public.follows for select to authenticated
  using (public.is_member() and (follower = auth.uid() or followee = auth.uid()));
drop policy if exists follows_add on public.follows;
create policy follows_add on public.follows for insert to authenticated
  with check (follower = auth.uid() and public.is_member() and not public.blocked_with(followee));
drop policy if exists follows_remove on public.follows;
create policy follows_remove on public.follows for delete to authenticated
  using (follower = auth.uid() or followee = auth.uid());   -- unfollow, or remove a follower

drop policy if exists blocks_own on public.blocks;
create policy blocks_own on public.blocks for select to authenticated using (blocker = auth.uid());
drop policy if exists blocks_add on public.blocks;
create policy blocks_add on public.blocks for insert to authenticated with check (blocker = auth.uid() and public.is_member());
drop policy if exists blocks_remove on public.blocks;
create policy blocks_remove on public.blocks for delete to authenticated using (blocker = auth.uid());

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select to authenticated
  using (sender = auth.uid() or recipient = auth.uid());

-- Blocking ends any follow in either direction.
create or replace function public.on_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.follows where (follower = new.blocker and followee = new.blocked) or (follower = new.blocked and followee = new.blocker);
  return new;
end $$;
drop trigger if exists blocks_unfollow on public.blocks;
create trigger blocks_unfollow after insert on public.blocks for each row execute function public.on_block();

-- At most 200 follows a day, to keep automated following out.
create or replace function public.on_follow() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.follows where follower = new.follower and created > now() - interval '1 day') >= 200 then
    raise exception 'Too many follows today' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists follows_limit on public.follows;
create trigger follows_limit before insert on public.follows for each row execute function public.on_follow();

-- ------------------------------------------------------------------ functions the app calls

create or replace function public.person_row(m public.members) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', m.id, 'name', m.name, 'affiliation', m.affiliation, 'route', m.route, 'pmids', to_jsonb(m.pmids),
    'endorsed_by', m.endorsed_by,
    'i_follow', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id),
    'follows_me', exists (select 1 from public.follows f where f.follower = m.id and f.followee = auth.uid()));
$$;

create or replace function public.me() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when m.id is null then null else public.person_row(m) end
  from (select 1) x left join public.members m on m.id = auth.uid();
$$;

-- Members whose name contains every word of q (already folded by the app: lower case, no accents).
create or replace function public.search_members(q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  words text[] := array(select w from unnest(regexp_split_to_array(lower(regexp_replace(coalesce(q, ''), '[%_\\]', ' ', 'g')), '\s+')) w
                        where w <> '');
begin
  if not public.is_member() or array_length(words, 1) is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(public.person_row(m) order by m.name)
    from (select * from public.members m
          where m.id <> auth.uid() and not public.blocked_between(auth.uid(), m.id)
            and (select bool_and(m.name_key like '%' || w || '%') from unnest(words) w)
          order by m.name limit 50) m), '[]'::jsonb);
end $$;

-- Members verified by any of these papers (used to show "on Tesseract" beside an author).
create or replace function public.members_for_pmids(p bigint[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then '[]'::jsonb else coalesce((
    select jsonb_agg(public.person_row(m) order by m.name) from public.members m
    where m.pmids && p and m.id <> auth.uid() and not public.blocked_between(auth.uid(), m.id)), '[]'::jsonb) end;
$$;

create or replace function public.member(who uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() or public.blocked_between(auth.uid(), who) then null else
    (select public.person_row(m) from public.members m where m.id = who) end;
$$;

-- The people I follow and who follow me.
create or replace function public.my_network() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then null else jsonb_build_object(
    'following', coalesce((select jsonb_agg(public.person_row(m) order by m.name) from public.members m
                           join public.follows f on f.followee = m.id and f.follower = auth.uid()), '[]'::jsonb),
    'followers', coalesce((select jsonb_agg(public.person_row(m) order by m.name) from public.members m
                           join public.follows f on f.follower = m.id and f.followee = auth.uid()), '[]'::jsonb)) end;
$$;

-- What is new for me since a moment: new followers (and whether each one followed me back) and unread messages.
create or replace function public.inbox(since timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then null else jsonb_build_object(
    'now', now(),
    'followers', coalesce((select jsonb_agg(public.person_row(m) || jsonb_build_object('at', f.created) order by f.created)
                           from public.follows f join public.members m on m.id = f.follower
                           where f.followee = auth.uid() and f.created > coalesce(since, '-infinity')), '[]'::jsonb),
    'unread', (select count(*) from public.messages where recipient = auth.uid() and read_at is null),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'from', x.sender, 'name', m.name, 'body', x.body, 'at', x.created) order by x.created)
                          from public.messages x join public.members m on m.id = x.sender
                          where x.recipient = auth.uid() and x.read_at is null and x.created > coalesce(since, '-infinity')), '[]'::jsonb)) end;
$$;

-- One row per person I have messages with: the latest message and how many are unread.
create or replace function public.conversations() returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (
    select x.*, case when x.sender = auth.uid() then x.recipient else x.sender end as other
    from public.messages x where x.sender = auth.uid() or x.recipient = auth.uid()),
  latest as (select distinct on (other) * from mine order by other, created desc, id desc)
  select case when not public.is_member() then '[]'::jsonb else coalesce((
    select jsonb_agg(public.person_row(m) || jsonb_build_object(
             'last', l.body, 'last_at', l.created, 'last_mine', l.sender = auth.uid(),
             'unread', (select count(*) from mine u where u.other = l.other and u.recipient = auth.uid() and u.read_at is null))
           order by l.created desc)
    from latest l join public.members m on m.id = l.other), '[]'::jsonb) end;
$$;

-- Messages with one person, newest last; before_id pages back through older ones.
create or replace function public.thread(other uuid, before_id bigint default null, lim int default 50) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'mine', t.sender = auth.uid(), 'body', t.body, 'at', t.created, 'read', t.read_at is not null) order by t.id)
    from (select * from public.messages x
          where ((x.sender = auth.uid() and x.recipient = other) or (x.sender = other and x.recipient = auth.uid()))
            and (before_id is null or x.id < before_id)
          order by x.id desc limit least(greatest(coalesce(lim, 50), 1), 200)) t), '[]'::jsonb) end;
$$;

create or replace function public.mark_read(other uuid) returns integer
language plpgsql volatile security definer set search_path = public as $$
declare n integer;
begin
  update public.messages set read_at = now() where recipient = auth.uid() and sender = other and read_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- Sends a short message. Allowed only between members who follow each other and have not blocked one another.
create or replace function public.send_message(recipient uuid, body text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  clean text := btrim(coalesce(body, ''));
  row public.messages;
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  if clean = '' then raise exception 'Empty message' using errcode = 'P0001'; end if;
  if char_length(clean) > 500 then raise exception 'Messages are limited to 500 characters' using errcode = 'P0001'; end if;
  if public.blocked_between(me, recipient) then raise exception 'You cannot message this person' using errcode = 'P0001'; end if;
  if not (exists (select 1 from public.follows where follower = me and followee = recipient)
          and exists (select 1 from public.follows where follower = recipient and followee = me)) then
    raise exception 'You can message someone once you follow each other' using errcode = 'P0001';
  end if;
  if (select count(*) from public.messages where sender = me and created > now() - interval '1 hour') >= 60 then
    raise exception 'Too many messages in the last hour' using errcode = 'P0001';
  end if;
  insert into public.messages (sender, recipient, body) values (me, send_message.recipient, clean) returning * into row;
  return jsonb_build_object('id', row.id, 'mine', true, 'body', row.body, 'at', row.created, 'read', false);
end $$;

create or replace function public.report(target uuid, message_id bigint default null, reason text default null) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare copy text;
begin
  if not public.is_member() then return false; end if;
  if message_id is not null then
    select x.body into copy from public.messages x where x.id = report.message_id and x.sender = report.target and x.recipient = auth.uid();
  end if;
  insert into public.reports (reporter, target, message_id, body, reason)
  values (auth.uid(), report.target, case when copy is null then null else report.message_id end, copy, left(reason, 500));
  return true;
end $$;

revoke all on function public.is_member(), public.blocked_between(uuid, uuid), public.blocked_with(uuid), public.person_row(public.members), public.me(),
  public.search_members(text), public.members_for_pmids(bigint[]), public.member(uuid), public.my_network(),
  public.inbox(timestamptz), public.conversations(), public.thread(uuid, bigint, int), public.mark_read(uuid),
  public.send_message(uuid, text), public.report(uuid, bigint, text), public.on_block(), public.on_follow() from public, anon, authenticated;
grant execute on function public.is_member(), public.blocked_with(uuid), public.me(), public.search_members(text),
  public.members_for_pmids(bigint[]), public.member(uuid), public.my_network(), public.inbox(timestamptz), public.conversations(),
  public.thread(uuid, bigint, int), public.mark_read(uuid), public.send_message(uuid, text), public.report(uuid, bigint, text)
  to authenticated;
