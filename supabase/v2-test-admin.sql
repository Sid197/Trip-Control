-- Optional test: fill two existing VERIFIED account emails and run after
-- v2-admin.sql. Every change made by this test is rolled back.
begin;
do $$
declare
  owner_email text:=lower('REPLACE_OWNER_EMAIL');
  traveler_email text:=lower('REPLACE_TRAVELER_EMAIL');
  owner_id uuid; traveler_id uuid; response jsonb;
begin
 select id into owner_id from auth.users where lower(email)=owner_email and email_confirmed_at is not null;
 select id into traveler_id from auth.users where lower(email)=traveler_email and email_confirmed_at is not null;
 if owner_id is null or traveler_id is null or owner_id=traveler_id then raise exception 'Enter two different verified account emails.'; end if;
 if exists(select 1 from trip_control_private.app_admins a where a.email=traveler_email) then raise exception 'Use a non-admin traveler account.'; end if;
 if has_function_privilege('anon','public.trip_control_admin(text,jsonb)','EXECUTE') or
    not has_function_privilege('authenticated','public.trip_control_admin(text,jsonb)','EXECUTE') or
    has_table_privilege('authenticated','trip_control_private.app_activity','SELECT') or
    has_table_privilege('authenticated','trip_control_private.app_admins','INSERT') then
  raise exception 'Unexpected admin grants.';
 end if;
 insert into trip_control_private.app_admins(email) values(owner_email) on conflict(email) do nothing;
 delete from trip_control_private.app_suspended s where s.user_id in(owner_id,traveler_id);
 perform set_config('request.jwt.claim.sub',traveler_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',traveler_id,'role','authenticated')::text,true);
 response:=public.trip_control_admin('status','{}');
 if response->>'isAdmin'<>'false' then raise exception 'Non-admin role incorrect.'; end if;
 begin
  perform public.trip_control_admin('list','{"search":"","offset":0}');
  raise exception 'Non-admin could list accounts!';
 exception when sqlstate 'PT403' then null; end;
 begin
  perform public.trip_control_admin('suspend',jsonb_build_object('id',owner_id));
  raise exception 'Non-admin could suspend!';
 exception when sqlstate 'PT403' then null; end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 response:=public.trip_control_admin('status','{}');
 if response->>'isAdmin'<>'true' then raise exception 'Admin role incorrect.'; end if;
 response:=public.trip_control_admin('list','{"search":"","offset":0}');
 if not (response ? 'metrics' and response ? 'users') then raise exception 'Admin list failed.'; end if;
 begin
  perform public.trip_control_admin('suspend',jsonb_build_object('id',owner_id));
  raise exception 'Admin could suspend own account!';
 exception when sqlstate 'PT403' then null; end;
 perform public.trip_control_admin('suspend',jsonb_build_object('id',traveler_id));
 perform set_config('request.jwt.claim.sub',traveler_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',traveler_id,'role','authenticated')::text,true);
 begin
  perform public.trip_control('bootstrap','{}');
  raise exception 'Suspended account could read shared trips!';
 exception when sqlstate 'PT401' then null; end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 perform public.trip_control_admin('resume',jsonb_build_object('id',traveler_id));
 perform set_config('request.jwt.claim.sub',traveler_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',traveler_id,'role','authenticated')::text,true);
 response:=public.trip_control('bootstrap','{}');
 if not (response ? 'account') then raise exception 'Restored account could not read its authorized list.'; end if;
 raise notice 'V2 admin authorization smoke test passed.';
end $$;
rollback;
