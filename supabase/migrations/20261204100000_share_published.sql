-- Shared papers carry when the paper itself was published (YYYY, YYYY-MM or YYYY-MM-DD), so the Public library can say
-- "published 3 months ago" rather than when it was shared. Older shares only have the year.

alter table public.shares add column if not exists published text
  check (published is null or published ~ '^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$');

create or replace function public.share_paper(paper jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  d text := nullif(lower(btrim(coalesce(paper ->> 'doi', ''))), '');
  p bigint := nullif(regexp_replace(coalesce(paper ->> 'pmid', ''), '\D', '', 'g'), '')::bigint;
  t text := btrim(coalesce(paper ->> 'title', ''));
  y int := nullif(regexp_replace(coalesce(paper ->> 'year', ''), '\D', '', 'g'), '')::int;
  pd text := substring(btrim(coalesce(paper ->> 'published', '')) from '^[0-9]{4}(?:-[0-9]{2}(?:-[0-9]{2})?)?');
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
  if y is null and pd is not null then y := left(pd, 4)::int; end if;
  insert into public.shares (sharer, doi, pmid, title, journal, year, published)
  values (auth.uid(), d, p, left(t, 500), nullif(left(btrim(coalesce(paper ->> 'journal', '')), 300), ''),
          case when y between 1800 and 2100 then y end, pd);
  return jsonb_build_object('shared', true, 'again', false);
end $$;

create or replace function public.timeline(before timestamptz default null, lim int default 50) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal, 'year', s.year,
             'published', s.published, 'at', s.created, 'by', jsonb_build_object('id', m.id, 'name', m.name, 'photo', m.photo)) order by s.created desc)
    from (select s.* from public.shares s
          join public.follows f on f.followee = s.sharer and f.follower = auth.uid() and f.shares
          where not public.blocked_between(auth.uid(), s.sharer) and (before is null or s.created < before)
          order by s.created desc limit least(greatest(coalesce(lim, 50), 1), 200)) s
    join public.members m on m.id = s.sharer), '[]'::jsonb) end;
$$;

create or replace function public.my_shares() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal,
    'year', s.year, 'published', s.published, 'at', s.created) order by s.created desc) from public.shares s where s.sharer = auth.uid()), '[]'::jsonb);
$$;

revoke all on function public.share_paper(jsonb), public.timeline(timestamptz, int), public.my_shares() from public, anon, authenticated;
grant execute on function public.share_paper(jsonb), public.timeline(timestamptz, int), public.my_shares() to authenticated;
