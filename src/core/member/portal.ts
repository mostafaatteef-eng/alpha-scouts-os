/**
 * The scout's own portal: one read for the page, and the badges the server derives.
 *
 * There is no member id anywhere in this module, and that is the point: the server functions take none, so the only
 * person this layer can be asked about is the caller. A screen cannot pass a wrong id because it has no id to pass.
 *
 * The badges are computed in SQL (`app.my_badges`, 0065) from attendance, approved service hours and activity
 * registrations. Nothing here decides whether a badge is earned; it carries the numbers and the screen writes the
 * sentence. When the rules change, they change in one migration and this file does not move.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type MemberPortalFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

/**
 * The portal the server says this account belongs in. `null` is a real answer: the account holds no authority of
 * any kind, so it has no portal (0163). It is not the same as an error, and it must not fall back to `admin`.
 */
export type PortalAnswer = 'admin' | 'leader' | 'member' | 'parent' | null;

export type MemberPortalRead<T> =
  | { ok: true; data: T }
  | { ok: false; reason: MemberPortalFailure; messageKey: string };

const failure = (reason: MemberPortalFailure): MemberPortalRead<never> => ({
  ok: false,
  reason,
  messageKey: `memberPortal.states.${reason}`,
});

export type AttendanceState = 'present' | 'absent' | 'excused' | 'late';
export type ServiceState = 'recorded' | 'approved' | 'rejected';
export type ActivityStatus = 'approved' | 'open' | 'closed' | 'cancelled' | 'draft';
export type RegistrationState = 'registered' | 'waitlisted' | 'cancelled' | 'attended' | 'no_show';

export interface MemberGuardian {
  name: string;
  relation: string;
  primary: boolean;
}

export interface MemberFile {
  id: string;
  scoutCode: string;
  firstNameAr: string;
  fatherNameAr: string;
  grandfatherNameAr: string;
  lastNameAr: string;
  firstNameEn: string | null;
  fatherNameEn: string | null;
  grandfatherNameEn: string | null;
  lastNameEn: string | null;
  gender: 'male' | 'female';
  /** `YYYY-MM-DD`. */
  birthDate: string;
  joinedOn: string | null;
  status: string;
  stageCode: string;
  stageNameAr: string;
  stageNameEn: string | null;
  unitId: string;
  unitCode: string;
  unitNameAr: string;
  unitNameEn: string | null;
  sectionNameAr: string | null;
  organizationId: string;
  school: string | null;
  guardians: MemberGuardian[];
}

export interface AttendanceMeeting {
  id: string;
  titleAr: string;
  titleEn: string | null;
  startsAt: string;
  place: string | null;
  /** Null when the meeting has no row for this member — nobody recorded them either way. */
  state: AttendanceState | null;
  reason: string | null;
}

export interface AttendanceSummary {
  meetings: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** Null when there is nothing to divide by: a rate over no meetings is not zero, it is unknown. */
  ratePercent: number | null;
  recent: AttendanceMeeting[];
}

export interface ServiceEntry {
  id: string;
  /** `YYYY-MM-DD`. */
  servedOn: string;
  hours: number;
  kind: string;
  state: ServiceState;
  description: string | null;
  supervisor: string;
}

export interface ServiceSummary {
  approvedHours: number;
  pendingHours: number;
  rejectedCount: number;
  recent: ServiceEntry[];
}

export interface PortalAnnouncement {
  id: string;
  titleAr: string;
  titleEn: string | null;
  bodyAr: string;
  bodyEn: string | null;
  publishOn: string;
  expiresOn: string | null;
}

export interface PortalActivity {
  id: string;
  titleAr: string;
  titleEn: string | null;
  kind: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  status: ActivityStatus;
  registrationState: RegistrationState | null;
}

/** What a badge is measured in. The unit is a word the locales own, not a number with a suffix glued on. */
export type BadgeUnit = 'meetings' | 'percent' | 'hours' | 'activities';

export interface BadgeMeasure {
  unit: BadgeUnit;
  have: number;
  need: number;
}

export interface MemberBadge {
  code: string;
  earned: boolean;
  measures: BadgeMeasure[];
}

export interface MemberPortal {
  member: MemberFile;
  attendance: AttendanceSummary;
  service: ServiceSummary;
  announcements: PortalAnnouncement[];
  activities: PortalActivity[];
  badges: MemberBadge[];
}

export interface MemberPortalRepository {
  readonly isConfigured: boolean;
  /** Everything the member's own page draws, in one read. */
  load(limit?: number): Promise<MemberPortalRead<MemberPortal>>;
  /** Which area this account belongs in: the server's answer, never a guess from the browser. */
  portal(): Promise<MemberPortalRead<PortalAnswer>>;
  /**
   * The home portal and every area the account may enter, in one answer (0254).
   *
   * The home alone is not enough once a leader has their own portal: a group leader's daily work is the leader portal,
   * and the organisation's screens (structure, membership, finance) are their work too, while a unit leader's are not.
   * The database decides which of those is true; the guard only obeys it.
   */
  portalAccess(): Promise<MemberPortalRead<PortalAccess>>;
}

/** The portal an account calls home, and the areas it may enter. `home` null means it holds nothing. */
export interface PortalAccess {
  home: PortalAnswer;
  areas: PortalArea[];
}

export type PortalArea = 'admin' | 'leader' | 'member' | 'parent';

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);
const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
const textOrNull = (value: unknown): string | null =>
  value === null || value === undefined || value === '' ? null : String(value);
const num = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));
const numOrNull = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);
const day = (value: unknown): string => text(value).slice(0, 10);

function toGuardian(row: Row): MemberGuardian {
  return { name: text(row.name), relation: text(row.relation), primary: row.primary === true };
}

function toMeeting(row: Row): AttendanceMeeting {
  return {
    id: text(row.id),
    titleAr: text(row.title_ar),
    titleEn: textOrNull(row.title_en),
    startsAt: text(row.starts_at),
    place: textOrNull(row.place),
    state: (textOrNull(row.state) as AttendanceState | null) ?? null,
    reason: textOrNull(row.reason),
  };
}

function toServiceEntry(row: Row): ServiceEntry {
  return {
    id: text(row.id),
    servedOn: day(row.served_on),
    hours: num(row.hours),
    kind: text(row.kind),
    state: text(row.state) as ServiceState,
    description: textOrNull(row.description),
    supervisor: text(row.supervisor),
  };
}

function toAnnouncement(row: Row): PortalAnnouncement {
  return {
    id: text(row.id),
    titleAr: text(row.title_ar),
    titleEn: textOrNull(row.title_en),
    bodyAr: text(row.body_ar),
    bodyEn: textOrNull(row.body_en),
    publishOn: day(row.publish_on),
    expiresOn: row.expires_on ? day(row.expires_on) : null,
  };
}

function toActivity(row: Row): PortalActivity {
  return {
    id: text(row.id),
    titleAr: text(row.title_ar),
    titleEn: textOrNull(row.title_en),
    kind: text(row.kind),
    startsAt: text(row.starts_at),
    endsAt: textOrNull(row.ends_at),
    location: textOrNull(row.location),
    status: text(row.status) as ActivityStatus,
    registrationState: (textOrNull(row.registration_state) as RegistrationState | null) ?? null,
  };
}

function toBadge(row: Row): MemberBadge {
  return {
    code: text(row.code),
    earned: row.earned === true,
    measures: rows(row.measures).map((measure) => ({
      unit: text(measure.unit) as BadgeUnit,
      have: num(measure.have),
      need: num(measure.need),
    })),
  };
}

function toPortal(value: unknown): MemberPortal {
  const body = (value ?? {}) as Row;
  const member = (body.member ?? {}) as Row;
  const attendance = (body.attendance ?? {}) as Row;
  const service = (body.service ?? {}) as Row;
  return {
    member: {
      id: text(member.id),
      scoutCode: text(member.scoutCode),
      firstNameAr: text(member.firstNameAr),
      fatherNameAr: text(member.fatherNameAr),
      grandfatherNameAr: text(member.grandfatherNameAr),
      lastNameAr: text(member.lastNameAr),
      firstNameEn: textOrNull(member.firstNameEn),
      fatherNameEn: textOrNull(member.fatherNameEn),
      grandfatherNameEn: textOrNull(member.grandfatherNameEn),
      lastNameEn: textOrNull(member.lastNameEn),
      gender: member.gender === 'female' ? 'female' : 'male',
      birthDate: day(member.birthDate),
      joinedOn: member.joinedOn ? day(member.joinedOn) : null,
      status: text(member.status),
      stageCode: text(member.stageCode),
      stageNameAr: text(member.stageNameAr),
      stageNameEn: textOrNull(member.stageNameEn),
      unitId: text(member.unitId),
      unitCode: text(member.unitCode),
      unitNameAr: text(member.unitNameAr),
      unitNameEn: textOrNull(member.unitNameEn),
      sectionNameAr: textOrNull(member.sectionNameAr),
      organizationId: text(member.organizationId),
      school: textOrNull(member.school),
      guardians: rows(member.guardians).map(toGuardian),
    },
    attendance: {
      meetings: num(attendance.meetings),
      present: num(attendance.present),
      late: num(attendance.late),
      absent: num(attendance.absent),
      excused: num(attendance.excused),
      ratePercent: numOrNull(attendance.ratePercent),
      recent: rows(attendance.recent).map(toMeeting),
    },
    service: {
      approvedHours: num(service.approvedHours),
      pendingHours: num(service.pendingHours),
      rejectedCount: num(service.rejectedCount),
      recent: rows(service.recent).map(toServiceEntry),
    },
    announcements: rows(body.announcements).map(toAnnouncement),
    activities: rows(body.activities).map(toActivity),
    badges: rows(body.badges).map(toBadge),
  };
}

export class UnconfiguredMemberPortalRepository implements MemberPortalRepository {
  readonly isConfigured = false;
  async load(): Promise<MemberPortalRead<MemberPortal>> {
    return failure('not_configured');
  }
  async portal(): Promise<MemberPortalRead<PortalAnswer>> {
    return failure('not_configured');
  }
  async portalAccess(): Promise<MemberPortalRead<PortalAccess>> {
    return failure('not_configured');
  }
}

export class SupabaseMemberPortalRepository implements MemberPortalRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async load(limit = 12): Promise<MemberPortalRead<MemberPortal>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return failure('no_session');

    const { data, error } = await db.rpc('my_member_home', { p_limit: limit });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: toPortal(data) };
  }

  async portal(): Promise<MemberPortalRead<PortalAnswer>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return failure('no_session');

    const { data, error } = await db.rpc('my_portal');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    // Pass the server's four answers through. Coercing anything that is not member/admin to null is what sent a leader
    // and a guardian to /no-access after 0177 taught the server to name them (measured on the live site).
    const answer: PortalAnswer =
      data === 'admin' || data === 'leader' || data === 'member' || data === 'parent' ? data : null;
    return { ok: true, data: answer };
  }

  async portalAccess(): Promise<MemberPortalRead<PortalAccess>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return failure('no_session');

    const { data, error } = await db.rpc('portal_access');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    const home: PortalAnswer =
      body.home === 'admin' || body.home === 'leader' || body.home === 'member' || body.home === 'parent'
        ? body.home
        : null;
    const areas = Array.isArray(body.areas)
      ? (body.areas.filter(
          (a): a is PortalArea => a === 'admin' || a === 'leader' || a === 'member' || a === 'parent',
        ) as PortalArea[])
      : [];
    return { ok: true, data: { home, areas } };
  }
}

let cached: MemberPortalRepository | null = null;

export function getMemberPortalRepository(): MemberPortalRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseMemberPortalRepository(env) : new UnconfiguredMemberPortalRepository();
  return cached;
}

/** Test and preview seam: replace the repository without touching the environment. */
export function setMemberPortalRepository(repository: MemberPortalRepository | null): void {
  cached = repository;
}

/**
 * Where this account belongs after signing in.
 *
 * A failed answer keeps the old behaviour (`/admin`) rather than trapping the person at the sign-in screen: the area
 * they land in then shows the server's refusal, which is honest, and the guard below sends a scout back to their own
 * portal as soon as the server answers.
 */
/** The address of a portal's home screen. The server names the portal; this only writes down where it lives. */
export function portalHomePath(answer: PortalAnswer): string {
  if (answer === 'member') return '/member';
  if (answer === 'leader') return '/leader';
  if (answer === 'parent') return '/parent';
  if (answer === 'admin') return '/admin';
  // The server answered that this account holds nothing at all: it has no home to send it to.
  return '/no-access';
}

export async function resolveHomePath(): Promise<string> {
  const result = await getMemberPortalRepository().portal();
  if (!result.ok) return '/admin';
  // The four portals are the server's answer, not the browser's guess (0177): a leader lands in the leader centre and a
  // guardian in the parent portal, instead of everyone being dropped into the administrative shell.
  return portalHomePath(result.data);
}
