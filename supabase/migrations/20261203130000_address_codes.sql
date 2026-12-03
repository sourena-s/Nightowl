-- Endorsement by a corresponding author found by name or paper. Before the request is sent, the person proves they own
-- their address at the corresponding author's institution with a code emailed there. One open code per user; only the
-- server function (service role) touches this table.

create table if not exists public.address_codes (
  id             uuid primary key references auth.users (id) on delete cascade,
  email          text not null,              -- the address being proven, at the endorser's domain
  code_hash      text not null,
  claimed_name   text not null,
  endorser_name  text not null,
  endorser_email text not null,
  pmid           bigint not null,            -- a paper on which the endorser is the contact author
  title          text,
  attempts       int not null default 0,
  sends          int not null default 1,     -- codes sent since first_sent, to limit them per day
  first_sent     timestamptz not null default now(),
  created        timestamptz not null default now()
);

alter table public.address_codes enable row level security;
revoke all on public.address_codes from anon;
revoke all on public.address_codes from authenticated;
