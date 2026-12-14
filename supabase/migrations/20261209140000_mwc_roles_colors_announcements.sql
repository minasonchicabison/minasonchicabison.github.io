-- Minason Chat v2.9.0: role colors, permanent role delete, role tag saved with messages,
-- and announcements that stop being "active" when their display timer runs out.
-- Run ONCE in the Supabase SQL Editor BEFORE deploying minason-chat.js v2.9.0.
-- Safe to re-run. Requires 20261208120000_mwc_staff_roles.sql to have been run already.

begin;

-- ---------- helper: drop every overload of a function so signatures can change cleanly ----------
create or replace function pg_temp.mwc_drop_all(p_name text) returns void language plpgsql as $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
           where p.proname = p_name and p.pronamespace = 'public'::regnamespace loop
    execute 'drop function ' || r.sig;
  end loop;
end $$;

-- ---------- 1) role color + saved role tag ----------
alter table public.mwc_staff_accounts add column if not exists role_color text;
alter table public.mwc_staff_accounts drop constraint if exists mwc_staff_accounts_role_color_check;
alter table public.mwc_staff_accounts
  add constraint mwc_staff_accounts_role_color_check check (role_color is null or role_color ~ '^#[0-9a-fA-F]{6}$');

alter table public.mwc_chat_messages add column if not exists role_label text;
alter table public.mwc_chat_messages add column if not exists role_color text;

-- ---------- 2) staff directory / list now include the color ----------
select pg_temp.mwc_drop_all('mwc_staff_directory');
create function public.mwc_staff_directory()
returns table (username text, proof text, role_label text, perms jsonb, role_color text)
language sql stable security definer set search_path = public
as $$ select a.username, a.proof, a.role_label, a.perms, a.role_color from public.mwc_staff_accounts a where a.active $$;
grant execute on function public.mwc_staff_directory() to anon, authenticated;

select pg_temp.mwc_drop_all('mwc_staff_list');
create function public.mwc_staff_list(p_owner_proof text)
returns table (username text, role_label text, perms jsonb, active boolean, updated_at timestamptz, role_color text)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.mwc_is_owner(p_owner_proof) then raise exception 'Owner authorization required'; end if;
  return query
    select a.username, a.role_label, a.perms, a.active, a.updated_at, a.role_color
    from public.mwc_staff_accounts a order by a.created_at;
end;
$$;
grant execute on function public.mwc_staff_list(text) to anon, authenticated;

-- ---------- 3) create / edit a role (now with color, and the "announce" permission kept) ----------
select pg_temp.mwc_drop_all('mwc_staff_upsert');
create function public.mwc_staff_upsert(
  p_owner_proof text, p_username text, p_proof text, p_role_label text, p_perms jsonb, p_role_color text default null)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  u text := lower(btrim(coalesce(p_username, '')));
  lbl text := left(coalesce(nullif(btrim(p_role_label), ''), 'MOD'), 16);
  col text := lower(nullif(btrim(coalesce(p_role_color, '')), ''));
  clean_perms jsonb;
begin
  if not public.mwc_is_owner(p_owner_proof) then raise exception 'Owner authorization required'; end if;
  if u !~ '^[a-z0-9_.-]{2,24}$' then raise exception 'Invalid username'; end if;
  if col is not null and col !~ '^#[0-9a-f]{6}$' then raise exception 'Invalid color'; end if;
  clean_perms := jsonb_build_object(
    'timeout',        coalesce(p_perms ->> 'timeout', '')        = 'true',
    'rename',         coalesce(p_perms ->> 'rename', '')         = 'true',
    'profiles',       coalesce(p_perms ->> 'profiles', '')       = 'true',
    'deleteMessages', coalesce(p_perms ->> 'deleteMessages', '') = 'true',
    'clearChat',      coalesce(p_perms ->> 'clearChat', '')      = 'true',
    'siteBlock',      coalesce(p_perms ->> 'siteBlock', '')      = 'true',
    'usernameReset',  coalesce(p_perms ->> 'usernameReset', '')  = 'true',
    'announce',       coalesce(p_perms ->> 'announce', '')       = 'true');
  if coalesce(p_proof, '') = '' then
    update public.mwc_staff_accounts
       set role_label = lbl, role_color = col, perms = clean_perms, updated_at = now()
     where username = u;
    if not found then raise exception 'New accounts need a PIN'; end if;
  else
    if p_proof !~ '^[a-f0-9]{64}$' then raise exception 'Invalid PIN proof'; end if;
    insert into public.mwc_staff_accounts (username, proof, role_label, role_color, perms)
    values (u, p_proof, lbl, col, clean_perms)
    on conflict on constraint mwc_staff_accounts_pkey
    do update set proof = excluded.proof, role_label = excluded.role_label, role_color = excluded.role_color,
                  perms = excluded.perms, updated_at = now();
  end if;
  return true;
end;
$$;
grant execute on function public.mwc_staff_upsert(text, text, text, text, jsonb, text) to anon, authenticated;

-- ---------- 4) permanently delete a role (only after it was removed/revoked first) ----------
select pg_temp.mwc_drop_all('mwc_staff_delete');
create function public.mwc_staff_delete(p_owner_proof text, p_username text)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if not public.mwc_is_owner(p_owner_proof) then raise exception 'Owner authorization required'; end if;
  delete from public.mwc_staff_accounts
   where username = lower(btrim(p_username)) and not active;
  if not found then raise exception 'Only removed roles can be deleted'; end if;
  return true;
end;
$$;
grant execute on function public.mwc_staff_delete(text, text) to anon, authenticated;

-- ---------- 5) announcements with a real timer ----------
-- Fresh table, so nothing here depends on how the earlier announcements table was built.
create table if not exists public.mwc_announcement_log (
  id               bigint generated always as identity primary key,
  body             text not null check (char_length(body) between 2 and 500),
  author_name      text not null default 'Staff',
  author_label     text not null default 'STAFF',
  duration_seconds integer not null default 10 check (duration_seconds between 3 and 60),
  created_at       timestamptz not null default now(),
  ended_at         timestamptz
);
alter table public.mwc_announcement_log enable row level security;
revoke all on table public.mwc_announcement_log from anon, authenticated;

select pg_temp.mwc_drop_all('mwc_post_announcement');
create function public.mwc_post_announcement(
  p_staff_proof text, p_author_name text, p_body text, p_duration_seconds integer default 10)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  new_id bigint;
  lbl text;
  secs integer := greatest(3, least(60, coalesce(p_duration_seconds, 10)));
  txt text := btrim(coalesce(p_body, ''));
begin
  if not public.mwc_staff_has_perm(p_staff_proof, 'announce') then raise exception 'Staff authorization required'; end if;
  if char_length(txt) < 2 then raise exception 'Write something first'; end if;
  if public.mwc_is_owner(p_staff_proof) then lbl := 'OWNER';
  else
    select a.role_label into lbl from public.mwc_staff_accounts a where a.proof = p_staff_proof and a.active limit 1;
  end if;
  delete from public.mwc_announcement_log where created_at < now() - interval '1 day';
  insert into public.mwc_announcement_log (body, author_name, author_label, duration_seconds)
  values (left(txt, 500), left(coalesce(nullif(btrim(p_author_name), ''), 'Staff'), 24), left(coalesce(lbl, 'STAFF'), 16), secs)
  returning id into new_id;
  return new_id;
end;
$$;
grant execute on function public.mwc_post_announcement(text, text, text, integer) to anon, authenticated;

-- Only announcements still inside their display time and not ended by hand count as active.
select pg_temp.mwc_drop_all('mwc_active_announcements');
create function public.mwc_active_announcements()
returns table (id bigint, body text, author_name text, author_label text, created_at timestamptz,
               duration_seconds integer, remaining_ms integer)
language sql stable security definer set search_path = public
as $$
  select l.id, l.body, l.author_name, l.author_label, l.created_at, l.duration_seconds,
         (extract(epoch from (l.created_at + make_interval(secs => l.duration_seconds) - now())) * 1000)::integer
  from public.mwc_announcement_log l
  where l.ended_at is null
    and l.created_at + make_interval(secs => l.duration_seconds) > now()
  order by l.id
$$;
grant execute on function public.mwc_active_announcements() to anon, authenticated;

-- Ending one that already ended (timer ran out, or someone ended it first) is refused.
select pg_temp.mwc_drop_all('mwc_end_announcement');
create function public.mwc_end_announcement(p_staff_proof text, p_id bigint)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if not public.mwc_staff_has_perm(p_staff_proof, 'announce') then raise exception 'Staff authorization required'; end if;
  update public.mwc_announcement_log
     set ended_at = now()
   where id = p_id and ended_at is null
     and created_at + make_interval(secs => duration_seconds) > now();
  if not found then raise exception 'That announcement already ended'; end if;
  return true;
end;
$$;
grant execute on function public.mwc_end_announcement(text, bigint) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
