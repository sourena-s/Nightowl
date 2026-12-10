-- A member's second address and a new institutional address. Only the server function (service role) touches these.
--
-- member_emails: a personal address, proven with an emailed code. With it and the account's password a member signs
-- in: the server checks the password against the account's institutional address before it says which account it is.
-- email_codes: an open code for a personal address or a new institutional address (one of each per member).
-- endorsements.new_email: a corresponding author's confirmation that is for a new institutional address of a member
-- (not for joining); approved, the account's address becomes it.

create table if not exists public.member_emails (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null unique,
  verified_at timestamptz not null default now()
);

create table if not exists public.email_codes (
  id          uuid not null references auth.users (id) on delete cascade,
  purpose     text not null check (purpose in ('personal', 'institution')),
  email       text not null,
  code_hash   text not null,               -- 'proved' once the code was typed (an institutional address awaiting its check)
  attempts    int not null default 0,
  sends       int not null default 1,      -- codes sent since first_sent, to limit them per day
  first_sent  timestamptz not null default now(),
  created     timestamptz not null default now(),
  primary key (id, purpose)
);

alter table public.member_emails enable row level security;
alter table public.email_codes enable row level security;
revoke all on public.member_emails, public.email_codes from anon, authenticated;

alter table public.endorsements add column if not exists new_email text;

-- whose address this is: an account's own sign-in address or a member's personal one (null when nobody's)
create or replace function public.address_owner(e text) returns uuid
language sql stable security definer set search_path = public, auth as $$
  select id from (
    select u.id from auth.users u where lower(u.email) = lower(trim(e))
    union all
    select m.id from public.member_emails m where lower(m.email) = lower(trim(e))
  ) x limit 1;
$$;
revoke execute on function public.address_owner(text) from public, anon, authenticated;
grant execute on function public.address_owner(text) to service_role;
