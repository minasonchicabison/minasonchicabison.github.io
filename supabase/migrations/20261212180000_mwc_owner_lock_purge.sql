-- Owner-only global chat lock + purge.
-- Run once in Supabase SQL Editor after the secure staff-login migrations.
begin;

create table if not exists public.mwc_chat_control (
  id integer primary key check (id = 1),
  is_locked boolean not null default false,
  changed_at timestamptz not null default now()
);
insert into public.mwc_chat_control (id, is_locked)
values (1, false) on conflict (id) do nothing;
alter table public.mwc_chat_control enable row level security;
revoke all on public.mwc_chat_control from anon, authenticated;

create or replace function public.mwc_chat_control_state()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'locked',
    coalesce((select c.is_locked from public.mwc_chat_control c where c.id = 1), false)
  );
$$;
grant execute on function public.mwc_chat_control_state() to anon, authenticated;

create or replace function public.mwc_owner_lock_purge_chat(p_token text, p_locked boolean)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  deleted_count integer := 0;
begin
  if p_locked is null then raise exception 'Lock state is required'; end if;

  if not exists (
    select 1
      from public.mwc_sessions s
      join public.mwc_staff_accounts a using (username)
     where s.token = p_token
       and s.expires > now()
       and a.active
       and a.is_owner
  ) then
    raise exception 'OWNER session required';
  end if;

  update public.mwc_chat_control
     set is_locked = p_locked, changed_at = now()
   where id = 1;

  if not found then
    insert into public.mwc_chat_control (id, is_locked, changed_at)
    values (1, p_locked, now())
    on conflict (id) do update set is_locked = excluded.is_locked, changed_at = now();
  end if;

  if p_locked then
    delete from public.mwc_chat_messages;
    get diagnostics deleted_count = row_count;
    update public.mwc_chat_maintenance set last_cleared_at = now() where id = 1;
  end if;

  return jsonb_build_object('locked', p_locked, 'deleted_public_messages', deleted_count);
end;
$$;
grant execute on function public.mwc_owner_lock_purge_chat(text, boolean) to anon, authenticated;

-- Defense in depth for persisted public messages.
create or replace function public.mwc_reject_message_when_chat_locked()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce((select c.is_locked from public.mwc_chat_control c where c.id = 1), false) then
    raise exception 'Chat is locked by the OWNER';
  end if;
  return new;
end;
$$;

drop trigger if exists mwc_chat_locked_insert_guard on public.mwc_chat_messages;
create trigger mwc_chat_locked_insert_guard
before insert on public.mwc_chat_messages
for each row execute function public.mwc_reject_message_when_chat_locked();

-- Supabase already has RLS enabled on realtime.messages. Do not ALTER TABLE
-- or GRANT on that managed table; only add the authorization policies here.
drop policy if exists "mwc_chat_realtime_read" on realtime.messages;
create policy "mwc_chat_realtime_read"
on realtime.messages for select to anon, authenticated
using (
  (select realtime.topic()) = 'minason-chat'
  and realtime.messages.extension in ('broadcast', 'presence')
);

drop policy if exists "mwc_chat_realtime_send" on realtime.messages;
create policy "mwc_chat_realtime_send"
on realtime.messages for insert to anon, authenticated
with check (
  (select realtime.topic()) = 'minason-chat'
  and (
    realtime.messages.extension = 'presence'
    or (
      realtime.messages.extension = 'broadcast'
      and (
        realtime.messages.event not in ('msg', 'dm')
        or realtime.messages.event = 'chat-control'
        or not coalesce((select c.is_locked from public.mwc_chat_control c where c.id = 1), false)
      )
    )
  )
);

notify pgrst, 'reload schema';
commit;
