/**
 * Cancelling an activity, and what it costs.
 *
 * Two server reads and one write, all in `0128`: `activity_cancel_preview` answers what cancelling would release,
 * `activity_cancel` does the whole thing (status, roster, fees, notices, audit) in one transaction, and `activity_fees`
 * lists the charges afterwards. Nothing here decides permission or money: the functions ask `activities.update` and
 * `finance.approve` themselves, and their refusals come back as codes this module turns into sentences from the
 * locale files.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface CancelPreview {
  activityId: string;
  titleAr: string;
  status: string;
  startsAt: string;
  registered: number;
  waitlisted: number;
  charges: number;
  chargedMinor: number;
  paidMinor: number;
  openMinor: number;
  refundMinor: number;
  canCancel: boolean;
  blockers: string[];
  workflowPublished: boolean;
}

export interface CancelOutcome {
  changed: boolean;
  refundedMinor: number;
  voidedInvoices: number;
  chargesReleased: number;
  registrationsCancelled: number;
  notified: number;
}

export type CancelFailure = 'not_configured' | 'no_session' | 'refused' | 'error';

export type CancelResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: CancelFailure; code: string | null; messageKey: string };

interface PreviewRow {
  activity_id: string;
  title_ar: string;
  status: string;
  starts_at: string;
  registered: number;
  waitlisted: number;
  charges: number;
  charged_minor: number;
  paid_minor: number;
  open_minor: number;
  refund_minor: number;
  can_cancel: boolean;
  blockers: string[] | null;
  workflow_published: boolean;
}

const toPreview = (r: PreviewRow): CancelPreview => ({
  activityId: r.activity_id,
  titleAr: r.title_ar,
  status: r.status,
  startsAt: r.starts_at,
  registered: r.registered,
  waitlisted: r.waitlisted,
  charges: r.charges,
  chargedMinor: r.charged_minor,
  paidMinor: r.paid_minor,
  openMinor: r.open_minor,
  refundMinor: r.refund_minor,
  canCancel: r.can_cancel,
  blockers: r.blockers ?? [],
  workflowPublished: r.workflow_published,
});

/** The refusal codes 0128 raises, as the locale key that writes the sentence. */
const CODE_KEYS: Record<string, string> = {
  activity_not_found: 'activities.cancel.problems.activityNotFound',
  activity_cancelled: 'activities.cancel.problems.activityCancelled',
  activity_already_started: 'activities.cancel.problems.alreadyStarted',
  cancellation_not_in_workflow: 'activities.cancel.problems.notInWorkflow',
  cancellation_reason_required: 'activities.cancel.problems.reasonRequired',
  refund_needs_finance_approval: 'activities.cancel.problems.needsFinance',
  activity_has_no_fee: 'activities.cancel.problems.noFee',
  member_not_registered: 'activities.cancel.problems.notRegistered',
  fee_already_charged: 'activities.cancel.problems.alreadyCharged',
  membership_year_missing: 'activities.cancel.problems.noYear',
};

/**
 * The server's refusal arrives as `problem_code` inside the message (app.save_problem's shape) or as plain Postgres
 * text for the permission refusals. Both are mapped; anything unrecognised is shown as a generic failure rather than
 * printed raw, because a Postgres sentence is not something a scout leader should have to read.
 */
export function problemKeyFrom(message: string | null | undefined): string {
  if (!message) return 'activities.cancel.problems.generic';
  const code = Object.keys(CODE_KEYS).find((key) => message.includes(key));
  if (code) return CODE_KEYS[code];
  if (/not allowed|needs the permission/.test(message)) return 'activities.cancel.problems.notPermitted';
  return 'activities.cancel.problems.generic';
}

export interface ActivityCancellationRepository {
  readonly isConfigured: boolean;
  preview(activityId: string): Promise<CancelResult<CancelPreview>>;
  cancel(activityId: string, reason: string): Promise<CancelResult<CancelOutcome>>;
}

export class UnconfiguredCancellationRepository implements ActivityCancellationRepository {
  readonly isConfigured = false;
  async preview(): Promise<CancelResult<CancelPreview>> {
    return { ok: false, reason: 'not_configured', code: null, messageKey: 'activities.states.notConfigured' };
  }
  async cancel(): Promise<CancelResult<CancelOutcome>> {
    return { ok: false, reason: 'not_configured', code: null, messageKey: 'activities.states.notConfigured' };
  }
}

export class SupabaseCancellationRepository implements ActivityCancellationRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return data.session ? db : null;
  }

  async preview(activityId: string): Promise<CancelResult<CancelPreview>> {
    const db = await this.client();
    if (!db) return { ok: false, reason: 'no_session', code: null, messageKey: 'activities.states.noSession' };
    const { data, error } = await db.rpc('activity_cancel_preview', { p_activity: activityId });
    if (error) {
      return { ok: false, reason: 'error', code: null, messageKey: problemKeyFrom(error.message) };
    }
    return { ok: true, value: toPreview(data as PreviewRow) };
  }

  async cancel(activityId: string, reason: string): Promise<CancelResult<CancelOutcome>> {
    const db = await this.client();
    if (!db) return { ok: false, reason: 'no_session', code: null, messageKey: 'activities.states.noSession' };
    const { data, error } = await db.rpc('activity_cancel', { p_activity: activityId, p_reason: reason });
    if (error) {
      return { ok: false, reason: 'refused', code: null, messageKey: problemKeyFrom(error.message) };
    }
    const row = data as {
      changed: boolean;
      refunded_minor: number;
      voided_invoices: number;
      charges_released: number;
      registrations_cancelled: number;
      notified: number;
    };
    return {
      ok: true,
      value: {
        changed: row.changed,
        refundedMinor: row.refunded_minor,
        voidedInvoices: row.voided_invoices,
        chargesReleased: row.charges_released,
        registrationsCancelled: row.registrations_cancelled,
        notified: row.notified,
      },
    };
  }
}

let cached: ActivityCancellationRepository | null = null;

export function getCancellationRepository(): ActivityCancellationRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseCancellationRepository(env) : new UnconfiguredCancellationRepository();
  return cached;
}

/** Test seam, the same shape the activities repository uses. */
export function setCancellationRepository(repository: ActivityCancellationRepository | null): void {
  cached = repository;
}
