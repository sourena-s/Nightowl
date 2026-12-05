-- A corresponding author invites co-authors of one of their papers, at addresses on the corresponding author's own
-- institutional domain. Signing in with an invited address (which proves it) makes that person a member, endorsed by
-- the inviter. Only the server function (service role) touches this table.

create table if not exists public.invites (
  id           bigint generated always as identity primary key,
  email        text not null unique,          -- the invited address, at the inviter's domain
  name         text not null,                 -- the co-author's name as on the paper
  inviter_id   uuid not null references auth.users (id) on delete cascade,
  inviter_name text not null,
  pmid         bigint not null,
  title        text,
  created      timestamptz not null default now(),
  used         timestamptz
);
create index if not exists invites_inviter on public.invites (inviter_id, created);

alter table public.invites enable row level security;
revoke all on public.invites from anon;
revoke all on public.invites from authenticated;
