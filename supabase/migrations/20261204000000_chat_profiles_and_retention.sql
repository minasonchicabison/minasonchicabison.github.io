-- Minason Chat persistence and public profile support.
-- Apply this file in the Supabase SQL editor before expecting cross-refresh history.
create table if not exists public.mwc_chat_messages (
  id text primary key,
  room text not null default 'global' check (room = 'global'),
  sender_did text not null,
  sender_name text not null,
  sender_role text not null default 'user' check (sender_role in ('user','owner','mod')),
  body_text text,
  sticker_url text,
  reply jsonb,
  created_at timestamptz not null default now(),
  constraint mwc_chat_message_payload check (
    (coalesce(length(body_text),0) between 1 and 500) or
    (sticker_url is not null and length(sticker_url) <= 500)
  )
);
create index if not exists mwc_chat_messages_created_at_idx
  on public.mwc_chat_messages (created_at desc);
alter table public.mwc_chat_messages enable row level security;
drop policy if exists "mwc public room readable" on public.mwc_chat_messages;
create policy "mwc public room readable" on public.mwc_chat_messages
  for select to anon, authenticated using (room = 'global');
drop policy if exists "mwc public room insert" on public.mwc_chat_messages;
create policy "mwc public room insert" on public.mwc_chat_messages
  for insert to anon, authenticated with check (
    room = 'global' and length(sender_did) between 12 and 32 and
    length(sender_name) between 1 and 24 and
    sender_role in ('user','owner','mod')
  );
grant select, insert on public.mwc_chat_messages to anon, authenticated;

create table if not exists public.mwc_chat_profiles (
  did text primary key check (length(did) between 12 and 32),
  display_name text not null default 'Guest',
  avatar_data text not null default '',
  username_history jsonb not null default '[]'::jsonb,
  username_changes jsonb not null default '[]'::jsonb,
  name_locked boolean not null default false,
  pfp_locked boolean not null default false,
  blocked_until timestamptz,
  blocked_forever boolean not null default false,
  blocked_reason text,
  timed_out_until timestamptz,
  timeout_forever boolean not null default false,
  timeout_by text,
  timeout_reason text,
  timeout_name text,
  updated_at timestamptz not null default now(),
  constraint mwc_profile_avatar_size check (length(avatar_data) <= 160000)
);
alter table public.mwc_chat_profiles add column if not exists blocked_until timestamptz;
alter table public.mwc_chat_profiles add column if not exists blocked_forever boolean not null default false;
alter table public.mwc_chat_profiles add column if not exists blocked_reason text;
alter table public.mwc_chat_profiles add column if not exists timed_out_until timestamptz;
alter table public.mwc_chat_profiles add column if not exists timeout_forever boolean not null default false;
alter table public.mwc_chat_profiles add column if not exists timeout_by text;
alter table public.mwc_chat_profiles add column if not exists timeout_reason text;
alter table public.mwc_chat_profiles add column if not exists timeout_name text;
alter table public.mwc_chat_profiles enable row level security;
drop policy if exists "mwc profiles are public" on public.mwc_chat_profiles;
create policy "mwc profiles are public" on public.mwc_chat_profiles
  for select to anon, authenticated using (true);
drop policy if exists "mwc profiles client upsert" on public.mwc_chat_profiles;
create policy "mwc profiles client upsert" on public.mwc_chat_profiles
  for all to anon, authenticated using (true) with check (true);
grant select, insert, update on public.mwc_chat_profiles to anon, authenticated;

create table if not exists public.mwc_chat_maintenance (
  id integer primary key check (id = 1),
  last_cleared_at timestamptz not null default now()
);
insert into public.mwc_chat_maintenance (id, last_cleared_at)
values (1, now()) on conflict (id) do nothing;

create or replace function public.mwc_clear_expired_chat()
returns integer language plpgsql security definer set search_path = public
as $$
declare deleted_count integer := 0; clear_anchor timestamptz;
begin
  select last_cleared_at into clear_anchor
    from public.mwc_chat_maintenance where id = 1 for update;
  if clear_anchor is null then
    insert into public.mwc_chat_maintenance (id,last_cleared_at)
    values (1,now()) on conflict (id) do nothing;
    return 0;
  end if;
  if clear_anchor <= now() - interval '3 hours' then
    delete from public.mwc_chat_messages where room = 'global';
    get diagnostics deleted_count = row_count;
    update public.mwc_chat_maintenance set last_cleared_at = now() where id = 1;
  end if;
  return deleted_count;
end;
$$;
grant execute on function public.mwc_clear_expired_chat() to anon, authenticated;

-- These hashes are the same browser-side staff proofs already used by the live app.
-- This is compatibility with the present client-side role system, not hardened auth.
create or replace function public.mwc_force_clear_chat(p_actor_role text, p_staff_proof text)
returns integer language plpgsql security definer set search_path = public
as $$
declare deleted_count integer := 0;
begin
  if not (
    (p_actor_role = 'owner' and p_staff_proof = 'be2ba737b0442be01c3d300ba61453505638006dad87614619e623659c93b057')
    or
    (p_actor_role = 'mod' and p_staff_proof = 'c68c95c03a8fdf50f6cdbb31bf1fa8e21e41fac75bc6c341d2732b043e34a5d3')
  ) then
    raise exception 'Staff authorization required';
  end if;
  delete from public.mwc_chat_messages where room = 'global';
  get diagnostics deleted_count = row_count;
  update public.mwc_chat_maintenance set last_cleared_at = now() where id = 1;
  return deleted_count;
end;
$$;
grant execute on function public.mwc_force_clear_chat(text,text) to anon, authenticated;

do $$
begin
  execute $job$
    select cron.schedule(
      'mwc-chat-three-hour-clear',
      '*/5 * * * *',
      'select public.mwc_clear_expired_chat();'
    )
  $job$;
exception when others then
  raise notice 'pg_cron is unavailable; active clients will run the three-hour cleanup RPC.';
end;
$$;
