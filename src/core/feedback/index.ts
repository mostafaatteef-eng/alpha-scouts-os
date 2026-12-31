/**
 * The members' evaluation of a meeting (0336), and the administration's read of it.
 *
 * Two audiences, two shapes: the form is opened by a member with no account and only a token, so nothing here ever asks
 * for a session on that path; the summary and the link are staff reads and do. A refusal is a code, and the words live
 * in the locales, the same rule the rest of the product keeps.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type FeedbackFailure =
  | 'not_configured'
  | 'no_session'
  | 'forbidden'
  | 'unknown_link'
  | 'closed'
  /** The meeting the screen was opened for is not there: a wrong id, not a failed read. */
  | 'not_found'
  | 'error';

export type FeedbackResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: FeedbackFailure; messageKey: string };

/** The five items, in the order the owner named them. One scale for all five: 1 to 5. */
export const FEEDBACK_ITEMS = ['clarity', 'usefulness', 'timekeeping', 'heard', 'overall'] as const;
export type FeedbackItem = (typeof FEEDBACK_ITEMS)[number];
export type FeedbackAnswers = Record<FeedbackItem, number>;

export interface FeedbackForm {
  meetingTitle: string;
  startsAt: string | null;
  closed: boolean;
}

export interface FeedbackSummary {
  meeting: string;
  attendees: number;
  responses: number;
  /** Fewer than five answers: the screen says so instead of printing a confident average. */
  smallSample: boolean;
  averages: Record<FeedbackItem, number> | null;
  weakest: FeedbackItem | null;
}

const keyFor = (reason: FeedbackFailure): string => {
  switch (reason) {
    case 'no_session':
      return 'feedback.states.noSession';
    case 'forbidden':
      return 'feedback.states.forbidden';
    case 'not_configured':
      return 'feedback.states.notConfigured';
    case 'unknown_link':
      return 'feedback.states.unknownLink';
    case 'closed':
      return 'feedback.states.closed';
    case 'not_found':
      return 'feedback.states.meetingNotFound';
    default:
      return 'feedback.states.error';
  }
};

const failure = <T>(reason: FeedbackFailure): FeedbackResult<T> => ({ ok: false, reason, messageKey: keyFor(reason) });

const str = (value: unknown): string => (value === null || value === undefined ? '' : String(value));
const num = (value: unknown): number => Number(value ?? 0);

/** The Postgres error a function raises for a bad token or a closed link, read as the two reasons they are. */
/** A refused staff read: 22023 is the meeting not existing, 42501 is not being allowed to see it. */
const reasonFromCode = (code: string | undefined): FeedbackFailure =>
  code === '22023' ? 'not_found' : code === '42501' ? 'forbidden' : 'error';

const reasonFromMessage = (message: string | undefined): FeedbackFailure =>
  message?.includes('unknown link') ? 'unknown_link' : message?.includes('closed') ? 'closed' : 'error';

export interface FeedbackRepository {
  readonly isConfigured: boolean;
  /** The form, by token alone. No session is read on this path, by design. */
  open(token: string): Promise<FeedbackResult<FeedbackForm>>;
  submit(token: string, answers: FeedbackAnswers, comment: string): Promise<FeedbackResult<true>>;
  link(meetingId: string): Promise<FeedbackResult<{ token: string; closed: boolean }>>;
  summary(meetingId: string): Promise<FeedbackResult<FeedbackSummary>>;
}

export class SupabaseFeedbackRepository implements FeedbackRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async open(token: string): Promise<FeedbackResult<FeedbackForm>> {
    const db = getSupabaseClient(this.env);
    const { data, error } = await db.rpc('meeting_feedback_open', { p_token: token });
    if (error) return failure<FeedbackForm>(reasonFromMessage(error.message));
    const body = (data ?? null) as Record<string, unknown> | null;
    if (!body || !body.meetingTitle) return failure<FeedbackForm>('unknown_link');
    return {
      ok: true,
      data: {
        meetingTitle: str(body.meetingTitle),
        startsAt: body.startsAt === null || body.startsAt === undefined ? null : str(body.startsAt),
        closed: Boolean(body.closed),
      },
    };
  }

  async submit(token: string, answers: FeedbackAnswers, comment: string): Promise<FeedbackResult<true>> {
    const db = getSupabaseClient(this.env);
    const { error } = await db.rpc('meeting_feedback_submit', {
      p_token: token,
      p_clarity: answers.clarity,
      p_usefulness: answers.usefulness,
      p_timekeeping: answers.timekeeping,
      p_heard: answers.heard,
      p_overall: answers.overall,
      p_comment: comment.trim() === '' ? null : comment.trim(),
    });
    if (error) return failure<true>(reasonFromMessage(error.message));
    return { ok: true, data: true };
  }

  private async staffClient() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async link(meetingId: string): Promise<FeedbackResult<{ token: string; closed: boolean }>> {
    const { db, signedIn } = await this.staffClient();
    if (!signedIn) return failure<{ token: string; closed: boolean }>('no_session');
    const { data, error } = await db.rpc('meeting_feedback_link', { p_meeting: meetingId });
    if (error) return failure<{ token: string; closed: boolean }>(reasonFromCode(error.code));
    const body = (data ?? {}) as Record<string, unknown>;
    return { ok: true, data: { token: str(body.token), closed: Boolean(body.closed) } };
  }

  async summary(meetingId: string): Promise<FeedbackResult<FeedbackSummary>> {
    const { db, signedIn } = await this.staffClient();
    if (!signedIn) return failure<FeedbackSummary>('no_session');
    const { data, error } = await db.rpc('meeting_feedback_summary', { p_meeting: meetingId });
    if (error) return failure<FeedbackSummary>(reasonFromCode(error.code));
    const body = (data ?? {}) as Record<string, unknown>;
    const averages = body.averages as Record<string, unknown> | null | undefined;
    const weakest = str(body.weakest);
    return {
      ok: true,
      data: {
        meeting: str(body.meeting),
        attendees: num(body.attendees),
        responses: num(body.responses),
        smallSample: Boolean(body.smallSample),
        averages: averages
          ? {
              clarity: num(averages.clarity),
              usefulness: num(averages.usefulness),
              timekeeping: num(averages.timekeeping),
              heard: num(averages.heard),
              overall: num(averages.overall),
            }
          : null,
        weakest: (FEEDBACK_ITEMS as readonly string[]).includes(weakest) ? (weakest as FeedbackItem) : null,
      },
    };
  }
}

export class UnconfiguredFeedbackRepository implements FeedbackRepository {
  readonly isConfigured = false;
  async open(): Promise<FeedbackResult<FeedbackForm>> {
    return failure<FeedbackForm>('not_configured');
  }
  async submit(): Promise<FeedbackResult<true>> {
    return failure<true>('not_configured');
  }
  async link(): Promise<FeedbackResult<{ token: string; closed: boolean }>> {
    return failure<{ token: string; closed: boolean }>('not_configured');
  }
  async summary(): Promise<FeedbackResult<FeedbackSummary>> {
    return failure<FeedbackSummary>('not_configured');
  }
}

let cached: FeedbackRepository | null = null;

export function getFeedbackRepository(): FeedbackRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseFeedbackRepository(env) : new UnconfiguredFeedbackRepository();
  return cached;
}

/** The tests replace the repository; production never calls this. */
export function setFeedbackRepository(repository: FeedbackRepository | null): void {
  cached = repository;
}

/** The link a member opens: the site's own address, with the token in the hash route. */
export function feedbackUrl(token: string): string {
  const base = typeof window === 'undefined' ? '' : `${window.location.origin}${window.location.pathname}`;
  return `${base}#/feedback/${token}`;
}
