-- A member sends their reading list (the people and journals they read, with each journal's keyword groups) to another
-- member as a private message. The list rides on the message; the receiver ticks what to import. Same rules as messages.

alter table public.messages add column if not exists list jsonb;
alter table public.messages drop constraint if exists messages_list_size;
alter table public.messages add constraint messages_list_size check (list is null or (jsonb_typeof(list) = 'object' and pg_column_size(list) <= 60000));

create or replace function public.send_reading_list(recipient uuid, list jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  people jsonb := coalesce(list -> 'people', '[]'::jsonb);
  journals jsonb := coalesce(list -> 'journals', '[]'::jsonb);
  np int;
  nj int;
  clean jsonb;
  row public.messages;
begin
  if not public.is_member() then raise exception 'Not a verified member' using errcode = 'P0001'; end if;
  if jsonb_typeof(people) <> 'array' or jsonb_typeof(journals) <> 'array' then raise exception 'Not a reading list' using errcode = 'P0001'; end if;
  np := jsonb_array_length(people);
  nj := jsonb_array_length(journals);
  if np + nj = 0 then raise exception 'The list is empty' using errcode = 'P0001'; end if;
  if np > 300 or nj > 300 then raise exception 'Lists are limited to 300 people and 300 journals' using errcode = 'P0001'; end if;
  if me = send_reading_list.recipient then raise exception 'You cannot message yourself' using errcode = 'P0001'; end if;
  if public.blocked_between(me, recipient) then raise exception 'You cannot message this person' using errcode = 'P0001'; end if;
  if not (select messages_on from public.members where id = me) then
    raise exception 'Turn on messages in your profile first' using errcode = 'P0001';
  end if;
  if not coalesce((select messages_on from public.members where id = send_reading_list.recipient), false) then
    raise exception 'This author does not take messages' using errcode = 'P0001';
  end if;
  if (select count(*) from public.messages m where m.sender = me and m.list is not null and m.created > now() - interval '1 hour') >= 10 then
    raise exception 'Too many reading lists sent in the last hour' using errcode = 'P0001';
  end if;
  clean := jsonb_build_object('people', people, 'journals', journals);
  insert into public.messages (sender, recipient, body, list)
  values (me, send_reading_list.recipient,
          'Sent you their reading list: ' || np || case when np = 1 then ' person' else ' people' end || ', ' || nj || case when nj = 1 then ' journal' else ' journals' end,
          clean)
  returning * into row;
  return jsonb_build_object('id', row.id, 'mine', true, 'body', row.body, 'at', row.created, 'read', false, 'list', row.list);
end $$;

-- Messages with one person, newest last, now with any reading list attached.
create or replace function public.thread(other uuid, before_id bigint default null, lim int default 50) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_member() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'mine', t.sender = auth.uid(), 'body', t.body, 'at', t.created, 'read', t.read_at is not null, 'list', t.list) order by t.id)
    from (select * from public.messages x
          where ((x.sender = auth.uid() and x.recipient = other) or (x.sender = other and x.recipient = auth.uid()))
            and (before_id is null or x.id < before_id)
          order by x.id desc limit least(greatest(coalesce(lim, 50), 1), 200)) t), '[]'::jsonb) end;
$$;

revoke all on function public.send_reading_list(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.send_reading_list(uuid, jsonb) to authenticated;
