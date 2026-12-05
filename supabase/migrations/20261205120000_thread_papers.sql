-- Papers sent between me and one other member, both ways, for the message thread: oldest first, like messages.
create or replace function public.thread_papers(other uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() or public.blocked_between(auth.uid(), other) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal, 'year', s.year,
             'published', s.published, 'note', s.note, 'at', s.created, 'mine', s.sender = auth.uid()) order by s.created)
    from (select * from public.sends s
          where (s.sender = auth.uid() and s.recipient = other) or (s.sender = other and s.recipient = auth.uid())
          order by s.created desc limit 200) s), '[]'::jsonb) end;
$$;

revoke all on function public.thread_papers(uuid) from public, anon, authenticated;
grant execute on function public.thread_papers(uuid) to authenticated;
