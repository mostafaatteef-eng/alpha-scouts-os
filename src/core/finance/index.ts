/**
 * The money: what was spent, under which heading, at which shop, and what was planned for the month.
 *
 * Five things this module refuses to do, and each one is a defect it exists to prevent:
 *  * **it never adds money up.** Every total and every variance comes back from the server, computed once in SQL. Two
 *    screens that each sum the same rows disagree the first time one of them forgets the soft-deleted ones;
 *  * **it never holds an amount in a float.** Money is **whole piastres** — `amount_minor bigint`, the convention
 *    `0006_finance.sql` set — carried as a string of digits from Postgres to the formatter, and it is only ever a
 *    `number` for printing. `0.1 + 0.2` is not a fact about money, and two money conventions in one system is the
 *    defect this module exists to avoid;
 *  * **it never writes a sentence.** A refusal arrives as a code and its parameters, and the screen translates
 *    `finance.problem.<code>`; a wording change is an edit in the locales, never in SQL;
 *  * **it does not decide who may do what.** The capabilities it reads are the module's own answer
 *    (`app.finance_capabilities`, 0103), computed with the same expressions the write functions use, so the button and
 *    the function cannot disagree — and the server asks again when the button is pressed;
 *  * **it shows no revenue.** Income belongs to M13 (fees and subscriptions) and this module has no table for it. A
 *    figure labelled "income" here would be a second source for a number another module owns.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface FinanceCapabilities {
  view: boolean;
  create: boolean;
  update: boolean;
  /** Removing a purchase from the totals. It is a soft delete: the row stays, and leaves every sum. */
  delete: boolean;
  /** Setting the planned amount of a heading for a month. */
  budget: boolean;
}

export const NO_FINANCE_CAPABILITIES: FinanceCapabilities = {
  view: false, create: false, update: false, delete: false, budget: false,
};

export interface CategoryRow {
  categoryId: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  sortOrder: number;
  archived: boolean;
}

export interface SupplierRow {
  supplierId: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  phone: string | null;
  contactName: string | null;
  notes: string | null;
  archived: boolean;
}

export interface ExpenseRow {
  expenseId: string;
  categoryId: string;
  categoryNameAr: string;
  categoryNameEn: string | null;
  supplierId: string | null;
  supplierNameAr: string | null;
  reference: string | null;
  description: string;
  /** Whole piastres, as a string of digits — exactly as the database holds it. Never parsed into a float. */
  amountMinor: string;
  currency: string;
  /** `YYYY-MM-DD`. A date, not a timestamp: an expense happened on a day. */
  spentOn: string;
  spentByName: string | null;
  deleted: boolean;
  createdAt: string;
}

/** One heading's plan against its spending. `null` means "not planned", which is not the same as a plan of zero. */
export interface BudgetLine {
  categoryId: string;
  nameAr: string;
  nameEn: string | null;
  archived: boolean;
  plannedMinor: string | null;
  actualMinor: string;
  varianceMinor: string | null;
  expenseCount: number;
}

export interface BudgetTotals {
  plannedMinor: string;
  actualBudgetedMinor: string;
  varianceMinor: string;
  actualMinor: string;
  unbudgetedMinor: string;
}

export interface BudgetPeriod {
  from: string;
  to: string;
  lines: BudgetLine[];
  totals: BudgetTotals;
  /** How many months the period covers, and how many of them carry a plan. A quarter with one month planned is not a
   *  quarter whose variance means anything yet, and the screen says so instead of printing the number. */
  monthsInRange: number;
  monthsPlanned: number;
}

export interface SpendingTotal {
  from: string;
  to: string;
  amountMinor: string;
  expenseCount: number;
}

export interface CategoryInput {
  code: string;
  nameAr: string;
  nameEn: string | null;
  sortOrder?: number;
}

export interface SupplierInput {
  code: string;
  nameAr: string;
  nameEn: string | null;
  phone: string | null;
  contactName: string | null;
  notes: string | null;
}

export interface ExpenseInput {
  categoryId: string;
  supplierId: string | null;
  reference: string | null;
  description: string;
  /** Whole piastres. The screen turns what was typed in pounds into this, with string arithmetic. */
  amountMinor: string;
  spentOn: string;
}

export type FinanceFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export type FinanceResult<T> = { ok: true; data: T } | { ok: false; reason: FinanceFailure; messageKey: string };

/** A refusal that names the code the server raised and the parameters its sentence needs. */
export interface FinanceRefusal {
  code: string;
  params: Record<string, string>;
}

export interface FinanceWrite {
  ok: boolean;
  reason?: 'forbidden' | 'invalid' | 'unknown' | 'error';
  refusal?: FinanceRefusal;
  id?: string;
  created?: boolean;
}

export interface FinanceRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<FinanceResult<FinanceCapabilities>>;
  categories(includeArchived?: boolean): Promise<FinanceResult<CategoryRow[]>>;
  saveCategory(input: CategoryInput, categoryId?: string | null): Promise<FinanceWrite>;
  archiveCategory(categoryId: string, archived: boolean): Promise<FinanceWrite>;
  suppliers(options?: { includeArchived?: boolean; query?: string }): Promise<FinanceResult<SupplierRow[]>>;
  saveSupplier(input: SupplierInput, supplierId?: string | null): Promise<FinanceWrite>;
  archiveSupplier(supplierId: string, archived: boolean): Promise<FinanceWrite>;
  expenses(options: {
    from: string;
    to: string;
    categoryId?: string | null;
    supplierId?: string | null;
    includeDeleted?: boolean;
  }): Promise<FinanceResult<ExpenseRow[]>>;
  expense(expenseId: string): Promise<FinanceResult<ExpenseRow>>;
  saveExpense(input: ExpenseInput, expenseId?: string | null): Promise<FinanceWrite>;
  deleteExpense(expenseId: string, deleted: boolean): Promise<FinanceWrite>;
  budgetPeriod(from: string, to: string): Promise<FinanceResult<BudgetPeriod>>;
  saveBudget(input: { categoryId: string; periodStart: string; plannedMinor: string; note?: string | null }): Promise<FinanceWrite>;
  spendingTotal(from: string, to: string): Promise<FinanceResult<SpendingTotal>>;
}

function failure<T>(reason: FinanceFailure): FinanceResult<T> {
  return { ok: false, reason, messageKey: `finance.states.${reason}` };
}

/** The refusal a Postgres error carries: `message` is the code, `detail` is its parameters as JSON. */
export function refusalFrom(message: string | null, detail: string | null): FinanceRefusal {
  let params: Record<string, string> = {};
  if (detail) {
    try {
      const parsed = JSON.parse(detail) as Record<string, unknown>;
      params = Object.fromEntries(
        Object.entries(parsed).map(([key, value]) => [key, value == null ? '' : String(value)]),
      );
    } catch {
      // A detail that is not JSON is not a parameter set; the code alone still names the refusal.
      params = {};
    }
  }
  return { code: (message ?? 'error').trim() || 'error', params };
}

/** Postgres answers `bigint` as a string. Keep it a string: a float is not an amount of money. */
export const asAmount = (value: string | number | null | undefined): string => {
  if (value == null) return '0';
  return typeof value === 'number' ? String(Math.round(value)) : String(value);
};

/**
 * What the person typed in pounds, as whole piastres — with string arithmetic, never `value * 100`.
 *
 * `1250.5` becomes `125050`; `1250` becomes `125000`; anything that is not a plain figure becomes `''`, which the server
 * refuses with a code rather than reading as zero. `0.1 * 100` is 10.000000000000002, and that is the whole reason this
 * function exists.
 */
export function toMinor(value: string): string {
  const text = value.trim().replace(/,/g, '');
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return '';
  const whole = match[1];
  const fraction = (match[2] ?? '').padEnd(2, '0');
  return `${whole}${fraction}`.replace(/^0+(?=\d)/, '');
}

/** Piastres back to the pounds a form is prefilled with: `125050` becomes `1250.50`. */
export function fromMinor(minor: string | null): string {
  if (minor === null) return '';
  const text = String(minor).replace(/\D/g, '');
  if (text === '') return '';
  const padded = text.padStart(3, '0');
  return `${padded.slice(0, -2)}.${padded.slice(-2)}`;
}

const asNullableAmount = (value: string | number | null | undefined): string | null =>
  value == null ? null : asAmount(value);

export class UnconfiguredFinanceRepository implements FinanceRepository {
  readonly isConfigured = false;
  async capabilities() { return failure<FinanceCapabilities>('not_configured'); }
  async categories() { return failure<CategoryRow[]>('not_configured'); }
  async saveCategory(): Promise<FinanceWrite> { return { ok: false, reason: 'error' }; }
  async archiveCategory(): Promise<FinanceWrite> { return { ok: false, reason: 'error' }; }
  async suppliers() { return failure<SupplierRow[]>('not_configured'); }
  async saveSupplier(): Promise<FinanceWrite> { return { ok: false, reason: 'error' }; }
  async archiveSupplier(): Promise<FinanceWrite> { return { ok: false, reason: 'error' }; }
  async expenses() { return failure<ExpenseRow[]>('not_configured'); }
  async expense() { return failure<ExpenseRow>('not_configured'); }
  async saveExpense(): Promise<FinanceWrite> { return { ok: false, reason: 'error' }; }
  async deleteExpense(): Promise<FinanceWrite> { return { ok: false, reason: 'error' }; }
  async budgetPeriod() { return failure<BudgetPeriod>('not_configured'); }
  async saveBudget(): Promise<FinanceWrite> { return { ok: false, reason: 'error' }; }
  async spendingTotal() { return failure<SpendingTotal>('not_configured'); }
}

interface ExpenseWire {
  expense_id: string;
  category_id: string;
  category_name_ar: string;
  category_name_en: string | null;
  supplier_id: string | null;
  supplier_name_ar: string | null;
  reference: string | null;
  description: string;
  amount_minor: string | number;
  currency: string;
  spent_on: string;
  spent_by_name: string | null;
  is_deleted: boolean;
  created_at: string;
}

export const asExpense = (row: ExpenseWire): ExpenseRow => ({
  expenseId: row.expense_id,
  categoryId: row.category_id,
  categoryNameAr: row.category_name_ar,
  categoryNameEn: row.category_name_en ?? null,
  supplierId: row.supplier_id ?? null,
  supplierNameAr: row.supplier_name_ar ?? null,
  reference: row.reference ?? null,
  description: row.description,
  amountMinor: asAmount(row.amount_minor),
  currency: row.currency,
  spentOn: row.spent_on,
  spentByName: row.spent_by_name ?? null,
  deleted: row.is_deleted === true,
  createdAt: row.created_at,
});

export class SupabaseFinanceRepository implements FinanceRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async organization() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    if (!data.session) return { ok: false as const, reason: 'no_session' as const };
    const { data: org, error } = await getOrganizationInFlight(db, data.session.user.id);
    if (error || !org) return { ok: false as const, reason: 'error' as const };
    return { ok: true as const, db, organizationId: org.id };
  }

  async capabilities(): Promise<FinanceResult<FinanceCapabilities>> {
    const context = await this.organization();
    if (!context.ok) return failure<FinanceCapabilities>(context.reason);
    const { data, error } = await context.db.rpc('finance_capabilities');
    if (error) return failure<FinanceCapabilities>(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        view: body.view === true,
        create: body.create === true,
        update: body.update === true,
        delete: body.delete === true,
        budget: body.budget === true,
      },
    };
  }

  async categories(includeArchived = false): Promise<FinanceResult<CategoryRow[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<CategoryRow[]>(context.reason);
    const { data, error } = await context.db.rpc('finance_categories', {
      p_organization: context.organizationId,
      p_include_archived: includeArchived,
    });
    if (error) return failure<CategoryRow[]>(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        categoryId: String(row.category_id),
        code: String(row.code),
        nameAr: String(row.name_ar),
        nameEn: (row.name_en as string | null) ?? null,
        sortOrder: Number(row.sort_order ?? 0),
        archived: row.is_archived === true,
      })),
    };
  }

  async suppliers(options: { includeArchived?: boolean; query?: string } = {}): Promise<FinanceResult<SupplierRow[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<SupplierRow[]>(context.reason);
    const { data, error } = await context.db.rpc('finance_suppliers', {
      p_organization: context.organizationId,
      p_include_archived: options.includeArchived === true,
      p_query: options.query?.trim() ? options.query.trim() : null,
      p_limit: 200,
    });
    if (error) return failure<SupplierRow[]>(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        supplierId: String(row.supplier_id),
        code: String(row.code),
        nameAr: String(row.name_ar),
        nameEn: (row.name_en as string | null) ?? null,
        phone: (row.phone as string | null) ?? null,
        contactName: (row.contact_name as string | null) ?? null,
        notes: (row.notes as string | null) ?? null,
        archived: row.is_archived === true,
      })),
    };
  }

  async expenses(options: {
    from: string;
    to: string;
    categoryId?: string | null;
    supplierId?: string | null;
    includeDeleted?: boolean;
  }): Promise<FinanceResult<ExpenseRow[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<ExpenseRow[]>(context.reason);
    const { data, error } = await context.db.rpc('finance_expenses', {
      p_organization: context.organizationId,
      p_from: options.from,
      p_to: options.to,
      p_category: options.categoryId ?? null,
      p_supplier: options.supplierId ?? null,
      p_include_deleted: options.includeDeleted === true,
      p_limit: 500,
    });
    if (error) {
      if (error.code === '42501') return failure<ExpenseRow[]>('forbidden');
      if (error.code === '22023') return { ok: false, reason: 'error', messageKey: 'finance.problem.period_required' };
      return failure<ExpenseRow[]>('error');
    }
    return { ok: true, data: ((data ?? []) as ExpenseWire[]).map(asExpense) };
  }

  async expense(expenseId: string): Promise<FinanceResult<ExpenseRow>> {
    const context = await this.organization();
    if (!context.ok) return failure<ExpenseRow>(context.reason);
    const { data, error } = await context.db.rpc('finance_expense', { p_expense: expenseId });
    if (error) {
      if (error.code === '42501') return failure<ExpenseRow>('forbidden');
      if (error.code === '22023') return { ok: false, reason: 'error', messageKey: 'finance.problem.expense_not_found' };
      return failure<ExpenseRow>('error');
    }
    const body = (data ?? {}) as Record<string, unknown>;
    if (!body.expense_id) return { ok: false, reason: 'error', messageKey: 'finance.problem.expense_not_found' };
    // The single-expense read answers the fields the form needs; the list's join supplies the labels, so the row is
    // assembled here with the ids it was given rather than pretending to know names it did not fetch.
    return {
      ok: true,
      data: {
        expenseId: String(body.expense_id),
        categoryId: String(body.category_id),
        categoryNameAr: '',
        categoryNameEn: null,
        supplierId: (body.supplier_id as string | null) ?? null,
        supplierNameAr: null,
        reference: (body.reference as string | null) ?? null,
        description: String(body.description ?? ''),
        amountMinor: asAmount(body.amount_minor as string | number),
        currency: String(body.currency ?? 'EGP'),
        spentOn: String(body.spent_on),
        spentByName: (body.spent_by_name as string | null) ?? null,
        deleted: body.is_deleted === true,
        createdAt: String(body.spent_on),
      },
    };
  }

  async budgetPeriod(from: string, to: string): Promise<FinanceResult<BudgetPeriod>> {
    const context = await this.organization();
    if (!context.ok) return failure<BudgetPeriod>(context.reason);
    const { data, error } = await context.db.rpc('finance_budget_period', {
      p_organization: context.organizationId,
      p_from: from,
      p_to: to,
    });
    if (error) {
      if (error.code === '42501') return failure<BudgetPeriod>('forbidden');
      if (error.code === '22023') return { ok: false, reason: 'error', messageKey: 'finance.problem.period_required' };
      return failure<BudgetPeriod>('error');
    }
    const body = (data ?? {}) as Record<string, unknown>;
    const totals = (body.totals ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        from: String(body.from ?? from),
        to: String(body.to ?? to),
        lines: ((body.lines ?? []) as Record<string, unknown>[]).map((row) => ({
          categoryId: String(row.category_id),
          nameAr: String(row.name_ar),
          nameEn: (row.name_en as string | null) ?? null,
          archived: row.is_archived === true,
          plannedMinor: asNullableAmount(row.planned_minor as string | number | null),
          actualMinor: asAmount(row.actual_minor as string | number),
          varianceMinor: asNullableAmount(row.variance_minor as string | number | null),
          expenseCount: Number(row.expense_count ?? 0),
        })),
        totals: {
          plannedMinor: asAmount(totals.planned_minor as string | number),
          actualBudgetedMinor: asAmount(totals.actual_budgeted_minor as string | number),
          varianceMinor: asAmount(totals.variance_minor as string | number),
          actualMinor: asAmount(totals.actual_minor as string | number),
          unbudgetedMinor: asAmount(totals.unbudgeted_minor as string | number),
        },
        monthsInRange: Number(body.months_in_range ?? 1),
        monthsPlanned: Number(body.months_planned ?? 0),
      },
    };
  }

  async spendingTotal(from: string, to: string): Promise<FinanceResult<SpendingTotal>> {
    const context = await this.organization();
    if (!context.ok) return failure<SpendingTotal>(context.reason);
    const { data, error } = await context.db.rpc('finance_spending_total', {
      p_organization: context.organizationId,
      p_from: from,
      p_to: to,
    });
    if (error) {
      if (error.code === '42501') return failure<SpendingTotal>('forbidden');
      return failure<SpendingTotal>('error');
    }
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        from: String(body.from ?? from),
        to: String(body.to ?? to),
        amountMinor: asAmount(body.amount_minor as string | number),
        expenseCount: Number(body.expense_count ?? 0),
      },
    };
  }

  /** One place that turns a Postgres error into either a refusal with its code or a failure. */
  private write(error: { code?: string; message?: string; details?: string | null } | null, body?: unknown): FinanceWrite {
    if (!error) {
      const result = (body ?? {}) as Record<string, unknown>;
      return {
        ok: true,
        id: typeof result.expense_id === 'string' ? result.expense_id
          : typeof result.category_id === 'string' ? result.category_id
            : typeof result.supplier_id === 'string' ? result.supplier_id
              : typeof result.budget_id === 'string' ? result.budget_id
                : undefined,
        created: result.created === true ? true : undefined,
      };
    }
    if (error.code === '42501') return { ok: false, reason: 'forbidden', refusal: refusalFrom(error.message ?? null, null) };
    if (error.code === '22023') return { ok: false, reason: 'invalid', refusal: refusalFrom(error.message ?? null, error.details ?? null) };
    // No SQLSTATE means the request never reached the database: a dropped network, not a refusal.
    if (!error.code) return { ok: false, reason: 'unknown' };
    return { ok: false, reason: 'error' };
  }

  async saveCategory(input: CategoryInput, categoryId?: string | null): Promise<FinanceWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('finance_category_save', {
      p_organization: context.organizationId,
      p_category: {
        code: input.code,
        name_ar: input.nameAr,
        name_en: input.nameEn,
        sort_order: String(input.sortOrder ?? 0),
      },
      p_category_id: categoryId ?? null,
    });
    return this.write(error, data);
  }

  async archiveCategory(categoryId: string, archived: boolean): Promise<FinanceWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('finance_category_archive', {
      p_category: categoryId,
      p_archived: archived,
    });
    return this.write(error, data);
  }

  async saveSupplier(input: SupplierInput, supplierId?: string | null): Promise<FinanceWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('finance_supplier_save', {
      p_organization: context.organizationId,
      p_supplier: {
        code: input.code,
        name_ar: input.nameAr,
        name_en: input.nameEn,
        phone: input.phone,
        contact_name: input.contactName,
        notes: input.notes,
      },
      p_supplier_id: supplierId ?? null,
    });
    return this.write(error, data);
  }

  async archiveSupplier(supplierId: string, archived: boolean): Promise<FinanceWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('finance_supplier_archive', {
      p_supplier: supplierId,
      p_archived: archived,
    });
    return this.write(error, data);
  }

  async saveExpense(input: ExpenseInput, expenseId?: string | null): Promise<FinanceWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('finance_expense_save', {
      p_organization: context.organizationId,
      p_expense: {
        category_id: input.categoryId,
        supplier_id: input.supplierId,
        reference: input.reference,
        description: input.description,
        amount_minor: input.amountMinor,
        spent_on: input.spentOn,
      },
      p_expense_id: expenseId ?? null,
    });
    return this.write(error, data);
  }

  async deleteExpense(expenseId: string, deleted: boolean): Promise<FinanceWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('finance_expense_delete', {
      p_expense: expenseId,
      p_deleted: deleted,
    });
    return this.write(error, data);
  }

  async saveBudget(input: {
    categoryId: string;
    periodStart: string;
    plannedMinor: string;
    note?: string | null;
  }): Promise<FinanceWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('finance_budget_save', {
      p_organization: context.organizationId,
      p_category: input.categoryId,
      p_period_start: input.periodStart,
      p_amount_minor: input.plannedMinor,
      p_note: input.note ?? null,
    });
    return this.write(error, data);
  }
}

let cached: FinanceRepository | null = null;

export function getFinanceRepository(): FinanceRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseFinanceRepository(env) : new UnconfiguredFinanceRepository();
  return cached;
}

export function setFinanceRepository(repository: FinanceRepository | null): void {
  cached = repository;
}
