-- The API keys a member has entered in the app (AI services, Hugging Face, OpenAlex), so they need not be typed again
-- after reinstalling. The tesseract function encrypts them (AES-256-GCM, with the server setting KEYS_SECRET) before
-- they are stored here, and only it reads them back, for their owner. Nobody else can read this table.

create table if not exists public.kept_keys (
  id      uuid primary key references auth.users (id) on delete cascade,
  iv      text not null,
  data    text not null check (char_length(data) <= 20000),
  updated timestamptz not null default now()
);

alter table public.kept_keys enable row level security;
revoke all on public.kept_keys from anon, authenticated;
