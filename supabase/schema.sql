-- Trip Control for Supabase. Run once in a NEW Supabase project's SQL Editor.
-- The schema intentionally contains no personal emails, keys or trip data.
-- Run the separate organizer setup SQL after installing this file.
begin;

create schema if not exists trip_control_private;
revoke all on schema trip_control_private from public, anon, authenticated;

create table if not exists trip_control_private.organizers (
  email text primary key check (email = lower(trim(email)) and char_length(email) <= 254)
);
create table if not exists trip_control_private.trips (
  id text primary key,
  owner_id uuid not null,
  owner_email text not null,
  owner_member_id text,
  data jsonb not null,
  invitations jsonb not null default '[]'::jsonb,
  authors jsonb not null default '{}'::jsonb,
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
create index if not exists tc_owner_idx on trip_control_private.trips(owner_id);
alter table trip_control_private.organizers enable row level security;
alter table trip_control_private.trips enable row level security;
revoke all on all tables in schema trip_control_private from public, anon, authenticated;

-- Only minimal revision notifications are public-schema rows. Actual ledger and emails
-- remain in the private schema. RLS restricts reads to verified trip participants.
create table if not exists public.trip_control_updates (
  trip_id text primary key references trip_control_private.trips(id) on delete cascade,
  revision bigint not null
);
alter table public.trip_control_updates enable row level security;
revoke all on public.trip_control_updates from public, anon, authenticated;
grant select on public.trip_control_updates to authenticated;

create or replace function trip_control_private.fail(code text, msg text)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception using errcode=code, message=msg;
end;
$$;

create or replace function trip_control_private.verified_email()
returns text language sql stable security definer set search_path = '' as $$
  select lower(trim(u.email))
  from auth.users u
  where u.id=auth.uid() and u.email_confirmed_at is not null and u.email is not null;
$$;
create or replace function trip_control_private.is_organizer(email_value text)
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from trip_control_private.organizers o where o.email=email_value);
$$;

create or replace function public.trip_control_can_read(trip_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and trip_control_private.verified_email() is not null
    and exists (
      select 1 from trip_control_private.trips t
      where t.id=trip_key and (
        t.owner_id=auth.uid() or exists (
          select 1 from jsonb_array_elements(t.invitations) i(value)
          where i.value->>'email'=trip_control_private.verified_email()
        )
      )
    );
$$;
revoke all on function public.trip_control_can_read(text) from public, anon, authenticated;
grant execute on function public.trip_control_can_read(text) to authenticated;
drop policy if exists trip_control_update_members on public.trip_control_updates;
create policy trip_control_update_members on public.trip_control_updates
for select to authenticated using (public.trip_control_can_read(trip_id));

create or replace function trip_control_private.signal_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.trip_control_updates(trip_id,revision) values(new.id,new.revision)
    on conflict (trip_id) do update set revision=excluded.revision;
  return new;
end;
$$;
drop trigger if exists tc_signal_update on trip_control_private.trips;
create trigger tc_signal_update after insert or update on trip_control_private.trips
for each row execute function trip_control_private.signal_update();
insert into public.trip_control_updates(trip_id,revision)
select id,revision from trip_control_private.trips on conflict (trip_id) do nothing;

-- Since Supabase Realtime is optional, polling remains a fallback if this
-- publication is unavailable or disabled in the project.
do $$
begin
  if exists(select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
     and not exists(select 1 from pg_catalog.pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='trip_control_updates')
  then
    alter publication supabase_realtime add table public.trip_control_updates;
  end if;
end;
$$;

-- Strict validators: JSON types and integer hundredths, not client-trusted totals.
create or replace function trip_control_private.valid_id(v jsonb)
returns boolean language sql immutable set search_path = '' as $$
 select coalesce(jsonb_typeof(v)='string' and (v#>>'{}') ~ '^[A-Za-z0-9_-]{1,100}$'
 and (v#>>'{}') not in ('__proto__','constructor','prototype'),false);
$$;
create or replace function trip_control_private.valid_text(v jsonb, max_len int, nonblank boolean default false)
returns boolean language sql immutable set search_path = '' as $$
 select coalesce(jsonb_typeof(v)='string' and char_length(v#>>'{}')<=max_len
 and (not nonblank or char_length(trim(v#>>'{}'))>0),false);
$$;
create or replace function trip_control_private.valid_amount(v jsonb, allow_zero boolean default false)
returns boolean language sql immutable set search_path = '' as $$
 select case when jsonb_typeof(v)='number'
 then (v#>>'{}')::numeric=trunc((v#>>'{}')::numeric) and (v#>>'{}')::numeric between
      (case when allow_zero then 0 else 1 end) and 10000000000
 else false end;
$$;
create or replace function trip_control_private.valid_date(v jsonb, allow_empty boolean default false)
returns boolean language plpgsql immutable set search_path = '' as $$
declare s text;
begin
 if jsonb_typeof(v) is distinct from 'string' then return false; end if;
 s:=v#>>'{}'; if allow_empty and s='' then return true; end if;
 if s !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false; end if;
 begin return to_char(s::date,'YYYY-MM-DD')=s; exception when others then return false; end;
end;
$$;
create or replace function trip_control_private.valid_array(v jsonb, max_len int)
returns boolean language sql immutable set search_path = '' as $$
 select case when jsonb_typeof(v)='array' then jsonb_array_length(v)<=max_len else false end;
$$;
create or replace function trip_control_private.has_member(members jsonb, member_key text)
returns boolean language sql immutable set search_path = '' as $$
 select exists(select 1 from jsonb_array_elements(members) m(value) where m.value->>'id'=member_key)
$$;
create or replace function trip_control_private.pick(v jsonb, keys text[])
returns jsonb language sql immutable set search_path = '' as $$
 select coalesce(jsonb_object_agg(k, v->k),'{}'::jsonb) from unnest(keys) as item(k);
$$;
create or replace function trip_control_private.clean_lines(lines jsonb,members jsonb,amount numeric)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare v jsonb; result jsonb:='[]'::jsonb; ids text[]:='{}'; total numeric:=0; key text;
begin
 if not trip_control_private.valid_array(lines,100) then perform trip_control_private.fail('PT400','Invalid expense split.'); end if;
 if jsonb_array_length(lines)=0 then perform trip_control_private.fail('PT400','Select at least one traveler.'); end if;
 for v in select value from jsonb_array_elements(lines) loop
   key:=v->>'id';
   if not trip_control_private.valid_id(v->'id') or not trip_control_private.has_member(members,key)
      or key=any(ids) or not trip_control_private.valid_amount(v->'amount') then
     perform trip_control_private.fail('PT400','Invalid or duplicate expense participant.');
   end if;
   ids:=array_append(ids,key); total:=total+(v->>'amount')::numeric;
   result:=result||jsonb_build_array(trip_control_private.pick(v,array['id','amount']));
 end loop;
 if total<>amount then perform trip_control_private.fail('PT400','Contributions and shares must equal the expense amount.'); end if;
 return result;
end;
$$;
create or replace function trip_control_private.clean_trip(t jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
 members jsonb:='[]'; expenses jsonb:='[]'; loans jsonb:='[]'; payments jsonb:='[]';
 v jsonb; l jsonb; cleaned jsonb; ids text[]:='{}'; names text[]:='{}'; key text; k text;
begin
 if jsonb_typeof(t) is distinct from 'object' or not trip_control_private.valid_id(t->'id')
   or not trip_control_private.valid_text(t->'name',80,true)
   or not trip_control_private.valid_text(t->'destination',100)
   or not trip_control_private.valid_date(t->'start',true)
   or not trip_control_private.valid_date(t->'end',true)
   or (t->>'start'<>'' and t->>'end'<>'' and t->>'end'<t->>'start')
   or not coalesce(t->>'currency'=any(array['INR','USD','EUR','GBP','AED','JPY','THB','SGD','AUD']),false)
   or not trip_control_private.valid_amount(t->'budget',true)
   or not trip_control_private.valid_array(t->'members',100)
   or not trip_control_private.valid_array(t->'expenses',10000)
   or not trip_control_private.valid_array(t->'loans',10000)
   or not trip_control_private.valid_array(t->'payments',10000)
   or pg_column_size(t)>700000 then perform trip_control_private.fail('PT400','Invalid trip data.'); end if;
 for v in select value from jsonb_array_elements(t->'members') loop
   key:=v->>'id';
   if not trip_control_private.valid_id(v->'id') or not trip_control_private.valid_text(v->'name',60,true)
     or key=any(ids) or lower(trim(v->>'name'))=any(names) then
      perform trip_control_private.fail('PT400','Invalid or duplicate traveler.');
   end if;
   ids:=array_append(ids,key); names:=array_append(names,lower(trim(v->>'name')));
   members:=members||jsonb_build_array(trip_control_private.pick(v,array['id','name']));
 end loop;
 foreach k in array array['expenses','loans','payments'] loop
  ids:='{}';
  for v in select value from jsonb_array_elements(t->k) loop
    key:=v->>'id';
    if not trip_control_private.valid_id(v->'id') or key=any(ids)
       or not trip_control_private.valid_text(v->'title',140,true)
       or not trip_control_private.valid_date(v->'date')
       or not trip_control_private.valid_amount(v->'amount') then
      perform trip_control_private.fail('PT400','Invalid or duplicate transaction.');
    end if;
    ids:=array_append(ids,key);
    if k='expenses' then
      if not coalesce(v->>'category'=any(array['Transport','Accommodation','Food & drinks','Activities','Shopping','Fuel','Tickets','Other']),false)
         or not trip_control_private.valid_text(v->'notes',1000) then
          perform trip_control_private.fail('PT400','Invalid expense category or notes.');
      end if;
      cleaned:=trip_control_private.pick(v,array['id','title','category','amount','date','notes'])||
      jsonb_build_object('payers',trip_control_private.clean_lines(v->'payers',members,(v->>'amount')::numeric),
                         'shares',trip_control_private.clean_lines(v->'shares',members,(v->>'amount')::numeric));
      expenses:=expenses||jsonb_build_array(cleaned);
    else
      if not trip_control_private.has_member(members,v->>'from') or not trip_control_private.has_member(members,v->>'to')
      or v->>'from'=v->>'to' then perform trip_control_private.fail('PT400','Choose two different travelers.'); end if;
      cleaned:=trip_control_private.pick(v,array['id','title','from','to','amount','date']);
      if k='loans' then
        if not trip_control_private.valid_text(v->'notes',1000) then perform trip_control_private.fail('PT400','Invalid loan notes.'); end if;
        loans:=loans||jsonb_build_array(cleaned||jsonb_build_object('notes',v->'notes'));
      else
        if (v->>'loanId') is not null then
          if not trip_control_private.valid_id(v->'loanId') or not exists(
            select 1 from jsonb_array_elements(loans) j(value)
            where j.value->>'id'=v->>'loanId' and j.value->>'from'=v->>'to'
              and j.value->>'to'=v->>'from'
          ) then perform trip_control_private.fail('PT400','Invalid linked loan repayment.'); end if;
        end if;
        payments:=payments||jsonb_build_array(cleaned||jsonb_build_object('loanId',v->'loanId'));
      end if;
    end if;
  end loop;
 end loop;
 for l in select value from jsonb_array_elements(loans) loop
   if (select coalesce(sum((p.value->>'amount')::numeric),0) from jsonb_array_elements(payments) p(value)
       where p.value->>'loanId'=l->>'id')>(l->>'amount')::numeric
   then perform trip_control_private.fail('PT400','Repayment exceeds the loan amount.'); end if;
 end loop;
 return trip_control_private.pick(t,array['id','name','destination','start','end','currency','budget'])||
   jsonb_build_object('demo',false,'members',members,'expenses',expenses,'loans',loans,'payments',payments);
end;
$$;

-- Serialize a trip without ever returning other travelers' email invites or auth user IDs.
create or replace function trip_control_private.visible(r trip_control_private.trips, uid uuid, email_value text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare owner boolean:=r.owner_id=uid; linked text; recs jsonb:='{}'; key text; k text; v jsonb; author jsonb; label text; result jsonb;
begin
 if owner then linked:=r.owner_member_id;
 else
   select i.value->>'memberId' into linked from jsonb_array_elements(r.invitations) i(value)
   where i.value->>'email'=email_value;
   if linked is null then perform trip_control_private.fail('PT404','Trip not found.'); end if;
 end if;
 foreach k in array array['expenses','loans','payments'] loop
   for v in select value from jsonb_array_elements(r.data->k) loop
     key:=k||':'||(v->>'id'); author:=r.authors->key;
     select m.value->>'name' into label from jsonb_array_elements(r.data->'members') m(value)
     where m.value->>'id'=author->>'memberId';
     recs:=recs||jsonb_build_object(key,jsonb_build_object('by',coalesce(label,author->>'label','Organizer'),
       'canEdit',owner or coalesce(author->>'id'=uid::text,false)));
   end loop;
 end loop;
 result:=jsonb_build_object('trip',r.data,'revision',r.revision,'updatedAt',r.updated_at,
  'role',case when owner then 'owner' else 'traveler' end,'memberId',linked,'records',recs);
 if owner then result:=result||jsonb_build_object('invitations',r.invitations); end if;
 return result;
end;
$$;

-- Single authenticated, transaction-safe RPC. It checks authorization before
-- every operation and takes a row lock before comparing optimistic revisions.
create or replace function public.trip_control(op text, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 uid uuid:=auth.uid(); user_email text:=trip_control_private.verified_email();
 can_create boolean; r trip_control_private.trips%rowtype; result jsonb; next_trip jsonb;
 trip_key text; linked text; owner boolean; rev bigint; next_invites jsonb; next_authors jsonb;
 kind text; v jsonb; prior jsonb; after_row jsonb; rec_key text; author jsonb;
 invite_email text; invite_member text; prop text;
begin
 if uid is null or user_email is null then perform trip_control_private.fail('PT401','Sign in with a verified email account.'); end if;
 if jsonb_typeof(payload) is distinct from 'object' or pg_column_size(payload)>750000 then
    perform trip_control_private.fail('PT413','Request is too large or invalid.');
 end if;
 can_create:=trip_control_private.is_organizer(user_email);
 if op='bootstrap' then
   select coalesce(jsonb_agg(trip_control_private.visible(q.trip_row,uid,user_email) order by q.updated_at desc),'[]'::jsonb)
   into result from (
     select t as trip_row,t.updated_at from trip_control_private.trips t where t.owner_id=uid or exists(
       select 1 from jsonb_array_elements(t.invitations) i(value) where i.value->>'email'=user_email
     ) order by t.updated_at desc limit 100
   ) q;
   return jsonb_build_object('account',jsonb_build_object('email',user_email,'canCreate',can_create),
     'trips',result);
 end if;
 if op='create' then
   if not can_create then perform trip_control_private.fail('PT403','Only an approved organizer can create shared trips. Ask the organizer to invite you.'); end if;
   next_trip:=trip_control_private.clean_trip(payload->'trip'); linked:=nullif(payload->>'ownerMemberId','');
   if linked is not null and not trip_control_private.has_member(next_trip->'members',linked) then perform trip_control_private.fail('PT400','Invalid organizer traveler.'); end if;
   next_authors:='{}';
   author:=jsonb_build_object('id',uid::text,'memberId',linked,'label','Organizer');
   foreach kind in array array['expenses','loans','payments'] loop
     for v in select value from jsonb_array_elements(next_trip->kind) loop
       next_authors:=next_authors||jsonb_build_object(kind||':'||(v->>'id'),author);
     end loop;
   end loop;
   begin
     insert into trip_control_private.trips(id,owner_id,owner_email,owner_member_id,data,authors)
     values(next_trip->>'id',uid,user_email,linked,next_trip,next_authors) returning * into r;
   exception when unique_violation then perform trip_control_private.fail('PT409','Trip already exists. Refresh your trips.'); end;
   return trip_control_private.visible(r,uid,user_email);
 end if;
 if op is null or op not in ('get','save','invite','revoke','link','delete') then perform trip_control_private.fail('PT400','Unsupported action.'); end if;
 trip_key:=payload->>'id';
 if not trip_control_private.valid_id(payload->'id') then perform trip_control_private.fail('PT400','Invalid trip ID.'); end if;
 -- Filter by authorization before locking/reading.
 select t.* into r from trip_control_private.trips t
 where t.id=trip_key and (t.owner_id=uid or exists(select 1 from jsonb_array_elements(t.invitations) i(value)
       where i.value->>'email'=user_email)) for update;
 if not found then perform trip_control_private.fail('PT404','Trip not found.'); end if;
 owner:=r.owner_id=uid;
 if op='get' then return trip_control_private.visible(r,uid,user_email); end if;
 if not coalesce(jsonb_typeof(payload->'revision')='number' and (payload->>'revision') ~ '^[0-9]{1,15}$',false)
 then perform trip_control_private.fail('PT400','Invalid revision.'); end if;
 rev:=(payload->>'revision')::bigint;
 if rev<>r.revision then perform trip_control_private.fail('PT409','Another traveler changed this trip. Refresh and try again.'); end if;
 if op<>'save' and not owner then perform trip_control_private.fail('PT403','Only the organizer can manage sharing.'); end if;
 next_trip:=r.data; next_authors:=r.authors; next_invites:=r.invitations; linked:=r.owner_member_id;
 if op='delete' then
   delete from trip_control_private.trips where id=trip_key and owner_id=uid;
   return jsonb_build_object('ok',true);
 elsif op='save' then
   next_trip:=trip_control_private.clean_trip(payload->'trip');
   if next_trip->>'id'<>r.id then perform trip_control_private.fail('PT400','Trip ID cannot change.'); end if;
   if not owner then
     foreach prop in array array['name','destination','start','end','currency','budget','members'] loop
       if (next_trip->prop) is distinct from (r.data->prop) then
         perform trip_control_private.fail('PT403','Only the organizer can change trip settings or travelers.');
       end if;
     end loop;
   end if;
   if next_trip->>'currency'<>r.data->>'currency' and
     (jsonb_array_length(r.data->'expenses')+jsonb_array_length(r.data->'loans')+jsonb_array_length(r.data->'payments')>0)
     then perform trip_control_private.fail('PT400','Currency cannot change after transactions exist.'); end if;
   if linked is not null and not trip_control_private.has_member(next_trip->'members',linked) then
     perform trip_control_private.fail('PT400','Unlink the organizer profile before removing that traveler.'); end if;
   if exists(select 1 from jsonb_array_elements(next_invites) i(value)
       where not trip_control_private.has_member(next_trip->'members',i.value->>'memberId')) then
     perform trip_control_private.fail('PT400','Revoke the invitation before removing its traveler.'); end if;
   if owner then invite_member:=linked;
   else select i.value->>'memberId' into invite_member from jsonb_array_elements(next_invites) i(value) where i.value->>'email'=user_email; end if;
   author:=jsonb_build_object('id',uid::text,'memberId',invite_member,'label',case when owner then 'Organizer' else 'Traveler' end);
   foreach kind in array array['expenses','loans','payments'] loop
     for prior in select value from jsonb_array_elements(r.data->kind) loop
       rec_key:=kind||':'||(prior->>'id');
       select n.value into after_row from jsonb_array_elements(next_trip->kind) n(value)
         where n.value->>'id'=prior->>'id';
       if after_row is distinct from prior then
         if not owner and not coalesce(next_authors->rec_key->>'id'=uid::text,false) then
           perform trip_control_private.fail('PT403','You may change only transactions you recorded.');
         end if;
         if after_row is null then next_authors:=next_authors-rec_key; end if;
       end if;
     end loop;
     for v in select value from jsonb_array_elements(next_trip->kind) loop
       if not exists(select 1 from jsonb_array_elements(r.data->kind) p(value) where p.value->>'id'=v->>'id')
         then next_authors:=next_authors||jsonb_build_object(kind||':'||(v->>'id'),author);
       end if;
     end loop;
   end loop;
 elsif op='invite' then
   invite_email:=lower(trim(payload->>'email')); invite_member:=payload->>'memberId';
   if invite_email is null or char_length(invite_email)>254 or invite_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      or invite_email=user_email or invite_email=r.owner_email then
      perform trip_control_private.fail('PT400','Enter a different, valid email.'); end if;
   if not trip_control_private.has_member(next_trip->'members',invite_member) or invite_member is not distinct from linked
     then perform trip_control_private.fail('PT400','Choose an unlinked traveler.'); end if;
   if exists(select 1 from jsonb_array_elements(next_invites) i(value)
       where i.value->>'email'=invite_email or i.value->>'memberId'=invite_member) then
       perform trip_control_private.fail('PT409','Email or traveler is already invited. Revoke it first.'); end if;
   next_invites:=next_invites||jsonb_build_array(jsonb_build_object('email',invite_email,'memberId',invite_member));
 elsif op='revoke' then
   invite_email:=lower(trim(payload->>'email'));
   if not exists(select 1 from jsonb_array_elements(next_invites) i(value) where i.value->>'email'=invite_email)
     then perform trip_control_private.fail('PT404','Invitation not found.'); end if;
   select coalesce(jsonb_agg(i.value),'[]'::jsonb) into next_invites
    from jsonb_array_elements(next_invites) i(value) where i.value->>'email'<>invite_email;
 elsif op='link' then
   linked:=nullif(payload->>'memberId','');
   if linked is not null and (not trip_control_private.has_member(next_trip->'members',linked)
     or exists(select 1 from jsonb_array_elements(next_invites) i(value) where i.value->>'memberId'=linked))
      then perform trip_control_private.fail('PT400','Choose an unlinked traveler.'); end if;
 end if;
 update trip_control_private.trips t set data=next_trip, authors=next_authors,
  invitations=next_invites, owner_member_id=linked, revision=t.revision+1, updated_at=clock_timestamp()
 where t.id=trip_key returning t.* into r;
 return trip_control_private.visible(r,uid,user_email);
end;
$$;

revoke all on all functions in schema trip_control_private from public, anon, authenticated;
revoke all on function public.trip_control(text,jsonb) from public, anon, authenticated;
grant execute on function public.trip_control(text,jsonb) to authenticated;
commit;
