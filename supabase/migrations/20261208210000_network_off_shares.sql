-- New members start with their network off: nobody finds them on Tesseract until they switch it on in Profile.
-- (Members who joined before keep theirs as it is.)
alter table public.members alter column network_off set default true;

-- With the network deactivated, a member shares no new papers with their followers and receives none of the papers
-- the people they follow share publicly. What they shared before stays where it is.

create or replace function public.on_share() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce((select m.network_off from public.members m where m.id = new.sharer), false) then
    raise exception 'Switch your network on to share papers' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists shares_network on public.shares;
create trigger shares_network before insert on public.shares for each row execute function public.on_share();

create or replace function public.timeline(before timestamptz default null, lim int default 50) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() or coalesce((select m.network_off from public.members m where m.id = auth.uid()), false) then '[]'::jsonb
  else coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'doi', s.doi, 'pmid', s.pmid, 'title', s.title, 'journal', s.journal, 'year', s.year,
             'published', s.published, 'note', s.note, 'at', s.created, 'by', public.sender_row(m)) order by s.created desc)
    from (select s.* from public.shares s
          join public.follows f on f.followee = s.sharer and f.follower = auth.uid() and f.shares
          where not public.blocked_between(auth.uid(), s.sharer) and (before is null or s.created < before)
          order by s.created desc limit least(greatest(coalesce(lim, 50), 1), 200)) s
    join public.members m on m.id = s.sharer), '[]'::jsonb) end;
$$;

revoke all on function public.on_share() from public, anon, authenticated;
