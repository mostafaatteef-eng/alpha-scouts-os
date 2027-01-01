/**
 * The notifications a person has waiting: the browser side of 0277.
 *
 * The database decides what is waiting and for whom (`app.my_notifications` sweeps the caller's own conditions and
 * reads their rows); this module carries the answer through unchanged and maps each `kind` to the screen that acts on
 * it. A row never carries a sentence: `kind` plus facts go in, a locale key and a route come out.
 *
 * One rule from `docs/phase-02/NOTIFICATION_CANDIDATES.md` is enforced by the shape here: a notification whose link
 * opens a screen that refuses is a bug report, not a notification. So the route is a closed map — a `kind` this module
 * does not know draws no link at all rather than a guessed path.
 */
import { classifyFailure, type FailureKind } from '../errors';
import { currentSession } from '../supabase/session';
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type NotificationKind = 'badge_pending' | 'meeting_register_missing' | 'invoice_overdue' | 'admission_received';

export const NOTIFICATION_KINDS: NotificationKind[] = ['badge_pending', 'meeting_register_missing', 'invoice_overdue', 'admission_received'];

/** The facts a row carries. Every kind uses a subset; nothing here is a sentence. */
export interface NotificationFacts {
  member_id?: string;
  member_name?: string;
  member_code?: string;
  badge_id?: string;
  badge_name?: string;
  awarded_at?: string;
  unit_id?: string;
  unit_name?: string;
  meeting_id?: string;
  meeting_title?: string;
  starts_at?: string;
  invoice_id?: string;
  invoice_number?: string;
  due_on?: string;
  balance_minor?: number;
  days_late?: number;
  /** A role notice carries its facts here (0354, 0355): the row it is about, and the person it names. */
  application_id?: string;
  applicant_name?: string;
  reference?: string;
}

export interface NotificationRow {
  id: string;
  kind: string;
  subjectId: string | null;
  createdAt: string;
  readAt: string | null;
  facts: NotificationFacts;
}

export interface NotificationFeed { unread: number; rows: NotificationRow[] }

export type NotificationsRead<T> = { ok: true; data: T } | { ok: false; reason: FailureKind; messageKey: string };

export interface NotificationsRepository {
  readonly isConfigured: boolean;
  feed(limit?: number): Promise<NotificationsRead<NotificationFeed>>;
  markRead(id: string): Promise<NotificationsRead<boolean>>;
  markAllRead(): Promise<NotificationsRead<number>>;
}

const failure = <T>(reason: FailureKind): NotificationsRead<T> => ({
  ok: false,
  reason,
  messageKey: `notifications.states.${reason === 'no_session' ? 'noSession' : reason === 'not_configured' ? 'notConfigured' : reason}`,
});

const num = (value: unknown): number | undefined => (value === null || value === undefined ? undefined : Number(value));
const str = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

/** The payload arrives as JSON; read only the facts the screen prints, so a stray key cannot reach the DOM. */
export function factsOf(payload: unknown): NotificationFacts {
  const body = (payload ?? {}) as Record<string, unknown>;
  return {
    member_id: str(body.member_id),
    member_name: str(body.member_name),
    member_code: str(body.member_code),
    badge_id: str(body.badge_id),
    badge_name: str(body.badge_name),
    awarded_at: str(body.awarded_at),
    unit_id: str(body.unit_id),
    unit_name: str(body.unit_name),
    meeting_id: str(body.meeting_id),
    meeting_title: str(body.meeting_title),
    starts_at: str(body.starts_at),
    invoice_id: str(body.invoice_id),
    invoice_number: str(body.invoice_number),
    due_on: str(body.due_on),
    balance_minor: num(body.balance_minor),
    days_late: num(body.days_late),
    application_id: str(body.application_id),
    applicant_name: str(body.applicant_name),
    reference: str(body.reference),
  };
}

/**
 * Where a notification sends the person.
 *
 * Each path is a screen that already exists and already lists the thing: the badge queue for a badge, the register for
 * a meeting, the invoice list for a debt. A kind with no screen returns null and the row is drawn without a link —
 * which is honest, and is not the same as a link that refuses.
 */
export function notificationRoute(kind: string): string | null {
  switch (kind) {
    case 'badge_pending': return '/leader/badges';
    case 'meeting_register_missing': return '/leader/attendance';
    case 'invoice_overdue': return '/admin/finance/invoices';
    // A role notice carries the screen it was sent from (0354): the link is the one the caller passed, and this case
    // exists so the bell can point at the queue that holds the application.
    case 'admission_received': return '/admin/admissions';
    default: return null;
  }
}

/** The locale key of the sentence for a kind, and its fallback for a kind added after this build. */
export function notificationTitleKey(kind: string): string {
  return NOTIFICATION_KINDS.includes(kind as NotificationKind) ? `notifications.kind.${kind}` : 'notifications.kind.unknown';
}

export class UnconfiguredNotificationsRepository implements NotificationsRepository {
  readonly isConfigured = false;
  async feed() { return failure<NotificationFeed>('not_configured'); }
  async markRead() { return failure<boolean>('not_configured'); }
  async markAllRead() { return failure<number>('not_configured'); }
}

export class SupabaseNotificationsRepository implements NotificationsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  async feed(limit = 50): Promise<NotificationsRead<NotificationFeed>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('my_notifications', { p_limit: limit });
    if (error) return failure(classifyFailure(error));
    const body = (data ?? {}) as Record<string, unknown>;
    const rows = ((body.rows ?? []) as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      kind: String(row.kind),
      subjectId: (row.subject_id as string | null) ?? null,
      createdAt: String(row.created_at),
      readAt: (row.read_at as string | null) ?? null,
      facts: factsOf(row.payload),
    }));
    return { ok: true, data: { unread: num(body.unread) ?? 0, rows } };
  }

  async markRead(id: string): Promise<NotificationsRead<boolean>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('notification_read', { p_id: id });
    if (error) return failure(classifyFailure(error));
    return { ok: true, data: data === true };
  }

  async markAllRead(): Promise<NotificationsRead<number>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('notifications_read_all');
    if (error) return failure(classifyFailure(error));
    return { ok: true, data: num(data) ?? 0 };
  }
}

let cached: NotificationsRepository | null = null;

export function getNotificationsRepository(): NotificationsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseNotificationsRepository(env) : new UnconfiguredNotificationsRepository();
  return cached;
}

export function setNotificationsRepository(repository: NotificationsRepository | null): void {
  cached = repository;
}
