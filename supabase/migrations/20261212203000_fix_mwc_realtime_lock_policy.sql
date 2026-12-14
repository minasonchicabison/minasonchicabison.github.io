-- Fix the private Minason Chat Realtime send policy.
-- The control table intentionally denies direct access to browser roles.
-- Use the existing SECURITY DEFINER state function for the lock check instead.
-- The NULL-event case allows private-channel authorization checks to complete
-- even while chat is locked; actual msg/dm broadcasts remain blocked while locked.

begin;

drop policy if exists "mwc_chat_realtime_send" on realtime.messages;

create policy "mwc_chat_realtime_send"
on realtime.messages
for insert
to authenticated
with check (
  (select realtime.topic()) = 'minason-chat'
  and (
    realtime.messages.extension = 'presence'
    or (
      realtime.messages.extension = 'broadcast'
      and (
        realtime.messages.event is null
        or realtime.messages.event not in ('msg', 'dm')
        or realtime.messages.event = 'chat-control'
        or not coalesce((public.mwc_chat_control_state() ->> 'locked')::boolean, false)
      )
    )
  )
);

commit;
