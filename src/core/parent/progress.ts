/**
 * A child's badges and what he said about the meetings he attended (0404).
 *
 * The read takes the child's id and the database decides whether the caller is his guardian: the function behind it
 * joins `member_guardians` to the signed-in account and raises 42501 for anybody else. This layer does not check that
 * itself — a check in the browser is a check the browser can skip.
 *
 * A value the data does not have is `null`, never a zero. No badge yet is not "zero badges"; an answer never written is
 * not a zero score, and the screen says «غير معروف» for both.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface ChildBadge {
  badgeId: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  awardedAt: string | null;
  evidence: string | null;
}

export interface ChildEvaluation {
  meetingId: string;
  titleAr: string;
  startsAt: string;
  satisfaction: number | null;
  gained: number | null;
  note: string | null;
  answeredAt: string | null;
}

export interface ChildProgress {
  memberId: string;
  name: string;
  scoutCode: string | null;
  unitNameAr: string | null;
  badges: ChildBadge[];
  badgesPending: number | null;
  evaluations: ChildEvaluation[];
}

export type ProgressResult =
  | { ok: true; data: ChildProgress }
  | { ok: false; reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'; messageKey: string };

export interface ParentProgressRepository {
  readonly isConfigured: boolean;
  progress(memberId: string): Promise<ProgressResult>;
}

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const nullable = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);
const num = (value: unknown) => (typeof value === 'number' ? value : null);

class SupabaseParentProgressRepository implements ParentProgressRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async progress(memberId: string): Promise<ProgressResult> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return { ok: false, reason: 'no_session', messageKey: 'parent.states.no_session' };
    const { data, error } = await db.rpc('guardian_child_progress', { p_member: memberId, p_limit: 20 });
    if (error) {
      return error.code === '42501'
        ? { ok: false, reason: 'forbidden', messageKey: 'parent.states.forbidden' }
        : { ok: false, reason: 'error', messageKey: 'parent.states.error' };
    }
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        memberId: str(body.member_id),
        name: str(body.name),
        scoutCode: nullable(body.scout_code),
        unitNameAr: nullable(body.unit_name_ar),
        badgesPending: num(body.badges_pending),
        badges: ((body.badges ?? []) as Record<string, unknown>[]).map((row) => ({
          badgeId: str(row.badge_id),
          code: str(row.code),
          nameAr: str(row.name_ar),
          nameEn: nullable(row.name_en),
          awardedAt: nullable(row.awarded_at),
          evidence: nullable(row.evidence),
        })),
        evaluations: ((body.evaluations ?? []) as Record<string, unknown>[]).map((row) => ({
          meetingId: str(row.meeting_id),
          titleAr: str(row.title_ar),
          startsAt: str(row.starts_at),
          satisfaction: num(row.satisfaction),
          gained: num(row.gained),
          note: nullable(row.note),
          answeredAt: nullable(row.answered_at),
        })),
      },
    };
  }
}

class UnconfiguredParentProgressRepository implements ParentProgressRepository {
  readonly isConfigured = false;
  async progress(): Promise<ProgressResult> {
    return { ok: false, reason: 'not_configured', messageKey: 'parent.states.not_configured' };
  }
}

let cached: ParentProgressRepository | null = null;

export function getParentProgressRepository(): ParentProgressRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseParentProgressRepository(env) : new UnconfiguredParentProgressRepository();
  return cached;
}

export function setParentProgressRepository(repository: ParentProgressRepository | null): void {
  cached = repository;
}
