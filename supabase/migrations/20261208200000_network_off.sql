-- Deactivate network: a member can step out of the Tesseract network. Others then cannot find their profile (search, by
-- paper, or opened directly), cannot start following them and cannot message them. Their current followers and the
-- people they follow stay connected (and keep seeing each other), but messages are off both ways. Their name and
-- papers stay findable through their publication record, which is outside the network.
-- Switching the network back on also switches messages on.

alter table public.members add column if not exists network_off boolean not null default false;

-- true when the signed-in member and the other follow each other in either direction
create or replace function public.connected_with(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.follows f
                 where (f.follower = auth.uid() and f.followee = other) or (f.follower = other and f.followee = auth.uid()));
$$;

-- whether the signed-in member may see this member in the network: yourself, anyone in it, or a connection
create or replace function public.visible_member(who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select who = auth.uid() or not coalesce((select m.network_off from public.members m where m.id = who), false) or public.connected_with(who);
$$;

-- whether this member takes new followers (not while their network is off)
create or replace function public.takes_followers(who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce((select m.network_off from public.members m where m.id = who), false);
$$;

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated
  using (public.is_member() and not public.blocked_with(id) and public.visible_member(id));

drop policy if exists follows_add on public.follows;
create policy follows_add on public.follows for insert to authenticated
  with check (follower = auth.uid() and public.is_member() and not public.blocked_with(followee) and public.takes_followers(followee));

create or replace function public.person_row(m public.members) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', m.id, 'name', m.name, 'affiliation', m.affiliation, 'route', m.route, 'pmids', to_jsonb(m.pmids),
    'endorsed_by', m.endorsed_by, 'domain', m.email_domain, 'orcid', m.orcid, 'scholar', m.scholar, 'photo', m.photo,
    'messages_on', m.messages_on, 'network_off', m.network_off,
    'i_follow', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id),
    'reading_shares', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id and f.shares),
    'follows_me', exists (select 1 from public.follows f where f.follower = m.id and f.followee = auth.uid()));
$$;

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
          where m.id <> auth.uid() and not public.blocked_between(auth.uid(), m.id) and public.visible_member(m.id)
            and (select bool_and(m.name_key like '%' || w || '%') from unnest(words) w)
          order by m.name limit 50) m), '[]'::jsonb);
end $$;

create or replace function public.members_for_pmids(p bigint[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then '[]'::jsonb else coalesce((
    select jsonb_agg(public.person_row(m) order by m.name) from public.members m
    where m.pmids && p and m.id <> auth.uid() and not public.blocked_between(auth.uid(), m.id) and public.visible_member(m.id)), '[]'::jsonb) end;
$$;

create or replace function public.member(who uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() or public.blocked_between(auth.uid(), who) or not public.visible_member(who) then null else
    (select public.person_row(m) from public.members m where m.id = who) end;
$$;

-- the profile, as before, and now the network switch: off also switches messages off, on switches them on;
-- messages cannot be switched on while the network is off
create or replace function public.set_profile(changes jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  off boolean := case when changes ? 'network_off' then coalesce((changes ->> 'network_off')::boolean, false) end;
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  if changes ? 'orcid' and nullif(changes ->> 'orcid', '') is not null
     and (changes ->> 'orcid') !~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$' then
    raise exception 'An ORCID looks like 0000-0002-1825-0097' using errcode = 'P0001';
  end if;
  if changes ? 'scholar' and nullif(changes ->> 'scholar', '') is not null and (changes ->> 'scholar') !~ '^[A-Za-z0-9_-]{6,20}$' then
    raise exception 'That is not a Google Scholar profile' using errcode = 'P0001';
  end if;
  if changes ? 'photo' and nullif(changes ->> 'photo', '') is not null
     and (char_length(changes ->> 'photo') > 60000 or (changes ->> 'photo') !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$') then
    raise exception 'The photo could not be used' using errcode = 'P0001';
  end if;
  if off is null and coalesce((changes ->> 'messages_on')::boolean, false) and (select network_off from public.members where id = auth.uid()) then
    raise exception 'Switch your network on first' using errcode = 'P0001';
  end if;
  update public.members set
    network_off = coalesce(off, network_off),
    messages_on = case when off is not null then not off
                       when changes ? 'messages_on' then coalesce((changes ->> 'messages_on')::boolean, false) else messages_on end,
    orcid       = case when changes ? 'orcid' then nullif(changes ->> 'orcid', '') else orcid end,
    scholar     = case when changes ? 'scholar' then nullif(changes ->> 'scholar', '') else scholar end,
    photo       = case when changes ? 'photo' then nullif(changes ->> 'photo', '') else photo end
  where id = auth.uid();
  return public.me();
end $$;

revoke all on function public.connected_with(uuid), public.visible_member(uuid), public.takes_followers(uuid) from public, anon;
grant execute on function public.connected_with(uuid), public.visible_member(uuid), public.takes_followers(uuid) to authenticated;
