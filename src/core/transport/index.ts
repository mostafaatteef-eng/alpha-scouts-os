/**
 * Transport: the vehicles, the routes they run, the trips, and who is on each trip.
 *
 * Four things this module refuses to do, and each of them is a defect it was written against:
 *  * it never invents a capacity. A trip with no vehicle has **no known** capacity, and `seatsLeft` is `null` rather
 *    than `0` — a zero would read as "full" and stop a leader from seating a child who has a seat;
 *  * it never computes a count of its own. Seats taken, seats free and the open-return count come from the server,
 *    which is the one place they are defined;
 *  * it never shows a sentence the server sent. A refusal arrives as a code and its parameters, and the screen
 *    translates `transport.problem.<code>`, so a wording change is a locale edit and not a SQL edit;
 *  * it does not decide who may do what. The capabilities it reads are the module's own answer
 *    (`app.transport_capabilities`, 0118), computed with the same expressions the write functions use.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type VehicleKind = 'bus' | 'minibus' | 'van' | 'car';
export type TripState = 'planned' | 'departed' | 'returned' | 'cancelled';
export type ParticipantState = 'booked' | 'boarded' | 'returned' | 'absent';
export type ParticipantAction = 'board' | 'return' | 'absent' | 'book';

export const VEHICLE_KINDS: VehicleKind[] = ['bus', 'minibus', 'van', 'car'];
export const TRIP_STATES: TripState[] = ['planned', 'departed', 'returned', 'cancelled'];

export interface VehicleRow {
  vehicleId: string;
  code: string;
  plate: string;
  kind: VehicleKind;
  seats: number;
  note: string | null;
  active: boolean;
  tripCount: number;
}

export interface DriverRow {
  driverId: string;
  name: string;
  phone: string | null;
  licenceNo: string | null;
  licenceExpiresOn: string | null;
  licenceExpired: boolean;
  note: string | null;
  active: boolean;
}

export interface StopRow {
  stopId: string;
  position: number;
  name: string;
  landmark: string | null;
  pickupAt: string;
  riders: number;
}

export interface RouteRow {
  routeId: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  active: boolean;
  stopCount: number;
  stops: StopRow[];
}

export interface TripRow {
  tripId: string;
  title: string;
  departsAt: string;
  returnsAt: string | null;
  state: TripState;
  activityId: string | null;
  activityTitle: string | null;
  routeId: string | null;
  routeName: string | null;
  vehicleId: string | null;
  vehicleCode: string | null;
  vehiclePlate: string | null;
  /** Null when the trip names no vehicle: the capacity is not known. */
  vehicleSeats: number | null;
  driverId: string | null;
  driverName: string | null;
  driverLicenceExpired: boolean;
  participants: number;
  boarded: number;
  returned: number;
  absent: number;
  /** Null when it is not known — never a zero that reads as "full". */
  seatsLeft: number | null;
  openReturns: number;
  note: string | null;
}

export interface ParticipantRow {
  participantId: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  unitName: string | null;
  stopId: string | null;
  stopName: string | null;
  seatNo: number | null;
  state: ParticipantState;
  boardedAt: string | null;
  returnedAt: string | null;
  note: string | null;
}

export interface TripDetail {
  trip: TripRow & { stops: StopRow[]; driverPhone: string | null };
  participants: ParticipantRow[];
}

export interface CandidateRow {
  memberId: string;
  label: string;
  detail: string;
  unitName: string | null;
}

export interface ActivityOption {
  activityId: string;
  title: string;
  startsAt: string;
  status: string;
}

export interface TransportCapabilities {
  view: boolean;
  create: boolean;
  update: boolean;
  archive: boolean;
  manage: boolean;
  board: boolean;
}

export const NO_TRANSPORT_CAPABILITIES: TransportCapabilities = {
  view: false, create: false, update: false, archive: false, manage: false, board: false,
};

export interface VehicleInput {
  code: string;
  plate: string;
  kind: VehicleKind;
  seats: number;
  note: string | null;
}

export interface DriverInput {
  name: string;
  phone: string | null;
  licenceNo: string | null;
  licenceExpiresOn: string | null;
  note: string | null;
}

export interface RouteInput {
  code: string;
  nameAr: string;
  nameEn: string | null;
  stops: { stopId?: string | null; position: number; name: string; landmark: string | null; pickupAt: string }[];
}

export interface TripInput {
  title: string;
  departsAt: string;
  returnsAt: string | null;
  activityId: string | null;
  routeId: string | null;
  vehicleId: string | null;
  driverId: string | null;
  note: string | null;
}

export type TransportFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type TransportResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: TransportFailure; messageKey: string };

/** A refusal that names the code the server raised and the parameters its sentence needs. */
export interface TransportRefusal {
  code: string;
  params: Record<string, string>;
}

export interface TransportWrite {
  ok: boolean;
  reason?: 'forbidden' | 'invalid' | 'unknown' | 'error';
  refusal?: TransportRefusal;
  created?: boolean;
  id?: string;
  seatsFree?: number | null;
}

export interface TransportRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<TransportResult<TransportCapabilities>>;
  vehicles(includeInactive?: boolean): Promise<TransportResult<VehicleRow[]>>;
  drivers(includeInactive?: boolean): Promise<TransportResult<DriverRow[]>>;
  routes(includeInactive?: boolean): Promise<TransportResult<RouteRow[]>>;
  trips(state?: TripState | null): Promise<TransportResult<TripRow[]>>;
  tripDetail(tripId: string): Promise<TransportResult<TripDetail>>;
  candidates(tripId: string, query?: string): Promise<TransportResult<CandidateRow[]>>;
  activities(): Promise<TransportResult<ActivityOption[]>>;
  saveVehicle(input: VehicleInput, vehicleId?: string | null): Promise<TransportWrite>;
  archiveVehicle(vehicleId: string, archived: boolean): Promise<TransportWrite>;
  saveDriver(input: DriverInput, driverId?: string | null): Promise<TransportWrite>;
  archiveDriver(driverId: string, archived: boolean): Promise<TransportWrite>;
  saveRoute(input: RouteInput, routeId?: string | null): Promise<TransportWrite>;
  archiveRoute(routeId: string, archived: boolean): Promise<TransportWrite>;
  saveTrip(input: TripInput, tripId?: string | null): Promise<TransportWrite>;
  setTripState(tripId: string, state: TripState): Promise<TransportWrite>;
  addParticipant(tripId: string, memberId: string, stopId?: string | null, seat?: number | null): Promise<TransportWrite>;
  updateParticipant(participantId: string, stopId: string | null, seat: number | null): Promise<TransportWrite>;
  checkParticipant(participantId: string, action: ParticipantAction): Promise<TransportWrite>;
  removeParticipant(participantId: string): Promise<TransportWrite>;
}

function failure<T>(reason: TransportFailure): TransportResult<T> {
  return { ok: false, reason, messageKey: `transport.states.${reason}` };
}

/** The refusal a Postgres error carries: `message` is the code, `detail` is its parameters as JSON. */
export function refusalFrom(message: string | null, detail: string | null): TransportRefusal {
  let params: Record<string, string> = {};
  if (detail) {
    try {
      const parsed = JSON.parse(detail) as Record<string, unknown>;
      params = Object.fromEntries(
        Object.entries(parsed).map(([key, value]) => [key, value == null ? '' : String(value)]),
      );
    } catch {
      params = {};
    }
  }
  return { code: (message ?? 'error').trim() || 'error', params };
}

const asNumber = (value: string | number | null | undefined): number => {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const asNumberOrNull = (value: string | number | null | undefined): number | null =>
  value === null || value === undefined || value === '' ? null : asNumber(value);

export class UnconfiguredTransportRepository implements TransportRepository {
  readonly isConfigured = false;
  private read<T>(): Promise<TransportResult<T>> {
    return Promise.resolve(failure<T>('not_configured'));
  }
  private write(): Promise<TransportWrite> {
    return Promise.resolve({ ok: false, reason: 'error' });
  }
  capabilities() { return this.read<TransportCapabilities>(); }
  vehicles() { return this.read<VehicleRow[]>(); }
  drivers() { return this.read<DriverRow[]>(); }
  routes() { return this.read<RouteRow[]>(); }
  trips() { return this.read<TripRow[]>(); }
  tripDetail() { return this.read<TripDetail>(); }
  candidates() { return this.read<CandidateRow[]>(); }
  activities() { return this.read<ActivityOption[]>(); }
  saveVehicle() { return this.write(); }
  archiveVehicle() { return this.write(); }
  saveDriver() { return this.write(); }
  archiveDriver() { return this.write(); }
  saveRoute() { return this.write(); }
  archiveRoute() { return this.write(); }
  saveTrip() { return this.write(); }
  setTripState() { return this.write(); }
  addParticipant() { return this.write(); }
  updateParticipant() { return this.write(); }
  checkParticipant() { return this.write(); }
  removeParticipant() { return this.write(); }
}

interface Wire<T> { [key: string]: T }

export class SupabaseTransportRepository implements TransportRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async organization() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { ok: false as const, reason: 'no_session' as const };
    const { data: org, error } = await getOrganizationInFlight(db, data.session.user.id);
    if (error || !org) return { ok: false as const, reason: 'error' as const };
    return { ok: true as const, db, organizationId: org.id };
  }

  /** One place that turns a Postgres error into either a refusal with its code or a failure. */
  private write(error: { code?: string; message?: string; details?: string | null } | null, body?: unknown): TransportWrite {
    if (!error) {
      const result = (body ?? {}) as Record<string, unknown>;
      return {
        ok: true,
        created: result.created === true ? true : undefined,
        id: typeof result.trip_id === 'string' ? result.trip_id
          : typeof result.vehicle_id === 'string' ? result.vehicle_id
            : typeof result.driver_id === 'string' ? result.driver_id
              : typeof result.route_id === 'string' ? result.route_id
                : typeof result.participant_id === 'string' ? result.participant_id : undefined,
        seatsFree: result.seats_free === undefined ? undefined : asNumberOrNull(result.seats_free as string | number),
      };
    }
    if (error.code === '42501') return { ok: false, reason: 'forbidden', refusal: refusalFrom(error.message ?? null, null) };
    if (error.code === '22023') return { ok: false, reason: 'invalid', refusal: refusalFrom(error.message ?? null, error.details ?? null) };
    if (!error.code) return { ok: false, reason: 'unknown' };
    return { ok: false, reason: 'error' };
  }

  async capabilities(): Promise<TransportResult<TransportCapabilities>> {
    const context = await this.organization();
    if (!context.ok) return failure<TransportCapabilities>(context.reason);
    const { data, error } = await context.db.rpc('transport_capabilities');
    if (error) return failure<TransportCapabilities>(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        view: body.view === true,
        create: body.create === true,
        update: body.update === true,
        archive: body.archive === true,
        manage: body.manage === true,
        board: body.board === true,
      },
    };
  }

  async vehicles(includeInactive = false): Promise<TransportResult<VehicleRow[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<VehicleRow[]>(context.reason);
    const { data, error } = await context.db.rpc('transport_vehicles_list', {
      p_organization: context.organizationId,
      p_include_inactive: includeInactive,
    });
    if (error) return failure<VehicleRow[]>(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Wire<unknown>[]).map((row) => ({
        vehicleId: String(row.vehicle_id),
        code: String(row.code),
        plate: String(row.plate),
        kind: row.kind as VehicleKind,
        seats: asNumber(row.seats as string | number),
        note: (row.note as string | null) ?? null,
        active: row.is_active === true,
        tripCount: Number(row.trip_count ?? 0),
      })),
    };
  }

  async drivers(includeInactive = false): Promise<TransportResult<DriverRow[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<DriverRow[]>(context.reason);
    const { data, error } = await context.db.rpc('transport_drivers_list', {
      p_organization: context.organizationId,
      p_include_inactive: includeInactive,
    });
    if (error) return failure<DriverRow[]>(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Wire<unknown>[]).map((row) => ({
        driverId: String(row.driver_id),
        name: String(row.full_name_ar),
        phone: (row.phone as string | null) ?? null,
        licenceNo: (row.licence_no as string | null) ?? null,
        licenceExpiresOn: (row.licence_expires_on as string | null) ?? null,
        licenceExpired: row.licence_expired === true,
        note: (row.note as string | null) ?? null,
        active: row.is_active === true,
      })),
    };
  }

  async routes(includeInactive = false): Promise<TransportResult<RouteRow[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<RouteRow[]>(context.reason);
    const { data, error } = await context.db.rpc('transport_routes_list', {
      p_organization: context.organizationId,
      p_include_inactive: includeInactive,
    });
    if (error) return failure<RouteRow[]>(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: ((data ?? []) as Wire<unknown>[]).map(asRoute) };
  }

  async trips(state: TripState | null = null): Promise<TransportResult<TripRow[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<TripRow[]>(context.reason);
    const { data, error } = await context.db.rpc('transport_trips_list', {
      p_organization: context.organizationId,
      p_state: state,
    });
    if (error) return failure<TripRow[]>(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: ((data ?? []) as Wire<unknown>[]).map(asTrip) };
  }

  async tripDetail(tripId: string): Promise<TransportResult<TripDetail>> {
    const context = await this.organization();
    if (!context.ok) return failure<TripDetail>(context.reason);
    const { data, error } = await context.db.rpc('transport_trip_detail', { p_trip: tripId });
    if (error) {
      if (error.code === '42501') return failure<TripDetail>('forbidden');
      if (error.code === '22023') {
        return { ok: false, reason: 'error', messageKey: 'transport.problem.trip_not_found' };
      }
      return failure<TripDetail>('error');
    }
    const body = (data ?? {}) as { trip?: Record<string, unknown>; participants?: Wire<unknown>[] };
    if (!body.trip) return { ok: false, reason: 'error', messageKey: 'transport.problem.trip_not_found' };
    const trip = asTrip(body.trip) as TripRow & { stops?: StopRow[]; driverPhone?: string | null };
    return {
      ok: true,
      data: {
        trip: {
          ...trip,
          stops: (body.trip.stops as Wire<unknown>[] | undefined ?? []).map((stop) => ({
            stopId: String(stop.stop_id),
            position: asNumber(stop.position as string | number),
            name: String(stop.name_ar),
            landmark: (stop.landmark as string | null) ?? null,
            pickupAt: String(stop.pickup_at),
            riders: 0,
          })),
          driverPhone: (body.trip.driver_phone as string | null) ?? null,
        },
        participants: (body.participants ?? []).map((row) => ({
          participantId: String(row.participant_id),
          memberId: String(row.member_id),
          memberName: String(row.member_name),
          memberCode: String(row.member_code),
          unitName: (row.unit_name as string | null) ?? null,
          stopId: (row.stop_id as string | null) ?? null,
          stopName: (row.stop_name as string | null) ?? null,
          seatNo: asNumberOrNull(row.seat_no as string | number | null),
          state: row.state as ParticipantState,
          boardedAt: (row.boarded_at as string | null) ?? null,
          returnedAt: (row.returned_at as string | null) ?? null,
          note: (row.note as string | null) ?? null,
        })),
      },
    };
  }

  async candidates(tripId: string, query?: string): Promise<TransportResult<CandidateRow[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<CandidateRow[]>(context.reason);
    const { data, error } = await context.db.rpc('transport_trip_candidates', {
      p_trip: tripId,
      p_query: query?.trim() ? query.trim() : null,
      p_limit: 20,
    });
    if (error) return failure<CandidateRow[]>(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Wire<unknown>[]).map((row) => ({
        memberId: String(row.member_id),
        label: String(row.label),
        detail: String(row.detail),
        unitName: (row.unit_name as string | null) ?? null,
      })),
    };
  }

  async activities(): Promise<TransportResult<ActivityOption[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<ActivityOption[]>(context.reason);
    const { data, error } = await context.db.rpc('transport_activities', {
      p_organization: context.organizationId,
      p_limit: 50,
    });
    if (error) return failure<ActivityOption[]>(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Wire<unknown>[]).map((row) => ({
        activityId: String(row.activity_id),
        title: String(row.title_ar),
        startsAt: String(row.starts_at),
        status: String(row.status),
      })),
    };
  }

  private async call(name: string, args: Record<string, unknown>): Promise<TransportWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc(name, args);
    return this.write(error, data);
  }

  saveVehicle(input: VehicleInput, vehicleId?: string | null) {
    return this.organization().then((context) => (context.ok
      ? this.call('transport_vehicle_save', {
        p_organization: context.organizationId,
        p_vehicle: { code: input.code, plate: input.plate, kind: input.kind, seats: input.seats, note: input.note },
        p_vehicle_id: vehicleId ?? null,
      })
      : Promise.resolve({ ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' } as TransportWrite)));
  }

  archiveVehicle(vehicleId: string, archived: boolean) {
    return this.call('transport_vehicle_archive', { p_vehicle: vehicleId, p_archived: archived });
  }

  saveDriver(input: DriverInput, driverId?: string | null) {
    return this.organization().then((context) => (context.ok
      ? this.call('transport_driver_save', {
        p_organization: context.organizationId,
        p_driver: {
          full_name_ar: input.name, phone: input.phone, licence_no: input.licenceNo,
          licence_expires_on: input.licenceExpiresOn, note: input.note,
        },
        p_driver_id: driverId ?? null,
      })
      : Promise.resolve({ ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' } as TransportWrite)));
  }

  archiveDriver(driverId: string, archived: boolean) {
    return this.call('transport_driver_archive', { p_driver: driverId, p_archived: archived });
  }

  saveRoute(input: RouteInput, routeId?: string | null) {
    return this.organization().then((context) => (context.ok
      ? this.call('transport_route_save', {
        p_organization: context.organizationId,
        p_route: {
          code: input.code, name_ar: input.nameAr, name_en: input.nameEn,
          stops: input.stops.map((stop) => ({
            stop_id: stop.stopId ?? null, position: stop.position, name_ar: stop.name,
            landmark: stop.landmark, pickup_at: stop.pickupAt,
          })),
        },
        p_route_id: routeId ?? null,
      })
      : Promise.resolve({ ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' } as TransportWrite)));
  }

  archiveRoute(routeId: string, archived: boolean) {
    return this.call('transport_route_archive', { p_route: routeId, p_archived: archived });
  }

  saveTrip(input: TripInput, tripId?: string | null) {
    return this.organization().then((context) => (context.ok
      ? this.call('transport_trip_save', {
        p_organization: context.organizationId,
        p_trip: {
          title_ar: input.title, departs_at: input.departsAt, returns_at: input.returnsAt,
          activity_id: input.activityId, route_id: input.routeId, vehicle_id: input.vehicleId,
          driver_id: input.driverId, note: input.note,
        },
        p_trip_id: tripId ?? null,
      })
      : Promise.resolve({ ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' } as TransportWrite)));
  }

  setTripState(tripId: string, state: TripState) {
    return this.call('transport_trip_state', { p_trip: tripId, p_state: state });
  }

  addParticipant(tripId: string, memberId: string, stopId?: string | null, seat?: number | null) {
    return this.call('transport_participant_add', {
      p_trip: tripId, p_member: memberId, p_stop: stopId ?? null, p_seat: seat ?? null,
    });
  }

  updateParticipant(participantId: string, stopId: string | null, seat: number | null) {
    return this.call('transport_participant_update', { p_participant: participantId, p_stop: stopId, p_seat: seat });
  }

  checkParticipant(participantId: string, action: ParticipantAction) {
    return this.call('transport_participant_check', { p_participant: participantId, p_action: action });
  }

  removeParticipant(participantId: string) {
    return this.call('transport_participant_remove', { p_participant: participantId });
  }
}

function asRoute(row: Wire<unknown>): RouteRow {
  return {
    routeId: String(row.route_id),
    code: String(row.code),
    nameAr: String(row.name_ar),
    nameEn: (row.name_en as string | null) ?? null,
    active: row.is_active === true,
    stopCount: Number(row.stop_count ?? 0),
    stops: ((row.stops as Wire<unknown>[] | undefined) ?? []).map((stop) => ({
      stopId: String(stop.stop_id),
      position: asNumber(stop.position as string | number),
      name: String(stop.name_ar),
      landmark: (stop.landmark as string | null) ?? null,
      pickupAt: String(stop.pickup_at),
      riders: Number(stop.riders ?? 0),
    })),
  };
}

function asTrip(row: Wire<unknown>): TripRow {
  return {
    tripId: String(row.trip_id),
    title: String(row.title_ar),
    departsAt: String(row.departs_at),
    returnsAt: (row.returns_at as string | null) ?? null,
    state: row.state as TripState,
    activityId: (row.activity_id as string | null) ?? null,
    activityTitle: (row.activity_title as string | null) ?? null,
    routeId: (row.route_id as string | null) ?? null,
    routeName: (row.route_name as string | null) ?? null,
    vehicleId: (row.vehicle_id as string | null) ?? null,
    vehicleCode: (row.vehicle_code as string | null) ?? null,
    vehiclePlate: (row.vehicle_plate as string | null) ?? null,
    vehicleSeats: asNumberOrNull(row.vehicle_seats as string | number | null),
    driverId: (row.driver_id as string | null) ?? null,
    driverName: (row.driver_name as string | null) ?? null,
    driverLicenceExpired: row.driver_licence_expired === true,
    participants: Number(row.participants ?? 0),
    boarded: Number(row.boarded ?? 0),
    returned: Number(row.returned ?? 0),
    absent: Number(row.absent ?? 0),
    seatsLeft: asNumberOrNull(row.seats_left as string | number | null),
    openReturns: Number(row.open_returns ?? 0),
    note: (row.note as string | null) ?? null,
  };
}

let cached: TransportRepository | null = null;

export function getTransportRepository(): TransportRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseTransportRepository(env) : new UnconfiguredTransportRepository();
  return cached;
}

export function setTransportRepository(repository: TransportRepository | null): void {
  cached = repository;
}
