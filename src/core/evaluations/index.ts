/**
 * The member's evaluation of a meeting he attended: what he still owes an answer for, and the answer itself.
 *
 * Two rules live in the database and this layer does not repeat them:
 *
 *  * **who may answer** — `app.submit_meeting_evaluation` (0359) resolves the member from `app.current_user_id()` and
 *    accepts an answer only from someone marked present or late at that meeting, so the screen never sends a member id
 *    and has no way to answer for somebody else;
 *  * **when** — the window is `app.evaluation_window_days()`, counted from the meeting's start, and `app.my_pending_evaluations`
 *    returns only what is still open. The screen prints the closing date it was given instead of computing one.
 *
 * A second answer replaces the first (`on conflict (meeting_id, member_id)`), which is what the member expects: he is
 * correcting himself, not adding a second opinion.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface PendingEvaluation {
  meetingId: string;
  titleAr: string;
  /** ISO timestamp of the meeting. */
  startsAt: string;
  /** ISO timestamp of the last moment an answer is accepted. */
  closesAt: string;
}

/** The two scales the database accepts, in the order the form offers them: 1 is the lowest, 5 the highest. */
export const SCALE = [1, 2, 3, 4, 5] as const;

export type EvaluationResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: 'not_configured' | 'no_session' | 'error'; messageKey: string };

export interface EvaluationsRepository {
  readonly isConfigured: boolean;
  /** What the caller attended and has not rated, newest meeting first. Empty is an answer, not a failure. */
  pending(): Promise<EvaluationResult<PendingEvaluation[]>>;
  /** Records one answer. The id it returns is the evaluation row; the screen only needs to know it landed. */
  submit(meetingId: string, satisfaction: number, gained: number, note: string): Promise<EvaluationResult<string>>;
}

const failure = <T>(reason: 'not_configured' | 'no_session' | 'error'): EvaluationResult<T> =>
  ({ ok: false, reason, messageKey: `evaluations.states.${reason}` });

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export class UnconfiguredEvaluationsRepository implements EvaluationsRepository {
  readonly isConfigured = false;
  async pending() { return failure<PendingEvaluation[]>('not_configured'); }
  async submit() { return failure<string>('not_configured'); }
}

export class SupabaseEvaluationsRepository implements EvaluationsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    return { db, signedIn: Boolean(session) };
  }

  async pending(): Promise<EvaluationResult<PendingEvaluation[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_pending_evaluations');
    if (error) return failure('error');
    const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
    return {
      ok: true,
      data: rows.map((row) => ({
        meetingId: text(row.meeting),
        titleAr: text(row.titleAr),
        startsAt: text(row.startsAt),
        closesAt: text(row.closesAt),
      })),
    };
  }

  async submit(meetingId: string, satisfaction: number, gained: number, note: string): Promise<EvaluationResult<string>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('submit_meeting_evaluation', {
      p_meeting: meetingId,
      p_satisfaction: satisfaction,
      p_gained: gained,
      p_note: note.trim() === '' ? null : note.trim(),
    });
    if (error) return failure('error');
    return { ok: true, data: text(data) };
  }
}

let cached: EvaluationsRepository | null = null;

export function getEvaluationsRepository(): EvaluationsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseEvaluationsRepository(env) : new UnconfiguredEvaluationsRepository();
  return cached;
}

export function setEvaluationsRepository(repository: EvaluationsRepository | null): void {
  cached = repository;
}
