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
-- new members start with their network off; these switch it on (as their profile would)
select public.t_eq((select count(*) from public.members where network_off), 3::bigint, 'the network starts off for new members');
update public.members set network_off = false;

reset role;

-- signed out
set role anon;
select public.t_err('select * from public.members', 'permission denied', 'anon cannot read members');
select public.t_err('select public.me()', 'permission denied', 'anon cannot call functions');
reset role;

-- unverified user sees nothing and can do nothing
set role authenticated;
select public.t_as('dddddddd-0000-0000-0000-000000000004');
select public.t_err('select count(*) from public.members', 'permission denied', 'unverified cannot read the members table');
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
select public.t_err('select id, photo from public.members', 'permission denied', 'members read each other only through the functions');
select public.t_eq(jsonb_array_length(public.search_members('annan')), 1, 'member finds the others');
select public.t_eq(public.member('bbbbbbbb-0000-0000-0000-000000000002') ->> 'domain', 'uni.nl', 'members see verified domains (not addresses)');
select public.t_eq(public.me() ->> 'name', 'Ann Müller', 'me() returns own profile');
select public.t_eq(public.me() ->> 'domain', 'uni.nl', 'profile shows the verified domain');
select public.t_eq((public.me() ->> 'messages_on')::boolean, false, 'messages start switched off');
select public.t_eq(public.set_profile('{"orcid": "0000-0002-1825-009X", "scholar": "AbC_12-xyZ09"}') ->> 'orcid', '0000-0002-1825-009X', 'set ORCID and Scholar');
select public.t_eq(public.me() ->> 'scholar', 'AbC_12-xyZ09', 'Scholar stored');
select public.t_err($$select public.set_profile('{"orcid": "12345"}')$$, 'ORCID looks like', 'bad ORCID refused');
select public.t_err($$select public.set_profile('{"scholar": "https://evil/"}')$$, 'not a Google Scholar', 'bad Scholar id refused');
select public.t_err($$select public.set_profile('{"photo": "data:image/png;base64,AAAA"}')$$, 'photo could not', 'only app-made JPEG photos');
select public.t_err($$select public.set_profile(jsonb_build_object('photo', 'data:image/jpeg;base64,' || repeat('A', 60000)))$$, 'photo could not', 'photo size limited');
select public.t_eq(public.set_profile('{"photo": "data:image/jpeg;base64,/9j/AA=="}') ->> 'photo', 'data:image/jpeg;base64,/9j/AA==', 'photo stored');
select public.t_eq((public.me() ->> 'has_photo')::boolean, true, 'lists say there is a photo');
select public.t_eq(public.set_profile('{"orcid": ""}') ->> 'orcid', null, 'empty clears a field');
select public.t_eq(public.set_profile('{"bio": "  Glia and sleep, Amsterdam.  "}') ->> 'bio', 'Glia and sleep, Amsterdam.', 'bio stored, trimmed');
select public.t_err($$select public.set_profile(jsonb_build_object('bio', repeat('a', 301)))$$, '300 characters', 'bio length limited');
select public.t_eq(public.set_profile('{"keywords": ["Microglia", "microglia", "Sleep", "x"]}') -> 'keywords', '["Microglia", "Sleep"]'::jsonb, 'keywords: duplicates and one-letter ones dropped');
select public.t_err($$select public.set_profile('{"keywords": ["A1","A2","A3","A4","A5","A6","A7","A8","A9"]}')$$, 'at most 8', 'at most 8 keywords');
select public.t_err($$select public.set_profile('{"affiliation": "Harvard"}')$$, 'taken from one of your papers', 'an institute cannot be typed in');
select public.t_eq(public.set_profile('{"affiliation": ""}') ->> 'affiliation', null, 'the institute can be removed');
select public.t_eq(public.set_profile('{"library_share": "followers"}') ->> 'library_share', 'followers', 'library shared with followers');
select public.t_err($$select public.set_profile('{"library_share": "world"}')$$, 'no one, your followers or everyone', 'only off, followers or everyone');
select public.t_eq(public.set_profile('{"library_share": "off"}') ->> 'library_share', 'off', 'and off again');
select public.t_eq(public.set_profile('{"library_share": "everyone"}') ->> 'library_share', 'everyone', 'shared with everyone');
select public.t_eq(public.set_profile('{"logic_open": true, "logic": {"people": [{"kind": "author", "label": "Ann Muller"}], "journals": []}}') ->> 'logic_open', 'true', 'reading logic shared openly');
select public.t_eq(jsonb_array_length(public.me() -> 'logic' -> 'people')::text, '1', 'and the logic kept');
select public.t_err($$select public.set_profile('{"logic": {"people": "everyone"}}')$$, 'Not a reading logic', 'a logic is two lists');
select public.t_err($$select public.set_profile(jsonb_build_object('logic', jsonb_build_object('people', (select jsonb_agg(i) from generate_series(1, 301) i))))$$, 'too long to share', 'at most 300 people');
select public.t_eq(public.set_profile('{"logic_open": false}') ->> 'logic_open', 'false', 'and private again');
select public.t_eq(public.set_profile('{"logic_share": "followers"}') ->> 'logic_share', 'followers', 'reading logic shared with followers');
select public.t_eq(public.me() ->> 'logic_open', 'true', 'logic_open follows it, for older apps');
select public.t_err($$select public.set_profile('{"logic_share": "world"}')$$, 'no one, your followers or everyone', 'reading logic: only off, followers or everyone');
select public.t_eq(public.set_profile('{"logic_open": true}') ->> 'logic_share', 'everyone', 'an older app switching it on: everyone');
select public.t_eq(public.set_profile('{"logic_share": "off"}') ->> 'logic_open', 'false', 'off: logic_open off too');
select public.t_eq(public.set_profile('{"network_off": true}') ->> 'library_share', 'off', 'deactivating the network stops sharing the library');
select public.t_err($$select public.set_profile('{"library_share": "followers"}')$$, 'Switch your network on first', 'no sharing while the network is off');
select public.t_eq(public.set_profile('{"network_off": false}') ->> 'library_share', 'off', 'switched on again: the library stays private until shared again');
select public.set_profile('{"messages_on": false}');   -- as before these checks (switching the network on turned messages on)
select public.t_eq(public.me() ->> 'scholar', 'AbC_12-xyZ09', 'other fields untouched');
select public.t_err($$update public.members set messages_on = true$$, 'permission denied', 'profile only changes through set_profile');

-- search by folded words
select public.t_eq(jsonb_array_length(public.search_members('ann')), 1, 'search excludes self, finds Cat Annan');
select public.t_eq(public.search_members('de vries') -> 0 ->> 'name', 'Bob de Vries', 'search with two words');
select public.t_eq(jsonb_array_length(public.search_members('%')), 0, 'wildcards are not special');
select public.t_eq(jsonb_array_length(public.members_for_pmids('{111,999}')), 1, 'member by paper (excluding self)');

-- follow, follow back
-- following asks first: a request, pending until the other answers
select public.t_err($$insert into public.follows (follower, followee) values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002')$$, 'row-level', 'no follow without an accepted request');
select public.t_eq(public.request_follow('bbbbbbbb-0000-0000-0000-000000000002') ->> 'state', 'pending', 'A asks to follow B');
select public.t_eq((public.member('bbbbbbbb-0000-0000-0000-000000000002') ->> 'follow_pending')::boolean, true, 'A sees the request pending');
select public.t_eq((public.member('bbbbbbbb-0000-0000-0000-000000000002') ->> 'i_follow')::boolean, false, 'not following yet');
select public.t_eq(public.follow_requests('bbbbbbbb-0000-0000-0000-000000000002') -> 0 ->> 'mine', 'true', 'in their conversation: A asked');
select public.t_err($$select public.answer_follow('bbbbbbbb-0000-0000-0000-000000000002', true)$$, 'No request', 'A cannot answer their own request');
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq(public.follow_requests() -> 0 -> 'person' ->> 'name', 'Ann Müller', 'B sees the request');
select public.t_eq(public.answer_follow('aaaaaaaa-0000-0000-0000-000000000001', true) ->> 'state', 'accepted', 'B accepts');
select public.t_err($$select public.answer_follow('aaaaaaaa-0000-0000-0000-000000000001', false)$$, 'No request', 'answered once');
select public.t_eq((public.follow_requests('aaaaaaaa-0000-0000-0000-000000000001') -> 0 ->> 'accepted')::boolean, true, 'the answer in the conversation');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq((public.member('bbbbbbbb-0000-0000-0000-000000000002') ->> 'i_follow')::boolean, true, 'accepted: A follows B');
select public.t_eq(public.request_follow('bbbbbbbb-0000-0000-0000-000000000002') ->> 'state', 'following', 'asking again: already following');
select public.t_eq(public.request_follow('cccccccc-0000-0000-0000-000000000003') ->> 'state', 'pending', 'A asks C');
select public.t_as('cccccccc-0000-0000-0000-000000000003');
select public.t_eq(public.answer_follow('aaaaaaaa-0000-0000-0000-000000000001', false) ->> 'state', 'declined', 'C declines');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq((public.member('cccccccc-0000-0000-0000-000000000003') ->> 'i_follow')::boolean, false, 'declined: not following');
select public.t_eq((public.member('cccccccc-0000-0000-0000-000000000003') ->> 'follow_pending')::boolean, false, 'and no longer pending');
select public.t_err($$insert into public.follows values ('bbbbbbbb-0000-0000-0000-000000000002','cccccccc-0000-0000-0000-000000000003')$$, 'row-level', 'cannot follow on behalf of someone else');
select public.t_err($$select public.send_message('bbbbbbbb-0000-0000-0000-000000000002','hello')$$, 'Turn on messages', 'messages need the switch on, following is not enough');

select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq(jsonb_array_length(public.inbox(null) -> 'followers'), 1, 'B sees new follower');
select public.t_eq((public.inbox(null) -> 'followers' -> 0 ->> 'i_follow')::boolean, false, 'B does not follow A yet');
select public.t_eq((public.inbox(now() + interval '1 minute') -> 'followers'), '[]'::jsonb, 'inbox since later is empty');
select public.request_follow('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.answer_follow('bbbbbbbb-0000-0000-0000-000000000002', true);
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq((public.member('aaaaaaaa-0000-0000-0000-000000000001') ->> 'follows_me')::boolean, true, 'mutual: A follows B');
select public.t_eq((public.member('aaaaaaaa-0000-0000-0000-000000000001') ->> 'i_follow')::boolean, true, 'mutual: B follows A');
-- both unfollow, then follow again: each a new request, to be answered again
delete from public.follows where follower = 'bbbbbbbb-0000-0000-0000-000000000002' and followee = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
delete from public.follows where follower = 'aaaaaaaa-0000-0000-0000-000000000001' and followee = 'bbbbbbbb-0000-0000-0000-000000000002';
select public.t_eq((public.member('bbbbbbbb-0000-0000-0000-000000000002') ->> 'i_follow')::boolean, false, 'unfollowed');
select public.t_err($$insert into public.follows (follower, followee) values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002')$$, 'row-level', 'after unfollowing, the old answer does not let you back in');
select public.t_eq(public.request_follow('bbbbbbbb-0000-0000-0000-000000000002') ->> 'state', 'pending', 'A asks again: pending');
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq(public.request_follow('aaaaaaaa-0000-0000-0000-000000000001') ->> 'state', 'pending', 'B asks again too: pending');
select public.t_eq((select count(*) from jsonb_array_elements(public.follow_requests()) q where q ->> 'answered' is null and (q ->> 'mine')::boolean = false)::int, 1, 'B sees A''s new request, open');
select public.t_eq((select count(*) from jsonb_array_elements(public.follow_requests('aaaaaaaa-0000-0000-0000-000000000001')) q where q ->> 'answered' is null)::int, 2, 'in their conversation: both requests open');
select public.t_eq(public.answer_follow('aaaaaaaa-0000-0000-0000-000000000001', true) ->> 'state', 'accepted', 'B accepts A again');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq(public.answer_follow('bbbbbbbb-0000-0000-0000-000000000002', true) ->> 'state', 'accepted', 'A accepts B again');
select public.t_eq((public.member('bbbbbbbb-0000-0000-0000-000000000002') ->> 'i_follow')::boolean and (public.member('bbbbbbbb-0000-0000-0000-000000000002') ->> 'follows_me')::boolean, true, 'following each other again');
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');

-- messages: off by default for everyone
select public.t_err($$select public.send_message('aaaaaaaa-0000-0000-0000-000000000001', 'hi')$$, 'Turn on messages', 'messages are off when you join');
select public.t_eq((public.set_profile('{"messages_on": true}') ->> 'messages_on')::boolean, true, 'switch messages on');
select public.t_err($$select public.send_message('aaaaaaaa-0000-0000-0000-000000000001', 'hi')$$, 'does not take messages', 'recipient with messages off');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.set_profile('{"messages_on": true}');
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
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

-- sharing: one tap, seen by readers who want shares
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq(public.share_paper('{"doi": "10.1000/ABC", "title": "Microglia and ageing", "journal": "Brain Research", "year": 2024}') ->> 'again', 'false', 'share a paper');
select public.t_eq(public.share_paper('{"doi": "10.1000/abc", "title": "Microglia and ageing"}') ->> 'again', 'true', 'sharing again does nothing');
select public.t_eq(public.share_paper('{"pmid": "333", "title": "A PubMed-only paper"}') ->> 'shared', 'true', 'share by PubMed ID');
select public.t_err($$select public.share_paper('{"title": "No identifiers"}')$$, 'DOI or PubMed', 'needs a DOI or PMID');
select public.t_err($$select public.share_paper('{"doi": "not-a-doi", "title": "x"}')$$, 'DOI does not look right', 'bad DOI refused');
select public.t_err('select * from public.shares', 'permission denied', 'shares only through the functions');
select public.t_eq(jsonb_array_length(public.my_shares()), 2, 'my shares');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq(jsonb_array_length(public.timeline()), 2, 'reader sees the shares');
select public.t_eq(public.timeline() -> 0 -> 'by' ->> 'name', 'Bob de Vries', 'timeline names the sharer');
select public.t_eq(public.timeline() -> 1 ->> 'doi', '10.1000/abc', 'DOI stored lower case');
select public.t_eq((public.inbox(now() - interval '1 minute') ->> 'shared')::int, 2, 'inbox counts new shares');
select public.t_eq((public.member('bbbbbbbb-0000-0000-0000-000000000002') ->> 'reading_shares')::boolean, true, 'reading their shares by default');
select public.t_eq(public.set_reading_shares('bbbbbbbb-0000-0000-0000-000000000002', false), true, 'switch their shares off');
select public.t_eq(public.timeline(), '[]'::jsonb, 'no shares when switched off');
select public.set_reading_shares('bbbbbbbb-0000-0000-0000-000000000002', true);
select public.t_as('cccccccc-0000-0000-0000-000000000003');
select public.t_eq(public.timeline(), '[]'::jsonb, 'non-readers do not see shares');
select public.t_eq(public.unshare(1), false, 'cannot unshare someone else''s');

-- notes with shares, sender details, papers sent to one person
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq(public.share_paper('{"doi": "10.1000/abc", "title": "Microglia and ageing", "note": "Figure 3 is the key one"}') ->> 'again', 'true', 'sharing again with a note');
select public.t_eq(public.my_shares() -> 1 ->> 'note', 'Figure 3 is the key one', 'the note was kept');
select public.t_err($$select public.share_paper(jsonb_build_object('doi','10.1000/long','title','x','note',repeat('n',281)))$$, 'limited to 280', 'notes are short');
select public.t_eq(public.set_share_note((public.my_shares() -> 1 ->> 'id')::bigint, 'Figure 2 now'), true, 'change the note of a share');
select public.t_eq(public.my_shares() -> 1 ->> 'note', 'Figure 2 now', 'the changed note is kept');
select public.t_eq(public.set_share_note((public.my_shares() -> 1 ->> 'id')::bigint, ''), true, 'remove the note');
select public.t_eq(public.my_shares() -> 1 -> 'note', 'null'::jsonb, 'the note is gone');
select public.t_err($$select public.set_share_note(1, repeat('n', 281))$$, 'limited to 280', 'changed notes are short too');
select public.share_paper('{"doi": "10.1000/abc", "title": "Microglia and ageing", "note": "Figure 3 is the key one"}');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq(public.timeline() -> 1 ->> 'note', 'Figure 3 is the key one', 'readers see the note');
select public.t_eq(public.timeline() -> 0 -> 'by' ->> 'name', 'Bob de Vries', 'sender details come with the paper');
select public.t_eq(public.timeline() -> 0 -> 'by' ? 'domain', true, 'with their institution domain');
select public.t_as('cccccccc-0000-0000-0000-000000000003');
select public.t_eq(public.timeline(), '[]'::jsonb, 'non-readers see no notes');
select public.t_err('select * from public.sends', 'permission denied', 'sends only through the functions');

-- both switch messages on, then Ann sends Bob a paper
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq(public.send_paper('bbbbbbbb-0000-0000-0000-000000000002', '{"doi": "10.1000/xyz", "title": "A sent paper", "note": "For your grant", "stars": 2}') ->> 'again', 'false', 'send a paper');
select public.t_eq(public.send_paper('bbbbbbbb-0000-0000-0000-000000000002', '{"doi": "10.1000/XYZ", "title": "A sent paper"}') ->> 'again', 'true', 'sending twice does nothing');
select public.t_err($$select public.send_paper('aaaaaaaa-0000-0000-0000-000000000001', '{"doi": "10.1000/xyz", "title": "x"}')$$, 'yourself', 'not to yourself');
select public.t_err($$select public.send_paper('bbbbbbbb-0000-0000-0000-000000000002', '{"title": "x"}')$$, 'DOI or PubMed', 'needs an identifier');
select public.t_as('cccccccc-0000-0000-0000-000000000003');
select public.t_eq(public.received_papers(), '[]'::jsonb, 'others receive nothing');
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq(public.received_papers() -> 0 ->> 'note', 'For your grant', 'recipient sees the paper and note');
select public.t_eq(public.received_papers() -> 0 -> 'by' ->> 'name', 'Ann Müller', 'and who sent it');
select public.t_eq(public.received_papers() -> 0 ->> 'stars', '2', 'with the sender''s stars');
select public.t_eq(public.thread_papers('aaaaaaaa-0000-0000-0000-000000000001') -> 0 ->> 'stars', '2', 'the thread shows the stars too');
select public.t_eq((public.inbox(now() - interval '1 minute') ->> 'sent')::int, 1, 'inbox counts papers sent to me');
select public.t_eq(public.thread_papers('aaaaaaaa-0000-0000-0000-000000000001') -> 0 ->> 'title', 'A sent paper', 'the paper shows in our message thread');
select public.t_eq(public.thread_papers('aaaaaaaa-0000-0000-0000-000000000001') -> 0 ->> 'mine', 'false', 'as sent to me');
select public.t_as('cccccccc-0000-0000-0000-000000000003');
select public.t_eq(public.thread_papers('aaaaaaaa-0000-0000-0000-000000000001'), '[]'::jsonb, 'not in anyone else''s thread');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq(public.thread_papers('bbbbbbbb-0000-0000-0000-000000000002') -> 0 ->> 'mine', 'true', 'and as sent by me in the sender''s thread');
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq(public.drop_received(1), false, 'cannot remove someone else''s copy');
select public.t_as('bbbbbbbb-0000-0000-0000-000000000002');
select public.t_eq(public.drop_received(1), true, 'remove a received paper');
select public.t_eq(public.received_papers(), '[]'::jsonb, 'gone from my list');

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

-- messaging needs no follow: any two members with messages on
set role authenticated;
select public.t_as('cccccccc-0000-0000-0000-000000000003');
select public.set_profile('{"messages_on": true}');
select public.t_eq(public.send_message('aaaaaaaa-0000-0000-0000-000000000001', 'Hello from a stranger') ->> 'body', 'Hello from a stranger', 'message without following');
select public.t_err($$select public.send_message('cccccccc-0000-0000-0000-000000000003', 'me')$$, 'yourself', 'no messages to yourself');

-- each member's backup: only theirs, replaced in place, not more than once a minute
select public.t_eq(public.save_backup('H4sIAAAA', 'gzip+base64', 12) ->> 'saved', 'true', 'backup saved');
select public.t_eq(public.backup_info() ->> 'papers', '12', 'backup info without the data');
select public.t_eq(public.my_backup() ->> 'data', 'H4sIAAAA', 'the backup comes back');
select public.t_err($$select public.save_backup('again')$$, 'less than 5 seconds', 'not more than once every 5 seconds');
select public.t_err($$select public.save_backup('x', 'zip')$$, 'Unknown encoding', 'known encodings only');
-- another device saved meanwhile: a save based on an older copy is refused
reset role;
update public.backups set updated = now() - interval '1 minute' where id = 'cccccccc-0000-0000-0000-000000000003';
set role authenticated;
select public.t_err($$select public.save_backup('stale', 'json', 1, now() - interval '1 hour')$$, 'conflict', 'a save over a copy this device did not see is refused');
select public.t_eq(public.save_backup('newer', 'json', 13, (public.backup_info() ->> 'at')::timestamptz) ->> 'saved', 'true', 'a save over the copy it saw goes through');
select public.t_eq(public.my_backup() ->> 'data', 'newer', 'the new copy is kept');
select public.t_eq(public.my_backup(true) ->> 'data', 'H4sIAAAA', 'and the one before it, for undoing a bad save');
select public.t_err($$select * from public.backups$$, 'permission denied', 'nobody reads the table directly');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq(public.my_backup(), null::jsonb, 'nobody else sees it');
select public.t_as('cccccccc-0000-0000-0000-000000000003');

-- a reading list rides on a message
select public.t_eq(public.send_reading_list('aaaaaaaa-0000-0000-0000-000000000001',
  '{"people":[{"kind":"author","label":"Athene Noctua","oa":"filter=author.id:A1","keywords":[]}],"journals":[{"kind":"journal","label":"Glia","oa":"filter=primary_location.source.id:S1","keywords":["tau, glia"]}]}') ->> 'body',
  'Sent you their reading list: 1 person, 1 journal', 'reading list sent as a message');
select public.t_err($$select public.send_reading_list('aaaaaaaa-0000-0000-0000-000000000001', '{"people":[],"journals":[]}')$$, 'empty', 'no empty lists');
select public.t_err($$select public.send_reading_list('aaaaaaaa-0000-0000-0000-000000000001', '{"people":"x"}')$$, 'Not a reading list', 'lists are lists');
select public.t_eq((public.thread('aaaaaaaa-0000-0000-0000-000000000001') -> -1 -> 'list' -> 'journals' -> 0 ->> 'label'), 'Glia', 'the thread carries the list');
-- deactivate network: hidden from search and new followers, no messages; connections stay
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
delete from public.follows where follower = 'aaaaaaaa-0000-0000-0000-000000000001' or followee = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.set_profile('{"messages_on": true}');
select public.request_follow('cccccccc-0000-0000-0000-000000000003');
select public.t_as('cccccccc-0000-0000-0000-000000000003');
select public.answer_follow('aaaaaaaa-0000-0000-0000-000000000001', true);
select public.t_eq((public.set_profile('{"network_off": true}') ->> 'messages_on')::boolean, false, 'network off switches messages off');
select public.t_eq((public.me() ->> 'network_off')::boolean, true, 'network off is kept');
select public.t_err($$select public.set_profile('{"messages_on": true}')$$, 'network on first', 'no messages while the network is off');
select public.t_err($$select public.share_paper('{"doi": "10.7777/off1", "title": "Not shared"}')$$, 'network on to share', 'no sharing while the network is off');
select public.t_eq(public.timeline(), '[]'::jsonb, 'no shared papers come in while the network is off');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq(public.member('cccccccc-0000-0000-0000-000000000003') ->> 'name', 'Cat Annan', 'a follower still sees them');
select public.t_err($$select public.send_message('cccccccc-0000-0000-0000-000000000003', 'hi')$$, 'does not take messages', 'no messages to a member whose network is off');
delete from public.follows where follower = 'aaaaaaaa-0000-0000-0000-000000000001' and followee = 'cccccccc-0000-0000-0000-000000000003';
select public.t_eq(jsonb_array_length(public.search_members('annan')), 0, 'not found by name once not connected');
select public.t_eq(jsonb_array_length(public.members_for_pmids('{333}')), 0, 'not found by paper');
select public.t_eq(public.member('cccccccc-0000-0000-0000-000000000003'), null::jsonb, 'profile not opened directly');
select public.t_eq(public.photos('{cccccccc-0000-0000-0000-000000000003}'), '{}'::jsonb, 'nor their photo');
select public.t_err($$insert into public.follows (follower, followee) values ('aaaaaaaa-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000003')$$, 'row-level', 'no new followers');
select public.t_err($$select public.request_follow('cccccccc-0000-0000-0000-000000000003')$$, 'new followers', 'no follow requests while their network is off');
select public.t_as('cccccccc-0000-0000-0000-000000000003');
select public.t_eq((public.set_profile('{"network_off": false}') ->> 'messages_on')::boolean, true, 'network on switches messages on');
select public.t_as('aaaaaaaa-0000-0000-0000-000000000001');
select public.t_eq(jsonb_array_length(public.search_members('annan')), 1, 'found again');

-- the name: from the papers, changed a little
select public.t_eq(public.name_change_ok('Sourena Soheili Nezhad', 'Sourena Soheili-Nezhad'), true, 'a space made a hyphen');
select public.t_eq(public.name_change_ok('Sourena SoheiliNezhad', 'Sourena Soheili-Nezhad'), true, 'a hyphen added');
select public.t_eq(public.name_change_ok('Sourena soheili Nezhad', 'Sourena Soheili Nezhad'), true, 'one letter''s case');
select public.t_eq(public.name_change_ok('SourenaSoheili', 'Sourena Soheili'), true, 'a space added');
select public.t_eq(public.name_change_ok('sourena soheili', 'Sourena Soheili'), false, 'two letters'' case');
select public.t_eq(public.name_change_ok('Sourena Soheili', 'Sorena Soheili'), false, 'a letter taken away');
select public.t_eq(public.name_change_ok('Sourena Soheili', 'Sourena Soheilli'), false, 'a letter added');
select public.t_eq(public.name_change_ok('Ann Beta', 'Ann  Beta'), false, 'two spaces in a row');
select public.t_eq(public.name_change_ok('AnnBetaGamma', 'Ann Beta Gamma'), false, 'two spaces added');
select public.t_eq(public.my_paper_name(), public.me() ->> 'name', 'the name from the papers, before any change');
select public.t_err($$select public.set_name('Someone Else')$$, 'one space and one hyphen', 'another name is refused');
select public.t_eq(public.set_name(lower(substr(public.me() ->> 'name', 1, 1)) || substr(public.me() ->> 'name', 2)) ->> 'name' <> '', true, 'a small change is saved');
select public.t_eq(public.my_paper_name() <> public.me() ->> 'name', true, 'the name from the papers kept apart');
select public.t_eq(public.set_name(public.my_paper_name()) ->> 'name', public.my_paper_name(), 'changed back');
reset role;

\echo ALL SOCIAL SQL TESTS PASSED
