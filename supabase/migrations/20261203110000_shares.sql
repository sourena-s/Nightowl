-- Sharing: a member shares a paper with one tap (no text). Their readers who chose "what they share" see it in their
-- timeline. Reading someone (a row in follows) now records whether the reader wants their shares.

alter table public.follows add column if not exists shares boolean not null default true;

create table if not exists public.shares (
  id       bigint generated always as identity primary key,
  sharer   uuid not null references public.members (id) on delete cascade,
  doi      text check (doi is null or (char_length(doi) <= 200 and doi ~ '^10\.[0-9]{4,9}/\S+$')),
  pmid     bigint check (pmid is null or pmid between 1 and 999999999),
  title    text not null check (char_length(title) between 1 and 500),
  journal  text check (journal is null or char_length(journal) <= 300),
  year     int check (year is null or year between 1800 and 2100),
  created  timestamptz not null default now(),
  check (doi is not null or pmid is not null)
);
create unique index if not exists shares_doi on public.shares (sharer, lower(doi)) where doi is not null;
create unique index if not exists shares_pmid on public.shares (sharer, pmid) where doi is null;
create index if not exists shares_recent on public.shares (sharer, created desc);

alter table public.shares enable row level security;
revoke all on public.shares from anon, authenticated;

create or replace function public.person_row(m public.members) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', m.id, 'name', m.name, 'affiliation', m.affiliation, 'route', m.route, 'pmids', to_jsonb(m.pmids),
    'endorsed_by', m.endorsed_by, 'domain', m.email_domain, 'orcid', m.orcid, 'scholar', m.scholar, 'photo', m.photo,
    'messages_on', m.messages_on,
    'i_follow', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id),
    'reading_shares', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id and f.shares),
    'follows_me', exists (select 1 from public.follows f where f.follower = m.id and f.followee = auth.uid()));
$$;

-- Whether I want the shares of someone I read.
create or replace function public.set_reading_shares(who uuid, wanted boolean) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  update public.follows set shares = coalesce(wanted, true) where follower = auth.uid() and followee = who;
  return found;
end $$;

-- Shares a paper with my readers. Sharing the same paper again does nothing.
create or replace function public.share_paper(paper jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  d text := nullif(lower(btrim(coalesce(paper ->> 'doi', ''))), '');
  p bigint := nullif(regexp_replace(coalesce(paper ->> 'pmid', ''), '\D', '', 'g'), '')::bigint;
  t text := btrim(coalesce(paper ->> 'title', ''));
  y int := nullif(regexp_replace(coalesce(paper ->> 'year', ''), '\D', '', 'g'), '')::int;
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  if d is null and p is null then raise exception 'Only papers with a DOI or PubMed ID can be shared' using errcode = 'P0001'; end if;
  if d is not null and d !~ '^10\.[0-9]{4,9}/\S+$' then raise exception 'That DOI does not look right' using errcode = 'P0001'; end if;
  if t = '' then raise exception 'The paper needs a title' using errcode = 'P0001'; end if;
  if (select count(*) from public.shares where sharer = auth.uid() and created > now() - interval '1 day') >= 50 then
    raise exception 'You can share 50 papers a day' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.shares s where s.sharer = auth.uid() and ((d is not null and lower(s.doi) = d) or (d is null and s.doi is null and s.pmid = p))) then
    return jsonb_build_object('shared', true, 'again', true);
  end if;
  insert into public.shares (sharer, doi, pmid, title, journal, year)
  values (auth.uid(), d, p, left(t, 500), nullif(left(btrim(coalesce(paper ->> 'journal', '')), 300), ''),
          case when y between 1800 and 2100 then y end);
  return jsonb_build_object('shared', true, 'again', false);
end $$;

create or replace function public.unshare(share_id bigint) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  delete from public.shares where id = share_id and sharer = auth.uid();
  return found;
end $$;

-- Papers shared by the people I read for their shares, newest first; before pages back.
create or replace function public.timeline(before timestamptz default null, lim int default 50) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal, 'year', s.year,
             'at', s.created, 'by', jsonb_build_object('id', m.id, 'name', m.name, 'photo', m.photo)) order by s.created desc)
    from (select s.* from public.shares s
          join public.follows f on f.followee = s.sharer and f.follower = auth.uid() and f.shares
          where not public.blocked_between(auth.uid(), s.sharer) and (before is null or s.created < before)
          order by s.created desc limit least(greatest(coalesce(lim, 50), 1), 200)) s
    join public.members m on m.id = s.sharer), '[]'::jsonb) end;
$$;

create or replace function public.my_shares() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal,
    'year', s.year, 'at', s.created) order by s.created desc) from public.shares s where s.sharer = auth.uid()), '[]'::jsonb);
$$;

-- The inbox also counts papers shared since the given moment.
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
                          where x.recipient = auth.uid() and x.read_at is null and x.created > coalesce(since, '-infinity')), '[]'::jsonb),
    'shared', (select count(*) from public.shares s
               join public.follows f on f.followee = s.sharer and f.follower = auth.uid() and f.shares
               where s.created > coalesce(since, '-infinity') and not public.blocked_between(auth.uid(), s.sharer))) end;
$$;

revoke all on function public.person_row(public.members), public.set_reading_shares(uuid, boolean), public.share_paper(jsonb),
  public.unshare(bigint), public.timeline(timestamptz, int), public.my_shares(), public.inbox(timestamptz) from public, anon, authenticated;
grant execute on function public.set_reading_shares(uuid, boolean), public.share_paper(jsonb), public.unshare(bigint),
  public.timeline(timestamptz, int), public.my_shares(), public.inbox(timestamptz) to authenticated;
