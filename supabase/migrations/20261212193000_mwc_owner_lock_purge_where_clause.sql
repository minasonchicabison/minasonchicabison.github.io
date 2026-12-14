-- Complete repair for the owner lock/purge and private Minason Chat Realtime channel.
-- Safe to run again. Restores the policies if the earlier migration rolled back.

begin;

create table if not exists public.mwc_chat_control (
  id integer primary key check (id = 1),
  is_locked boolean not null default false,
  changed_at timestamptz not null default now()
);
alter table public.mwc_chat_control
  add column if not exists is_locked boolean not null default false;
alter table public.mwc_chat_control
  add column if not exists changed_at timestamptz not null default now();
insert into public.mwc_chat_control (id, is_locked, changed_at)
values (1, false, now())
on conflict (id) do nothing;

create table if not exists public.mwc_chat_maintenance (
  id integer primary key check (id = 1),
  last_cleared_at timestamptz
);
alter table public.mwc_chat_maintenance
  add column if not exists last_cleared_at timestamptz;
insert into public.mwc_chat_maintenance (id)
values (1)
on conflict (id) do nothing;

alter table public.mwc_chat_control enable row level security;
revoke all on public.mwc_chat_control from anon, authenticated;
alter table public.mwc_chat_maintenance enable row level security;
revoke all on public.mwc_chat_maintenance from anon, authenticated;

create or replace function public.mwc_chat_control_state()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'locked',
    coalesce((select c.is_locked from public.mwc_chat_control c where c.id = 1), false)
  );
$$;
revoke all on function public.mwc_chat_control_state() from public;
grant execute on function public.mwc_chat_control_state() to anon, authenticated;

create or replace function public.mwc_owner_lock_purge_chat(p_token text, p_locked boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer := 0;
begin
  if p_locked is null then
    raise exception 'Lock state is required';
  end if;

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
     set is_locked = p_locked,
         changed_at = now()
   where id = 1;

  if not found then
    insert into public.mwc_chat_control (id, is_locked, changed_at)
    values (1, p_locked, now())
    on conflict (id) do update
      set is_locked = excluded.is_locked,
          changed_at = now();
  end if;

  if p_locked then
    delete from public.mwc_chat_messages where true;
    get diagnostics deleted_count = row_count;
    update public.mwc_chat_maintenance
       set last_cleared_at = now()
     where id = 1;
  end if;

  return jsonb_build_object(
    'locked', p_locked,
    'deleted_public_messages', deleted_count
  );
end;
$$;
revoke all on function public.mwc_owner_lock_purge_chat(text, boolean) from public;
grant execute on function public.mwc_owner_lock_purge_chat(text, boolean) to anon, authenticated;

create or replace function public.mwc_reject_message_when_chat_locked()
returns trigger
language plpgsql
security definer
set search_path = public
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

-- Anonymous browser sessions use the authenticated database role.
-- Keep profile rows readable/writable exactly like the existing public profile feature.
do $mwc$
begin
  if to_regclass('public.mwc_chat_profiles') is not null then
    execute 'alter table public.mwc_chat_profiles enable row level security';
    execute 'grant select, insert, update on table public.mwc_chat_profiles to authenticated';

    execute 'drop policy if exists "mwc_chat_profiles_authenticated_read" on public.mwc_chat_profiles';
    execute 'create policy "mwc_chat_profiles_authenticated_read"
      on public.mwc_chat_profiles for select to authenticated using (true)';

    execute 'drop policy if exists "mwc_chat_profiles_authenticated_insert" on public.mwc_chat_profiles';
    execute 'create policy "mwc_chat_profiles_authenticated_insert"
      on public.mwc_chat_profiles for insert to authenticated with check (true)';

    execute 'drop policy if exists "mwc_chat_profiles_authenticated_update" on public.mwc_chat_profiles';
    execute 'create policy "mwc_chat_profiles_authenticated_update"
      on public.mwc_chat_profiles for update to authenticated using (true) with check (true)';
  end if;
end
$mwc$;

-- Realtime joins use a persistent anonymous Supabase Auth session.
-- Supabase assigns these users the authenticated role, so the private-channel
-- policies and grants below must cover authenticated clients.
-- The policies below continue to restrict access by channel and extension.
grant select, insert on table realtime.messages to authenticated;

-- Private channels require SELECT + INSERT policies on Supabase's managed
-- realtime.messages table. Do not alter or grant broad access beyond these roles.
drop policy if exists "mwc_chat_realtime_read" on realtime.messages;
create policy "mwc_chat_realtime_read"
on realtime.messages
for select
to authenticated
using (
  (select realtime.topic()) = 'minason-chat'
  and realtime.messages.extension in ('broadcast', 'presence')
);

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
        realtime.messages.event not in ('msg', 'dm')
        or realtime.messages.event = 'chat-control'
        or realtime.messages.event is null
        or not coalesce((public.mwc_chat_control_state() ->> 'locked')::boolean, false)
      )
    )
  )
);

notify pgrst, 'reload schema';
commit;
