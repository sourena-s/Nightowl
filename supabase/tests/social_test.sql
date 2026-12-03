-- Run with: supabase/tests/run.sh  (plain Postgres 15+, with stub_supabase.sql applied before the migration)
\set ON_ERROR_STOP 1
set client_min_messages = warning;

create function public.t_eq(got anyelement, want anyelement, what text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: got %, want %', what, got, want; end if;
  raise notice 'ok  %', what;
end $$;
create function public.t_err(sql text, pattern text, what text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    if sqlerrm ~* pattern then raise notice 'ok  %', what; return; end if;
    raise exception 'FAIL %: wrong error "%"', what, sqlerrm;
  end;
  raise exception 'FAIL %: no error', what;
end $$;
create function public.t_as(who text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', who, false);
$$;
grant execute on function public.t_eq(anyelement, anyelement, text), public.t_err(text, text, text), public.t_as(text) to public;
set client_min_messages = notice;

-- a = corresponding author, b = endorsed coauthor, c = another author, u = signed in but unverified
insert into auth.users values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ann@uni.nl'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@uni.nl'),
  ('cccccccc-0000-0000-0000-000000000003', 'cat@lab.org'),
  ('dddddddd-0000-0000-0000-000000000004', 'dan@gmail.com');
set role service_role;
insert into public.members (id, name, name_key, route, email_domain, affiliation, pmids, endorsed_by) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann Müller', 'ann muller', 'author', 'uni.nl', 'Erasmus MC', '{111,222}', null),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'Bob de Vries', 'bob de vries', 'endorsed', 'uni.nl', null, '{111}', 'Ann Müller'),
  ('cccccccc-0000-0000-0000-000000000003', 'Cat Annan', 'cat annan', 'author', 'lab.org', null, '{333}', null);
reset role;

-- signed out
set role anon;
select public.t_err('select * from public.members', 'permission denied', 'anon cannot read members');
select public.t_err('select public.me()', 'permission denied', 'anon cannot call functions');
reset role;

-- unverified user sees nothing and can do nothing
set role authenticated;
select public.t_as('dddddddd-0000-0000-0000-000000000004');
select public.t_eq((select count(*) from public.members), 0::bigint, 'unverified sees no members');
select public.t_eq(public.me(), null::jsonb, 'unverified me() is null');
select public.t_eq(public.search_members('ann'), '[]'::jsonb, 'unverified search is empty');
select public.t_err($$insert into public.follows values ('dddddddd-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-000000000001')$$, 'violates|row-level', 'unverified cannot follow');
select public.t_err($$select public.send_message('aaaaaaaa-0000-0000-0000-000000000001','hi')$$, 'Not a verified member', 'unverified cannot message');

-- members cannot change membership or read endorsements or other people's email
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_err($$update public.members set route = 'author' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'permission denied', 'members cannot edit membership');
select public.t_err($$insert into public.members (id,name,name_key,route,email_domain) values ('dddddddd-0000-0000-0000-000000000004','x','x','author','x')$$, 'permission denied', 'members cannot add members');
select public.t_err('select * from public.endorsements', 'permission denied', 'members cannot read endorsements');
select public.t_err('select * from auth.users', 'permission denied', 'members cannot read emails');
select public.t_err($$select public.person_row(m) from public.members m$$, 'permission denied', 'internal helpers are not callable');
select public.t_err($$select public.blocked_between('bbbbbbbb-0000-0000-0000-000000000002','cccccccc-0000-0000-0000-000000000003')$$, 'permission denied', 'members cannot probe blocks between others');
select public.t_eq((select count(*) from public.members), 3::bigint, 'member sees members');
select public.t_err('select email_domain from public.members', 'permission denied', 'members cannot see email domains');
select public.t_eq(public.me() ->> 'name', 'Ann Müller', 'me() returns own profile');

-- search by folded words
select public.t_eq(jsonb_array_length(public.search_members('ann')), 1, 'search excludes self, finds Cat Annan');
select public.t_eq(public.search_members('de vries') -> 0 ->> 'name', 'Bob de Vries', 'search with two words');
select public.t_eq(jsonb_array_length(public.search_members('%')), 0, 'wildcards are not special');
select public.t_eq(jsonb_array_length(public.members_for_pmids('{111,999}')), 1, 'member by paper (excluding self)');

-- follow, follow back
insert into public.follows (follower, followee) values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002');
select public.t_err($$insert into public.follows values ('bbbbbbbb-0000-0000-0000-000000000002','cccccccc-0000-0000-0000-000000000003')$$, 'row-level', 'cannot follow on behalf of someone else');
select public.t_err($$select public.send_message('bbbbbbbb-0000-0000-0000-000000000002','hello')$$, 'follow each other', 'one-way follow cannot message');

select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq(jsonb_array_length(public.inbox(null) -> 'followers'), 1, 'B sees new follower');
select public.t_eq((public.inbox(null) -> 'followers' -> 0 ->> 'i_follow')::boolean, false, 'B does not follow A yet');
select public.t_eq((public.inbox(now() + interval '1 minute') -> 'followers'), '[]'::jsonb, 'inbox since later is empty');
insert into public.follows (follower, followee) values ('bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq((public.member('aaaaaaaa-0000-0000-0000-000000000001') ->> 'follows_me')::boolean, true, 'mutual: A follows B');
select public.t_eq((public.member('aaaaaaaa-0000-0000-0000-000000000001') ->> 'i_follow')::boolean, true, 'mutual: B follows A');

-- messages
select public.t_eq(public.send_message('aaaaaaaa-0000-0000-0000-000000000001', '  Have you seen PMID 333?  ') ->> 'body', 'Have you seen PMID 333?', 'mutual followers can message (trimmed)');
select public.t_err($$select public.send_message('aaaaaaaa-0000-0000-0000-000000000001', repeat('x', 501))$$, '500 characters', 'messages limited to 500 characters');
select public.t_err($$select public.send_message('aaaaaaaa-0000-0000-0000-000000000001', '   ')$$, 'Empty', 'empty message refused');
select public.t_err($$insert into public.messages (sender, recipient, body) values ('bbbbbbbb-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','x')$$, 'permission denied', 'no direct inserts');
select public.t_err($$update public.messages set body = 'changed'$$, 'permission denied', 'no editing messages');

select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq((public.inbox(null) ->> 'unread')::int, 1, 'A has one unread');
select public.t_eq(public.inbox(null) -> 'messages' -> 0 ->> 'name', 'Bob de Vries', 'inbox names the sender');
select public.t_eq((public.conversations() -> 0 ->> 'unread')::int, 1, 'conversation shows unread');
select public.t_eq(jsonb_array_length(public.thread('bbbbbbbb-0000-0000-0000-000000000002')), 1, 'thread has the message');
select public.t_eq(public.mark_read('bbbbbbbb-0000-0000-0000-000000000002'), 1, 'mark read');
select public.t_eq((public.inbox(null) ->> 'unread')::int, 0, 'nothing unread after reading');
select public.send_message('bbbbbbbb-0000-0000-0000-000000000002', 'Yes, thanks!');
select public.t_eq((public.thread('bbbbbbbb-0000-0000-0000-000000000002') -> 1 ->> 'mine')::boolean, true, 'reply is mine, in order');

-- third parties see nothing of it
select public.t_as('cccccccc-0000-0000-0000-000000000003');
select public.t_eq((select count(*) from public.messages), 0::bigint, 'others cannot read the messages');
select public.t_eq(public.thread('bbbbbbbb-0000-0000-0000-000000000002'), '[]'::jsonb, 'others get no thread');
select public.t_eq((select count(*) from public.follows), 0::bigint, 'others cannot see follow lists');

-- report and block
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq(public.report('bbbbbbbb-0000-0000-0000-000000000002', (select min(id) from public.messages), 'spam'), true, 'report a message');
insert into public.blocks (blocker, blocked) values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq((select count(*) from public.follows), 0::bigint, 'blocking removes follows both ways');
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq(public.member('aaaaaaaa-0000-0000-0000-000000000001'), null::jsonb, 'blocked person cannot see blocker');
select public.t_eq(jsonb_array_length(public.search_members('ann')), 1, 'blocked person finds only Cat Annan');
select public.t_err($$insert into public.follows values ('bbbbbbbb-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001')$$, 'row-level', 'blocked person cannot follow again');
select public.t_err($$select public.send_message('aaaaaaaa-0000-0000-0000-000000000001','hi')$$, 'cannot message', 'blocked person cannot message');
select public.t_eq((select count(*) from public.blocks), 0::bigint, 'blocked person cannot see the block');
reset role;
select public.t_eq((select body from public.reports), 'Have you seen PMID 333?', 'report keeps a copy of the message');

-- deleting an account removes everything about it
delete from auth.users where id = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.t_eq((select count(*) from public.messages), 0::bigint, 'account deletion removes their messages');
select public.t_eq((select count(*) from public.members), 2::bigint, 'account deletion removes membership');

\echo ALL SOCIAL SQL TESTS PASSED
