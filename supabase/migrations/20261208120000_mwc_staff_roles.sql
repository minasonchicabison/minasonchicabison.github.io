-- Minason Chat: owner-managed staff roles (create / edit / remove / add back) + new built-in MOD PIN.
-- Run ONCE in the Supabase SQL Editor BEFORE deploying minason-chat.js v2.6.0.
--
-- Same trust model as the existing app: staff proofs are SHA-256("mwc-admin-v1|username|pin") computed in the
-- browser. This is compatibility with the current client-side role system, not hardened authentication.

begin;

create table if not exists public.mwc_staff_accounts (
  username   text primary key check (username ~ '^[a-z0-9_.-]{2,24}$'),
  proof      text not null check (proof ~ '^[a-f0-9]{64}$'),
  role_label text not null default 'MOD' check (char_length(role_label) between 1 and 16),
  perms      jsonb not null default '{}'::jsonb,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.mwc_staff_accounts enable row level security;
revoke all on table public.mwc_staff_accounts from anon, authenticated;

-- Seed a disabled legacy staff row; secure staff login is provisioned by the later migration.
insert into public.mwc_staff_accounts (username, proof, role_label, perms)
values (
  'fishbone',
  (md5(random()::text || clock_timestamp()::text) || md5(random()::text || clock_timestamp()::text)),
  'MOD',
  '{}'::jsonb
)
on conflict on constraint mwc_staff_accounts_pkey
do update set proof = excluded.proof, updated_at = now();

-- ---------- helpers ----------
create or replace function public.mwc_is_owner(p_proof text)
returns boolean language sql immutable
as $ select false $;

create or replace function public.mwc_staff_has_perm(p_proof text, p_perm text)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.mwc_is_owner(p_proof)
      or exists (
        select 1 from public.mwc_staff_accounts a
        where a.proof = p_proof and a.active and (a.perms ->> p_perm) = 'true'
      )
$$;

-- ---------- public directory used by every client to verify staff proofs ----------
create or replace function public.mwc_staff_directory()
returns table (username text, proof text, role_label text, perms jsonb)
language sql stable security definer set search_path = public
as $$ select a.username, a.proof, a.role_label, a.perms from public.mwc_staff_accounts a where a.active $$;
grant execute on function public.mwc_staff_directory() to anon, authenticated;

-- ---------- OWNER-only management ----------
create or replace function public.mwc_staff_list(p_owner_proof text)
returns table (username text, role_label text, perms jsonb, active boolean, updated_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.mwc_is_owner(p_owner_proof) then raise exception 'Owner authorization required'; end if;
  return query
    select a.username, a.role_label, a.perms, a.active, a.updated_at
    from public.mwc_staff_accounts a order by a.created_at;
end;
$$;
grant execute on function public.mwc_staff_list(text) to anon, authenticated;

create or replace function public.mwc_staff_upsert(
  p_owner_proof text, p_username text, p_proof text, p_role_label text, p_perms jsonb)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  u text := lower(btrim(coalesce(p_username, '')));
  lbl text := left(coalesce(nullif(btrim(p_role_label), ''), 'MOD'), 16);
  clean_perms jsonb;
begin
  if not public.mwc_is_owner(p_owner_proof) then raise exception 'Owner authorization required'; end if;
  if u !~ '^[a-z0-9_.-]{2,24}$' then raise exception 'Invalid username'; end if;
  clean_perms := jsonb_build_object(
    'timeout',        coalesce(p_perms ->> 'timeout', '')        = 'true',
    'rename',         coalesce(p_perms ->> 'rename', '')         = 'true',
    'profiles',       coalesce(p_perms ->> 'profiles', '')       = 'true',
    'deleteMessages', coalesce(p_perms ->> 'deleteMessages', '') = 'true',
    'clearChat',      coalesce(p_perms ->> 'clearChat', '')      = 'true',
    'siteBlock',      coalesce(p_perms ->> 'siteBlock', '')      = 'true',
    'usernameReset',  coalesce(p_perms ->> 'usernameReset', '')  = 'true');
  if coalesce(p_proof, '') = '' then
    update public.mwc_staff_accounts
       set role_label = lbl, perms = clean_perms, updated_at = now()
     where username = u;
    if not found then raise exception 'New accounts need a PIN'; end if;
  else
    if p_proof !~ '^[a-f0-9]{64}$' then raise exception 'Invalid PIN proof'; end if;
    insert into public.mwc_staff_accounts (username, proof, role_label, perms)
    values (u, p_proof, lbl, clean_perms)
    on conflict on constraint mwc_staff_accounts_pkey
    do update set proof = excluded.proof, role_label = excluded.role_label,
                  perms = excluded.perms, updated_at = now();
  end if;
  return true;
end;
$$;
grant execute on function public.mwc_staff_upsert(text, text, text, text, jsonb) to anon, authenticated;

create or replace function public.mwc_staff_set_active(p_owner_proof text, p_username text, p_active boolean)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if not public.mwc_is_owner(p_owner_proof) then raise exception 'Owner authorization required'; end if;
  update public.mwc_staff_accounts
     set active = coalesce(p_active, false), updated_at = now()
   where username = lower(btrim(p_username));
  if not found then raise exception 'No such staff account'; end if;
  return true;
end;
$$;
grant execute on function public.mwc_staff_set_active(text, text, boolean) to anon, authenticated;

-- ---------- staff-gated chat RPCs (same signatures the app already calls) ----------
create or replace function public.mwc_force_clear_chat(p_actor_role text, p_staff_proof text)
returns integer language plpgsql security definer set search_path = public
as $$
declare deleted_count integer := 0;
begin
  if not public.mwc_staff_has_perm(p_staff_proof, 'clearChat') then
    raise exception 'Staff authorization required';
  end if;
  delete from public.mwc_chat_messages where room = 'global';
  get diagnostics deleted_count = row_count;
  update public.mwc_chat_maintenance set last_cleared_at = now() where id = 1;
  return deleted_count;
end;
$$;
grant execute on function public.mwc_force_clear_chat(text, text) to anon, authenticated;

drop function if exists public.mwc_force_delete_chat_message(text, text, text);
create function public.mwc_force_delete_chat_message(p_actor_role text, p_staff_proof text, p_message_id text)
returns integer language plpgsql security definer set search_path = public
as $$
declare deleted_count integer := 0;
begin
  if not public.mwc_staff_has_perm(p_staff_proof, 'deleteMessages') then
    raise exception 'Staff authorization required';
  end if;
  delete from public.mwc_chat_messages where mid = p_message_id;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;
grant execute on function public.mwc_force_delete_chat_message(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
