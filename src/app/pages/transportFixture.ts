/**
 * The fixed transport the four preview screens are reviewed over.
 *
 * One fixture for all four, because they are one module: a trip planned on the trips screen has to appear on its own
 * manifest, and the vehicle it names has to be the vehicle the vehicles screen shows. It also keeps the two refusals
 * that matter visible without a database — a full vehicle and a stop somebody is still waiting at — so the sentences
 * the screens print are the real ones.
 *
 * Nothing here reaches a production bundle: the preview registry is registered only in a development build, and the
 * bundle check fails if it is.
 */
import type {
  ActivityOption, CandidateRow, DriverRow, ParticipantRow, RouteRow, TransportCapabilities,
  TransportRepository, TransportResult, TransportWrite, TripDetail, TripRow, TripState, VehicleRow,
} from '../../core/transport';

const ok = <T,>(data: T): TransportResult<T> => ({ ok: true, data });
const refusal = (code: string, params: Record<string, string> = {}): TransportWrite =>
  ({ ok: false, reason: 'invalid', refusal: { code, params } });

const CAPABILITIES: TransportCapabilities = {
  view: true, create: true, update: true, archive: true, manage: true, board: true,
};

const iso = (days: number, hour: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};

export function createTransportFixture(): TransportRepository {
  const vehicles: VehicleRow[] = [
    { vehicleId: 'v-1', code: 'BUS-01', plate: 'أ ب ج 123', kind: 'bus', seats: 14, note: null, active: true, tripCount: 3 },
    { vehicleId: 'v-2', code: 'MINI-02', plate: 'د هـ و 456', kind: 'minibus', seats: 7, note: null, active: true, tripCount: 1 },
    { vehicleId: 'v-3', code: 'VAN-03', plate: 'ز ح ط 789', kind: 'van', seats: 5, note: null, active: false, tripCount: 0 },
  ];

  const drivers: DriverRow[] = [
    { driverId: 'd-1', name: 'محمود عبد الرحمن', phone: '01001234567', licenceNo: 'L-77123', licenceExpiresOn: '2028-04-01', licenceExpired: false, note: null, active: true },
    { driverId: 'd-2', name: 'سيد إبراهيم', phone: '01112223333', licenceNo: 'L-11902', licenceExpiresOn: '2025-11-30', licenceExpired: true, note: null, active: true },
  ];

  const routes: RouteRow[] = [
    {
      routeId: 'r-1', code: 'R-1', nameAr: 'خط المعادي', nameEn: 'Maadi line', active: true, stopCount: 3,
      stops: [
        { stopId: 's-1', position: 1, name: 'محطة المترو', landmark: 'بجوار البوابة الشمالية', pickupAt: '07:00', riders: 5 },
        { stopId: 's-2', position: 2, name: 'شارع 9', landmark: null, pickupAt: '07:20', riders: 4 },
        { stopId: 's-3', position: 3, name: 'ميدان الحرية', landmark: 'أمام الصيدلية', pickupAt: '07:40', riders: 3 },
      ],
    },
    {
      routeId: 'r-2', code: 'R-2', nameAr: 'خط مدينة نصر', nameEn: 'Nasr City line', active: true, stopCount: 2,
      stops: [
        { stopId: 's-4', position: 1, name: 'الحي العاشر', landmark: null, pickupAt: '06:50', riders: 2 },
        { stopId: 's-5', position: 2, name: 'عباس العقاد', landmark: null, pickupAt: '07:15', riders: 1 },
      ],
    },
  ];

  const activities: ActivityOption[] = [
    { activityId: 'a-1', title: 'معسكر الوحدات', startsAt: iso(7, 8), status: 'approved' },
    { activityId: 'a-2', title: 'رحلة اليوم الواحد', startsAt: iso(14, 7), status: 'approved' },
  ];

  let participants: ParticipantRow[] = [
    { participantId: 'p-1', memberId: 'm-1', memberName: 'أحمد علي', memberCode: 'S-001', unitName: 'فرقة أ', stopId: 's-1', stopName: 'محطة المترو', seatNo: 1, state: 'boarded', boardedAt: iso(0, 7), returnedAt: null, note: null },
    { participantId: 'p-2', memberId: 'm-2', memberName: 'محمود سيد', memberCode: 'S-002', unitName: 'فرقة أ', stopId: 's-1', stopName: 'محطة المترو', seatNo: 2, state: 'returned', boardedAt: iso(0, 7), returnedAt: iso(0, 17), note: null },
    { participantId: 'p-3', memberId: 'm-3', memberName: 'يوسف حسن', memberCode: 'S-003', unitName: 'فرقة ب', stopId: 's-2', stopName: 'شارع 9', seatNo: 3, state: 'booked', boardedAt: null, returnedAt: null, note: null },
    { participantId: 'p-4', memberId: 'm-4', memberName: 'سارة محمد', memberCode: 'S-004', unitName: 'فرقة ب', stopId: 's-2', stopName: 'شارع 9', seatNo: 4, state: 'absent', boardedAt: null, returnedAt: null, note: null },
  ];

  const trips: TripRow[] = [
    {
      tripId: 't-1', title: 'معسكر الوحدات — الذهاب', departsAt: iso(0, 7), returnsAt: iso(0, 17),
      state: 'departed', activityId: 'a-1', activityTitle: 'معسكر الوحدات', routeId: 'r-1', routeName: 'خط المعادي',
      vehicleId: 'v-1', vehicleCode: 'BUS-01', vehiclePlate: 'أ ب ج 123', vehicleSeats: 14,
      driverId: 'd-1', driverName: 'محمود عبد الرحمن', driverLicenceExpired: false,
      participants: 4, boarded: 1, returned: 1, absent: 1, seatsLeft: 10, openReturns: 1, note: null,
    },
    {
      tripId: 't-2', title: 'رحلة اليوم الواحد', departsAt: iso(5, 7), returnsAt: iso(5, 19),
      state: 'planned', activityId: 'a-2', activityTitle: 'رحلة اليوم الواحد', routeId: 'r-2', routeName: 'خط مدينة نصر',
      vehicleId: null, vehicleCode: null, vehiclePlate: null, vehicleSeats: null,
      driverId: 'd-2', driverName: 'سيد إبراهيم', driverLicenceExpired: true,
      participants: 0, boarded: 0, returned: 0, absent: 0, seatsLeft: null, openReturns: 0, note: null,
    },
    {
      tripId: 't-3', title: 'معسكر الوحدات — العودة', departsAt: iso(-1, 16), returnsAt: iso(-1, 18),
      state: 'returned', activityId: 'a-1', activityTitle: 'معسكر الوحدات', routeId: 'r-1', routeName: 'خط المعادي',
      vehicleId: 'v-2', vehicleCode: 'MINI-02', vehiclePlate: 'د هـ و 456', vehicleSeats: 7,
      driverId: 'd-1', driverName: 'محمود عبد الرحمن', driverLicenceExpired: false,
      participants: 6, boarded: 6, returned: 6, absent: 0, seatsLeft: 1, openReturns: 0, note: null,
    },
  ];

  const candidates: CandidateRow[] = [
    { memberId: 'm-9', label: 'منة الله عمر', detail: 'S-009', unitName: 'فرقة أ' },
    { memberId: 'm-10', label: 'كريم فتحي', detail: 'S-010', unitName: 'فرقة ب' },
  ];

  const detail = (tripId: string): TripDetail | null => {
    const trip = trips.find((row) => row.tripId === tripId);
    if (!trip) return null;
    const route = routes.find((row) => row.routeId === trip.routeId);
    return {
      trip: { ...trip, stops: route?.stops ?? [], driverPhone: drivers.find((row) => row.driverId === trip.driverId)?.phone ?? null },
      participants: tripId === 't-1' ? participants : [],
    };
  };

  const recount = () => {
    const trip = trips[0];
    trip.participants = participants.filter((row) => row.state !== 'absent').length;
    trip.boarded = participants.filter((row) => row.state === 'boarded').length;
    trip.returned = participants.filter((row) => row.state === 'returned').length;
    trip.absent = participants.filter((row) => row.state === 'absent').length;
    trip.openReturns = participants.filter((row) => row.state === 'boarded' && row.returnedAt === null).length;
    trip.seatsLeft = trip.vehicleSeats === null ? null : Math.max((trip.vehicleSeats ?? 0) - trip.participants, 0);
  };

  return {
    isConfigured: true,
    capabilities: async () => ok(CAPABILITIES),
    vehicles: async (includeInactive = false) => ok(vehicles.filter((row) => includeInactive || row.active)),
    drivers: async (includeInactive = false) => ok(drivers.filter((row) => includeInactive || row.active)),
    routes: async (includeInactive = false) => ok(routes.filter((row) => includeInactive || row.active)),
    trips: async (state?: TripState | null) => ok(state ? trips.filter((row) => row.state === state) : trips),
    tripDetail: async (tripId: string) => {
      const found = detail(tripId);
      return found ? ok(found) : { ok: false, reason: 'error', messageKey: 'transport.problem.trip_not_found' };
    },
    candidates: async () => ok(candidates),
    activities: async () => ok(activities),
    saveVehicle: async (input, vehicleId) => {
      if (input.seats < 1) return refusal('seats_range', { seats: String(input.seats) });
      if (vehicleId) {
        const row = vehicles.find((vehicle) => vehicle.vehicleId === vehicleId);
        if (row) Object.assign(row, { code: input.code, plate: input.plate, kind: input.kind, seats: input.seats });
        return { ok: true };
      }
      vehicles.push({
        vehicleId: `v-${vehicles.length + 1}`, code: input.code, plate: input.plate, kind: input.kind,
        seats: input.seats, note: input.note, active: true, tripCount: 0,
      });
      return { ok: true, created: true };
    },
    archiveVehicle: async (vehicleId, archived) => {
      const row = vehicles.find((vehicle) => vehicle.vehicleId === vehicleId);
      if (row) row.active = !archived;
      return { ok: true };
    },
    saveDriver: async (input, driverId) => {
      if (driverId) {
        const row = drivers.find((driver) => driver.driverId === driverId);
        if (row) Object.assign(row, { name: input.name, phone: input.phone, licenceNo: input.licenceNo });
        return { ok: true };
      }
      drivers.push({
        driverId: `d-${drivers.length + 1}`, name: input.name, phone: input.phone, licenceNo: input.licenceNo,
        licenceExpiresOn: input.licenceExpiresOn, licenceExpired: false, note: input.note, active: true,
      });
      return { ok: true, created: true };
    },
    archiveDriver: async (driverId, archived) => {
      const row = drivers.find((driver) => driver.driverId === driverId);
      if (row) row.active = !archived;
      return { ok: true };
    },
    saveRoute: async (input, routeId) => {
      const stops = input.stops.map((stop, index) => ({
        stopId: stop.stopId ?? `s-${index + 100}`, position: index + 1, name: stop.name,
        landmark: stop.landmark, pickupAt: stop.pickupAt, riders: 0,
      }));
      if (routeId) {
        const row = routes.find((route) => route.routeId === routeId);
        if (row) Object.assign(row, { code: input.code, nameAr: input.nameAr, nameEn: input.nameEn, stops, stopCount: stops.length });
        return { ok: true };
      }
      routes.push({
        routeId: `r-${routes.length + 1}`, code: input.code, nameAr: input.nameAr, nameEn: input.nameEn,
        active: true, stopCount: stops.length, stops,
      });
      return { ok: true, created: true };
    },
    archiveRoute: async (routeId, archived) => {
      const row = routes.find((route) => route.routeId === routeId);
      if (row) row.active = !archived;
      return { ok: true };
    },
    saveTrip: async (input, tripId) => {
      const vehicle = vehicles.find((row) => row.vehicleId === input.vehicleId) ?? null;
      if (tripId) {
        const row = trips.find((trip) => trip.tripId === tripId);
        if (row) Object.assign(row, {
          title: input.title, departsAt: input.departsAt, returnsAt: input.returnsAt,
          vehicleId: vehicle?.vehicleId ?? null, vehicleCode: vehicle?.code ?? null,
          vehiclePlate: vehicle?.plate ?? null, vehicleSeats: vehicle?.seats ?? null,
        });
        return { ok: true };
      }
      trips.unshift({
        tripId: `t-${trips.length + 1}`, title: input.title, departsAt: input.departsAt, returnsAt: input.returnsAt,
        state: 'planned', activityId: input.activityId, activityTitle: null, routeId: input.routeId, routeName: null,
        vehicleId: vehicle?.vehicleId ?? null, vehicleCode: vehicle?.code ?? null, vehiclePlate: vehicle?.plate ?? null,
        vehicleSeats: vehicle?.seats ?? null, driverId: input.driverId, driverName: null, driverLicenceExpired: false,
        participants: 0, boarded: 0, returned: 0, absent: 0,
        seatsLeft: vehicle ? vehicle.seats : null, openReturns: 0, note: input.note,
      });
      return { ok: true, created: true };
    },
    setTripState: async (tripId, state) => {
      const row = trips.find((trip) => trip.tripId === tripId);
      if (!row) return refusal('trip_not_found');
      if (state === 'returned' && row.openReturns > 0) return refusal('trip_has_open_returns', { count: String(row.openReturns) });
      row.state = state;
      return { ok: true };
    },
    addParticipant: async (_tripId, memberId, stopId, seat) => {
      const trip = trips[0];
      if (trip.seatsLeft !== null && trip.seatsLeft <= 0) {
        return refusal('trip_full', { seats: String(trip.vehicleSeats ?? 0), taken: String(trip.participants) });
      }
      if (seat !== null && seat !== undefined && participants.some((row) => row.seatNo === seat)) {
        return refusal('seat_taken', { seat: String(seat) });
      }
      const candidate = candidates.find((row) => row.memberId === memberId);
      const stop = routes[0].stops.find((row) => row.stopId === stopId);
      participants = [...participants, {
        participantId: `p-${participants.length + 1}`, memberId, memberName: candidate?.label ?? 'عضو',
        memberCode: candidate?.detail ?? 'S-000', unitName: candidate?.unitName ?? null,
        stopId: stopId ?? null, stopName: stop?.name ?? null, seatNo: seat ?? null,
        state: 'booked', boardedAt: null, returnedAt: null, note: null,
      }];
      recount();
      return { ok: true, seatsFree: trip.seatsLeft };
    },
    updateParticipant: async () => ({ ok: true }),
    checkParticipant: async (participantId, action) => {
      const row = participants.find((entry) => entry.participantId === participantId);
      if (!row) return refusal('participant_not_found');
      if (action === 'board') {
        if (row.state !== 'booked' && row.state !== 'absent') return refusal('already_boarded', { state: row.state });
        row.state = 'boarded';
        row.boardedAt = new Date().toISOString();
        row.returnedAt = null;
      } else if (action === 'return') {
        if (row.state !== 'boarded') return refusal('not_boarded', { state: row.state });
        row.state = 'returned';
        row.returnedAt = new Date().toISOString();
      } else if (action === 'absent') {
        if (row.state !== 'booked') return refusal('cannot_mark_absent', { state: row.state });
        row.state = 'absent';
      } else {
        row.state = 'booked';
        row.boardedAt = null;
        row.returnedAt = null;
      }
      recount();
      return { ok: true };
    },
    removeParticipant: async (participantId) => {
      const row = participants.find((entry) => entry.participantId === participantId);
      if (!row) return refusal('participant_not_found');
      if (row.state === 'boarded' || row.state === 'returned') return refusal('cannot_remove_boarded', { state: row.state });
      participants = participants.filter((entry) => entry.participantId !== participantId);
      recount();
      return { ok: true, seatsFree: trips[0].seatsLeft };
    },
  };
}
