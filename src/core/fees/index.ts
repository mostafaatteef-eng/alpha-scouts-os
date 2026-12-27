/**
 * Subscriptions, invoices, payments and arrears: the browser side of M13.
 *
 * The database holds every rule and every number (0096–0099); this module carries them through unchanged. A refusal
 * arrives as a code with its parameters (`app.save_problem`), and the screen writes the sentence from the locales — so
 * a rule is changed in one place and a wording change is never a migration.
 *
 * Money crosses this boundary as an **integer number of piastres** (`amount_minor`), exactly as the database stores it.
 * Nothing here divides by 100: `formatMoneyMinor` does that once, for display.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type InvoiceState = 'issued' | 'partly_paid' | 'paid' | 'void';
export const INVOICE_STATES: InvoiceState[] = ['issued', 'partly_paid', 'paid', 'void'];

export type PaymentMethod = 'cash' | 'transfer' | 'wallet';
export const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'transfer', 'wallet'];

export interface FeesYear {
  id: string; code: string; startsOn: string; endsOn: string; isCurrent: boolean;
  plans: number; subscribed: number; dueMinor: number; collectedMinor: number;
}

export interface FeesPlan {
  id: string; code: string; nameAr: string; nameEn: string | null; stageId: string | null; stageNameAr: string | null;
  amountMinor: number; instalments: number; dueOn: string; isActive: boolean; notes: string | null;
  subscribers: number; invoicedMinor: number; collectedMinor: number;
}

export interface FeesMember {
  id: string; code: string; name: string; unitId: string | null; unitName: string | null; stageName: string | null;
  subscriptionId: string | null; planName: string | null; amountMinor: number | null; invoiced: boolean; paidMinor: number;
}

export interface FeesInvoiceRow {
  id: string; serial: number; number: string; memberId: string; code: string; name: string; kind: string;
  totalMinor: number; creditsMinor: number; paidMinor: number; balanceMinor: number;
  state: InvoiceState; issuedOn: string; dueOn: string;
}

export interface FeesInvoiceLine { description: string; amountMinor: number; reason: string | null }

export interface FeesInvoicePayment {
  id: string; amountMinor: number; method: PaymentMethod; reference: string | null; receivedOn: string;
  reversed: boolean; reversalReason: string | null; receiptSerial: number | null;
}

export interface FeesInvoiceCredit { id: string; amountMinor: number; reason: string; at: string }

export interface FeesInvoiceDetail {
  invoice: {
    id: string; serial: number; number: string; kind: string; state: InvoiceState;
    totalMinor: number; balanceMinor: number; issuedOn: string; dueOn: string; voidReason: string | null;
    memberId: string; code: string; name: string; yearCode: string;
  };
  lines: FeesInvoiceLine[];
  payments: FeesInvoicePayment[];
  credits: FeesInvoiceCredit[];
  can: { pay: boolean; reverse: boolean; credit: boolean; void: boolean };
}

export interface FeesArrear {
  memberId: string; code: string; name: string; stageName: string | null; unitName: string | null;
  dueMinor: number; paidMinor: number; balanceMinor: number; oldestDue: string | null; daysLate: number;
}

export interface FeesStageArrears {
  stageName: string; members: number; dueMinor: number; paidMinor: number; balanceMinor: number; overdueMembers: number;
}

export interface FeesCapabilities { view: boolean; create: boolean; update: boolean; approve: boolean; export: boolean }

export const NO_FEES_CAPABILITIES: FeesCapabilities = {
  view: false, create: false, update: false, approve: false, export: false,
};

/** A refusal as the database writes it: a code, and the values the sentence needs. */
export interface FeesProblem { code: string; params: Record<string, string> }

export type FeesFailure = 'not_configured' | 'no_session' | 'forbidden' | 'unknown';
export type FeesRead<T> = { ok: true; data: T } | { ok: false; reason: FeesFailure; messageKey: string };
export type FeesWrite<T = void> = { ok: true; data: T } | { ok: false; problem: FeesProblem };

export interface YearInput { id: string; code: string; startsOn: string; endsOn: string; isCurrent: boolean; notes: string }

export interface PlanInput {
  id: string; code: string; nameAr: string; nameEn: string; stageId: string;
  amountMinor: string; instalments: string; dueOn: string; notes: string; isActive: boolean;
}

export interface SubscriptionInput {
  membershipYearId: string; planId: string; discountMinor: string; discountReason: string;
  state: 'active' | 'cancelled' | 'waived';
}

export interface PaymentInput { amountMinor: string; method: PaymentMethod; reference: string; receivedOn: string }

export interface FeesRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<FeesRead<FeesCapabilities>>;
  years(): Promise<FeesRead<FeesYear[]>>;
  plans(yearId: string): Promise<FeesRead<FeesPlan[]>>;
  members(yearId: string, search: string): Promise<FeesRead<FeesMember[]>>;
  invoices(yearId: string, state: InvoiceState | null): Promise<FeesRead<FeesInvoiceRow[]>>;
  invoice(invoiceId: string): Promise<FeesRead<FeesInvoiceDetail>>;
  arrears(yearId: string): Promise<FeesRead<FeesArrear[]>>;
  arrearsByStage(yearId: string): Promise<FeesRead<FeesStageArrears[]>>;
  saveYear(input: YearInput): Promise<FeesWrite<string>>;
  savePlan(input: PlanInput): Promise<FeesWrite<string>>;
  saveSubscription(memberId: string, input: SubscriptionInput): Promise<FeesWrite<string>>;
  issueInvoice(subscriptionId: string): Promise<FeesWrite<string>>;
  voidInvoice(invoiceId: string, reason: string): Promise<FeesWrite>;
  addCredit(invoiceId: string, amountMinor: string, reason: string): Promise<FeesWrite>;
  recordPayment(invoiceId: string, input: PaymentInput): Promise<FeesWrite<{ receiptSerial: number; balanceAfterMinor: number }>>;
  reversePayment(paymentId: string, reason: string): Promise<FeesWrite>;
}

const failure = <T>(reason: FeesFailure): FeesRead<T> => ({
  ok: false,
  reason,
  messageKey: `fees.states.${reason === 'no_session' ? 'noSession' : reason === 'not_configured' ? 'notConfigured' : reason}`,
});

/** Today in Cairo as `YYYY-MM-DD` — the day a payment is dated by default (AGENTS.md §7). */
export function cairoToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export class UnconfiguredFeesRepository implements FeesRepository {
  readonly isConfigured = false;
  async capabilities() { return failure<FeesCapabilities>('not_configured'); }
  async years() { return failure<FeesYear[]>('not_configured'); }
  async plans() { return failure<FeesPlan[]>('not_configured'); }
  async members() { return failure<FeesMember[]>('not_configured'); }
  async invoices() { return failure<FeesInvoiceRow[]>('not_configured'); }
  async invoice() { return failure<FeesInvoiceDetail>('not_configured'); }
  async arrears() { return failure<FeesArrear[]>('not_configured'); }
  async arrearsByStage() { return failure<FeesStageArrears[]>('not_configured'); }
  async saveYear(): Promise<FeesWrite<string>> { return { ok: false, problem: { code: 'not_configured', params: {} } }; }
  async savePlan(): Promise<FeesWrite<string>> { return { ok: false, problem: { code: 'not_configured', params: {} } }; }
  async saveSubscription(): Promise<FeesWrite<string>> { return { ok: false, problem: { code: 'not_configured', params: {} } }; }
  async issueInvoice(): Promise<FeesWrite<string>> { return { ok: false, problem: { code: 'not_configured', params: {} } }; }
  async voidInvoice(): Promise<FeesWrite> { return { ok: false, problem: { code: 'not_configured', params: {} } }; }
  async addCredit(): Promise<FeesWrite> { return { ok: false, problem: { code: 'not_configured', params: {} } }; }
  async recordPayment() { return { ok: false as const, problem: { code: 'not_configured', params: {} } }; }
  async reversePayment(): Promise<FeesWrite> { return { ok: false, problem: { code: 'not_configured', params: {} } }; }
}

const num = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));
const numOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

export class SupabaseFeesRepository implements FeesRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const { data } = await db.auth.getSession();
    if (!data.session) return { db, signedIn: false };
    // The organization is read once per session by the client; the fees reads do not need it, but the call keeps the
    // shape identical to every other module's repository and fails early on a misconfigured project.
    await getOrganizationInFlight(db, data.session.user.id);
    return { db, signedIn: true };
  }

  async capabilities(): Promise<FeesRead<FeesCapabilities>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('fees_capabilities');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        view: body.view === true, create: body.create === true, update: body.update === true,
        approve: body.approve === true, export: body.export === true,
      },
    };
  }

  async years(): Promise<FeesRead<FeesYear[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('fees_years');
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.year_id), code: String(row.code), startsOn: String(row.starts_on),
        endsOn: String(row.ends_on), isCurrent: row.is_current === true,
        plans: num(row.plans), subscribed: num(row.subscribed),
        dueMinor: num(row.due_minor), collectedMinor: num(row.collected_minor),
      })),
    };
  }

  async plans(yearId: string): Promise<FeesRead<FeesPlan[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('fees_plans', { p_year: yearId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.plan_id), code: String(row.code), nameAr: String(row.name_ar),
        nameEn: (row.name_en as string | null) ?? null, stageId: (row.stage_id as string | null) ?? null,
        stageNameAr: (row.stage_name_ar as string | null) ?? null, amountMinor: num(row.amount_minor),
        instalments: num(row.instalments_allowed), dueOn: String(row.due_on), isActive: row.is_active === true,
        notes: (row.notes as string | null) ?? null, subscribers: num(row.subscribers),
        invoicedMinor: num(row.invoiced_minor), collectedMinor: num(row.collected_minor),
      })),
    };
  }

  async members(yearId: string, search: string): Promise<FeesRead<FeesMember[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('fees_members', {
      p_year: yearId, p_search: search.trim() === '' ? null : search.trim(), p_limit: 200,
    });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.member_id), code: String(row.scout_code), name: String(row.member_name),
        unitId: (row.unit_id as string | null) ?? null, unitName: (row.unit_name_ar as string | null) ?? null,
        stageName: (row.stage_name_ar as string | null) ?? null,
        subscriptionId: (row.subscription_id as string | null) ?? null,
        planName: (row.plan_name as string | null) ?? null, amountMinor: numOrNull(row.amount_minor),
        invoiced: row.invoiced === true, paidMinor: num(row.paid_minor),
      })),
    };
  }

  async invoices(yearId: string, state: InvoiceState | null): Promise<FeesRead<FeesInvoiceRow[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('fees_invoices', { p_year: yearId, p_state: state, p_limit: 200 });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        id: String(row.invoice_id), serial: num(row.serial), number: String(row.number),
        memberId: String(row.member_id), code: String(row.scout_code), name: String(row.member_name),
        kind: String(row.kind), totalMinor: num(row.total_minor), creditsMinor: num(row.credits_minor),
        paidMinor: num(row.paid_minor), balanceMinor: num(row.balance_minor),
        state: row.state as InvoiceState, issuedOn: String(row.issued_on), dueOn: String(row.due_on),
      })),
    };
  }

  async invoice(invoiceId: string): Promise<FeesRead<FeesInvoiceDetail>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('fees_invoice', { p_invoice: invoiceId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    const body = (data ?? {}) as Record<string, unknown>;
    const head = (body.invoice ?? {}) as Record<string, unknown>;
    const can = (body.can ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        invoice: {
          id: String(head.id), serial: num(head.serial), number: String(head.number), kind: String(head.kind),
          state: head.state as InvoiceState, totalMinor: num(head.total_minor), balanceMinor: num(head.balance_minor),
          issuedOn: String(head.issued_on), dueOn: String(head.due_on),
          voidReason: (head.void_reason as string | null) ?? null, memberId: String(head.member_id),
          code: String(head.scout_code), name: String(head.member_name), yearCode: String(head.year_code),
        },
        lines: ((body.lines ?? []) as Record<string, unknown>[]).map((row) => ({
          description: String(row.description), amountMinor: num(row.amount_minor),
          reason: (row.reason as string | null) ?? null,
        })),
        payments: ((body.payments ?? []) as Record<string, unknown>[]).map((row) => ({
          id: String(row.id), amountMinor: num(row.amount_minor), method: row.method as PaymentMethod,
          reference: (row.reference as string | null) ?? null, receivedOn: String(row.received_on),
          reversed: row.reversed === true, reversalReason: (row.reversal_reason as string | null) ?? null,
          receiptSerial: numOrNull(row.receipt_serial),
        })),
        credits: ((body.credits ?? []) as Record<string, unknown>[]).map((row) => ({
          id: String(row.id), amountMinor: num(row.amount_minor), reason: String(row.reason), at: String(row.at),
        })),
        can: { pay: can.pay === true, reverse: can.reverse === true, credit: can.credit === true, void: can.void === true },
      },
    };
  }

  async arrears(yearId: string): Promise<FeesRead<FeesArrear[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('fees_arrears', { p_year: yearId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        memberId: String(row.member_id), code: String(row.scout_code), name: String(row.member_name),
        stageName: (row.stage_name_ar as string | null) ?? null, unitName: (row.unit_name_ar as string | null) ?? null,
        dueMinor: num(row.due_minor), paidMinor: num(row.paid_minor), balanceMinor: num(row.balance_minor),
        oldestDue: (row.oldest_due as string | null) ?? null, daysLate: num(row.days_late),
      })),
    };
  }

  async arrearsByStage(yearId: string): Promise<FeesRead<FeesStageArrears[]>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure('no_session');
    const { data, error } = await db.rpc('fees_arrears_by_stage', { p_year: yearId });
    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unknown');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        stageName: String(row.stage_name_ar), members: num(row.members), dueMinor: num(row.due_minor),
        paidMinor: num(row.paid_minor), balanceMinor: num(row.balance_minor), overdueMembers: num(row.overdue_members),
      })),
    };
  }

  /**
   * One refusal shape for every write: `22023` is a rule (`app.save_problem`), `42501` is the permission, and a request
   * with no SQLSTATE never reached the database — the screen says the outcome is unknown rather than guessing.
   */
  private async call<T>(fn: string, args: Record<string, unknown>): Promise<FeesWrite<T>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return { ok: false, problem: { code: 'no_session', params: {} } };
    const { data, error } = await db.rpc(fn, args);
    if (!error) return { ok: true, data: data as T };
    if (error.code === '42501') return { ok: false, problem: { code: 'forbidden', params: {} } };
    if (error.code === '22023') {
      let params: Record<string, string> = {};
      try {
        params = (JSON.parse(error.details ?? '{}') as Record<string, string>) ?? {};
      } catch {
        params = {};
      }
      return { ok: false, problem: { code: error.message, params } };
    }
    if (!error.code) return { ok: false, problem: { code: 'unknown', params: {} } };
    return { ok: false, problem: { code: 'error', params: {} } };
  }

  saveYear(input: YearInput): Promise<FeesWrite<string>> {
    return this.call<string>('fees_year_save', {
      p_payload: {
        id: input.id === '' ? null : input.id,
        code: input.code,
        starts_on: input.startsOn,
        ends_on: input.endsOn,
        is_current: input.isCurrent,
        notes: input.notes,
      },
    });
  }

  savePlan(input: PlanInput): Promise<FeesWrite<string>> {
    return this.call<string>('fees_plan_save', {
      p_payload: {
        id: input.id === '' ? null : input.id,
        code: input.code,
        name_ar: input.nameAr,
        name_en: input.nameEn,
        stage_id: input.stageId === '' ? null : input.stageId,
        amount_minor: input.amountMinor,
        instalments_allowed: input.instalments,
        due_on: input.dueOn,
        notes: input.notes,
        is_active: input.isActive,
      },
    });
  }

  saveSubscription(memberId: string, input: SubscriptionInput): Promise<FeesWrite<string>> {
    return this.call<string>('fees_subscription_save', {
      p_member: memberId,
      p_payload: {
        membership_year_id: input.membershipYearId,
        plan_id: input.planId,
        discount_minor: input.discountMinor === '' ? '0' : input.discountMinor,
        discount_reason: input.discountReason,
        state: input.state,
      },
    });
  }

  issueInvoice(subscriptionId: string): Promise<FeesWrite<string>> {
    return this.call<string>('fees_invoice_issue', { p_subscription: subscriptionId });
  }

  voidInvoice(invoiceId: string, reason: string): Promise<FeesWrite> {
    return this.call<void>('fees_invoice_void', { p_invoice: invoiceId, p_reason: reason });
  }

  addCredit(invoiceId: string, amountMinor: string, reason: string): Promise<FeesWrite> {
    return this.call<void>('fees_credit_add', { p_invoice: invoiceId, p_amount: amountMinor, p_reason: reason });
  }

  async recordPayment(invoiceId: string, input: PaymentInput) {
    const result = await this.call<{ receipt_serial: number; balance_after_minor: number }>('fees_payment_record', {
      p_invoice: invoiceId,
      p_payload: {
        amount_minor: input.amountMinor,
        method: input.method,
        reference: input.reference,
        received_on: input.receivedOn === '' ? null : input.receivedOn,
      },
    });
    if (!result.ok) return result;
    return {
      ok: true as const,
      data: {
        receiptSerial: num(result.data?.receipt_serial),
        balanceAfterMinor: num(result.data?.balance_after_minor),
      },
    };
  }

  reversePayment(paymentId: string, reason: string): Promise<FeesWrite> {
    return this.call<void>('fees_payment_reverse', { p_payment: paymentId, p_reason: reason });
  }
}

let cached: FeesRepository | null = null;

export function getFeesRepository(): FeesRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseFeesRepository(env) : new UnconfiguredFeesRepository();
  return cached;
}

export function setFeesRepository(repository: FeesRepository | null): void {
  cached = repository;
}

/**
 * "250" or "250.5" EGP, typed by a person, as the integer piastres the database stores.
 *
 * Returns null when the text is not a plain amount: a screen that silently turned "12,5" into 125 piastres would be
 * inventing money. The database refuses a non-integer too (`amount_invalid`), so this is a courtesy, not the rule.
 */
export function toPiastres(text: string): string | null {
  const clean = text.trim().replace(/\s/g, '');
  if (clean === '' || !/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, fraction = ''] = clean.split('.');
  const piastres = Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
  return Number.isSafeInteger(piastres) ? String(piastres) : null;
}

/** The other direction, for a form that opens on an existing amount: piastres as "250" or "250.50". */
export function fromPiastres(minor: number): string {
  const whole = Math.trunc(minor / 100);
  const rest = minor % 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, '0')}`;
}
