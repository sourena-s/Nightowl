-- A short note may go with a share (shown to anyone who opens that paper in their Public library), and a paper can be sent
-- privately to one person (a note too). Sending follows the message rules: both people must have messages switched on.

alter table public.shares add column if not exists note text check (note is null or char_length(note) <= 280);

create or replace function public.share_paper(paper jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  d text := nullif(lower(btrim(coalesce(paper ->> 'doi', ''))), '');
  p bigint := nullif(regexp_replace(coalesce(paper ->> 'pmid', ''), '\D', '', 'g'), '')::bigint;
  t text := btrim(coalesce(paper ->> 'title', ''));
  y int := nullif(regexp_replace(coalesce(paper ->> 'year', ''), '\D', '', 'g'), '')::int;
  pd text := substring(btrim(coalesce(paper ->> 'published', '')) from '^[0-9]{4}(?:-[0-9]{2}(?:-[0-9]{2})?)?');
  n text := nullif(btrim(coalesce(paper ->> 'note', '')), '');
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  if d is null and p is null then raise exception 'Only papers with a DOI or PubMed ID can be shared' using errcode = 'P0001'; end if;
  if d is not null and d !~ '^10\.[0-9]{4,9}/\S+$' then raise exception 'That DOI does not look right' using errcode = 'P0001'; end if;
  if t = '' then raise exception 'The paper needs a title' using errcode = 'P0001'; end if;
  if n is not null and char_length(n) > 280 then raise exception 'Notes are limited to 280 characters' using errcode = 'P0001'; end if;
  if (select count(*) from public.shares where sharer = auth.uid() and created > now() - interval '1 day') >= 50 then
    raise exception 'You can share 50 papers a day' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.shares s where s.sharer = auth.uid() and ((d is not null and lower(s.doi) = d) or (d is null and s.doi is null and s.pmid = p))) then
    -- sharing again only changes the note, and only when one is given
    if n is not null then
      update public.shares s set note = n where s.sharer = auth.uid() and ((d is not null and lower(s.doi) = d) or (d is null and s.doi is null and s.pmid = p));
    end if;
    return jsonb_build_object('shared', true, 'again', true);
  end if;
  if y is null and pd is not null then y := left(pd, 4)::int; end if;
  insert into public.shares (sharer, doi, pmid, title, journal, year, published, note)
  values (auth.uid(), d, p, left(t, 500), nullif(left(btrim(coalesce(paper ->> 'journal', '')), 300), ''),
          case when y between 1800 and 2100 then y end, pd, n);
  return jsonb_build_object('shared', true, 'again', false);
end $$;

-- The sender as shown on a paper: enough to know who they are; the full profile opens from there.
create or replace function public.sender_row(m public.members) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'name', m.name, 'photo', m.photo, 'affiliation', m.affiliation, 'domain', m.email_domain,
                            'orcid', m.orcid, 'messages_on', m.messages_on);
$$;

create or replace function public.timeline(before timestamptz default null, lim int default 50) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal, 'year', s.year,
             'published', s.published, 'note', s.note, 'at', s.created, 'by', public.sender_row(m)) order by s.created desc)
    from (select s.* from public.shares s
          join public.follows f on f.followee = s.sharer and f.follower = auth.uid() and f.shares
          where not public.blocked_between(auth.uid(), s.sharer) and (before is null or s.created < before)
          order by s.created desc limit least(greatest(coalesce(lim, 50), 1), 200)) s
    join public.members m on m.id = s.sharer), '[]'::jsonb) end;
$$;

create or replace function public.my_shares() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal,
    'year', s.year, 'published', s.published, 'note', s.note, 'at', s.created) order by s.created desc) from public.shares s where s.sharer = auth.uid()), '[]'::jsonb);
$$;

-- ---------------------------------------------------------------- papers sent to one person

create table if not exists public.sends (
  id        bigint generated always as identity primary key,
  sender    uuid not null references public.members (id) on delete cascade,
  recipient uuid not null references public.members (id) on delete cascade,
  doi       text check (doi is null or (char_length(doi) <= 200 and doi ~ '^10\.[0-9]{4,9}/\S+$')),
  pmid      bigint check (pmid is null or pmid between 1 and 999999999),
  title     text not null check (char_length(title) between 1 and 500),
  journal   text check (journal is null or char_length(journal) <= 300),
  year      int check (year is null or year between 1800 and 2100),
  published text check (published is null or published ~ '^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$'),
  note      text check (note is null or char_length(note) <= 280),
  created   timestamptz not null default now(),
  check (doi is not null or pmid is not null),
  check (sender <> recipient)
);
create index if not exists sends_inbox on public.sends (recipient, created desc);
create index if not exists sends_sender on public.sends (sender, created desc);
alter table public.sends enable row level security;
revoke all on public.sends from anon, authenticated;

create or replace function public.send_paper(to_member uuid, paper jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  d text := nullif(lower(btrim(coalesce(paper ->> 'doi', ''))), '');
  p bigint := nullif(regexp_replace(coalesce(paper ->> 'pmid', ''), '\D', '', 'g'), '')::bigint;
  t text := btrim(coalesce(paper ->> 'title', ''));
  y int := nullif(regexp_replace(coalesce(paper ->> 'year', ''), '\D', '', 'g'), '')::int;
  pd text := substring(btrim(coalesce(paper ->> 'published', '')) from '^[0-9]{4}(?:-[0-9]{2}(?:-[0-9]{2})?)?');
  n text := nullif(btrim(coalesce(paper ->> 'note', '')), '');
  row public.sends;
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  if me = to_member then raise exception 'You cannot send a paper to yourself' using errcode = 'P0001'; end if;
  if d is null and p is null then raise exception 'Only papers with a DOI or PubMed ID can be sent' using errcode = 'P0001'; end if;
  if d is not null and d !~ '^10\.[0-9]{4,9}/\S+$' then raise exception 'That DOI does not look right' using errcode = 'P0001'; end if;
  if t = '' then raise exception 'The paper needs a title' using errcode = 'P0001'; end if;
  if n is not null and char_length(n) > 280 then raise exception 'Notes are limited to 280 characters' using errcode = 'P0001'; end if;
  if public.blocked_between(me, to_member) then raise exception 'You cannot send to this person' using errcode = 'P0001'; end if;
  if not (select messages_on from public.members where id = me) then
    raise exception 'Turn on messages in your profile first' using errcode = 'P0001';
  end if;
  if not coalesce((select messages_on from public.members where id = to_member), false) then
    raise exception 'This author does not take messages' using errcode = 'P0001';
  end if;
  if (select count(*) from public.sends where sender = me and created > now() - interval '1 hour') >= 30 then
    raise exception 'Too many papers sent in the last hour' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.sends s where s.sender = me and s.recipient = to_member and ((d is not null and lower(s.doi) = d) or (d is null and s.doi is null and s.pmid = p))) then
    return jsonb_build_object('sent', true, 'again', true);
  end if;
  if y is null and pd is not null then y := left(pd, 4)::int; end if;
  insert into public.sends (sender, recipient, doi, pmid, title, journal, year, published, note)
  values (me, to_member, d, p, left(t, 500), nullif(left(btrim(coalesce(paper ->> 'journal', '')), 300), ''),
          case when y between 1800 and 2100 then y end, pd, n) returning * into row;
  return jsonb_build_object('sent', true, 'again', false, 'id', row.id);
end $$;

-- Papers sent to me, newest first.
create or replace function public.received_papers(before timestamptz default null, lim int default 50) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal, 'year', s.year,
             'published', s.published, 'note', s.note, 'at', s.created, 'by', public.sender_row(m), 'private', true) order by s.created desc)
    from (select s.* from public.sends s
          where s.recipient = auth.uid() and not public.blocked_between(auth.uid(), s.sender) and (before is null or s.created < before)
          order by s.created desc limit least(greatest(coalesce(lim, 50), 1), 200)) s
    join public.members m on m.id = s.sender), '[]'::jsonb) end;
$$;

-- Removes a paper sent to me (my copy only).
create or replace function public.drop_received(send_id bigint) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  delete from public.sends where id = send_id and recipient = auth.uid();
  return found;
end $$;

-- The inbox also counts papers sent to me since the given moment.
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
               where s.created > coalesce(since, '-infinity') and not public.blocked_between(auth.uid(), s.sharer)),
    'sent', (select count(*) from public.sends s
             where s.recipient = auth.uid() and s.created > coalesce(since, '-infinity') and not public.blocked_between(auth.uid(), s.sender))) end;
$$;

revoke all on function public.share_paper(jsonb), public.sender_row(public.members), public.timeline(timestamptz, int), public.my_shares(),
  public.send_paper(uuid, jsonb), public.received_papers(timestamptz, int), public.drop_received(bigint), public.inbox(timestamptz) from public, anon, authenticated;
grant execute on function public.share_paper(jsonb), public.timeline(timestamptz, int), public.my_shares(),
  public.send_paper(uuid, jsonb), public.received_papers(timestamptz, int), public.drop_received(bigint), public.inbox(timestamptz) to authenticated;
