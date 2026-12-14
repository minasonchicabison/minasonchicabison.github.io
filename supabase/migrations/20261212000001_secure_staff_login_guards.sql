-- Harden the server-side staff login against NULL PINs and restore sessions safely after reload.
-- Run this once after 20261212000000_secure_staff_login.sql.
begin;

create or replace function public.mwc_staff_login(p_username text,p_pin text) returns jsonb
language plpgsql security definer set search_path=public,extensions as $$
declare a mwc_staff_accounts; t text;
begin
 select * into a
 from mwc_staff_accounts
 where username=lower(btrim(p_username)) and active
 for update;
 if not found or a.pin_hash is null or (a.locked_until is not null and a.locked_until>now()) then
  return null;
 end if;
 if p_pin is null or p_pin='' or crypt(p_pin,a.pin_hash) is distinct from a.pin_hash then
  update mwc_staff_accounts
     set fails=(coalesce(a.fails,0)+1)%5,
         locked_until=case when coalesce(a.fails,0)>=4 then now()+interval '15 minutes' else null end
   where username=a.username;
  return null;
 end if;
 update mwc_staff_accounts set fails=0,locked_until=null where username=a.username;
 t:=encode(gen_random_bytes(32),'hex');
 delete from mwc_sessions where expires<now();
 insert into mwc_sessions values(t,a.username,now()+interval '12 hours');
 return jsonb_build_object('token',t,'badge',a.proof);
end $$;
grant execute on function public.mwc_staff_login(text,text) to anon,authenticated;

create or replace function public.mwc_staff_session_valid(p_token text) returns boolean
language sql stable security definer set search_path=public as $$
 select exists (
  select 1
  from public.mwc_sessions s
  join public.mwc_staff_accounts a using(username)
  where s.token=p_token and s.expires>now() and a.active
 )
$$;
grant execute on function public.mwc_staff_session_valid(text) to anon,authenticated;

notify pgrst, 'reload schema';
commit;
