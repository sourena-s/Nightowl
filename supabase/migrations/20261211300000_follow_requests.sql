-- Following needs the other's yes: a follow request, answered with accept or decline in the messages. The request and
-- its answer show in the conversation between the two (pending for the one who asked).
create table if not exists public.follow_requests (
  requester uuid not null references public.members (id) on delete cascade,
  target    uuid not null references public.members (id) on delete cascade,
  created   timestamptz not null default now(),
  answered  timestamptz,
  accepted  boolean,
  primary key (requester, target),
  check (requester <> target)
);
create index if not exists follow_requests_target on public.follow_requests (target, created);
alter table public.follow_requests enable row level security;
revoke all on public.follow_requests from anon, authenticated;

-- a follow is made only by accepting a request (answer_follow); no longer straight into follows
create or replace function public.follow_accepted(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.follow_requests q where q.requester = a and q.target = b and q.accepted);
$$;
revoke all on function public.follow_accepted(uuid, uuid) from public, anon;
grant execute on function public.follow_accepted(uuid, uuid) to authenticated;
drop policy if exists follows_add on public.follows;
create policy follows_add on public.follows for insert to authenticated
  with check (follower = auth.uid() and public.is_member() and not public.blocked_with(followee) and public.takes_followers(followee)
              and public.follow_accepted(follower, followee));

-- unfollowed (or removed as a follower): the old answer goes, so following again is a new request
create or replace function public.follow_ended() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.follow_requests where requester = old.follower and target = old.followee and answered is not null;
  return old;
end $$;
revoke all on function public.follow_ended() from public, anon, authenticated;
drop trigger if exists follow_ended on public.follows;
create trigger follow_ended after delete on public.follows for each row execute function public.follow_ended();

/** Ask to follow someone: pending until they answer. Already following: nothing to ask. */
create or replace function public.request_follow(member_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  if member_id is null or member_id = me then raise exception 'Not someone else' using errcode = 'P0001'; end if;
  if public.blocked_with(member_id) or not public.takes_followers(member_id) then raise exception 'They do not take new followers' using errcode = 'P0001'; end if;
  if exists (select 1 from public.follows where follower = me and followee = member_id) then return jsonb_build_object('state', 'following'); end if;
  if (select count(*) from public.follow_requests where requester = me and created > now() - interval '1 day') >= 200 then
    raise exception 'Too many follows today' using errcode = 'P0001';
  end if;
  insert into public.follow_requests (requester, target) values (me, member_id)
    on conflict (requester, target) do update set created = now(), answered = null, accepted = null;
  return jsonb_build_object('state', 'pending');
end $$;

/** Answer a request to follow you: accepted, they follow you (and get what you share); declined, nothing changes. */
create or replace function public.answer_follow(member_id uuid, accept boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  update public.follow_requests set answered = now(), accepted = coalesce(accept, false)
    where requester = member_id and target = me and answered is null;
  if not found then raise exception 'No request to answer' using errcode = 'P0001'; end if;
  if accept and not public.blocked_with(member_id) then
    insert into public.follows (follower, followee) values (member_id, me) on conflict do nothing;
  end if;
  return jsonb_build_object('state', case when accept then 'accepted' else 'declined' end);
end $$;

/**
 * The follow requests between you and other (or, with no one named, those still open either way and those answered in
 * the last 30 days), oldest first: who asked, when, and the answer; with the other person.
 */
create or replace function public.follow_requests(other uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'mine', q.requester = auth.uid(), 'at', q.created, 'answered', q.answered, 'accepted', q.accepted,
      'person', public.person_row(m)) order by q.created), '[]'::jsonb)
  from public.follow_requests q
  join public.members m on m.id = case when q.requester = auth.uid() then q.target else q.requester end
  where (q.requester = auth.uid() or q.target = auth.uid())
    and (case when other is null then (q.answered is null or q.answered > now() - interval '30 days')
              else other in (q.requester, q.target) end)
    and not public.blocked_with(m.id);
$$;

revoke all on function public.request_follow(uuid), public.answer_follow(uuid, boolean), public.follow_requests(uuid) from public, anon;
grant execute on function public.request_follow(uuid), public.answer_follow(uuid, boolean), public.follow_requests(uuid) to authenticated;

-- as in 20261211200000_open_logic.sql, with follow_pending (you asked to follow them, not answered yet)
create or replace function public.person_row(m public.members) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', m.id, 'name', m.name, 'affiliation', m.affiliation, 'route', m.route, 'pmids', to_jsonb(m.pmids),
    'endorsed_by', m.endorsed_by, 'domain', m.email_domain, 'orcid', m.orcid, 'scholar', m.scholar, 'has_photo', m.photo is not null,
    'messages_on', m.messages_on, 'network_off', m.network_off, 'bio', m.bio, 'keywords', to_jsonb(m.keywords),
    'library_share', case when m.id = auth.uid() then m.library_share end,
    'library_open', public.library_open_to_me(m),
    'logic_open', m.logic_open,
    'logic', case when m.id = auth.uid() or (m.logic_open and not m.network_off) then m.logic end,
    'i_follow', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id),
    'reading_shares', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id and f.shares),
    'follows_me', exists (select 1 from public.follows f where f.follower = m.id and f.followee = auth.uid()),
    'follow_pending', exists (select 1 from public.follow_requests q where q.requester = auth.uid() and q.target = m.id and q.answered is null));
$$;
