/**
 * The patrol: the entity, its leader, and the scouts placed in it.
 *
 * Everything here is 0252's own vocabulary: `app.patrol_detail` opens one patrol, `app.unit_patrols` lists a unit's,
 * `app.unit_patrol_candidates` is the pool a leader is chosen from, and `patrol_set_leader` / `patrol_place_member`
 * are the two writes. The rule the owner asked for — a patrol's leader comes from the patrol's own stage — is the
 * database's (`app.check_subunit_leader`), and the screen shows the stage beside the patrol so the rule can be read
 * rather than discovered in a refusal.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { problemFrom, type MeetingsProblem } from '../meetings';

export type PatrolsFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type PatrolsResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: PatrolsFailure; messageKey: string };

export interface PatrolUnit {
  id: string;
  nameAr: string;
  scope?: string;
}

export interface PatrolListItem {
  subunitId: string;
  code: string;
  nameAr: string;
  capacity: number;
  isActive: boolean;
  leaderMemberId: string | null;
  leaderName: string | null;
  memberCount: number;
  stageId: string | null;
  stageNameAr: string | null;
}

export interface PatrolMember {
  memberId: string;
  scoutCode: string;
  nameAr: string;
  stageNameAr: string;
  isLeader: boolean;
}

export interface PatrolDetailData {
  patrol: {
    id: string;
    code: string;
    nameAr: string;
    unitId: string;
    unitNameAr: string | null;
    stageNameAr: string | null;
    capacity: number;
    isActive: boolean;
    leaderMemberId: string | null;
    leaderName: string | null;
  };
  members: PatrolMember[];
  memberCount: number;
  /** A patrol with no leader is a patrol nobody runs: the screen says so instead of drawing an empty field. */
  needsLeader: boolean;
  canManage: boolean;
  canLead: boolean;
}

export interface PatrolCandidate {
  memberId: string;
  scoutCode: string;
  nameAr: string;
  stageNameAr: string;
  subunitId: string | null;
  subunitNameAr: string | null;
}

export type PatrolWrite =
  /** `written` and `corrected` are what the function answered when it answers with counts (`patrol_attendance_save`). */
  | { ok: true; written?: number; corrected?: number }
  | { ok: false; problem: MeetingsProblem }
  | { ok: false; reason: 'unknown'; messageKey: string };

/** A meeting the patrol's leader can take a roll call at (0252's `my_patrol_meetings`). */
export interface PatrolMeeting {
  meetingId: string;
  titleAr: string;
  startsAt: string;
  endsAt: string | null;
  place: string | null;
  /** How many of the patrol's scouts are already marked at this meeting, and how many there are. */
  myRecorded: number;
  myMembers: number;
  agendaCount: number;
  hasPreparation: boolean;
}

export interface RollCallRecord {
  memberId: string;
  state: 'present' | 'absent' | 'excused' | 'late' | null;
  reason: string | null;
}

export interface RollCallEntry {
  memberId: string;
  state: 'present' | 'absent' | 'excused' | 'late';
  reason: string | null;
}

export interface PatrolsRepository {
  readonly isConfigured: boolean;
  /** The patrol this account leads, or null. The one question the scout's own screen is built on (0252). */
  ledPatrol(): Promise<PatrolsResult<string | null>>;
  /** The meetings his patrol may be marked at: his unit's, from the ones that have started. */
  myMeetings(limit?: number): Promise<PatrolsResult<PatrolMeeting[]>>;
  /** The whole of a patrol leader's write: his patrol's scouts, at a started meeting of his unit. */
  /** What this patrol already has recorded at a meeting: the read that lets the roll call show what it wrote. */
  rollCall(meetingId: string): Promise<PatrolsResult<RollCallRecord[]>>;
  saveAttendance(meetingId: string, entries: RollCallEntry[]): Promise<PatrolWrite>;
  units(): Promise<PatrolsResult<PatrolUnit[]>>;
  list(unitId: string): Promise<PatrolsResult<PatrolListItem[]>>;
  detail(subunitId: string): Promise<PatrolsResult<PatrolDetailData>>;
  candidates(unitId: string): Promise<PatrolsResult<PatrolCandidate[]>>;
  setLeader(subunitId: string, memberId: string | null): Promise<PatrolWrite>;
  placeMember(memberId: string, subunitId: string | null): Promise<PatrolWrite>;
}

function failure<T>(reason: PatrolsFailure): PatrolsResult<T> {
  const key =
    reason === 'no_session' ? 'noSession' : reason === 'forbidden' ? 'forbidden' : reason === 'not_configured' ? 'notConfigured' : 'error';
  return { ok: false, reason, messageKey: `patrols.states.${key}` };
}

const str = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
const nullable = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value ?? 0));

export class UnconfiguredPatrolsRepository implements PatrolsRepository {
  readonly isConfigured = false;
  async ledPatrol() {
    return failure<string | null>('not_configured');
  }
  async myMeetings() {
    return failure<PatrolMeeting[]>('not_configured');
  }
  async rollCall(): Promise<PatrolsResult<RollCallRecord[]>> {
    return failure('not_configured');
  }
  async saveAttendance(): Promise<PatrolWrite> {
    return { ok: false, reason: 'unknown', messageKey: 'patrols.states.notConfigured' };
  }
  async units() {
    return failure<PatrolUnit[]>('not_configured');
  }
  async list() {
    return failure<PatrolListItem[]>('not_configured');
  }
  async detail() {
    return failure<PatrolDetailData>('not_configured');
  }
  async candidates() {
    return failure<PatrolCandidate[]>('not_configured');
  }
  async setLeader(): Promise<PatrolWrite> {
    return { ok: false, reason: 'unknown', messageKey: 'patrols.states.notConfigured' };
  }
  async placeMember(): Promise<PatrolWrite> {
    return { ok: false, reason: 'unknown', messageKey: 'patrols.states.notConfigured' };
  }
}

export class SupabasePatrolsRepository implements PatrolsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async ledPatrol(): Promise<PatrolsResult<string | null>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_led_patrol');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: data === null || data === undefined ? null : String(data) };
  }

  async myMeetings(limit = 20): Promise<PatrolsResult<PatrolMeeting[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_patrol_meetings', { p_limit: limit });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        meetingId: str(row.meeting_id),
        titleAr: str(row.title_ar),
        startsAt: str(row.starts_at),
        endsAt: nullable(row.ends_at),
        place: nullable(row.place),
        myRecorded: num(row.my_recorded),
        myMembers: num(row.my_members),
        agendaCount: num(row.agenda_count),
        hasPreparation: row.has_preparation === true,
      })),
    };
  }

  async rollCall(meetingId: string): Promise<PatrolsResult<RollCallRecord[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('patrol_roll_call', { p_meeting: meetingId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    const rows = Array.isArray(body.members) ? (body.members as Record<string, unknown>[]) : [];
    return {
      ok: true,
      data: rows.map((row) => ({
        memberId: str(row.member_id),
        state: row.state === null || row.state === undefined ? null : (str(row.state) as RollCallRecord['state']),
        reason: nullable(row.reason),
      })),
    };
  }

  async saveAttendance(meetingId: string, entries: RollCallEntry[]): Promise<PatrolWrite> {
    return this.call('patrol_attendance_save', {
      p_meeting: meetingId,
      p_entries: entries.map((entry) => ({ member_id: entry.memberId, state: entry.state, reason: entry.reason })),
    });
  }

  async units(): Promise<PatrolsResult<PatrolUnit[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_patrol_units');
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

  async list(unitId: string): Promise<PatrolsResult<PatrolListItem[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('unit_patrols', { p_unit: unitId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        subunitId: str(row.subunit_id),
        code: str(row.code),
        nameAr: str(row.name_ar),
        capacity: num(row.capacity),
        isActive: row.is_active === true,
        leaderMemberId: nullable(row.leader_member_id),
        leaderName: nullable(row.leader_name),
        memberCount: num(row.member_count),
        stageId: nullable(row.stage_id),
        stageNameAr: nullable(row.stage_name_ar),
      })),
    };
  }

  async detail(subunitId: string): Promise<PatrolsResult<PatrolDetailData>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('patrol_detail', { p_subunit: subunitId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    const patrol = (body.patrol ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        patrol: {
          id: str(patrol.id),
          code: str(patrol.code),
          nameAr: str(patrol.name_ar),
          unitId: str(patrol.unit_id),
          unitNameAr: nullable(patrol.unit_name_ar),
          stageNameAr: nullable(patrol.stage_name_ar),
          capacity: num(patrol.capacity),
          isActive: patrol.is_active === true,
          leaderMemberId: nullable(patrol.leader_member_id),
          leaderName: nullable(patrol.leader_name),
        },
        members: ((body.members ?? []) as Record<string, unknown>[]).map((row) => ({
          memberId: str(row.member_id),
          scoutCode: str(row.scout_code),
          nameAr: str(row.name_ar),
          stageNameAr: str(row.stage_name_ar),
          isLeader: row.is_leader === true,
        })),
        memberCount: num(body.member_count),
        needsLeader: body.needs_leader === true,
        canManage: body.can_manage === true,
        canLead: body.can_lead === true,
      },
    };
  }

  async candidates(unitId: string): Promise<PatrolsResult<PatrolCandidate[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('unit_patrol_candidates', { p_unit: unitId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        memberId: str(row.member_id),
        scoutCode: str(row.scout_code),
        nameAr: str(row.name_ar),
        stageNameAr: str(row.stage_name_ar),
        subunitId: nullable(row.subunit_id),
        subunitNameAr: nullable(row.subunit_name_ar),
      })),
    };
  }

  private async call(fn: string, args: Record<string, unknown>): Promise<PatrolWrite> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, reason: 'unknown', messageKey: 'patrols.states.noSession' };
    const { data, error } = await db.rpc(fn, args);
    if (!error) {
      const answer = (data ?? {}) as Record<string, unknown>;
      return {
        ok: true,
        written: typeof answer.written === 'number' ? answer.written : undefined,
        corrected: typeof answer.corrected === 'number' ? answer.corrected : undefined,
      };
    }
    const problem = problemFrom(error);
    if (problem) return { ok: false, problem };
    if (error.code === '42501') return { ok: false, problem: { code: 'forbidden', params: {} } };
    if (!error.code) return { ok: false, reason: 'unknown', messageKey: 'patrols.states.error' };
    return { ok: false, problem: { code: 'error', params: {} } };
  }

  setLeader(subunitId: string, memberId: string | null): Promise<PatrolWrite> {
    return this.call('patrol_set_leader', { p_subunit: subunitId, p_member: memberId });
  }

  placeMember(memberId: string, subunitId: string | null): Promise<PatrolWrite> {
    return this.call('patrol_place_member', { p_member: memberId, p_subunit: subunitId });
  }
}

let cached: PatrolsRepository | null = null;

export function getPatrolsRepository(): PatrolsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabasePatrolsRepository(env) : new UnconfiguredPatrolsRepository();
  return cached;
}

export function setPatrolsRepository(repository: PatrolsRepository | null): void {
  cached = repository;
}
