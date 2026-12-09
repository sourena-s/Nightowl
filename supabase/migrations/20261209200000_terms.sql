-- Acceptance of the Terms of Use and Privacy Notice (docs/terms.html): who accepted which version, when, and from
-- what app. Written only by the server function (accept_terms); a membership is made only after the version in
-- force was accepted. Kept after an account is deleted only as long as the account exists (cascade).
create table if not exists public.terms_acceptances (
  user_id     uuid not null references auth.users (id) on delete cascade,
  email       text not null,
  version     text not null check (char_length(version) <= 40),
  accepted_at timestamptz not null default now(),
  client      text check (client is null or char_length(client) <= 300),
  primary key (user_id, version)
);
alter table public.terms_acceptances enable row level security;
revoke all on public.terms_acceptances from anon, authenticated;
