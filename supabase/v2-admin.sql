-- Trip Control V2: additive migration. Run AFTER schema.sql.
-- Existing trips, invitations, and organizer privileges are preserved.
begin;

create table if not exists trip_control_private.app_admins (
  email text primary key check (email=lower(trim(email)) and char_length(email)<=254)
);
create table if not exists trip_control_private.app_suspended (
  user_id uuid primary key references auth.users(id) on delete cascade,
  suspended_at timestamptz not null default now(),
  suspended_by uuid not null
);
create table if not exists trip_control_private.app_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen timestamptz not null default now()
);
alter table trip_control_private.app_admins enable row level security;
alter table trip_control_private.app_suspended enable row level security;
alter table trip_control_private.app_activity enable row level security;
revoke all on trip_control_private.app_admins, trip_control_private.app_suspended,
  trip_control_private.app_activity from public, anon, authenticated;
create index if not exists tc_activity_seen_idx on trip_control_private.app_activity(last_seen);

-- All original shared-trip RPCs and the revision-notification RLS policy already
-- depend on this verified identity function; suspended accounts lose shared access.
create or replace function trip_control_private.verified_email()
returns text language sql stable security definer set search_path = '' as $$
  select lower(trim(u.email))
  from auth.users u
  where u.id=auth.uid() and u.email_confirmed_at is not null and u.email is not null
    and not exists (select 1 from trip_control_private.app_suspended s where s.user_id=u.id);
$$;

-- A narrow server-side API. Everyone can check only their own role and record
-- a rate-limited heartbeat. All account data and changes are restricted to an
-- explicitly allowlisted administrator, not just an approved trip organizer.
create or replace function public.trip_control_admin(op text, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  viewer_email text := trip_control_private.verified_email();
  admin boolean;
  target_user uuid;
  target_email text;
  query_text text;
  offset_rows integer;
  user_rows jsonb;
  matching bigint;
  metrics jsonb;
  cutoff timestamptz := clock_timestamp() - interval '5 minutes';
  desired boolean;
begin
  if viewer is null or viewer_email is null then
    perform trip_control_private.fail('PT401','Sign in with an authorized, verified account.');
  end if;
  admin := exists(select 1 from trip_control_private.app_admins a where a.email=viewer_email);
  if op='status' then
    insert into trip_control_private.app_activity as a(user_id,last_seen)
    values(viewer,clock_timestamp())
    on conflict (user_id) do update set last_seen=excluded.last_seen
      where a.last_seen < excluded.last_seen - interval '45 seconds';
    return jsonb_build_object('isAdmin',admin);
  end if;
  if not admin then
    perform trip_control_private.fail('PT403','Only an app administrator can access this control panel.');
  end if;
  if jsonb_typeof(payload) is distinct from 'object' or pg_column_size(payload)>4096 then
    perform trip_control_private.fail('PT400','Invalid admin request.');
  end if;
  if op='list' then
    query_text := lower(trim(coalesce(payload->>'search','')));
    if char_length(query_text)>254 then perform trip_control_private.fail('PT400','Search is too long.'); end if;
    if not coalesce((payload->>'offset') ~ '^[0-9]{1,7}$',false) then
      perform trip_control_private.fail('PT400','Invalid page offset.');
    end if;
    offset_rows := (payload->>'offset')::integer;
    select jsonb_build_object(
      'registered',count(*),
      'verified',count(*) filter(where u.email_confirmed_at is not null),
      'active',count(*) filter(where u.email_confirmed_at is not null and a.last_seen>=cutoff and s.user_id is null),
      'signedInEver',count(*) filter(where u.last_sign_in_at is not null),
      'suspended',count(*) filter(where s.user_id is not null),
      'organizers',count(*) filter(where o.email is not null and s.user_id is null),
      'trips',(select count(*) from trip_control_private.trips),
      'databaseBytes',pg_database_size(current_database())
    ) into metrics
    from auth.users u
    left join trip_control_private.app_activity a on a.user_id=u.id
    left join trip_control_private.app_suspended s on s.user_id=u.id
    left join trip_control_private.organizers o on o.email=lower(trim(u.email));
    select count(*) into matching from auth.users u where query_text='' or strpos(lower(coalesce(u.email,'')),query_text)>0;
    select coalesce(jsonb_agg(row_data order by sort_date desc, sort_id),'[]'::jsonb) into user_rows
    from (
      select u.created_at as sort_date,u.id as sort_id,jsonb_build_object(
       'id',u.id,'email',u.email,'registeredAt',u.created_at,
       'verified',u.email_confirmed_at is not null,'lastSignIn',u.last_sign_in_at,
       'lastSeen',a.last_seen,'active',coalesce(a.last_seen>=cutoff,false) and u.email_confirmed_at is not null and s.user_id is null,
       'suspended',s.user_id is not null,'organizer',o.email is not null,'admin',ad.email is not null,
       'self',u.id=viewer
      ) as row_data
      from auth.users u
      left join trip_control_private.app_activity a on a.user_id=u.id
      left join trip_control_private.app_suspended s on s.user_id=u.id
      left join trip_control_private.organizers o on o.email=lower(trim(u.email))
      left join trip_control_private.app_admins ad on ad.email=lower(trim(u.email))
      where query_text='' or strpos(lower(coalesce(u.email,'')),query_text)>0
      order by u.created_at desc,u.id limit 50 offset offset_rows
    ) q;
    return jsonb_build_object('metrics',metrics,'users',user_rows,'matched',matching,'offset',offset_rows,'pageSize',50,'asOf',clock_timestamp());
  end if;

  if op is null or op not in ('suspend','resume','organizer') then
    perform trip_control_private.fail('PT400','Unknown admin action.');
  end if;
  if not coalesce((payload->>'id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',false) then
    perform trip_control_private.fail('PT400','Invalid account.');
  end if;
  target_user := (payload->>'id')::uuid;
  select lower(trim(u.email)) into target_email from auth.users u where u.id=target_user for update;
  if not found or target_email is null then perform trip_control_private.fail('PT404','Account not found.'); end if;
  if target_user=viewer or exists(select 1 from trip_control_private.app_admins a where a.email=target_email) then
    perform trip_control_private.fail('PT403','Administrator accounts cannot be modified here.');
  end if;
  if op='suspend' then
    insert into trip_control_private.app_suspended(user_id,suspended_by)
      values(target_user,viewer) on conflict (user_id) do nothing;
  elsif op='resume' then
    delete from trip_control_private.app_suspended s where s.user_id=target_user;
  elsif op='organizer' then
    if jsonb_typeof(payload->'allowed') is distinct from 'boolean' then perform trip_control_private.fail('PT400','Choose an organizer permission.'); end if;
    desired := (payload->>'allowed')::boolean;
    if desired then
      insert into trip_control_private.organizers(email) values(target_email) on conflict(email) do nothing;
    else
      delete from trip_control_private.organizers o where o.email=target_email;
    end if;
  end if;
  return jsonb_build_object('ok',true);
end;
$$;
revoke all on function trip_control_private.verified_email() from public, anon, authenticated;
revoke all on function public.trip_control_admin(text,jsonb) from public, anon, authenticated;
grant execute on function public.trip_control_admin(text,jsonb) to authenticated;
commit;
