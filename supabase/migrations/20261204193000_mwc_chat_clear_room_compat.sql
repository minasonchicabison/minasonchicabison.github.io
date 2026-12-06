-- Keep the clear RPC compatible with both public-chat table layouts.
-- The existing mwc_force_clear_chat function filters on room = 'global'.
-- The newer history schema omitted that column, so add it without changing
-- the existing staff-proof authorization function.

begin;

alter table public.mwc_chat_messages
  add column if not exists room text not null default 'global';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.mwc_chat_messages'::regclass
      and conname = 'mwc_chat_messages_room_global_check'
  ) then
    alter table public.mwc_chat_messages
      add constraint mwc_chat_messages_room_global_check
      check (room = 'global');
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
