/**
 * The leadership evaluation reads: the six indicators (0333) and the challenge bank (0334).
 *
 * Both are one call to one function, and both answer a `measured` flag rather than a zero for something nobody has
 * recorded. The screen's job is to say which of the two it is holding: a number, or a reason there is no number.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type LeadershipFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type LeadershipResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: LeadershipFailure; messageKey: string };

/** One challenge the reports recorded, with how often it came back and who met it. */
export interface ChallengeEntry {
  challenge: string;
  wording: string;
  kind: 'part' | 'meeting' | 'obstacle';
  occurrences: number;
  meetings: number;
  units: number;
  leaders: number;
  lastSeen: string | null;
  support: string | null;
}

export interface ChallengeBankData {
  period: { from: string; to: string };
  /** How the bank decided two entries are one challenge. The screen prints it: the limit belongs to the reader. */
  grouping: string;
  entries: number;
  challenges: ChallengeEntry[];
}

export interface LeadershipRepository {
  readonly isConfigured: boolean;
  challengeBank(from: string, to: string): Promise<LeadershipResult<ChallengeBankData>>;
}

const keyFor = (reason: LeadershipFailure): string =>
  reason === 'no_session'
    ? 'leadership.states.noSession'
    : reason === 'forbidden'
      ? 'leadership.states.forbidden'
      : reason === 'not_configured'
        ? 'leadership.states.notConfigured'
        : 'leadership.states.error';

function failure<T>(reason: LeadershipFailure): LeadershipResult<T> {
  return { ok: false, reason, messageKey: keyFor(reason) };
}

const str = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
const num = (value: unknown): number => Number(value ?? 0);

export class SupabaseLeadershipRepository implements LeadershipRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async challengeBank(from: string, to: string): Promise<LeadershipResult<ChallengeBankData>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure<ChallengeBankData>('no_session');
    const { data, error } = await db.rpc('challenge_bank', { p_from: from, p_to: to });
    if (error) return failure<ChallengeBankData>(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    const period = (body.period ?? {}) as Record<string, unknown>;
    const rows = Array.isArray(body.challenges) ? (body.challenges as Record<string, unknown>[]) : [];
    return {
      ok: true,
      data: {
        period: { from: str(period.from), to: str(period.to) },
        grouping: str(body.grouping),
        entries: num(body.entries),
        challenges: rows.map((row) => ({
          challenge: str(row.challenge),
          wording: str(row.wording),
          kind: (row.kind === 'meeting' || row.kind === 'obstacle' ? row.kind : 'part') as ChallengeEntry['kind'],
          occurrences: num(row.occurrences),
          meetings: num(row.meetings),
          units: num(row.units),
          leaders: num(row.leaders),
          lastSeen: row.lastSeen === null || row.lastSeen === undefined ? null : str(row.lastSeen),
          support: row.support === null || row.support === undefined ? null : str(row.support),
        })),
      },
    };
  }
}

export class UnconfiguredLeadershipRepository implements LeadershipRepository {
  readonly isConfigured = false;
  async challengeBank(): Promise<LeadershipResult<ChallengeBankData>> {
    return failure<ChallengeBankData>('not_configured');
  }
}

let cached: LeadershipRepository | null = null;

export function getLeadershipRepository(): LeadershipRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseLeadershipRepository(env) : new UnconfiguredLeadershipRepository();
  return cached;
}

/** The development harness and the tests replace the repository; production never calls this. */
export function setLeadershipRepository(repository: LeadershipRepository | null): void {
  cached = repository;
}
