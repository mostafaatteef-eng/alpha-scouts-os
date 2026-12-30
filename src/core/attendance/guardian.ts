/**
 * The guardian's view of attendance: their own children, and nothing else.
 *
 * The two reads here call `app.guardian_attendance_summary()` and `app.guardian_child_attendance(uuid, int)` (0131).
 * The first takes no argument at all — not a member id, not a guardian id — so there is no id for this layer to get
 * wrong and no id for a screen to pass. The second takes a member id because a parent opens one child, and the server
 * answers only if that child is linked to the caller's own guardian row; an id that is not theirs and an id that does
 * not exist get the same refusal.
 *
 * What comes back is facts and codes. The percentage, the counts and the state names are the database's; the sentence
 * a parent reads is the screen's, written in the locale they chose.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import type { AttendanceResult, AttendanceState } from './index';

export interface GuardianMeeting {
  meetingId: string;
  titleAr: string;
  startsAt: string;
  /** `not_recorded` is not an absence: nobody wrote a row for that meeting either way. */
  state: AttendanceState | 'not_recorded';
  reason: string | null;
}

export interface GuardianChild {
  memberId: string;
  scoutCode: string;
  name: string;
  unitNameAr: string;
  relation: string | null;
  isPrimary: boolean;
  /** The member's own status (`active`, `withdrawn`, …). The screen names it, so a parent can see why there is no
   *  new attendance instead of being told the child is not linked. */
  status: string;
  meetings: number;
  attended: number;
  absent: number;
  excused: number;
  late: number;
  /** Null when there is nothing to divide by — not zero, which would read as "never attends". */
  ratePercent: number | null;
  monthMeetings: number;
  monthAbsent: number;
  lastMeetings: GuardianMeeting[];
}

export interface GuardianChildDetail {
  memberId: string;
  name: string;
  scoutCode: string;
  unitNameAr: string;
  meetings: GuardianMeeting[];
}

export interface GuardianAttendanceRepository {
  readonly isConfigured: boolean;
  summary(): Promise<AttendanceResult<GuardianChild[]>>;
  child(memberId: string, limit?: number): Promise<AttendanceResult<GuardianChildDetail>>;
}

const failure = <T,>(reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): AttendanceResult<T> => ({
  ok: false,
  reason,
  messageKey: `parentAttendance.states.${reason}`,
});

export class UnconfiguredGuardianAttendanceRepository implements GuardianAttendanceRepository {
  readonly isConfigured = false;
  async summary() {
    return failure<GuardianChild[]>('not_configured');
  }
  async child() {
    return failure<GuardianChildDetail>('not_configured');
  }
}

type RawMeeting = { meeting_id?: string; title_ar?: string; starts_at?: string; state?: string; reason?: string | null };
type RawChild = Record<string, unknown>;

const toMeeting = (row: RawMeeting): GuardianMeeting => ({
  meetingId: String(row.meeting_id ?? ''),
  titleAr: String(row.title_ar ?? ''),
  startsAt: String(row.starts_at ?? ''),
  state: (row.state as GuardianMeeting['state']) ?? 'not_recorded',
  reason: (row.reason as string | null) ?? null,
});

const toChild = (row: RawChild): GuardianChild => ({
  memberId: String(row.member_id ?? ''),
  scoutCode: String(row.scout_code ?? ''),
  name: String(row.name ?? ''),
  unitNameAr: String(row.unit_name_ar ?? ''),
  relation: (row.relation as string | null) ?? null,
  isPrimary: row.is_primary === true,
  status: String(row.status ?? ''),
  meetings: Number(row.meetings ?? 0),
  attended: Number(row.attended ?? 0),
  absent: Number(row.absent ?? 0),
  excused: Number(row.excused ?? 0),
  late: Number(row.late ?? 0),
  ratePercent: typeof row.rate_percent === 'number' ? row.rate_percent : null,
  monthMeetings: Number(row.month_meetings ?? 0),
  monthAbsent: Number(row.month_absent ?? 0),
  lastMeetings: Array.isArray(row.last_meetings) ? (row.last_meetings as RawMeeting[]).map(toMeeting) : [],
});

export class SupabaseGuardianAttendanceRepository implements GuardianAttendanceRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async summary(): Promise<AttendanceResult<GuardianChild[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('guardian_attendance_summary');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const children = (data as { children?: RawChild[] } | null)?.children ?? [];
    return { ok: true, data: children.map(toChild) };
  }

  async child(memberId: string, limit = 20): Promise<AttendanceResult<GuardianChildDetail>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('guardian_child_attendance', { p_member: memberId, p_limit: limit });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as RawChild & { meetings?: RawMeeting[] };
    return {
      ok: true,
      data: {
        memberId: String(body.member_id ?? memberId),
        name: String(body.name ?? ''),
        scoutCode: String(body.scout_code ?? ''),
        unitNameAr: String(body.unit_name_ar ?? ''),
        meetings: (body.meetings ?? []).map(toMeeting),
      },
    };
  }
}

let cached: GuardianAttendanceRepository | null = null;

export function getGuardianAttendanceRepository(): GuardianAttendanceRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseGuardianAttendanceRepository(env) : new UnconfiguredGuardianAttendanceRepository();
  return cached;
}

export function setGuardianAttendanceRepository(repository: GuardianAttendanceRepository | null): void {
  cached = repository;
}
