-- Your reading logic shared with your followers only, or with everyone (as your Personal library): logic_share, 'off'
-- (the start), 'followers' or 'everyone'. logic_open stays for older apps: true whenever it is shared. Someone sees
-- your logic on your profile while your network is active and it is shared with everyone, or with your followers and
-- they follow you; for them, logic_open says whether they may see it.
alter table public.members add column if not exists logic_share text not null default 'off';
alter table public.members drop constraint if exists members_logic_share_check;
alter table public.members add constraint members_logic_share_check check (logic_share in ('off', 'followers', 'everyone'));
update public.members set logic_share = 'everyone' where logic_open and logic_share = 'off';

/** Whether the signed-in member may see m's reading logic. */
create or replace function public.logic_open_to_me(m public.members) returns boolean
language sql stable security definer set search_path = public as $$
  select m.id = auth.uid() or (not m.network_off and (m.logic_share = 'everyone'
    or (m.logic_share = 'followers' and exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id))));
$$;
revoke all on function public.logic_open_to_me(public.members) from public, anon;
grant execute on function public.logic_open_to_me(public.members) to authenticated;

-- as in 20261211300000_follow_requests.sql, with logic_share (yours) and the logic shown by logic_open_to_me
create or replace function public.person_row(m public.members) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', m.id, 'name', m.name, 'affiliation', m.affiliation, 'route', m.route, 'pmids', to_jsonb(m.pmids),
    'endorsed_by', m.endorsed_by, 'domain', m.email_domain, 'orcid', m.orcid, 'scholar', m.scholar, 'has_photo', m.photo is not null,
    'messages_on', m.messages_on, 'network_off', m.network_off, 'bio', m.bio, 'keywords', to_jsonb(m.keywords),
    'library_share', case when m.id = auth.uid() then m.library_share end,
    'library_open', public.library_open_to_me(m),
    'logic_share', case when m.id = auth.uid() then m.logic_share end,
    'logic_open', case when m.id = auth.uid() then m.logic_share <> 'off' else public.logic_open_to_me(m) and m.logic_share <> 'off' end,
    'logic', case when public.logic_open_to_me(m) then m.logic end,
    'i_follow', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id),
    'reading_shares', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id and f.shares),
    'follows_me', exists (select 1 from public.follows f where f.follower = m.id and f.followee = auth.uid()),
    'follow_pending', exists (select 1 from public.follow_requests q where q.requester = auth.uid() and q.target = m.id and q.answered is null));
$$;

-- as in 20261211200000_open_logic.sql, with logic_share
create or replace function public.set_profile(changes jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  off boolean := case when changes ? 'network_off' then coalesce((changes ->> 'network_off')::boolean, false) end;
  kws text[];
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
  if changes ? 'bio' and char_length(coalesce(changes ->> 'bio', '')) > 300 then
    raise exception 'Keep your bio to 300 characters' using errcode = 'P0001';
  end if;
  if changes ? 'affiliation' and nullif(changes ->> 'affiliation', '') is not null then
    raise exception 'Your institute is taken from one of your papers' using errcode = 'P0001';
  end if;
  if changes ? 'library_share' and coalesce(changes ->> 'library_share', '') not in ('off', 'followers', 'everyone') then
    raise exception 'Share your library with no one, your followers or everyone' using errcode = 'P0001';
  end if;
  if changes ? 'logic_share' and coalesce(changes ->> 'logic_share', '') not in ('off', 'followers', 'everyone') then
    raise exception 'Share your reading logic with no one, your followers or everyone' using errcode = 'P0001';
  end if;
  if changes ? 'logic' and changes -> 'logic' <> 'null'::jsonb then
    if jsonb_typeof(changes -> 'logic') <> 'object' or jsonb_typeof(coalesce(changes -> 'logic' -> 'people', '[]')) <> 'array'
       or jsonb_typeof(coalesce(changes -> 'logic' -> 'journals', '[]')) <> 'array' then
      raise exception 'Not a reading logic' using errcode = 'P0001';
    end if;
    if jsonb_array_length(coalesce(changes -> 'logic' -> 'people', '[]')) > 300 or jsonb_array_length(coalesce(changes -> 'logic' -> 'journals', '[]')) > 300
       or octet_length((changes -> 'logic')::text) > 200000 then
      raise exception 'Your reading logic is too long to share' using errcode = 'P0001';
    end if;
  end if;
  if changes ? 'keywords' then
    if jsonb_typeof(changes -> 'keywords') <> 'array' then raise exception 'Keywords are a list' using errcode = 'P0001'; end if;
    select coalesce(array_agg(k order by n), '{}') into kws from (
      select distinct on (lower(btrim(v))) btrim(v) as k, n
      from jsonb_array_elements_text(changes -> 'keywords') with ordinality as t(v, n)
      where char_length(btrim(v)) between 2 and 60
      order by lower(btrim(v)), n) x;
    if cardinality(kws) > 8 then raise exception 'Choose at most 8 keywords' using errcode = 'P0001'; end if;
  end if;
  if off is null and coalesce((changes ->> 'messages_on')::boolean, false) and (select network_off from public.members where id = auth.uid()) then
    raise exception 'Switch your network on first' using errcode = 'P0001';
  end if;
  -- a shared library needs the network on: sharing it while the network is off is refused
  if coalesce(changes ->> 'library_share', 'off') <> 'off' and coalesce(off, (select network_off from public.members where id = auth.uid())) then
    raise exception 'Switch your network on first' using errcode = 'P0001';
  end if;
  update public.members set
    network_off = coalesce(off, network_off),
    messages_on = case when off is not null then not off
                       when changes ? 'messages_on' then coalesce((changes ->> 'messages_on')::boolean, false) else messages_on end,
    orcid       = case when changes ? 'orcid' then nullif(changes ->> 'orcid', '') else orcid end,
    scholar     = case when changes ? 'scholar' then nullif(changes ->> 'scholar', '') else scholar end,
    photo       = case when changes ? 'photo' then nullif(changes ->> 'photo', '') else photo end,
    bio         = case when changes ? 'bio' then nullif(btrim(changes ->> 'bio'), '') else bio end,
    keywords    = case when changes ? 'keywords' then kws else keywords end,
    -- deactivating the network stops sharing the library too
    library_share = case when off then 'off' when changes ? 'library_share' then changes ->> 'library_share' else library_share end,
    affiliation = case when changes ? 'affiliation' then null else affiliation end,
    -- logic_share: off, followers or everyone; logic_open (what older apps send and read) follows it, and an older
    -- app's logic_open alone means everyone or off
    logic_share = case when changes ? 'logic_share' then changes ->> 'logic_share'
                       when changes ? 'logic_open' then case when coalesce((changes ->> 'logic_open')::boolean, false) then 'everyone' else 'off' end
                       else logic_share end,
    logic_open  = case when changes ? 'logic_share' then changes ->> 'logic_share' <> 'off'
                       when changes ? 'logic_open' then coalesce((changes ->> 'logic_open')::boolean, false) else logic_open end,
    logic       = case when changes ? 'logic' then jsonb_build_object('people', coalesce(changes -> 'logic' -> 'people', '[]'), 'journals', coalesce(changes -> 'logic' -> 'journals', '[]'))
                       else logic end
  where id = auth.uid();
  return public.me();
end $$;
