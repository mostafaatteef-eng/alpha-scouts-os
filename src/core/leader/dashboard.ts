/**
 * The unit leader's dashboard read.
 *
 * `app.my_leader_dashboard()` (0231) returns one object per unit the caller holds authority over — the units come from
 * `app.my_permitted_units`, so this layer never filters by unit and never asks for one. A leader of two units gets two
 * entries; an account with no unit gets an empty list, which is a real answer and not an error.
 *
 * A figure the database could not compute arrives as `null` and stays `null` here: a unit that has held no meeting has
 * no attendance rate, and turning that into 0 would put "nobody comes" on a leader's screen when the truth is "nothing
 * has happened yet".
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import type { MemberPortalRead } from '../member/portal';

export interface LeaderMeeting {
  meetingId: string;
  titleAr: string;
  startsAt: string;
  /** Present on the last meeting only. */
  attended: number | null;
  expected: number | null;
  rate: number | null;
  place: string | null;
}

export interface FollowUpRow {
  memberId: string;
  name: string;
  scoutCode: string;
  absentLast: boolean;
  rate6: number | null;
}

export interface LeaderUnit {
  unitId: string;
  unitCode: string;
  unitNameAr: string;
  membersActive: number;
  lastMeeting: LeaderMeeting | null;
  rate6: number | null;
  badgesMonth: number;
  pending: { badges: number; service: number };
  nextMeeting: LeaderMeeting | null;
  needsFollowUp: FollowUpRow[];
}

export interface LeaderDashboardRepository {
  readonly isConfigured: boolean;
  load(): Promise<MemberPortalRead<LeaderUnit[]>>;
}

const failure = (reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): MemberPortalRead<never> => ({
  ok: false,
  reason,
  messageKey: `leaderCentre.states.${reason}`,
});

type Row = Record<string, unknown>;
const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const textOrNull = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

function toMeeting(v: unknown): LeaderMeeting | null {
  const row = (v ?? null) as Row | null;
  if (!row || !row.meeting_id) return null;
  return {
    meetingId: text(row.meeting_id),
    titleAr: text(row.title_ar),
    startsAt: text(row.starts_at),
    attended: numOrNull(row.attended),
    expected: numOrNull(row.expected),
    rate: numOrNull(row.rate),
    place: textOrNull(row.place),
  };
}

function toUnit(row: Row): LeaderUnit {
  const pending = (row.pending ?? {}) as Row;
  return {
    unitId: text(row.unit_id),
    unitCode: text(row.unit_code),
    unitNameAr: text(row.unit_name_ar),
    membersActive: num(row.members_active),
    lastMeeting: toMeeting(row.last_meeting),
    rate6: numOrNull(row.rate_6),
    badgesMonth: num(row.badges_month),
    pending: { badges: num(pending.badges), service: num(pending.service) },
    nextMeeting: toMeeting(row.next_meeting),
    needsFollowUp: Array.isArray(row.needs_follow_up)
      ? (row.needs_follow_up as Row[]).map((r) => ({
          memberId: text(r.member_id),
          name: text(r.name),
          scoutCode: text(r.scout_code),
          absentLast: r.absent_last === true,
          rate6: numOrNull(r.rate_6),
        }))
      : [],
  };
}

export class UnconfiguredLeaderDashboardRepository implements LeaderDashboardRepository {
  readonly isConfigured = false;
  async load() { return failure('not_configured'); }
}

export class SupabaseLeaderDashboardRepository implements LeaderDashboardRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async load(): Promise<MemberPortalRead<LeaderUnit[]>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return failure('no_session');
    const { data, error } = await db.rpc('my_leader_dashboard');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as { units?: unknown };
    return { ok: true, data: Array.isArray(body.units) ? (body.units as Row[]).map(toUnit) : [] };
  }
}

let cached: LeaderDashboardRepository | null = null;

export function getLeaderDashboardRepository(): LeaderDashboardRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseLeaderDashboardRepository(env) : new UnconfiguredLeaderDashboardRepository();
  return cached;
}

export function setLeaderDashboardRepository(repository: LeaderDashboardRepository | null): void {
  cached = repository;
}
