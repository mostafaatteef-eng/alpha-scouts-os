/**
 * The leader's meetings.
 *
 * The unit comes from the caller's own permissions: the scopes where they hold `attendance.update`. That is the same
 * answer the server uses to decide whether the register may be written, so the list and the button cannot disagree —
 * and an administrator who grants the permission on another unit gives that person the unit with it.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type AttendanceState = 'present' | 'absent' | 'excused' | 'late';

export const ATTENDANCE_STATES: AttendanceState[] = ['present', 'absent', 'excused', 'late'];

export interface SubunitRef { id: string; nameAr: string; unitId: string }

export interface UnitRef {
  /** Why the unit is in the list: `unit`, `section` or `organization`. */
  scope?: string;
  id: string;
  nameAr: string;
}

export interface MeetingRow {
  meetingId: string;
  unitId: string;
  unitNameAr: string;
  titleAr: string;
  startsAt: string;
  endsAt: string | null;
  place: string | null;
  memberCount: number;
  recordedCount: number;
  canRecord: boolean;
  isRecorded: boolean;
  /** Set when the meeting was cancelled: the register is a record, and it says why (0396). */
  cancelledAt: string | null;
  cancelReason: string | null;
  /** The patrol this meeting is for, or null for the whole unit. */
  subunitNameAr: string | null;
}

export interface RegisterRow {
  memberId: string;
  scoutCode: string;
  name: string;
  state: AttendanceState | null;
  reason: string | null;
  corrected: boolean;
  /** Who first wrote the row, and who changed it last — names, because a register is read by people. */
  recordedBy: string | null;
  correctedBy: string | null;
  correctedAt: string | null;
  /** The member's attendance over the unit's started meetings, as the database defines it. */
  ratePercent: number | null;
  meetingsCount: number | null;
}

export type AttendanceFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export interface AttendanceRead<T> {
  ok: true;
  data: T;
}
export type AttendanceResult<T> = AttendanceRead<T> | { ok: false; reason: AttendanceFailure; messageKey: string };

export interface AttendanceWrite {
  ok: boolean;
  /**
   * `unknown` is a request that came back with no answer at all (the network dropped, the function was unreachable).
   * It is not the same as a refusal: a refusal means nothing was written, and no answer means the screen cannot say.
   */
  reason?: 'forbidden' | 'invalid' | 'unknown' | 'error';
  message?: string;
  written?: number;
  corrected?: number;
  id?: string;
}

export interface AttendanceRepository {
  readonly isConfigured: boolean;
  units(): Promise<AttendanceResult<UnitRef[]>>;
  /** The patrols this person may name as a meeting's audience, with the unit each belongs to (0251). */
  subunits(): Promise<AttendanceResult<SubunitRef[]>>;
  meetings(unitId: string): Promise<AttendanceResult<MeetingRow[]>>;
  register(meetingId: string): Promise<AttendanceResult<RegisterRow[]>>;
  createMeeting(
    unitId: string,
    input: { titleAr: string; startsAt: string; place: string | null },
    subunitId?: string | null,
  ): Promise<AttendanceWrite>;
  record(meetingId: string, entries: { memberId: string; state: AttendanceState; reason: string | null }[]): Promise<AttendanceWrite>;
  /**
   * The same register, sent with the identity the device gave it and the time it was taken (0130).
   *
   * A retry that the server has already seen comes back `outcome: 'duplicate'` and `ok: true`: the register is stored,
   * just not by this attempt. The queue treats both outcomes the same and only the log tells them apart.
   */
  recordBatch(
    meetingId: string,
    clientBatchId: string,
    capturedAt: string,
    entries: { memberId: string; state: AttendanceState; reason: string | null }[],
  ): Promise<AttendanceWrite & { outcome?: 'applied' | 'duplicate' }>;
}

function failure<T>(reason: AttendanceFailure): AttendanceResult<T> {
  return {
    ok: false,
    reason,
    messageKey: `centre.states.${reason === 'no_session' ? 'noSession' : reason === 'forbidden' ? 'forbidden' : reason === 'not_configured' ? 'notConfigured' : 'error'}`,
  };
}

export class UnconfiguredAttendanceRepository implements AttendanceRepository {
  readonly isConfigured = false;
  async units() {
    return failure<UnitRef[]>('not_configured');
  }
  async subunits() {
    return failure<SubunitRef[]>('not_configured');
  }
  async meetings() {
    return failure<MeetingRow[]>('not_configured');
  }
  async register() {
    return failure<RegisterRow[]>('not_configured');
  }
  async createMeeting() {
    return { ok: false, reason: 'error' as const, message: 'centre.errors.error' };
  }
  async record() {
    return { ok: false, reason: 'error' as const, message: 'centre.errors.error' };
  }
  async recordBatch() {
    return { ok: false, reason: 'error' as const, message: 'centre.errors.error' };
  }
}

export class SupabaseAttendanceRepository implements AttendanceRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  /** The units where this person holds the permission to record, named. */
  async units(): Promise<AttendanceResult<UnitRef[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');

    // The scope a permission is held at decides which units it reaches: one unit, a section's units, or all of them.
    // The database answers that (0064), so the screen does not re-implement the rule and does not drop the scopes it
    // does not know about.
    const { data: units, error } = await db.rpc('my_attendance_units');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((units ?? []) as { unit_id: string; unit_name_ar: string; scope: string }[]).map((unit) => ({
        id: unit.unit_id,
        nameAr: unit.unit_name_ar,
        scope: unit.scope,
      })),
    };
  }

  async subunits(): Promise<AttendanceResult<SubunitRef[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_meeting_subunits');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as { subunit_id: string; subunit_name_ar: string; unit_id: string }[]).map((row) => ({
        id: row.subunit_id,
        nameAr: row.subunit_name_ar,
        unitId: row.unit_id,
      })),
    };
  }

  async meetings(unitId: string): Promise<AttendanceResult<MeetingRow[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('unit_meetings', { p_unit: unitId, p_limit: 20 });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        meetingId: String(row.meeting_id),
        unitId,
        unitNameAr: '',
        titleAr: String(row.title_ar),
        startsAt: String(row.starts_at),
        endsAt: (row.ends_at as string | null) ?? null,
        place: (row.place as string | null) ?? null,
        memberCount: Number(row.member_count ?? 0),
        recordedCount: Number(row.recorded_count ?? 0),
        canRecord: row.can_record === true,
        isRecorded: row.is_recorded === true,
        cancelledAt: (row.cancelled_at as string | null) ?? null,
        cancelReason: (row.cancel_reason as string | null) ?? null,
        subunitNameAr: (row.subunit_name_ar as string | null) ?? null,
      })),
    };
  }

  async register(meetingId: string): Promise<AttendanceResult<RegisterRow[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('meeting_register', { p_meeting: meetingId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        memberId: String(row.member_id),
        scoutCode: String(row.scout_code),
        name: String(row.full_name_ar),
        state: (row.state as AttendanceState | null) ?? null,
        reason: (row.reason as string | null) ?? null,
        corrected: row.corrected === true,
        recordedBy: (row.recorded_by_name as string | null) ?? null,
        correctedBy: (row.corrected_by_name as string | null) ?? null,
        correctedAt: (row.corrected_at as string | null) ?? null,
        ratePercent: typeof row.rate_percent === 'number' ? row.rate_percent : null,
        meetingsCount: typeof row.meetings_count === 'number' ? row.meetings_count : null,
      })),
    };
  }

  private async call(fn: string, args: Record<string, unknown>): Promise<AttendanceWrite> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, reason: 'forbidden', message: 'centre.states.noSession' };
    const { data, error } = await db.rpc(fn, args);
    if (!error) {
      const body = (data ?? {}) as { written?: number; corrected?: number };
      return {
        ok: true,
        written: typeof body.written === 'number' ? body.written : undefined,
        corrected: typeof body.corrected === 'number' ? body.corrected : undefined,
        id: typeof data === 'string' ? data : undefined,
      };
    }
    if (error.code === '42501') return { ok: false, reason: 'forbidden', message: error.message };
    if (error.code === '22023') return { ok: false, reason: 'invalid', message: error.message };
    // No SQLSTATE means the request never reached the database: a dropped network, not a refusal.
    if (!error.code) return { ok: false, reason: 'unknown', message: error.message };
    return { ok: false, reason: 'error', message: error.message };
  }

  /**
   * A meeting, with the audience it is for. No patrol means the whole unit — which is what every meeting on the project
   * already is, so the default keeps them as they are (0348).
   */
  createMeeting(
    unitId: string,
    input: { titleAr: string; startsAt: string; place: string | null },
    subunitId: string | null = null,
  ): Promise<AttendanceWrite> {
    return this.call('create_meeting', {
      p_unit: unitId,
      p_payload: { title_ar: input.titleAr, starts_at: input.startsAt, place: input.place },
      p_subunit: subunitId,
    });
  }

  record(meetingId: string, entries: { memberId: string; state: AttendanceState; reason: string | null }[]): Promise<AttendanceWrite> {
    return this.call('record_attendance', {
      p_meeting: meetingId,
      p_entries: entries.map((entry) => ({ member_id: entry.memberId, state: entry.state, reason: entry.reason })),
    });
  }

  /**
   * A register with its own identity and its own time. The server answers `duplicate` when it has seen this batch
   * before, which is a success with a different word on it.
   */
  async recordBatch(
    meetingId: string,
    clientBatchId: string,
    capturedAt: string,
    entries: { memberId: string; state: AttendanceState; reason: string | null }[],
  ): Promise<AttendanceWrite & { outcome?: 'applied' | 'duplicate' }> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, reason: 'forbidden', message: 'centre.states.noSession' };
    const { data, error } = await db.rpc('record_attendance_batch', {
      p_meeting: meetingId,
      p_client_batch_id: clientBatchId,
      p_captured_at: capturedAt,
      p_entries: entries.map((entry) => ({ member_id: entry.memberId, state: entry.state, reason: entry.reason })),
    });
    if (error) {
      if (error.code === '42501') return { ok: false, reason: 'forbidden', message: error.message };
      if (error.code === '22023' || error.code === 'P0002') return { ok: false, reason: 'invalid', message: error.message };
      if (!error.code) return { ok: false, reason: 'unknown', message: error.message };
      return { ok: false, reason: 'error', message: error.message };
    }
    const body = (data ?? {}) as { written?: number; corrected?: number; outcome?: 'applied' | 'duplicate' };
    return {
      ok: true,
      written: typeof body.written === 'number' ? body.written : undefined,
      corrected: typeof body.corrected === 'number' ? body.corrected : undefined,
      outcome: body.outcome === 'duplicate' ? 'duplicate' : 'applied',
    };
  }
}

let cached: AttendanceRepository | null = null;

export function getAttendanceRepository(): AttendanceRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseAttendanceRepository(env) : new UnconfiguredAttendanceRepository();
  return cached;
}

export function setAttendanceRepository(repository: AttendanceRepository | null): void {
  cached = repository;
}
