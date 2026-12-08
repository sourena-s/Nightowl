-- A paper sent privately carries the sender's stars for it (0 to 3), shown to the recipient.

alter table public.sends add column if not exists stars int not null default 0 check (stars between 0 and 3);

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
  st int := least(greatest(coalesce(nullif(regexp_replace(coalesce(paper ->> 'stars', ''), '\D', '', 'g'), '')::int, 0), 0), 3);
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
  insert into public.sends (sender, recipient, doi, pmid, title, journal, year, published, note, stars)
  values (me, to_member, d, p, left(t, 500), nullif(left(btrim(coalesce(paper ->> 'journal', '')), 300), ''),
          case when y between 1800 and 2100 then y end, pd, n, st) returning * into row;
  return jsonb_build_object('sent', true, 'again', false, 'id', row.id);
end $$;

create or replace function public.received_papers(before timestamptz default null, lim int default 50) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal, 'year', s.year,
             'published', s.published, 'note', s.note, 'stars', s.stars, 'at', s.created, 'by', public.sender_row(m), 'private', true) order by s.created desc)
    from (select s.* from public.sends s
          where s.recipient = auth.uid() and not public.blocked_between(auth.uid(), s.sender) and (before is null or s.created < before)
          order by s.created desc limit least(greatest(coalesce(lim, 50), 1), 200)) s
    join public.members m on m.id = s.sender), '[]'::jsonb) end;
$$;

create or replace function public.thread_papers(other uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() or public.blocked_between(auth.uid(), other) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal, 'year', s.year,
             'published', s.published, 'note', s.note, 'stars', s.stars, 'at', s.created, 'mine', s.sender = auth.uid()) order by s.created)
    from (select * from public.sends s
          where (s.sender = auth.uid() and s.recipient = other) or (s.sender = other and s.recipient = auth.uid())
          order by s.created desc limit 200) s), '[]'::jsonb) end;
$$;
