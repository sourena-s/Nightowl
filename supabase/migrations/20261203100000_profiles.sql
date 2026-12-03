-- Profiles: a messages switch (off when someone joins), ORCID, Google Scholar profile and a photo.
-- Other members now see the domain of the address that verified someone (never the address itself).

alter table public.members add column if not exists messages_on boolean not null default false;
alter table public.members add column if not exists orcid text;
alter table public.members add column if not exists scholar text;
alter table public.members add column if not exists photo text;

alter table public.members drop constraint if exists members_orcid_check;
alter table public.members add constraint members_orcid_check check (orcid is null or orcid ~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$');
alter table public.members drop constraint if exists members_scholar_check;
alter table public.members add constraint members_scholar_check check (scholar is null or scholar ~ '^[A-Za-z0-9_-]{6,20}$');
-- a small square JPEG made by the app (256 x 256)
alter table public.members drop constraint if exists members_photo_check;
alter table public.members add constraint members_photo_check check (photo is null or (char_length(photo) <= 60000 and photo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'));

grant select (id, name, name_key, route, email_domain, affiliation, pmids, endorsed_by, verified_at, messages_on, orcid, scholar, photo)
  on public.members to authenticated;

create or replace function public.person_row(m public.members) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', m.id, 'name', m.name, 'affiliation', m.affiliation, 'route', m.route, 'pmids', to_jsonb(m.pmids),
    'endorsed_by', m.endorsed_by, 'domain', m.email_domain, 'orcid', m.orcid, 'scholar', m.scholar, 'photo', m.photo,
    'messages_on', m.messages_on,
    'i_follow', exists (select 1 from public.follows f where f.follower = auth.uid() and f.followee = m.id),
    'follows_me', exists (select 1 from public.follows f where f.follower = m.id and f.followee = auth.uid()));
$$;

-- Changes the signed-in member's own profile. Only the keys present in changes are touched; "" clears a field.
create or replace function public.set_profile(changes jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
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
  update public.members set
    messages_on = case when changes ? 'messages_on' then coalesce((changes ->> 'messages_on')::boolean, false) else messages_on end,
    orcid       = case when changes ? 'orcid' then nullif(changes ->> 'orcid', '') else orcid end,
    scholar     = case when changes ? 'scholar' then nullif(changes ->> 'scholar', '') else scholar end,
    photo       = case when changes ? 'photo' then nullif(changes ->> 'photo', '') else photo end
  where id = auth.uid();
  return public.me();
end $$;

-- Messages now also need both people to have messages switched on.
create or replace function public.send_message(recipient uuid, body text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  clean text := btrim(coalesce(body, ''));
  row public.messages;
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  if clean = '' then raise exception 'Empty message' using errcode = 'P0001'; end if;
  if char_length(clean) > 500 then raise exception 'Messages are limited to 500 characters' using errcode = 'P0001'; end if;
  if public.blocked_between(me, recipient) then raise exception 'You cannot message this person' using errcode = 'P0001'; end if;
  if not (exists (select 1 from public.follows where follower = me and followee = recipient)
          and exists (select 1 from public.follows where follower = recipient and followee = me)) then
    raise exception 'You can message someone once you follow each other' using errcode = 'P0001';
  end if;
  if not (select messages_on from public.members where id = me) then
    raise exception 'Turn on messages in your profile first' using errcode = 'P0001';
  end if;
  if not coalesce((select messages_on from public.members where id = send_message.recipient), false) then
    raise exception 'This author does not take messages' using errcode = 'P0001';
  end if;
  if (select count(*) from public.messages where sender = me and created > now() - interval '1 hour') >= 60 then
    raise exception 'Too many messages in the last hour' using errcode = 'P0001';
  end if;
  insert into public.messages (sender, recipient, body) values (me, send_message.recipient, clean) returning * into row;
  return jsonb_build_object('id', row.id, 'mine', true, 'body', row.body, 'at', row.created, 'read', false);
end $$;

revoke all on function public.person_row(public.members), public.set_profile(jsonb), public.send_message(uuid, text) from public, anon, authenticated;
grant execute on function public.set_profile(jsonb), public.send_message(uuid, text) to authenticated;
