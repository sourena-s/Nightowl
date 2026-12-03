-- Messages between any two members who have both switched messages on; following is no longer needed.
-- To keep spam down: at most 60 messages an hour, and at most 20 new people a day (people never messaged before).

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
  if me = send_message.recipient then raise exception 'You cannot message yourself' using errcode = 'P0001'; end if;
  if public.blocked_between(me, recipient) then raise exception 'You cannot message this person' using errcode = 'P0001'; end if;
  if not (select messages_on from public.members where id = me) then
    raise exception 'Turn on messages in your profile first' using errcode = 'P0001';
  end if;
  if not coalesce((select messages_on from public.members where id = send_message.recipient), false) then
    raise exception 'This author does not take messages' using errcode = 'P0001';
  end if;
  if (select count(*) from public.messages where sender = me and created > now() - interval '1 hour') >= 60 then
    raise exception 'Too many messages in the last hour' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.messages x
                 where (x.sender = me and x.recipient = send_message.recipient) or (x.sender = send_message.recipient and x.recipient = me))
     and (select count(distinct x.recipient) from public.messages x
          where x.sender = me and x.created > now() - interval '1 day'
            and not exists (select 1 from public.messages y where y.sender = me and y.recipient = x.recipient and y.created <= now() - interval '1 day')) >= 20 then
    raise exception 'You can start conversations with 20 new people a day' using errcode = 'P0001';
  end if;
  insert into public.messages (sender, recipient, body) values (me, send_message.recipient, clean) returning * into row;
  return jsonb_build_object('id', row.id, 'mine', true, 'body', row.body, 'at', row.created, 'read', false);
end $$;

revoke all on function public.send_message(uuid, text) from public, anon, authenticated;
grant execute on function public.send_message(uuid, text) to authenticated;
