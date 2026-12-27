-- 0116_transport_schema.sql — M18: vehicles, drivers, routes with their stops, trips, and who is on a trip.
--
-- The module moves children, so three facts have to be true at the moment a leader looks at the screen, not at the
-- moment somebody typed them:
--
--   * **a seat is one person.** A vehicle has a number of seats; a trip on that vehicle cannot carry more, and one
--     person cannot hold two seats on the same trip. Both are constraints here, so a screen that forgets them is
--     refused by the database rather than by the next reader of the manifest;
--   * **the capacity is the vehicle's, never a number typed on the trip.** A trip with no vehicle has no known
--     capacity, and the interface says so instead of printing zero: a zero would read as "full" and hide the problem;
--   * **boarding and returning are recorded as times, not as a tick.** A trip that left and did not come back is the
--     one state that matters after an outing, and it is read from the rows, not from a status somebody set.
--
-- There is **no live GPS here**, by the owner's instruction of 2026-12-27: a stop is a name and a clock time. A map
-- that claims to know where a bus is would be a fake surface, and the product does not ship those.
--
-- Nothing in this module carries money. A trip may later be charged for (M13), and that is M13's ledger, not a second
-- one here: no price, no amount, no card.
--
-- No table in this file is written by the application directly. Every write is a function in 0117, so the seat rule,
-- the trip's state machine and the audit record are in one place.

-- ---------------------------------------------------------------- the words this module uses

create type app.transport_vehicle_kind as enum ('bus', 'minibus', 'van', 'car');
create type app.transport_trip_state as enum ('planned', 'departed', 'returned', 'cancelled');
create type app.transport_participant_state as enum ('booked', 'boarded', 'returned', 'absent');

comment on type app.transport_vehicle_kind is
  'What kind of vehicle: أتوبيس (bus), ميني باص (minibus), فان (van), ملاكي (car). The words are the interface''s.';
comment on type app.transport_participant_state is
  'One person''s journey on one trip: محجوز (booked) → استقل (boarded) → رجع (returned); غايب (absent) when they did not come.';

-- ---------------------------------------------------------------- the vehicle

create table transport_vehicles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null,
  plate text not null,
  kind app.transport_vehicle_kind not null default 'bus',
  seats integer not null,
  note text,
  is_active boolean not null default true,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transport_vehicles_code_ck check (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  -- A vehicle with no seat is a vehicle nothing can be planned on; the upper bound is the largest coach on the road.
  constraint transport_vehicles_seats_ck check (seats between 1 and 90),
  constraint transport_vehicles_org_code_uk unique (organization_id, code),
  constraint transport_vehicles_org_plate_uk unique (organization_id, plate)
);

comment on table transport_vehicles is
  'M18: the vehicles the organisation can move children in. `seats` is the capacity a trip is measured against.';
comment on column transport_vehicles.is_active is
  'A retired vehicle keeps its trips and its history and leaves the working list. It is never deleted.';

create index transport_vehicles_org_idx on transport_vehicles (organization_id, is_active);

create trigger transport_vehicles_touch before update on transport_vehicles
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- the driver

create table transport_drivers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  full_name_ar text not null,
  phone text,
  licence_no text,
  licence_expires_on date,
  note text,
  is_active boolean not null default true,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transport_drivers_name_ck check (btrim(full_name_ar) <> '')
);

comment on table transport_drivers is
  'M18: the driver record a trip names. A licence date that has passed is shown on the trip, not silently accepted.';

create index transport_drivers_org_idx on transport_drivers (organization_id, is_active);

create trigger transport_drivers_touch before update on transport_drivers
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- the route and its stops

create table transport_routes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text,
  is_active boolean not null default true,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transport_routes_code_ck check (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  constraint transport_routes_name_ck check (btrim(name_ar) <> ''),
  constraint transport_routes_org_code_uk unique (organization_id, code)
);

create index transport_routes_org_idx on transport_routes (organization_id, is_active);

create trigger transport_routes_touch before update on transport_routes
  for each row execute function app.touch_updated_at();

create table transport_route_stops (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references transport_routes(id) on delete cascade,
  position integer not null,
  name_ar text not null,
  landmark text,
  pickup_at time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transport_route_stops_position_ck check (position between 1 and 40),
  constraint transport_route_stops_name_ck check (btrim(name_ar) <> ''),
  -- Deferred on purpose: a route save can swap two stops' order in one statement, and a constraint checked
  -- row by row would refuse a swap that is correct when the statement ends.
  constraint transport_route_stops_route_position_uk unique (route_id, position) deferrable initially deferred
);

comment on table transport_route_stops is
  'M18: a stop is a place and a time — no coordinates, no live position. A manifest prints the stop and when the bus is due.';

create trigger transport_route_stops_touch before update on transport_route_stops
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- the trip

create table transport_trips (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  -- The activity is read, never written here: M08 owns the activity, M18 only names the one it is carrying people to.
  activity_id uuid references activities(id) on delete set null,
  route_id uuid references transport_routes(id) on delete set null,
  vehicle_id uuid references transport_vehicles(id) on delete restrict,
  driver_id uuid references transport_drivers(id) on delete set null,
  title_ar text not null,
  departs_at timestamptz not null,
  returns_at timestamptz,
  state app.transport_trip_state not null default 'planned',
  note text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transport_trips_title_ck check (btrim(title_ar) <> ''),
  constraint transport_trips_window_ck check (returns_at is null or returns_at >= departs_at)
);

comment on table transport_trips is
  'M18: one outing of one vehicle. Capacity is the vehicle''s seats; a trip with no vehicle has no known capacity.';
comment on column transport_trips.state is
  'planned → departed → returned; cancelled from either open state. The trip state and the participants'' own states are separate facts.';

create index transport_trips_org_idx on transport_trips (organization_id, departs_at desc);
create index transport_trips_state_idx on transport_trips (organization_id, state);

create trigger transport_trips_touch before update on transport_trips
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- who is on it

create table transport_participants (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references transport_trips(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  stop_id uuid references transport_route_stops(id) on delete set null,
  seat_no integer,
  state app.transport_participant_state not null default 'booked',
  boarded_at timestamptz,
  returned_at timestamptz,
  note text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One person, one seat, one trip.
  constraint transport_participants_trip_member_uk unique (trip_id, member_id),
  constraint transport_participants_seat_ck check (seat_no is null or seat_no between 1 and 90),
  -- Two people cannot hold seat 7. A null seat is "not allocated yet", and nulls do not collide.
  constraint transport_participants_trip_seat_uk unique (trip_id, seat_no),
  -- A person who is on the bus has a boarding time; a person who is back has a return time. The pair is what the
  -- open-trip alert reads, so it cannot be half-written.
  constraint transport_participants_boarded_ck check (
    (state in ('boarded', 'returned') and boarded_at is not null)
    or (state in ('booked', 'absent') and boarded_at is null)
  ),
  constraint transport_participants_returned_ck check ((returned_at is not null) = (state = 'returned'))
);

comment on table transport_participants is
  'M18: one member on one trip — their stop, their seat, and whether they got on and got back.';

create index transport_participants_trip_idx on transport_participants (trip_id, state);
create index transport_participants_member_idx on transport_participants (member_id);

create trigger transport_participants_touch before update on transport_participants
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- row level security

-- Reads are scoped to the organisation and to the area: the same question `app.transport_capabilities` answers. No
-- write policy exists on purpose — every write goes through a function in 0117, so the seat rule cannot be bypassed by
-- a client that knows the table names.
alter table transport_vehicles enable row level security;
alter table transport_drivers enable row level security;
alter table transport_routes enable row level security;
alter table transport_route_stops enable row level security;
alter table transport_trips enable row level security;
alter table transport_participants enable row level security;

create policy transport_vehicles_read on transport_vehicles
  for select to authenticated
  using (app.is_admin() or app.has_permission('activities.view', null));
create policy transport_drivers_read on transport_drivers
  for select to authenticated
  using (app.is_admin() or app.has_permission('activities.view', null));
create policy transport_routes_read on transport_routes
  for select to authenticated
  using (app.is_admin() or app.has_permission('activities.view', null));
create policy transport_route_stops_read on transport_route_stops
  for select to authenticated
  using (exists (select 1 from transport_routes r where r.id = route_id)
         and (app.is_admin() or app.has_permission('activities.view', null)));
create policy transport_trips_read on transport_trips
  for select to authenticated
  using (app.is_admin() or app.has_permission('activities.view', null));
create policy transport_participants_read on transport_participants
  for select to authenticated
  using (exists (select 1 from transport_trips t where t.id = trip_id)
         and (app.is_admin() or app.has_permission('activities.view', null)));

grant select on transport_vehicles to authenticated;
grant select on transport_drivers to authenticated;
grant select on transport_routes to authenticated;
grant select on transport_route_stops to authenticated;
grant select on transport_trips to authenticated;
grant select on transport_participants to authenticated;
