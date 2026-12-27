-- 0117_transport_functions.sql — M18's verbs: the reads a screen performs and the writes it offers.
--
-- Three rules hold the whole module together, and each of them is a function here rather than a check in a screen:
--
--   1. **One gate, one expression.** `app.transport_can_read()` / `app.transport_can_manage()` are what every function
--      below asks, and `app.transport_capabilities()` (0118) answers the screen with the same two. No screen decides
--      for itself what a permission code means.
--   2. **A refusal is a code and its parameters**, never a sentence: `app.save_problem` (0059) raises 22023 with the
--      code as the message and the numbers as JSON, and the interface writes the sentence (`transport.problem.*`).
--   3. **The seat rule lives where the seat is written.** Capacity is the vehicle's; one person holds one seat on one
--      trip; a boarding has a time and a return has a time. A client that calls the wrong function is refused here.
--
-- The activity link is **read only**: `transport_trips.activity_id` names an M08 activity so a trip is found beside the
-- outing it belongs to, and nothing in this file writes to `activities`.

-- ---------------------------------------------------------------- the two questions

create or replace function app.transport_can_read()
returns boolean
language sql
stable
as $$
  select app.is_admin() or app.has_permission('activities.view', null)
$$;

create or replace function app.transport_can_manage()
returns boolean
language sql
stable
as $$
  -- 0059's pattern: a code no role holds must never be the only way in. `activities.update` is the verb the
  -- administrator and a leader holding the programme both carry; `activities.manage` is the wider one.
  select app.is_admin()
      or app.has_permission('activities.update', null)
      or app.has_permission('activities.manage', null)
$$;

revoke all on function app.transport_can_read() from public;
revoke all on function app.transport_can_manage() from public;
grant execute on function app.transport_can_read() to authenticated;
grant execute on function app.transport_can_manage() to authenticated;

-- ---------------------------------------------------------------- the vehicles

create or replace function app.transport_vehicles_list(
  p_organization uuid,
  p_include_inactive boolean default false
)
returns table (
  vehicle_id uuid, code text, plate text, kind text, seats integer, note text, is_active boolean, trip_count integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.transport_can_read() then
    raise exception 'not allowed to read transport' using errcode = '42501';
  end if;

  return query
  select v.id, v.code, v.plate, v.kind::text, v.seats, v.note, v.is_active,
         (select count(*)::integer from transport_trips t where t.vehicle_id = v.id) as trip_count
  from transport_vehicles v
  where v.organization_id = p_organization
    and (p_include_inactive or v.is_active)
  order by v.is_active desc, v.code;
end $$;

-- ---------------------------------------------------------------- the drivers

create or replace function app.transport_drivers_list(
  p_organization uuid,
  p_include_inactive boolean default false
)
returns table (
  driver_id uuid, full_name_ar text, phone text, licence_no text, licence_expires_on date,
  licence_expired boolean, note text, is_active boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.transport_can_read() then
    raise exception 'not allowed to read transport' using errcode = '42501';
  end if;

  return query
  select d.id, d.full_name_ar, d.phone, d.licence_no, d.licence_expires_on,
         (d.licence_expires_on is not null and d.licence_expires_on < current_date) as licence_expired,
         d.note, d.is_active
  from transport_drivers d
  where d.organization_id = p_organization
    and (p_include_inactive or d.is_active)
  order by d.is_active desc, d.full_name_ar;
end $$;

-- ---------------------------------------------------------------- the routes, with their stops

create or replace function app.transport_routes_list(
  p_organization uuid,
  p_include_inactive boolean default false
)
returns table (
  route_id uuid, code text, name_ar text, name_en text, is_active boolean,
  stop_count integer, stops jsonb
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.transport_can_read() then
    raise exception 'not allowed to read transport' using errcode = '42501';
  end if;

  return query
  select r.id, r.code, r.name_ar, r.name_en, r.is_active,
         (select count(*)::integer from transport_route_stops s where s.route_id = r.id) as stop_count,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'stop_id', s.id, 'position', s.position, 'name_ar', s.name_ar,
                    'landmark', s.landmark, 'pickup_at', to_char(s.pickup_at, 'HH24:MI'),
                    'riders', (select count(*)::integer from transport_participants p where p.stop_id = s.id))
                  order by s.position)
           from transport_route_stops s where s.route_id = r.id
         ), '[]'::jsonb) as stops
  from transport_routes r
  where r.organization_id = p_organization
    and (p_include_inactive or r.is_active)
  order by r.is_active desc, r.code;
end $$;

-- ---------------------------------------------------------------- the trips

/**
 * Every trip, with the numbers a leader needs before the bus moves.
 *
 * `seats_left` is null when the trip has no vehicle: the capacity is then **not known**, and a zero there would read as
 * "full" and stop somebody from adding a child who has a seat. `open_returns` is the count of people who boarded and
 * have no return time — the one number that matters after the outing.
 */
create or replace function app.transport_trips_list(
  p_organization uuid,
  p_state text default null
)
returns table (
  trip_id uuid, title_ar text, departs_at timestamptz, returns_at timestamptz, state text,
  activity_id uuid, activity_title text, route_id uuid, route_name text,
  vehicle_id uuid, vehicle_code text, vehicle_plate text, vehicle_seats integer,
  driver_id uuid, driver_name text, driver_licence_expired boolean,
  participants integer, boarded integer, returned integer, absent integer,
  seats_left integer, open_returns integer, note text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.transport_can_read() then
    raise exception 'not allowed to read transport' using errcode = '42501';
  end if;

  return query
  select t.id, t.title_ar, t.departs_at, t.returns_at, t.state::text,
         t.activity_id, a.title_ar as activity_title, t.route_id, r.name_ar as route_name,
         t.vehicle_id, v.code as vehicle_code, v.plate as vehicle_plate, v.seats as vehicle_seats,
         t.driver_id, d.full_name_ar as driver_name,
         (d.licence_expires_on is not null and d.licence_expires_on < current_date) as driver_licence_expired,
         c.total, c.boarded, c.returned, c.absent,
         case when v.seats is null then null else greatest(v.seats - c.total, 0) end as seats_left,
         c.open_returns, t.note
  from transport_trips t
  left join activities a on a.id = t.activity_id
  left join transport_routes r on r.id = t.route_id
  left join transport_vehicles v on v.id = t.vehicle_id
  left join transport_drivers d on d.id = t.driver_id
  cross join lateral (
    select count(*)::integer as total,
           count(*) filter (where p.state = 'boarded')::integer as boarded,
           count(*) filter (where p.state = 'returned')::integer as returned,
           count(*) filter (where p.state = 'absent')::integer as absent,
           count(*) filter (where p.state = 'boarded' and p.returned_at is null)::integer as open_returns
    from transport_participants p
    where p.trip_id = t.id and p.state <> 'absent'
  ) c
  where t.organization_id = p_organization
    and (p_state is null or t.state::text = p_state)
  order by t.departs_at desc;
end $$;

-- ---------------------------------------------------------------- one trip, and who is on it

create or replace function app.transport_trip_detail(p_trip uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_body jsonb;
begin
  if not app.transport_can_read() then
    raise exception 'not allowed to read transport' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'trip', jsonb_build_object(
      'trip_id', t.id, 'title_ar', t.title_ar, 'departs_at', t.departs_at, 'returns_at', t.returns_at,
      'state', t.state::text, 'note', t.note,
      'activity_id', t.activity_id, 'activity_title', a.title_ar,
      'route_id', t.route_id, 'route_name', r.name_ar,
      'vehicle_id', t.vehicle_id, 'vehicle_code', v.code, 'vehicle_plate', v.plate, 'vehicle_seats', v.seats,
      'driver_id', t.driver_id, 'driver_name', d.full_name_ar, 'driver_phone', d.phone,
      'driver_licence_expired', (d.licence_expires_on is not null and d.licence_expires_on < current_date),
      'stops', coalesce((
        select jsonb_agg(jsonb_build_object('stop_id', s.id, 'position', s.position, 'name_ar', s.name_ar,
                                            'pickup_at', to_char(s.pickup_at, 'HH24:MI')) order by s.position)
        from transport_route_stops s where s.route_id = t.route_id), '[]'::jsonb)
    ),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'participant_id', p.id, 'member_id', p.member_id,
               'member_name', mb.first_name_ar || ' ' || mb.last_name_ar, 'member_code', mb.scout_code,
               'unit_name', u.name_ar, 'stop_id', p.stop_id, 'stop_name', s.name_ar,
               'seat_no', p.seat_no, 'state', p.state::text,
               'boarded_at', p.boarded_at, 'returned_at', p.returned_at, 'note', p.note)
             order by coalesce(p.seat_no, 999), mb.first_name_ar, mb.last_name_ar)
      from transport_participants p
      join members mb on mb.id = p.member_id
      left join units u on u.id = mb.unit_id
      left join transport_route_stops s on s.id = p.stop_id
      where p.trip_id = t.id
    ), '[]'::jsonb)
  )
  into v_body
  from transport_trips t
  left join activities a on a.id = t.activity_id
  left join transport_routes r on r.id = t.route_id
  left join transport_vehicles v on v.id = t.vehicle_id
  left join transport_drivers d on d.id = t.driver_id
  where t.id = p_trip;

  if v_body is null then
    perform app.save_problem('trip_not_found', jsonb_build_object('trip', p_trip));
  end if;
  return v_body;
end $$;

/** Who may be put on this trip: active members of the organisation who are not already on it. */
create or replace function app.transport_trip_candidates(
  p_trip uuid,
  p_query text default null,
  p_limit integer default 20
)
returns table (member_id uuid, label text, detail text, unit_name text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_trip transport_trips%rowtype;
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  if not app.transport_can_read() then
    raise exception 'not allowed to read transport' using errcode = '42501';
  end if;

  select * into v_trip from transport_trips t where t.id = p_trip;
  if not found then
    perform app.save_problem('trip_not_found', jsonb_build_object('trip', p_trip));
  end if;

  return query
  select mb.id, (mb.first_name_ar || ' ' || mb.last_name_ar)::text, mb.scout_code, u.name_ar
  from members mb
  left join units u on u.id = mb.unit_id
  where mb.organization_id = v_trip.organization_id
    and mb.status = 'active'
    and not exists (select 1 from transport_participants p where p.trip_id = p_trip and p.member_id = mb.id)
    and (v_query is null or mb.first_name_ar ilike '%' || v_query || '%'
         or mb.last_name_ar ilike '%' || v_query || '%' or mb.scout_code ilike '%' || v_query || '%')
  order by mb.first_name_ar, mb.last_name_ar
  limit v_limit;
end $$;

/** The activities a trip may be planned against: M08's list, read only. */
create or replace function app.transport_activities(p_organization uuid, p_limit integer default 50)
returns table (activity_id uuid, title_ar text, starts_at timestamptz, status text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.transport_can_read() then
    raise exception 'not allowed to read transport' using errcode = '42501';
  end if;

  return query
  select a.id, a.title_ar, a.starts_at, a.status::text
  from activities a
  where a.organization_id = p_organization
  order by a.starts_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

-- ---------------------------------------------------------------- writing a vehicle

create or replace function app.transport_vehicle_save(
  p_organization uuid,
  p_vehicle jsonb,
  p_vehicle_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_code text;
  v_plate text;
  v_kind text;
  v_seats integer;
  v_note text;
  v_vehicle transport_vehicles%rowtype;
  v_created boolean := false;
  v_taken integer;
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;
  if p_vehicle is null or coalesce(jsonb_typeof(p_vehicle), 'missing') <> 'object' then
    perform app.save_problem('vehicle_missing');
  end if;

  v_code := upper(btrim(coalesce(p_vehicle ->> 'code', '')));
  v_plate := btrim(coalesce(p_vehicle ->> 'plate', ''));
  v_kind := lower(btrim(coalesce(p_vehicle ->> 'kind', 'bus')));
  v_note := nullif(btrim(coalesce(p_vehicle ->> 'note', '')), '');

  if v_code = '' then perform app.save_problem('code_required'); end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{1,19}$' then
    perform app.save_problem('code_format', jsonb_build_object('code', v_code));
  end if;
  if v_plate = '' then perform app.save_problem('plate_required'); end if;
  if v_kind not in ('bus', 'minibus', 'van', 'car') then
    perform app.save_problem('vehicle_kind_unknown', jsonb_build_object('kind', v_kind));
  end if;
  begin
    v_seats := (p_vehicle ->> 'seats')::integer;
  exception when others then
    perform app.save_problem('seats_required');
  end;
  if v_seats is null or v_seats < 1 or v_seats > 90 then
    perform app.save_problem('seats_range', jsonb_build_object('seats', coalesce(v_seats::text, '')));
  end if;

  if exists (select 1 from transport_vehicles v
              where v.organization_id = p_organization and upper(v.code) = v_code
                and v.id is distinct from p_vehicle_id) then
    perform app.save_problem('vehicle_code_taken', jsonb_build_object('code', v_code));
  end if;
  if exists (select 1 from transport_vehicles v
              where v.organization_id = p_organization and lower(v.plate) = lower(v_plate)
                and v.id is distinct from p_vehicle_id) then
    perform app.save_problem('plate_taken', jsonb_build_object('plate', v_plate));
  end if;

  if p_vehicle_id is null then
    insert into transport_vehicles (organization_id, code, plate, kind, seats, note, created_by)
    values (p_organization, v_code, v_plate, v_kind::app.transport_vehicle_kind, v_seats, v_note,
            app.current_user_id())
    returning * into v_vehicle;
    v_created := true;
  else
    select * into v_vehicle from transport_vehicles v
     where v.id = p_vehicle_id and v.organization_id = p_organization for update;
    if not found then
      perform app.save_problem('vehicle_not_found', jsonb_build_object('vehicle', p_vehicle_id));
    end if;

    -- A vehicle that is already full on a planned trip cannot be made smaller: the seats would be sold twice.
    select count(*)::integer into v_taken
    from transport_participants p
    join transport_trips t on t.id = p.trip_id
    where t.vehicle_id = p_vehicle_id and t.state in ('planned', 'departed') and p.state <> 'absent';
    if v_taken > v_seats then
      perform app.save_problem('seats_below_taken',
        jsonb_build_object('seats', v_seats::text, 'taken', v_taken::text, 'vehicle', v_vehicle.code));
    end if;

    update transport_vehicles v
       set code = v_code, plate = v_plate, kind = v_kind::app.transport_vehicle_kind,
           seats = v_seats, note = v_note
     where v.id = p_vehicle_id
    returning * into v_vehicle;
  end if;

  perform app.audit_write(
    case when v_created then 'transport.vehicle_created' else 'transport.vehicle_updated' end,
    'transport_vehicles', v_vehicle.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'code', v_vehicle.code, 'seats', v_seats,
                       'kind', v_kind),
    'internal');

  return jsonb_build_object('vehicle_id', v_vehicle.id, 'code', v_vehicle.code, 'created', v_created);
end $$;

/** Retiring a vehicle, and bringing it back. A vehicle on an open trip cannot be retired. */
create or replace function app.transport_vehicle_archive(p_vehicle uuid, p_archived boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_vehicle transport_vehicles%rowtype;
  v_archived boolean := coalesce(p_archived, true);
  v_open integer;
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;

  select * into v_vehicle from transport_vehicles v where v.id = p_vehicle for update;
  if not found then
    perform app.save_problem('vehicle_not_found', jsonb_build_object('vehicle', p_vehicle));
  end if;

  if v_archived then
    select count(*)::integer into v_open from transport_trips t
     where t.vehicle_id = p_vehicle and t.state in ('planned', 'departed');
    if v_open > 0 then
      perform app.save_problem('vehicle_on_open_trip',
        jsonb_build_object('vehicle', v_vehicle.code, 'trips', v_open::text));
    end if;
  end if;

  update transport_vehicles v set is_active = not v_archived where v.id = p_vehicle;

  perform app.audit_write(
    case when v_archived then 'transport.vehicle_archived' else 'transport.vehicle_restored' end,
    'transport_vehicles', p_vehicle, 'update', 'success',
    jsonb_build_object('code', v_vehicle.code), 'internal');

  return jsonb_build_object('vehicle_id', p_vehicle, 'is_active', not v_archived);
end $$;

-- ---------------------------------------------------------------- writing a driver

create or replace function app.transport_driver_save(
  p_organization uuid,
  p_driver jsonb,
  p_driver_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_name text;
  v_phone text;
  v_licence text;
  v_expires date;
  v_note text;
  v_driver transport_drivers%rowtype;
  v_created boolean := false;
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;
  if p_driver is null or coalesce(jsonb_typeof(p_driver), 'missing') <> 'object' then
    perform app.save_problem('driver_missing');
  end if;

  v_name := btrim(coalesce(p_driver ->> 'full_name_ar', ''));
  v_phone := nullif(btrim(coalesce(p_driver ->> 'phone', '')), '');
  v_licence := nullif(btrim(coalesce(p_driver ->> 'licence_no', '')), '');
  v_note := nullif(btrim(coalesce(p_driver ->> 'note', '')), '');

  if v_name = '' then perform app.save_problem('driver_name_required'); end if;

  begin
    v_expires := nullif(btrim(coalesce(p_driver ->> 'licence_expires_on', '')), '')::date;
  exception when others then
    perform app.save_problem('licence_date_format');
  end;

  if p_driver_id is null then
    insert into transport_drivers (organization_id, full_name_ar, phone, licence_no, licence_expires_on, note, created_by)
    values (p_organization, v_name, v_phone, v_licence, v_expires, v_note, app.current_user_id())
    returning * into v_driver;
    v_created := true;
  else
    select * into v_driver from transport_drivers d
     where d.id = p_driver_id and d.organization_id = p_organization for update;
    if not found then
      perform app.save_problem('driver_not_found', jsonb_build_object('driver', p_driver_id));
    end if;
    update transport_drivers d
       set full_name_ar = v_name, phone = v_phone, licence_no = v_licence,
           licence_expires_on = v_expires, note = v_note
     where d.id = p_driver_id
    returning * into v_driver;
  end if;

  perform app.audit_write(
    case when v_created then 'transport.driver_created' else 'transport.driver_updated' end,
    'transport_drivers', v_driver.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'name', v_driver.full_name_ar,
                       'licence_expires_on', v_driver.licence_expires_on),
    'internal');

  return jsonb_build_object('driver_id', v_driver.id, 'created', v_created);
end $$;

create or replace function app.transport_driver_archive(p_driver uuid, p_archived boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_driver transport_drivers%rowtype;
  v_archived boolean := coalesce(p_archived, true);
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;

  select * into v_driver from transport_drivers d where d.id = p_driver for update;
  if not found then
    perform app.save_problem('driver_not_found', jsonb_build_object('driver', p_driver));
  end if;

  update transport_drivers d set is_active = not v_archived where d.id = p_driver;

  perform app.audit_write(
    case when v_archived then 'transport.driver_archived' else 'transport.driver_restored' end,
    'transport_drivers', p_driver, 'update', 'success',
    jsonb_build_object('name', v_driver.full_name_ar), 'internal');

  return jsonb_build_object('driver_id', p_driver, 'is_active', not v_archived);
end $$;

-- ---------------------------------------------------------------- writing a route, with its stops

/**
 * A route and its stops, saved together.
 *
 * The stops arrive as a list, each with the id it already has (or none, when it is new). The function keeps the ids it
 * is given, adds the new ones and removes the ones the list no longer holds — one save, one truth. A stop that still
 * has riders on it is **not** removed silently: a manifest that loses the stop somebody was waiting at is a child
 * standing at the wrong corner, so the removal is refused until those seats are moved or cleared.
 */
create or replace function app.transport_route_save(
  p_organization uuid,
  p_route jsonb,
  p_route_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_code text;
  v_name_ar text;
  v_name_en text;
  v_route transport_routes%rowtype;
  v_created boolean := false;
  v_stop jsonb;
  v_stop_id uuid;
  v_position integer;
  v_kept uuid[] := '{}';
  v_riders integer;
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;
  if p_route is null or coalesce(jsonb_typeof(p_route), 'missing') <> 'object' then
    perform app.save_problem('route_missing');
  end if;

  v_code := upper(btrim(coalesce(p_route ->> 'code', '')));
  v_name_ar := btrim(coalesce(p_route ->> 'name_ar', ''));
  v_name_en := nullif(btrim(coalesce(p_route ->> 'name_en', '')), '');

  if v_code = '' then perform app.save_problem('code_required'); end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{1,19}$' then
    perform app.save_problem('code_format', jsonb_build_object('code', v_code));
  end if;
  if v_name_ar = '' then perform app.save_problem('route_name_required'); end if;

  if exists (select 1 from transport_routes r
              where r.organization_id = p_organization and upper(r.code) = v_code
                and r.id is distinct from p_route_id) then
    perform app.save_problem('route_code_taken', jsonb_build_object('code', v_code));
  end if;

  if p_route_id is null then
    insert into transport_routes (organization_id, code, name_ar, name_en, created_by)
    values (p_organization, v_code, v_name_ar, v_name_en, app.current_user_id())
    returning * into v_route;
    v_created := true;
  else
    select * into v_route from transport_routes r
     where r.id = p_route_id and r.organization_id = p_organization for update;
    if not found then
      perform app.save_problem('route_not_found', jsonb_build_object('route', p_route_id));
    end if;
    update transport_routes r set code = v_code, name_ar = v_name_ar, name_en = v_name_en
     where r.id = p_route_id
    returning * into v_route;
  end if;

  for v_stop in select * from jsonb_array_elements(coalesce(p_route -> 'stops', '[]'::jsonb)) loop
    v_stop_id := nullif(v_stop ->> 'stop_id', '')::uuid;
    begin
      v_position := (v_stop ->> 'position')::integer;
    exception when others then
      perform app.save_problem('stop_position_required');
    end;
    if btrim(coalesce(v_stop ->> 'name_ar', '')) = '' then
      perform app.save_problem('stop_name_required', jsonb_build_object('position', v_position::text));
    end if;

    if v_stop_id is null then
      insert into transport_route_stops (route_id, position, name_ar, landmark, pickup_at)
      values (v_route.id, v_position, btrim(v_stop ->> 'name_ar'),
              nullif(btrim(coalesce(v_stop ->> 'landmark', '')), ''),
              coalesce(nullif(btrim(coalesce(v_stop ->> 'pickup_at', '')), '')::time, time '07:00'))
      returning id into v_stop_id;
    else
      update transport_route_stops s
         set position = v_position,
             name_ar = btrim(v_stop ->> 'name_ar'),
             landmark = nullif(btrim(coalesce(v_stop ->> 'landmark', '')), ''),
             pickup_at = coalesce(nullif(btrim(coalesce(v_stop ->> 'pickup_at', '')), '')::time, s.pickup_at)
       where s.id = v_stop_id and s.route_id = v_route.id;
      if not found then
        perform app.save_problem('stop_not_found', jsonb_build_object('stop', v_stop_id));
      end if;
    end if;
    v_kept := v_kept || v_stop_id;
  end loop;

  -- Whatever the list no longer names leaves the route — unless somebody is still waiting there.
  select count(*)::integer into v_riders
  from transport_participants p
  join transport_route_stops s on s.id = p.stop_id
  where s.route_id = v_route.id and not (s.id = any(v_kept));
  if v_riders > 0 then
    perform app.save_problem('stop_in_use', jsonb_build_object('riders', v_riders::text));
  end if;

  delete from transport_route_stops s where s.route_id = v_route.id and not (s.id = any(v_kept));

  perform app.audit_write(
    case when v_created then 'transport.route_created' else 'transport.route_updated' end,
    'transport_routes', v_route.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'code', v_route.code,
                       'stops', coalesce(jsonb_array_length(p_route -> 'stops'), 0)),
    'internal');

  return jsonb_build_object('route_id', v_route.id, 'code', v_route.code, 'created', v_created,
                            'stop_count', coalesce(array_length(v_kept, 1), 0));
end $$;

create or replace function app.transport_route_archive(p_route uuid, p_archived boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_route transport_routes%rowtype;
  v_archived boolean := coalesce(p_archived, true);
  v_open integer;
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;

  select * into v_route from transport_routes r where r.id = p_route for update;
  if not found then
    perform app.save_problem('route_not_found', jsonb_build_object('route', p_route));
  end if;

  if v_archived then
    select count(*)::integer into v_open from transport_trips t
     where t.route_id = p_route and t.state in ('planned', 'departed');
    if v_open > 0 then
      perform app.save_problem('route_on_open_trip',
        jsonb_build_object('route', v_route.code, 'trips', v_open::text));
    end if;
  end if;

  update transport_routes r set is_active = not v_archived where r.id = p_route;

  perform app.audit_write(
    case when v_archived then 'transport.route_archived' else 'transport.route_restored' end,
    'transport_routes', p_route, 'update', 'success',
    jsonb_build_object('code', v_route.code), 'internal');

  return jsonb_build_object('route_id', p_route, 'is_active', not v_archived);
end $$;

-- ---------------------------------------------------------------- writing a trip

create or replace function app.transport_trip_save(
  p_organization uuid,
  p_trip jsonb,
  p_trip_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_title text;
  v_departs timestamptz;
  v_returns timestamptz;
  v_vehicle uuid;
  v_driver uuid;
  v_route uuid;
  v_activity uuid;
  v_note text;
  v_trip transport_trips%rowtype;
  v_created boolean := false;
  v_seats integer;
  v_taken integer;
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;
  if p_trip is null or coalesce(jsonb_typeof(p_trip), 'missing') <> 'object' then
    perform app.save_problem('trip_missing');
  end if;

  v_title := btrim(coalesce(p_trip ->> 'title_ar', ''));
  v_note := nullif(btrim(coalesce(p_trip ->> 'note', '')), '');
  v_vehicle := nullif(p_trip ->> 'vehicle_id', '')::uuid;
  v_driver := nullif(p_trip ->> 'driver_id', '')::uuid;
  v_route := nullif(p_trip ->> 'route_id', '')::uuid;
  v_activity := nullif(p_trip ->> 'activity_id', '')::uuid;

  if v_title = '' then perform app.save_problem('trip_title_required'); end if;

  begin
    v_departs := nullif(btrim(coalesce(p_trip ->> 'departs_at', '')), '')::timestamptz;
    v_returns := nullif(btrim(coalesce(p_trip ->> 'returns_at', '')), '')::timestamptz;
  exception when others then
    perform app.save_problem('trip_time_format');
  end;
  if v_departs is null then perform app.save_problem('trip_departure_required'); end if;
  if v_returns is not null and v_returns < v_departs then
    perform app.save_problem('trip_window_invalid');
  end if;

  if v_vehicle is not null and not exists (
    select 1 from transport_vehicles v where v.id = v_vehicle and v.organization_id = p_organization) then
    perform app.save_problem('vehicle_not_found', jsonb_build_object('vehicle', v_vehicle));
  end if;
  if v_driver is not null and not exists (
    select 1 from transport_drivers d where d.id = v_driver and d.organization_id = p_organization) then
    perform app.save_problem('driver_not_found', jsonb_build_object('driver', v_driver));
  end if;
  if v_route is not null and not exists (
    select 1 from transport_routes r where r.id = v_route and r.organization_id = p_organization) then
    perform app.save_problem('route_not_found', jsonb_build_object('route', v_route));
  end if;
  if v_activity is not null and not exists (
    select 1 from activities a where a.id = v_activity and a.organization_id = p_organization) then
    perform app.save_problem('activity_not_found', jsonb_build_object('activity', v_activity));
  end if;

  if p_trip_id is null then
    insert into transport_trips (organization_id, activity_id, route_id, vehicle_id, driver_id,
                                 title_ar, departs_at, returns_at, note, created_by)
    values (p_organization, v_activity, v_route, v_vehicle, v_driver, v_title, v_departs, v_returns, v_note,
            app.current_user_id())
    returning * into v_trip;
    v_created := true;
  else
    select * into v_trip from transport_trips t
     where t.id = p_trip_id and t.organization_id = p_organization for update;
    if not found then
      perform app.save_problem('trip_not_found', jsonb_build_object('trip', p_trip_id));
    end if;
    if v_trip.state in ('returned', 'cancelled') then
      perform app.save_problem('trip_closed', jsonb_build_object('state', v_trip.state::text));
    end if;

    -- Swapping to a smaller vehicle while people are already on it is the same mistake as shrinking the vehicle:
    -- the seats would be promised twice.
    if v_vehicle is not null then
      select v.seats into v_seats from transport_vehicles v where v.id = v_vehicle;
      select count(*)::integer into v_taken from transport_participants p
       where p.trip_id = v_trip.id and p.state <> 'absent';
      if v_taken > v_seats then
        perform app.save_problem('seats_below_taken',
          jsonb_build_object('seats', v_seats::text, 'taken', v_taken::text));
      end if;
    end if;

    update transport_trips t
       set activity_id = v_activity, route_id = v_route, vehicle_id = v_vehicle, driver_id = v_driver,
           title_ar = v_title, departs_at = v_departs, returns_at = v_returns, note = v_note
     where t.id = p_trip_id
    returning * into v_trip;
  end if;

  perform app.audit_write(
    case when v_created then 'transport.trip_created' else 'transport.trip_updated' end,
    'transport_trips', v_trip.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'title', v_trip.title_ar,
                       'departs_at', v_trip.departs_at, 'vehicle_id', v_vehicle, 'driver_id', v_driver,
                       'route_id', v_route, 'activity_id', v_activity),
    'internal');

  return jsonb_build_object('trip_id', v_trip.id, 'created', v_created, 'state', v_trip.state::text);
end $$;

/**
 * The trip's own state: planned → departed → returned, and cancelled from either open state.
 *
 * A trip is not "departed" because somebody ticked it: the state is what the manifest reads to decide whether boarding
 * is still open, and going backwards from `returned` would reopen a manifest that has already been printed and signed.
 */
create or replace function app.transport_trip_state(p_trip uuid, p_state text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_trip transport_trips%rowtype;
  v_state text := lower(btrim(coalesce(p_state, '')));
  v_open integer;
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;

  select * into v_trip from transport_trips t where t.id = p_trip for update;
  if not found then
    perform app.save_problem('trip_not_found', jsonb_build_object('trip', p_trip));
  end if;

  if v_state not in ('planned', 'departed', 'returned', 'cancelled') then
    perform app.save_problem('trip_state_unknown', jsonb_build_object('state', v_state));
  end if;

  if not (
    (v_trip.state = 'planned' and v_state in ('departed', 'cancelled'))
    or (v_trip.state = 'departed' and v_state in ('returned', 'cancelled'))
  ) then
    perform app.save_problem('trip_state_not_allowed',
      jsonb_build_object('from', v_trip.state::text, 'to', v_state));
  end if;

  -- Coming back is a fact about people: the bus is back when everybody on it has a return time. Somebody who is
  -- still marked as boarded is exactly what the open-trip alert is for, so the trip is not closed over them.
  if v_state = 'returned' then
    select count(*)::integer into v_open from transport_participants p
     where p.trip_id = p_trip and p.state = 'boarded' and p.returned_at is null;
    if v_open > 0 then
      perform app.save_problem('trip_has_open_returns', jsonb_build_object('count', v_open::text));
    end if;
  end if;

  update transport_trips t set state = v_state::app.transport_trip_state where t.id = p_trip;

  perform app.audit_write('transport.trip_' || v_state, 'transport_trips', p_trip, 'update', 'success',
    jsonb_build_object('from', v_trip.state::text, 'to', v_state), 'internal');

  return jsonb_build_object('trip_id', p_trip, 'state', v_state);
end $$;

-- ---------------------------------------------------------------- who is on the trip

/** How many people the trip can still take: null when the trip names no vehicle, because then it is not known. */
create or replace function app.transport_seats_free(p_trip uuid)
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select case when v.seats is null then null else greatest(v.seats - (
           select count(*) from transport_participants p where p.trip_id = t.id and p.state <> 'absent'
         ), 0)::integer end
  from transport_trips t
  left join transport_vehicles v on v.id = t.vehicle_id
  where t.id = p_trip
$$;

revoke all on function app.transport_seats_free(uuid) from public;
grant execute on function app.transport_seats_free(uuid) to authenticated;

create or replace function app.transport_participant_add(
  p_trip uuid,
  p_member uuid,
  p_stop uuid default null,
  p_seat integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_trip transport_trips%rowtype;
  v_member members%rowtype;
  v_taken integer;
  v_seats integer;
  v_free integer;
  v_id uuid;
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;

  select * into v_trip from transport_trips t where t.id = p_trip for update;
  if not found then
    perform app.save_problem('trip_not_found', jsonb_build_object('trip', p_trip));
  end if;
  if v_trip.state in ('returned', 'cancelled') then
    perform app.save_problem('trip_closed', jsonb_build_object('state', v_trip.state::text));
  end if;

  select * into v_member from members m where m.id = p_member;
  if not found or v_member.organization_id <> v_trip.organization_id then
    perform app.save_problem('member_not_found', jsonb_build_object('member', p_member));
  end if;
  if v_member.status <> 'active' then
    perform app.save_problem('member_not_active', jsonb_build_object('member', v_member.scout_code));
  end if;

  if exists (select 1 from transport_participants p where p.trip_id = p_trip and p.member_id = p_member) then
    perform app.save_problem('member_already_on_trip', jsonb_build_object('member', v_member.scout_code));
  end if;

  select v.seats into v_seats from transport_vehicles v where v.id = v_trip.vehicle_id;
  select count(*)::integer into v_taken from transport_participants p
   where p.trip_id = p_trip and p.state <> 'absent';
  if v_seats is not null and v_taken >= v_seats then
    perform app.save_problem('trip_full', jsonb_build_object('seats', v_seats::text, 'taken', v_taken::text));
  end if;

  if p_stop is not null and not exists (
    select 1 from transport_route_stops s where s.id = p_stop and s.route_id = v_trip.route_id) then
    perform app.save_problem('stop_not_on_route', jsonb_build_object('stop', p_stop));
  end if;

  begin
    insert into transport_participants (trip_id, member_id, stop_id, seat_no, state, created_by)
    values (p_trip, p_member, p_stop, p_seat, 'booked', app.current_user_id())
    returning id into v_id;
  exception when unique_violation then
    perform app.save_problem('seat_taken', jsonb_build_object('seat', coalesce(p_seat::text, '')));
  end;

  perform app.audit_write('transport.participant_added', 'transport_participants', v_id, 'create', 'success',
    jsonb_build_object('trip_id', p_trip, 'member_id', p_member, 'seat_no', p_seat, 'stop_id', p_stop),
    'internal');

  return jsonb_build_object('participant_id', v_id, 'seats_free', app.transport_seats_free(p_trip));
end $$;

/** Moving a person's seat or their stop. Not their journey state: that is `transport_participant_check`. */
create or replace function app.transport_participant_update(
  p_participant uuid,
  p_stop uuid default null,
  p_seat integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row transport_participants%rowtype;
  v_trip transport_trips%rowtype;
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;

  select * into v_row from transport_participants p where p.id = p_participant for update;
  if not found then
    perform app.save_problem('participant_not_found', jsonb_build_object('participant', p_participant));
  end if;
  select * into v_trip from transport_trips t where t.id = v_row.trip_id;
  if v_trip.state in ('returned', 'cancelled') then
    perform app.save_problem('trip_closed', jsonb_build_object('state', v_trip.state::text));
  end if;

  if p_stop is not null and not exists (
    select 1 from transport_route_stops s where s.id = p_stop and s.route_id = v_trip.route_id) then
    perform app.save_problem('stop_not_on_route', jsonb_build_object('stop', p_stop));
  end if;

  begin
    update transport_participants p set stop_id = p_stop, seat_no = p_seat where p.id = p_participant;
  exception when unique_violation then
    perform app.save_problem('seat_taken', jsonb_build_object('seat', coalesce(p_seat::text, '')));
  end;

  perform app.audit_write('transport.participant_updated', 'transport_participants', p_participant, 'update',
    'success', jsonb_build_object('seat_no', p_seat, 'stop_id', p_stop), 'internal');

  return jsonb_build_object('participant_id', p_participant);
end $$;

/**
 * One person's journey: board, return, mark absent, or put back to booked.
 *
 * The times are written here and nowhere else, so `boarded_at` and `state` cannot disagree — which is what makes the
 * open-trip alert (boarded with no return) a fact rather than an opinion.
 */
create or replace function app.transport_participant_check(p_participant uuid, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row transport_participants%rowtype;
  v_trip transport_trips%rowtype;
  v_action text := lower(btrim(coalesce(p_action, '')));
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;

  select * into v_row from transport_participants p where p.id = p_participant for update;
  if not found then
    perform app.save_problem('participant_not_found', jsonb_build_object('participant', p_participant));
  end if;
  select * into v_trip from transport_trips t where t.id = v_row.trip_id;
  if v_trip.state = 'cancelled' then
    perform app.save_problem('trip_closed', jsonb_build_object('state', v_trip.state::text));
  end if;

  if v_action = 'board' then
    if v_trip.state not in ('planned', 'departed') then
      perform app.save_problem('trip_closed', jsonb_build_object('state', v_trip.state::text));
    end if;
    if v_row.state not in ('booked', 'absent') then
      perform app.save_problem('already_boarded', jsonb_build_object('state', v_row.state::text));
    end if;
    update transport_participants p
       set state = 'boarded', boarded_at = now(), returned_at = null
     where p.id = p_participant;
  elsif v_action = 'return' then
    if v_row.state <> 'boarded' then
      perform app.save_problem('not_boarded', jsonb_build_object('state', v_row.state::text));
    end if;
    update transport_participants p
       set state = 'returned', returned_at = now()
     where p.id = p_participant;
  elsif v_action = 'absent' then
    if v_row.state <> 'booked' then
      perform app.save_problem('cannot_mark_absent', jsonb_build_object('state', v_row.state::text));
    end if;
    update transport_participants p set state = 'absent' where p.id = p_participant;
  elsif v_action = 'book' then
    if v_row.state = 'returned' and v_trip.state = 'returned' then
      perform app.save_problem('trip_closed', jsonb_build_object('state', v_trip.state::text));
    end if;
    update transport_participants p
       set state = 'booked', boarded_at = null, returned_at = null
     where p.id = p_participant;
  else
    perform app.save_problem('participant_action_unknown', jsonb_build_object('action', v_action));
  end if;

  perform app.audit_write('transport.participant_' || v_action, 'transport_participants', p_participant,
    'update', 'success', jsonb_build_object('from', v_row.state::text, 'action', v_action), 'internal');

  return jsonb_build_object('participant_id', p_participant, 'action', v_action);
end $$;

/** Taking somebody off a trip. A person who has boarded is not removed: their journey is recorded, not erased. */
create or replace function app.transport_participant_remove(p_participant uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row transport_participants%rowtype;
  v_trip_id uuid;
begin
  if not app.transport_can_manage() then
    raise exception 'not allowed to manage transport' using errcode = '42501';
  end if;

  select * into v_row from transport_participants p where p.id = p_participant for update;
  if not found then
    perform app.save_problem('participant_not_found', jsonb_build_object('participant', p_participant));
  end if;
  if v_row.state in ('boarded', 'returned') then
    perform app.save_problem('cannot_remove_boarded', jsonb_build_object('state', v_row.state::text));
  end if;
  v_trip_id := v_row.trip_id;

  delete from transport_participants p where p.id = p_participant;

  perform app.audit_write('transport.participant_removed', 'transport_participants', p_participant, 'delete',
    'success', jsonb_build_object('trip_id', v_trip_id, 'member_id', v_row.member_id), 'internal');

  return jsonb_build_object('removed', true, 'seats_free', app.transport_seats_free(v_trip_id));
end $$;

-- ---------------------------------------------------------------- the grants

revoke all on function app.transport_vehicles_list(uuid, boolean) from public;
revoke all on function app.transport_drivers_list(uuid, boolean) from public;
revoke all on function app.transport_routes_list(uuid, boolean) from public;
revoke all on function app.transport_trips_list(uuid, text) from public;
revoke all on function app.transport_trip_detail(uuid) from public;
revoke all on function app.transport_trip_candidates(uuid, text, integer) from public;
revoke all on function app.transport_activities(uuid, integer) from public;
revoke all on function app.transport_vehicle_save(uuid, jsonb, uuid) from public;
revoke all on function app.transport_vehicle_archive(uuid, boolean) from public;
revoke all on function app.transport_driver_save(uuid, jsonb, uuid) from public;
revoke all on function app.transport_driver_archive(uuid, boolean) from public;
revoke all on function app.transport_route_save(uuid, jsonb, uuid) from public;
revoke all on function app.transport_route_archive(uuid, boolean) from public;
revoke all on function app.transport_trip_save(uuid, jsonb, uuid) from public;
revoke all on function app.transport_trip_state(uuid, text) from public;
revoke all on function app.transport_participant_add(uuid, uuid, uuid, integer) from public;
revoke all on function app.transport_participant_update(uuid, uuid, integer) from public;
revoke all on function app.transport_participant_check(uuid, text) from public;
revoke all on function app.transport_participant_remove(uuid) from public;

grant execute on function app.transport_vehicles_list(uuid, boolean) to authenticated;
grant execute on function app.transport_drivers_list(uuid, boolean) to authenticated;
grant execute on function app.transport_routes_list(uuid, boolean) to authenticated;
grant execute on function app.transport_trips_list(uuid, text) to authenticated;
grant execute on function app.transport_trip_detail(uuid) to authenticated;
grant execute on function app.transport_trip_candidates(uuid, text, integer) to authenticated;
grant execute on function app.transport_activities(uuid, integer) to authenticated;
grant execute on function app.transport_vehicle_save(uuid, jsonb, uuid) to authenticated;
grant execute on function app.transport_vehicle_archive(uuid, boolean) to authenticated;
grant execute on function app.transport_driver_save(uuid, jsonb, uuid) to authenticated;
grant execute on function app.transport_driver_archive(uuid, boolean) to authenticated;
grant execute on function app.transport_route_save(uuid, jsonb, uuid) to authenticated;
grant execute on function app.transport_route_archive(uuid, boolean) to authenticated;
grant execute on function app.transport_trip_save(uuid, jsonb, uuid) to authenticated;
grant execute on function app.transport_trip_state(uuid, text) to authenticated;
grant execute on function app.transport_participant_add(uuid, uuid, uuid, integer) to authenticated;
grant execute on function app.transport_participant_update(uuid, uuid, integer) to authenticated;
grant execute on function app.transport_participant_check(uuid, text) to authenticated;
grant execute on function app.transport_participant_remove(uuid) to authenticated;
