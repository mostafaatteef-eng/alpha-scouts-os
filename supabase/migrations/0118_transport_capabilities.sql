-- 0118_transport_capabilities.sql — the transport area tells the screen what it may do, and the client's door.
--
-- The shape is 0067's, and the reason is the same: a screen that reads permission codes and decides for itself is a
-- second opinion about authorization, and the two opinions drift the first time a function changes what it asks. So
-- the module answers for itself, with the same two expressions its own functions use (`app.transport_can_read` /
-- `app.transport_can_manage`, 0117).
--
-- **No new permission code and no new capability key.** The owner's instruction of 2026-12-27: six modules are being
-- built in parallel and every one of them touching the shell's capability door rebuilt it; the door is written once,
-- afterwards, for all of them. So transport rides on the programme's own codes — `activities.view` to read a trip,
-- `activities.update` / `activities.manage` to plan one — and the menu entry reads the existing `activities` key.
-- `transport.view` / `.create` / `.update` / `.archive` / `.manage` are the codes this module would ask for, and they
-- are named in the delivery report for the owner to decide, not created here.
--
-- `board` is named for the action, not for a permission code: the day the rule changes it changes here and no screen
-- has to be found and edited.

create or replace function app.transport_capabilities()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'view',    app.transport_can_read(),
    'create',  app.transport_can_manage(),
    'update',  app.transport_can_manage(),
    'archive', app.transport_can_manage(),
    'manage',  app.transport_can_manage(),
    -- Boarding and returning a child: the same verb that plans the trip, because the person holding the manifest is
    -- the person who rides with them.
    'board',   app.transport_can_manage()
  );
end $$;

revoke all on function app.transport_capabilities() from public;
grant execute on function app.transport_capabilities() to authenticated;

-- ---------------------------------------------------------------- the client's door

create or replace function public.transport_capabilities()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_capabilities()
$$;

create or replace function public.transport_vehicles_list(p_organization uuid, p_include_inactive boolean default false)
returns table (
  vehicle_id uuid, code text, plate text, kind text, seats integer, note text, is_active boolean, trip_count integer
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.transport_vehicles_list(p_organization, p_include_inactive)
$$;

create or replace function public.transport_drivers_list(p_organization uuid, p_include_inactive boolean default false)
returns table (
  driver_id uuid, full_name_ar text, phone text, licence_no text, licence_expires_on date,
  licence_expired boolean, note text, is_active boolean
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.transport_drivers_list(p_organization, p_include_inactive)
$$;

create or replace function public.transport_routes_list(p_organization uuid, p_include_inactive boolean default false)
returns table (
  route_id uuid, code text, name_ar text, name_en text, is_active boolean, stop_count integer, stops jsonb
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.transport_routes_list(p_organization, p_include_inactive)
$$;

create or replace function public.transport_trips_list(p_organization uuid, p_state text default null)
returns table (
  trip_id uuid, title_ar text, departs_at timestamptz, returns_at timestamptz, state text,
  activity_id uuid, activity_title text, route_id uuid, route_name text,
  vehicle_id uuid, vehicle_code text, vehicle_plate text, vehicle_seats integer,
  driver_id uuid, driver_name text, driver_licence_expired boolean,
  participants integer, boarded integer, returned integer, absent integer,
  seats_left integer, open_returns integer, note text
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.transport_trips_list(p_organization, p_state)
$$;

create or replace function public.transport_trip_detail(p_trip uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_trip_detail(p_trip)
$$;

create or replace function public.transport_trip_candidates(p_trip uuid, p_query text default null, p_limit integer default 20)
returns table (member_id uuid, label text, detail text, unit_name text)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.transport_trip_candidates(p_trip, p_query, p_limit)
$$;

create or replace function public.transport_activities(p_organization uuid, p_limit integer default 50)
returns table (activity_id uuid, title_ar text, starts_at timestamptz, status text)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.transport_activities(p_organization, p_limit)
$$;

create or replace function public.transport_vehicle_save(p_organization uuid, p_vehicle jsonb, p_vehicle_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_vehicle_save(p_organization, p_vehicle, p_vehicle_id)
$$;

create or replace function public.transport_vehicle_archive(p_vehicle uuid, p_archived boolean default true)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_vehicle_archive(p_vehicle, p_archived)
$$;

create or replace function public.transport_driver_save(p_organization uuid, p_driver jsonb, p_driver_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_driver_save(p_organization, p_driver, p_driver_id)
$$;

create or replace function public.transport_driver_archive(p_driver uuid, p_archived boolean default true)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_driver_archive(p_driver, p_archived)
$$;

create or replace function public.transport_route_save(p_organization uuid, p_route jsonb, p_route_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_route_save(p_organization, p_route, p_route_id)
$$;

create or replace function public.transport_route_archive(p_route uuid, p_archived boolean default true)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_route_archive(p_route, p_archived)
$$;

create or replace function public.transport_trip_save(p_organization uuid, p_trip jsonb, p_trip_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_trip_save(p_organization, p_trip, p_trip_id)
$$;

create or replace function public.transport_trip_state(p_trip uuid, p_state text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_trip_state(p_trip, p_state)
$$;

create or replace function public.transport_participant_add(p_trip uuid, p_member uuid, p_stop uuid default null, p_seat integer default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_participant_add(p_trip, p_member, p_stop, p_seat)
$$;

create or replace function public.transport_participant_update(p_participant uuid, p_stop uuid default null, p_seat integer default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_participant_update(p_participant, p_stop, p_seat)
$$;

create or replace function public.transport_participant_check(p_participant uuid, p_action text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_participant_check(p_participant, p_action)
$$;

create or replace function public.transport_participant_remove(p_participant uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.transport_participant_remove(p_participant)
$$;

revoke all on function public.transport_capabilities() from public, anon;
revoke all on function public.transport_vehicles_list(uuid, boolean) from public, anon;
revoke all on function public.transport_drivers_list(uuid, boolean) from public, anon;
revoke all on function public.transport_routes_list(uuid, boolean) from public, anon;
revoke all on function public.transport_trips_list(uuid, text) from public, anon;
revoke all on function public.transport_trip_detail(uuid) from public, anon;
revoke all on function public.transport_trip_candidates(uuid, text, integer) from public, anon;
revoke all on function public.transport_activities(uuid, integer) from public, anon;
revoke all on function public.transport_vehicle_save(uuid, jsonb, uuid) from public, anon;
revoke all on function public.transport_vehicle_archive(uuid, boolean) from public, anon;
revoke all on function public.transport_driver_save(uuid, jsonb, uuid) from public, anon;
revoke all on function public.transport_driver_archive(uuid, boolean) from public, anon;
revoke all on function public.transport_route_save(uuid, jsonb, uuid) from public, anon;
revoke all on function public.transport_route_archive(uuid, boolean) from public, anon;
revoke all on function public.transport_trip_save(uuid, jsonb, uuid) from public, anon;
revoke all on function public.transport_trip_state(uuid, text) from public, anon;
revoke all on function public.transport_participant_add(uuid, uuid, uuid, integer) from public, anon;
revoke all on function public.transport_participant_update(uuid, uuid, integer) from public, anon;
revoke all on function public.transport_participant_check(uuid, text) from public, anon;
revoke all on function public.transport_participant_remove(uuid) from public, anon;

grant execute on function public.transport_capabilities() to authenticated;
grant execute on function public.transport_vehicles_list(uuid, boolean) to authenticated;
grant execute on function public.transport_drivers_list(uuid, boolean) to authenticated;
grant execute on function public.transport_routes_list(uuid, boolean) to authenticated;
grant execute on function public.transport_trips_list(uuid, text) to authenticated;
grant execute on function public.transport_trip_detail(uuid) to authenticated;
grant execute on function public.transport_trip_candidates(uuid, text, integer) to authenticated;
grant execute on function public.transport_activities(uuid, integer) to authenticated;
grant execute on function public.transport_vehicle_save(uuid, jsonb, uuid) to authenticated;
grant execute on function public.transport_vehicle_archive(uuid, boolean) to authenticated;
grant execute on function public.transport_driver_save(uuid, jsonb, uuid) to authenticated;
grant execute on function public.transport_driver_archive(uuid, boolean) to authenticated;
grant execute on function public.transport_route_save(uuid, jsonb, uuid) to authenticated;
grant execute on function public.transport_route_archive(uuid, boolean) to authenticated;
grant execute on function public.transport_trip_save(uuid, jsonb, uuid) to authenticated;
grant execute on function public.transport_trip_state(uuid, text) to authenticated;
grant execute on function public.transport_participant_add(uuid, uuid, uuid, integer) to authenticated;
grant execute on function public.transport_participant_update(uuid, uuid, integer) to authenticated;
grant execute on function public.transport_participant_check(uuid, text) to authenticated;
grant execute on function public.transport_participant_remove(uuid) to authenticated;
