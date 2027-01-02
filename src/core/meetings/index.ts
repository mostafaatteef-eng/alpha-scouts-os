/**
 * The meetings module: a prepared meeting, the screen that opens one, and the meetings of a unit.
 *
 * The database half landed in 0251 and is read here as it is written there — `app.leader_meetings` for the tab,
 * `app.meeting_dossier` for the meeting that is opened, `app.meeting_preparation_save` for the sheet. The three
 * answers carry their own doors (`can_prepare`, `can_record`), so a button the screen draws and a write the server
 * accepts are the same question, asked once.
 *
 * Two rules this file keeps:
 *  * a refusal is a **code and its values** (`app.save_problem`), never a sentence: the words live in the locales, so
 *    a rule and its wording each live in one place;
 *  * no answer at all is not a refusal. A request whose network dropped is reported as unknown, and the screen says so
 *    instead of claiming nothing was written.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type MeetingsFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

/** A refusal the server wrote: the code names the field, the params carry the numbers the sentence needs. */
export interface MeetingsProblem {
  code: string;
  params: Record<string, string>;
}

export type MeetingsResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: MeetingsFailure; messageKey: string };

export interface MeetingUnit {
  id: string;
  nameAr: string;
  /** Why the unit is in the list: `unit`, `section` or `organization`. */
  scope?: string;
}

/** A patrol that a meeting can be addressed to (0251: the audience may be smaller than the unit). */
export interface MeetingSubunit {
  id: string;
  nameAr: string;
  unitId: string;
  unitNameAr: string;
}

export interface MeetingListItem {
  meetingId: string;
  titleAr: string;
  startsAt: string;
  endsAt: string | null;
  place: string | null;
  subunitId: string | null;
  subunitNameAr: string | null;
  agendaCount: number;
  preparationMinutes: number;
  hasPreparation: boolean;
  memberCount: number;
  recordedCount: number;
  canPrepare: boolean;
  canRecord: boolean;
  openNow: boolean;
  /** Set when the meeting was cancelled; the list and the dossier mark it, the register is read-only (0396). */
  cancelledAt: string | null;
  cancelReason: string | null;
}

export interface AgendaPart {
  id: string | null;
  position: number;
  durationMinutes: number;
  /** Derived by the database from the meeting's start and the lengths before this part — never stored. */
  startsAt: string | null;
  endsAt: string | null;
  topicAr: string;
  toolsAr: string | null;
  responsibleName: string | null;
  responsibleKind: 'leader' | 'scout' | null;
  responsibleProfileId: string | null;
  responsibleMemberId: string | null;
}

export interface MeetingHeader {
  id: string;
  titleAr: string;
  titleEn: string | null;
  startsAt: string;
  endsAt: string | null;
  place: string | null;
  unitId: string;
  unitNameAr: string | null;
  subunitId: string | null;
  subunitNameAr: string | null;
  preparationNotes: string | null;
  preparedByName: string | null;
  preparedAt: string | null;
  /** Set when the meeting was cancelled: the dossier says so and the two writes are closed (0396). */
  cancelledAt: string | null;
  cancelReason: string | null;
}

export interface MeetingAttendance {
  members: number;
  recorded: number;
  present: number;
  absent: number;
  excused: number;
  late: number;
  /** The meeting has started: the register is open from then, which is 0054's rule. */
  open: boolean;
}

export interface MeetingDossierData {
  meeting: MeetingHeader;
  agenda: AgendaPart[];
  agendaMinutes: number;
  attendance: MeetingAttendance;
  canPrepare: boolean;
  canRecord: boolean;
}

/** A person a part can be given to: an adult who runs the unit, or a scout of it. */
export interface MeetingPerson {
  id: string;
  nameAr: string;
  kind: 'leader' | 'scout';
  /** The scout code, for a scout. A leader has none. */
  code?: string;
}

export interface MeetingPeople {
  leaders: MeetingPerson[];
  scouts: MeetingPerson[];
}

export interface PreparationItemInput {
  topicAr: string;
  durationMinutes: number;
  toolsAr: string | null;
  responsibleProfileId: string | null;
  responsibleMemberId: string | null;
}

export interface PreparationInput {
  notes: string;
  items: PreparationItemInput[];
}

export type PreparationSave =
  | { ok: true; parts: number }
  | { ok: false; problem: MeetingsProblem }
  | { ok: false; reason: 'unknown'; messageKey: string };


export interface MeetingReportPart {
  id: string;
  position: number;
  durationMinutes: number;
  topicAr: string;
  toolsAr: string | null;
  responsible: string | null;
  executed: boolean | null;
  reason: string | null;
}

export interface MeetingReportData {
  meeting: { id: string; title_ar: string; starts_at: string; ends_at: string | null; place: string | null };
  parts: MeetingReportPart[];
  planned: number;
  executed: number;
  attendance: { recorded: number; present: number };
  report: {
    held: boolean;
    reasons_ar: string | null;
    obstacles_ar: string | null;
    support_ar: string | null;
    notes_ar: string | null;
    recorded_at: string | null;
  } | null;
}

export interface MeetingReportInput {
  held: boolean;
  reasons: string;
  obstacles: string;
  support: string;
  notes: string;
  parts: { agendaItemId: string; executed: boolean; reason: string }[];
}

export type MeetingReportSave =
  | { ok: true }
  | { ok: false; reason: 'unknown' | 'forbidden' | 'no_session'; messageKey: string };

export interface MeetingsRepository {
  readonly isConfigured: boolean;
  units(): Promise<MeetingsResult<MeetingUnit[]>>;
  subunits(): Promise<MeetingsResult<MeetingSubunit[]>>;
  meetings(unitId: string): Promise<MeetingsResult<MeetingListItem[]>>;
  dossier(meetingId: string): Promise<MeetingsResult<MeetingDossierData>>;
  people(unitId: string): Promise<MeetingsResult<MeetingPeople>>;
  savePreparation(meetingId: string, input: PreparationInput): Promise<PreparationSave>;
  readReport(meetingId: string): Promise<MeetingsResult<MeetingReportData>>;
  saveReport(meetingId: string, input: MeetingReportInput): Promise<MeetingReportSave>;
  /** The two writes on a meeting (0396): an edit, and a cancellation with the reason the register will show. */
  updateMeeting(meetingId: string, fields: { titleAr?: string; startsAt?: string; endsAt?: string | null; place?: string | null }): Promise<MeetingsResult<true>>;
  cancelMeeting(meetingId: string, reason: string): Promise<MeetingsResult<true>>;
}

function failure<T>(reason: MeetingsFailure): MeetingsResult<T> {
  const key =
    reason === 'no_session' ? 'noSession' : reason === 'forbidden' ? 'forbidden' : reason === 'not_configured' ? 'notConfigured' : 'error';
  return { ok: false, reason, messageKey: `meetings.states.${key}` };
}

/** The Supabase error shape we read, without importing the library's type into every signature. */
interface RpcError {
  code?: string;
  message?: string;
  details?: string | null;
}

/**
 * A refusal written by `app.save_problem` is `errCode 22023` with the code as the message and the params as the
 * detail. Anything else is not a problem the screen can name, so it is reported as unknown and the work stays.
 */
export function problemFrom(error: RpcError): MeetingsProblem | null {
  if (error.code !== '22023') return null;
  let params: Record<string, string> = {};
  if (error.details) {
    try {
      const parsed = JSON.parse(error.details) as Record<string, unknown>;
      params = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value)]));
    } catch {
      params = {};
    }
  }
  return { code: error.message ?? 'error', params };
}

const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value ?? 0));
const str = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
const nullable = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));

export class UnconfiguredMeetingsRepository implements MeetingsRepository {
  readonly isConfigured = false;
  async units() {
    return failure<MeetingUnit[]>('not_configured');
  }
  async subunits() {
    return failure<MeetingSubunit[]>('not_configured');
  }
  async meetings() {
    return failure<MeetingListItem[]>('not_configured');
  }
  async dossier() {
    return failure<MeetingDossierData>('not_configured');
  }
  async people() {
    return failure<MeetingPeople>('not_configured');
  }
  async savePreparation(): Promise<PreparationSave> {
    return { ok: false, reason: 'unknown', messageKey: 'meetings.states.notConfigured' };
  }
  async readReport(): Promise<MeetingsResult<MeetingReportData>> {
    return failure<MeetingReportData>('not_configured');
  }
  async saveReport(): Promise<MeetingReportSave> {
    return { ok: false, reason: 'unknown', messageKey: 'meetings.states.notConfigured' };
  }
  async updateMeeting(): Promise<MeetingsResult<true>> { return failure('not_configured'); }
  async cancelMeeting(): Promise<MeetingsResult<true>> { return failure('not_configured'); }
}

export class SupabaseMeetingsRepository implements MeetingsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async units(): Promise<MeetingsResult<MeetingUnit[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_meeting_units');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: str(row.unit_id),
        nameAr: str(row.unit_name_ar),
        scope: nullable(row.scope) ?? undefined,
      })),
    };
  }

  async subunits(): Promise<MeetingsResult<MeetingSubunit[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_meeting_subunits');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: str(row.subunit_id),
        nameAr: str(row.subunit_name_ar),
        unitId: str(row.unit_id),
        unitNameAr: str(row.unit_name_ar),
      })),
    };
  }

  /**
   * The two writes on a meeting (0396): an edit and a cancellation. Both go through the database's own functions, which
   * ask the same door as the meeting, refuse a cancelled meeting, and write the before and the after to the trail. The
   * screen shows the database's refusal in the database's words.
   */
  async updateMeeting(meetingId: string, fields: { titleAr?: string; startsAt?: string; endsAt?: string | null; place?: string | null }): Promise<MeetingsResult<true>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { error } = await db.rpc('update_meeting', {
      p_meeting: meetingId,
      p_fields: {
        ...(fields.titleAr === undefined ? {} : { title_ar: fields.titleAr }),
        ...(fields.startsAt === undefined ? {} : { starts_at: fields.startsAt }),
        ...(fields.endsAt === undefined ? {} : { ends_at: fields.endsAt }),
        ...(fields.place === undefined ? {} : { place: fields.place }),
      },
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: true };
  }

  async cancelMeeting(meetingId: string, reason: string): Promise<MeetingsResult<true>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { error } = await db.rpc('cancel_meeting', { p_meeting: meetingId, p_reason: reason });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: true };
  }

  async meetings(unitId: string): Promise<MeetingsResult<MeetingListItem[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('leader_meetings', { p_unit: unitId, p_limit: 50 });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        meetingId: str(row.meeting_id),
        titleAr: str(row.title_ar),
        startsAt: str(row.starts_at),
        endsAt: nullable(row.ends_at),
        place: nullable(row.place),
        subunitId: nullable(row.subunit_id),
        subunitNameAr: nullable(row.subunit_name_ar),
        agendaCount: num(row.agenda_count),
        preparationMinutes: num(row.preparation_minutes),
        hasPreparation: row.has_preparation === true,
        memberCount: num(row.member_count),
        recordedCount: num(row.recorded_count),
        canPrepare: row.can_prepare === true,
        canRecord: row.can_record === true,
        openNow: row.open_now === true,
        // A cancelled meeting is marked, not hidden (0396).
        cancelledAt: nullable(row.cancelled_at),
        cancelReason: nullable(row.cancel_reason),
      })),
    };
  }

  async dossier(meetingId: string): Promise<MeetingsResult<MeetingDossierData>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('meeting_dossier', { p_meeting: meetingId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    const meeting = (body.meeting ?? {}) as Record<string, unknown>;
    const attendance = (body.attendance ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        meeting: {
          id: str(meeting.id),
          titleAr: str(meeting.title_ar),
          titleEn: nullable(meeting.title_en),
          startsAt: str(meeting.starts_at),
          endsAt: nullable(meeting.ends_at),
          place: nullable(meeting.place),
          unitId: str(meeting.unit_id),
          unitNameAr: nullable(meeting.unit_name_ar),
          subunitId: nullable(meeting.subunit_id),
          subunitNameAr: nullable(meeting.subunit_name_ar),
          preparationNotes: nullable(meeting.preparation_notes),
          preparedByName: nullable(meeting.prepared_by_name),
          preparedAt: nullable(meeting.prepared_at),
          cancelledAt: nullable(meeting.cancelled_at),
          cancelReason: nullable(meeting.cancel_reason),
        },
        agenda: ((body.agenda ?? []) as Record<string, unknown>[]).map((part) => ({
          id: nullable(part.id),
          position: num(part.position),
          durationMinutes: num(part.duration_minutes),
          startsAt: nullable(part.starts_at),
          endsAt: nullable(part.ends_at),
          topicAr: str(part.topic_ar),
          toolsAr: nullable(part.tools_ar),
          responsibleName: nullable(part.responsible_name),
          responsibleKind:
            part.responsible_kind === 'leader' || part.responsible_kind === 'scout' ? part.responsible_kind : null,
          responsibleProfileId: nullable(part.responsible_profile_id),
          responsibleMemberId: nullable(part.responsible_member_id),
        })),
        agendaMinutes: num(body.agenda_minutes),
        attendance: {
          members: num(attendance.members),
          recorded: num(attendance.recorded),
          present: num(attendance.present),
          absent: num(attendance.absent),
          excused: num(attendance.excused),
          late: num(attendance.late),
          open: attendance.open === true,
        },
        canPrepare: body.can_prepare === true,
        canRecord: body.can_record === true,
      },
    };
  }

  /**
   * The people a part can be given to: the unit's adults (`unit_leaders`, 0265) and its scouts
   * (`unit_patrol_candidates`, 0252). One failed half leaves the other half drawn — a screen that named nobody because
   * the leaders call was refused would hide the scouts who could have run the part.
   */
  async people(unitId: string): Promise<MeetingsResult<MeetingPeople>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const [leaders, scouts] = await Promise.all([
      db.rpc('unit_leaders', { p_unit: unitId }),
      db.rpc('unit_patrol_candidates', { p_unit: unitId }),
    ]);
    if (leaders.error && scouts.error) {
      return failure(leaders.error.code === '42501' ? 'forbidden' : 'error');
    }
    return {
      ok: true,
      data: {
        leaders: ((leaders.data ?? []) as Record<string, unknown>[]).map((row) => ({
          id: str(row.profile_id),
          nameAr: str(row.full_name_ar),
          kind: 'leader' as const,
        })),
        scouts: ((scouts.data ?? []) as Record<string, unknown>[]).map((row) => ({
          id: str(row.member_id),
          nameAr: str(row.name_ar),
          kind: 'scout' as const,
          code: str(row.scout_code),
        })),
      },
    };
  }

  async savePreparation(meetingId: string, input: PreparationInput): Promise<PreparationSave> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, reason: 'unknown', messageKey: 'meetings.states.noSession' };
    const { data, error } = await db.rpc('meeting_preparation_save', {
      p_meeting: meetingId,
      p_payload: {
        notes: input.notes,
        items: input.items.map((item) => ({
          topic_ar: item.topicAr,
          duration_minutes: item.durationMinutes,
          tools_ar: item.toolsAr,
          responsible_profile_id: item.responsibleProfileId,
          responsible_member_id: item.responsibleMemberId,
        })),
      },
    });
    if (error) {
      const problem = problemFrom(error);
      if (problem) return { ok: false, problem };
      if (error.code === '42501') return { ok: false, problem: { code: 'forbidden', params: {} } };
      if (!error.code) return { ok: false, reason: 'unknown', messageKey: 'meetings.states.error' };
      return { ok: false, problem: { code: 'error', params: {} } };
    }
    const body = (data ?? {}) as { parts?: number };
    return { ok: true, parts: typeof body.parts === 'number' ? body.parts : 0 };
  }

  /**
   * The post-meeting report: what was executed and what was not. The percentage is not sent by the client and not
   * stored by the database — it is read back with the rows, so the screen and any export cannot disagree about it.
   */
  async readReport(meetingId: string): Promise<MeetingsResult<MeetingReportData>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure<MeetingReportData>('no_session');
    const { data, error } = await db.rpc('meeting_report_read', { p_meeting: meetingId });
    if (error) {
      if (error.code === '42501') return failure<MeetingReportData>('forbidden');
      return failure<MeetingReportData>('error');
    }
    const body = (data ?? {}) as Record<string, unknown>;
    if (!body.meeting) return failure<MeetingReportData>('error');
    const parts = ((body.parts ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      position: Number(row.position ?? 0),
      durationMinutes: Number(row.duration_minutes ?? 0),
      topicAr: String(row.topic_ar ?? ''),
      toolsAr: (row.tools_ar as string | null) ?? null,
      responsible: (row.responsible as string | null) ?? null,
      executed: row.executed === null || row.executed === undefined ? null : Boolean(row.executed),
      reason: (row.reason_ar as string | null) ?? null,
    }));
    const report = (body.report ?? null) as Record<string, unknown> | null;
    return {
      ok: true,
      data: {
        meeting: body.meeting as MeetingReportData['meeting'],
        parts,
        planned: Number(body.planned ?? parts.length),
        executed: Number(body.executed ?? 0),
        attendance: (body.attendance ?? { recorded: 0, present: 0 }) as MeetingReportData['attendance'],
        report: report
          ? {
              held: Boolean(report.held),
              reasons_ar: (report.reasons_ar as string | null) ?? null,
              obstacles_ar: (report.obstacles_ar as string | null) ?? null,
              support_ar: (report.support_ar as string | null) ?? null,
              notes_ar: (report.notes_ar as string | null) ?? null,
              recorded_at: (report.recorded_at as string | null) ?? null,
            }
          : null,
      },
    };
  }

  async saveReport(meetingId: string, input: MeetingReportInput): Promise<MeetingReportSave> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, reason: 'no_session', messageKey: 'meetings.states.noSession' };
    const { error } = await db.rpc('meeting_report_save', {
      p_meeting: meetingId,
      p_held: input.held,
      p_reasons: input.reasons || null,
      p_obstacles: input.obstacles || null,
      p_support: input.support || null,
      p_notes: input.notes || null,
      p_parts: input.parts.map((part) => ({
        agenda_item_id: part.agendaItemId,
        executed: part.executed,
        reason: part.reason,
      })),
    });
    if (error) {
      if (error.code === '42501') return { ok: false, reason: 'forbidden', messageKey: 'meetings.states.forbidden' };
      return { ok: false, reason: 'unknown', messageKey: 'meetings.states.error' };
    }
    return { ok: true };
  }
}

let cached: MeetingsRepository | null = null;

export function getMeetingsRepository(): MeetingsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseMeetingsRepository(env) : new UnconfiguredMeetingsRepository();
  return cached;
}

/** The development harness and the tests replace the repository; production never calls this. */
export function setMeetingsRepository(repository: MeetingsRepository | null): void {
  cached = repository;
}
