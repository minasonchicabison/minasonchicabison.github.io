-- Server-side PIN check + temporary sessions. "proof" is now a public display badge, never a credential.
-- Run ONCE after the staff-role and role-color migrations. Re-running this migration resets every staff PIN.
begin;
create extension if not exists pgcrypto with schema extensions;
alter table public.mwc_staff_accounts add column if not exists pin_hash text,
  add column if not exists is_owner boolean not null default false,
  add column if not exists fails int not null default 0,
  add column if not exists locked_until timestamptz;
insert into public.mwc_staff_accounts(username,proof,role_label,is_owner)
 values ('sef',repeat('0',64),'OWNER',true) on conflict (username) do update set is_owner=true, active=true;
update public.mwc_staff_accounts set pin_hash=null, proof=encode(extensions.gen_random_bytes(32),'hex');
create table if not exists public.mwc_sessions(token text primary key, username text not null references public.mwc_staff_accounts on delete cascade, expires timestamptz not null);
alter table public.mwc_sessions enable row level security;
revoke all on public.mwc_sessions from anon, authenticated;

create or replace function public.mwc_who(p text) returns public.mwc_staff_accounts
language sql stable security definer set search_path=public as $$
 select a.* from mwc_sessions s join mwc_staff_accounts a using(username) where s.token=p and s.expires>now() and a.active $$;
create or replace function public.mwc_is_owner(p_proof text) returns boolean
language sql stable security definer set search_path=public as $$ select coalesce((mwc_who(p_proof)).is_owner,false) $$;
create or replace function public.mwc_staff_has_perm(p_proof text,p_perm text) returns boolean
language sql stable security definer set search_path=public as $$
 select mwc_is_owner(p_proof) or coalesce((mwc_who(p_proof)).perms->>p_perm='true',false) $$;

create or replace function public.mwc_staff_login(p_username text,p_pin text) returns jsonb
language plpgsql security definer set search_path=public,extensions as $$
declare a mwc_staff_accounts; t text;
begin
 select * into a from mwc_staff_accounts where username=lower(btrim(p_username)) and active for update;
 if not found or a.pin_hash is null or a.locked_until>now() then return null; end if;
 if crypt(p_pin,a.pin_hash)<>a.pin_hash then
  update mwc_staff_accounts set fails=(a.fails+1)%5, locked_until=case when a.fails>=4 then now()+interval '15 minutes' end where username=a.username;
  return null;
 end if;
 update mwc_staff_accounts set fails=0 where username=a.username;
 t:=encode(gen_random_bytes(32),'hex');
 delete from mwc_sessions where expires<now();
 insert into mwc_sessions values(t,a.username,now()+interval '12 hours');
 return jsonb_build_object('token',t,'badge',a.proof);
end $$;
grant execute on function public.mwc_staff_login(text,text) to anon, authenticated;

-- run by you in the SQL editor only
create or replace function public.mwc_set_pin(p_username text,p_pin text) returns void
language plpgsql security definer set search_path=public,extensions as $$
begin
 if length(p_pin)<8 then raise exception 'Use at least 8 characters'; end if;
 update mwc_staff_accounts set pin_hash=crypt(p_pin,gen_salt('bf',10)), fails=0, locked_until=null where username=p_username;
 if not found then raise exception 'No such account'; end if;
 delete from mwc_sessions where username=p_username;
end $$;
revoke all on function public.mwc_set_pin(text,text) from public, anon, authenticated;

drop function public.mwc_staff_directory();
create function public.mwc_staff_directory() returns table(username text,proof text,role_label text,perms jsonb,role_color text,is_owner boolean)
language sql stable security definer set search_path=public as $$
 select username,proof,role_label,perms,role_color,is_owner from mwc_staff_accounts where active $$;
grant execute on function public.mwc_staff_directory() to anon, authenticated;

-- patch the existing functions in place
do $do$
declare d text;
begin
 d:=pg_get_functiondef('public.mwc_staff_upsert(text,text,text,text,jsonb,text)'::regprocedure);
 d:=replace(d,'if u !~','if exists(select 1 from mwc_staff_accounts o where o.username=u and o.is_owner) then raise exception ''Owner account is protected''; end if;
  if u !~');
 d:=replace(d,'if p_proof !~ ''^[a-f0-9]{64}$'' then raise exception ''Invalid PIN proof''; end if;','if length(p_proof)<8 then raise exception ''PIN needs at least 8 characters''; end if;');
 d:=replace(d,'values (u, p_proof, lbl, col, clean_perms)','values (u, encode(extensions.gen_random_bytes(32),''hex''), lbl, col, clean_perms)');
 d:=replace(d,'set proof = excluded.proof, ','set ');
 d:=replace(d,'return true;','if coalesce(p_proof,'''')<>'''' then perform mwc_set_pin(u,p_proof); end if;
  return true;');
 execute d;
 d:=pg_get_functiondef('public.mwc_post_announcement(text,text,text,integer)'::regprocedure);
 execute replace(d,'where a.proof = p_staff_proof','where a.username = (mwc_who(p_staff_proof)).username');
 d:=pg_get_functiondef('public.mwc_staff_list(text)'::regprocedure);
 execute replace(d,'order by a.created_at','where not a.is_owner order by a.created_at');
 d:=pg_get_functiondef('public.mwc_staff_set_active(text,text,boolean)'::regprocedure);
 execute replace(d,'where username = lower(btrim(p_username));','where username = lower(btrim(p_username)) and not is_owner;');
end $do$;
notify pgrst, 'reload schema';
commit;
