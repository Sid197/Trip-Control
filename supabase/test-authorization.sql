-- Optional smoke test: run in the project's SQL Editor AFTER schema.sql.
-- Set two different EXISTING, verified Supabase Auth user emails below.
-- This tests the RPC authorization using simulated JWT claims in a transaction.
-- Rollback means no test trip or temporary organizer grant is retained.
begin;
do $$
declare
 organizer_email text := lower('REPLACE_OWNER_EMAIL');
 traveler_email text := lower('REPLACE_TRAVELER_EMAIL');
 organizer_id uuid; traveler_id uuid; tid text := gen_random_uuid()::text;
 t jsonb; r jsonb; next_t jsonb; rev bigint;
begin
 select id into organizer_id from auth.users where lower(email)=organizer_email and email_confirmed_at is not null;
 select id into traveler_id from auth.users where lower(email)=traveler_email and email_confirmed_at is not null;
 if organizer_id is null or traveler_id is null or organizer_id=traveler_id then
   raise exception 'Provide two different verified Auth user emails.';
 end if;
 if has_function_privilege('anon','public.trip_control(text,jsonb)','EXECUTE') or
    not has_function_privilege('authenticated','public.trip_control(text,jsonb)','EXECUTE') or
    has_table_privilege('authenticated','trip_control_private.trips','SELECT') or
    has_table_privilege('authenticated','public.trip_control_updates','UPDATE') then
    raise exception 'Unexpected access grants.';
 end if;
 insert into trip_control_private.organizers(email) values(organizer_email) on conflict do nothing;
 perform set_config('request.jwt.claim.sub',organizer_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',organizer_id,'role','authenticated')::text,true);
 t:=jsonb_build_object('id',tid,'name','Authorization test','destination','','start','','end','','currency','INR','budget',100000,'members','[{"id":"a","name":"Owner"},{"id":"b","name":"Traveler"}]'::jsonb,'expenses','[{"id":"e","title":"Lunch","date":"2026-12-17","category":"Food & drinks","amount":20000,"notes":"","payers":[{"id":"a","amount":20000}],"shares":[{"id":"a","amount":10000},{"id":"b","amount":10000}]}]'::jsonb,'loans','[]'::jsonb,'payments','[]'::jsonb);
 r:=public.trip_control('create',jsonb_build_object('trip',t,'ownerMemberId','a'));
 if r->>'role'<>'owner' then raise exception 'Owner role not returned'; end if;
 perform set_config('request.jwt.claim.sub',traveler_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',traveler_id,'role','authenticated')::text,true);
 begin
  perform public.trip_control('get',jsonb_build_object('id',tid));
  raise exception 'Uninvited traveler could read!';
 exception when sqlstate 'PT404' then null; end;
 perform set_config('request.jwt.claim.sub',organizer_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',organizer_id,'role','authenticated')::text,true);
 r:=public.trip_control('invite',jsonb_build_object('id',tid,'revision',1,'email',traveler_email,'memberId','b'));
 rev:=(r->>'revision')::bigint;
 perform set_config('request.jwt.claim.sub',traveler_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',traveler_id,'role','authenticated')::text,true);
 r:=public.trip_control('get',jsonb_build_object('id',tid));
 if r->>'role'<>'traveler' or r ? 'invitations' or not public.trip_control_can_read(tid) then raise exception 'Traveler visibility wrong'; end if;
 next_t:=jsonb_set(r->'trip','{expenses,0,title}','"Tampering"'::jsonb);
 begin
  perform public.trip_control('save',jsonb_build_object('id',tid,'revision',rev,'trip',next_t));
  raise exception 'Traveler changed another record!';
 exception when sqlstate 'PT403' then null; end;
 next_t:=jsonb_set(r->'trip','{loans}','[{"id":"l","title":"Personal loan","date":"2026-12-17","from":"b","to":"a","amount":5000,"notes":""}]'::jsonb);
 r:=public.trip_control('save',jsonb_build_object('id',tid,'revision',rev,'trip',next_t));
 if r->'records'->'loans:l'->>'canEdit'<>'true' then raise exception 'New record not editable by author'; end if;
 begin
  perform public.trip_control('save',jsonb_build_object('id',tid,'revision',rev,'trip',next_t));
  raise exception 'Stale write accepted!';
 exception when sqlstate 'PT409' then null; end;
 rev:=(r->>'revision')::bigint;
 perform set_config('request.jwt.claim.sub',organizer_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',organizer_id,'role','authenticated')::text,true);
 r:=public.trip_control('revoke',jsonb_build_object('id',tid,'revision',rev,'email',traveler_email));
 perform set_config('request.jwt.claim.sub',traveler_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',traveler_id,'role','authenticated')::text,true);
 begin
  perform public.trip_control('get',jsonb_build_object('id',tid));
  raise exception 'Revoked traveler could read!';
 exception when sqlstate 'PT404' then null; end;
 raise notice 'Authorization smoke test passed.';
end $$;
rollback;
