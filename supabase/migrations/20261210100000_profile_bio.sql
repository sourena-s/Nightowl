-- Your profile, December 2026: a short bio (300 characters at most) and up to 8 research keywords, shown under your
-- name. Your institute (affiliation) is taken from one of your papers by the server function (affiliation_from_paper);
-- set_profile can only remove it.

alter table public.members add column if not exists bio text;
alter table public.members add column if not exists keywords text[] not null default '{}';
alter table public.members drop constraint if exists members_bio_check;
alter table public.members add constraint members_bio_check check (bio is null or char_length(bio) <= 300);
alter table public.members drop constraint if exists members_keywords_check;
alter table public.members add constraint members_keywords_check check (cardinality(keywords) <= 8);

create or replace function public.person_row(m public.members) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', m.id, 'name', m.name, 'affiliation', m.affiliation, 'route', m.route, 'pmids', to_jsonb(m.pmids),
    'endorsed_by', m.endorsed_by, 'domain', m.email_domain, 'orcid', m.orcid, 'scholar', m.scholar, 'has_photo', m.photo is not null,
    'messages_on', m.messages_on, 'network_off', m.network_off, 'bio', m.bio, 'keywords', to_jsonb(m.keywords),
    'i_follow', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id),
    'reading_shares', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id and f.shares),
    'follows_me', exists (select 1 from public.follows f where f.follower = m.id and f.followee = auth.uid()));
$$;

-- as before (20261208200000_network_off.sql), and now bio, keywords, and removing the affiliation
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
  update public.members set
    network_off = coalesce(off, network_off),
    messages_on = case when off is not null then not off
                       when changes ? 'messages_on' then coalesce((changes ->> 'messages_on')::boolean, false) else messages_on end,
    orcid       = case when changes ? 'orcid' then nullif(changes ->> 'orcid', '') else orcid end,
    scholar     = case when changes ? 'scholar' then nullif(changes ->> 'scholar', '') else scholar end,
    photo       = case when changes ? 'photo' then nullif(changes ->> 'photo', '') else photo end,
    bio         = case when changes ? 'bio' then nullif(btrim(changes ->> 'bio'), '') else bio end,
    keywords    = case when changes ? 'keywords' then kws else keywords end,
    affiliation = case when changes ? 'affiliation' then null else affiliation end
  where id = auth.uid();
  return public.me();
end $$;
