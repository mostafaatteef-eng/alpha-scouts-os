/**
 * The library: one row per physical thing, one row per loan, and the two questions the shelf answers — is it here, and
 * who has it.
 *
 * Four things this module refuses to do, for the reasons the store (0063) and the service hours (0062) refuse them:
 *  * it never decides what "late" means. `state` and `daysOverdue` come from the server, which computes them from
 *    `due_on` with one function (`app.library_overdue_days`, 0112). A screen that compared dates itself would be a
 *    second definition, and the two disagree the first night the date changes;
 *  * it never writes a sentence the server sent. A refusal arrives as a code and its parameters, and the screen
 *    translates `library.problem.<code>`;
 *  * it does not decide who may do what: the capabilities come from `app.library_capabilities()` (0114), the same
 *    expressions the write functions use, so a control the person cannot use is not drawn;
 *  * it never adds a number up. Counts come back from the server.
 */
import { getSupabaseClient, getOrganizationInFlight } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type LibraryKind = 'tool' | 'book' | 'device';
export type ItemState = 'available' | 'on_loan' | 'overdue';
export type ReturnCondition = 'good' | 'damaged' | 'lost';
/** The four lists a loan can be shown in. `overdue` is still out, and past its due day. */
export type LoanList = 'open' | 'overdue' | 'returned' | 'all';

export const LIBRARY_KINDS: LibraryKind[] = ['book', 'tool', 'device'];
export const RETURN_CONDITIONS: ReturnCondition[] = ['good', 'damaged', 'lost'];

export interface LibraryItem {
  itemId: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  kind: LibraryKind;
  archived: boolean;
  /** Where the copy is: on the shelf, out, or out and late. Computed by the server. */
  state: ItemState;
  memberId: string | null;
  memberName: string | null;
  dueOn: string | null;
  /** Null unless the copy is late. A zero would read as "late today" on a copy that is not due yet. */
  daysOverdue: number | null;
  loanCount: number;
  lastLoanAt: string | null;
}

export interface LibraryLoan {
  loanId: string;
  itemId: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  kind: LibraryKind;
  memberId: string;
  memberName: string;
  scoutCode: string;
  lentOn: string;
  dueOn: string;
  returnedAt: string | null;
  returnCondition: ReturnCondition | null;
  /** How late it was, or is. On a returned loan it is the lateness it came back with, which is why it stays. */
  daysOverdue: number | null;
  note: string | null;
  lentByName: string | null;
  receivedByName: string | null;
}

export interface MemberOption {
  id: string;
  label: string;
  detail: string | null;
}

export interface ItemOption {
  id: string;
  code: string;
  label: string;
  kind: LibraryKind;
}

export interface ItemInput {
  code: string;
  nameAr: string;
  nameEn: string | null;
  kind: LibraryKind;
  note: string | null;
}

export interface Capabilities {
  view: boolean;
  create: boolean;
  update: boolean;
  archive: boolean;
  /** Named for the action, not the permission code: the library decides it (0114). */
  lend: boolean;
  return: boolean;
}

export const NO_CAPABILITIES: Capabilities = {
  view: false, create: false, update: false, archive: false, lend: false, return: false,
};

export type LibraryFailure = 'not_configured' | 'no_session' | 'forbidden' | 'error';

export interface LibraryRead<T> {
  ok: true;
  data: T;
}
export type LibraryResult<T> = LibraryRead<T> | { ok: false; reason: LibraryFailure; messageKey: string };

/** A refusal that names the code the server raised and the parameters its sentence needs. */
export interface LibraryRefusal {
  code: string;
  params: Record<string, string>;
}

export interface LibraryWrite {
  ok: boolean;
  reason?: 'forbidden' | 'invalid' | 'unknown' | 'error';
  refusal?: LibraryRefusal;
  itemId?: string;
  loanId?: string;
  code?: string;
  created?: boolean;
  /** On a return: the day it came back, and how late it was when it did. */
  returnedOn?: string;
  daysOverdue?: number | null;
}

export interface LibraryRepository {
  readonly isConfigured: boolean;
  capabilities(): Promise<LibraryResult<Capabilities>>;
  items(options?: { includeArchived?: boolean; kind?: LibraryKind | null; query?: string | null }): Promise<LibraryResult<LibraryItem[]>>;
  loans(state: LoanList, query?: string | null): Promise<LibraryResult<LibraryLoan[]>>;
  members(query?: string | null): Promise<LibraryResult<MemberOption[]>>;
  availableItems(query?: string | null): Promise<LibraryResult<ItemOption[]>>;
  saveItem(input: ItemInput, itemId?: string | null): Promise<LibraryWrite>;
  archiveItem(itemId: string, archived: boolean): Promise<LibraryWrite>;
  createLoan(itemId: string, memberId: string, dueOn: string, note?: string | null): Promise<LibraryWrite>;
  returnLoan(loanId: string, condition: ReturnCondition, note?: string | null): Promise<LibraryWrite>;
}

function failure<T>(reason: LibraryFailure): LibraryResult<T> {
  return { ok: false, reason, messageKey: `library.states.${reason}` };
}

/** The refusal a Postgres error carries: `message` is the code, `detail` is its parameters as JSON. */
export function refusalFrom(message: string | null, detail: string | null): LibraryRefusal {
  let params: Record<string, string> = {};
  if (detail) {
    try {
      const parsed = JSON.parse(detail) as Record<string, unknown>;
      params = Object.fromEntries(
        Object.entries(parsed).map(([key, value]) => [key, value == null ? '' : String(value)]),
      );
    } catch {
      params = {};
    }
  }
  return { code: (message ?? 'error').trim() || 'error', params };
}

/** Postgres returns numeric as a string; the screen formats it. Null stays null: "not late" is not "zero days late". */
export const asNumberOrNull = (value: string | number | null | undefined): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** A `date` column arrives as `YYYY-MM-DD`; a timestamp arrives as an instant. The screens only need the day. */
export const asDay = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return match ? match[1] : null;
};

interface ItemWire {
  item_id: string;
  code: string;
  name_ar: string;
  name_en: string | null;
  kind: string;
  is_archived: boolean;
  state: string;
  member_id: string | null;
  member_name: string | null;
  due_on: string | null;
  days_overdue: string | number | null;
  loan_count: number | string;
  last_loan_at: string | null;
}

export const asItem = (row: ItemWire): LibraryItem => ({
  itemId: row.item_id,
  code: row.code,
  nameAr: row.name_ar,
  nameEn: row.name_en ?? null,
  kind: row.kind as LibraryKind,
  archived: row.is_archived === true,
  state: (row.state as ItemState) ?? 'available',
  memberId: row.member_id ?? null,
  memberName: row.member_name ?? null,
  dueOn: asDay(row.due_on),
  daysOverdue: asNumberOrNull(row.days_overdue),
  loanCount: Number(row.loan_count ?? 0),
  lastLoanAt: row.last_loan_at ?? null,
});

interface LoanWire {
  loan_id: string;
  item_id: string;
  code: string;
  name_ar: string;
  name_en: string | null;
  kind: string;
  member_id: string;
  member_name: string;
  scout_code: string;
  lent_on: string;
  due_on: string;
  returned_at: string | null;
  return_condition: string | null;
  days_overdue: string | number | null;
  note: string | null;
  lent_by_name: string | null;
  received_by_name: string | null;
}

export const asLoan = (row: LoanWire): LibraryLoan => ({
  loanId: row.loan_id,
  itemId: row.item_id,
  code: row.code,
  nameAr: row.name_ar,
  nameEn: row.name_en ?? null,
  kind: row.kind as LibraryKind,
  memberId: row.member_id,
  memberName: row.member_name,
  scoutCode: row.scout_code,
  lentOn: asDay(row.lent_on) ?? row.lent_on,
  dueOn: asDay(row.due_on) ?? row.due_on,
  returnedAt: row.returned_at ?? null,
  returnCondition: (row.return_condition as ReturnCondition | null) ?? null,
  daysOverdue: asNumberOrNull(row.days_overdue),
  note: row.note ?? null,
  lentByName: row.lent_by_name ?? null,
  receivedByName: row.received_by_name ?? null,
});

export class UnconfiguredLibraryRepository implements LibraryRepository {
  readonly isConfigured = false;
  async capabilities() { return failure<Capabilities>('not_configured'); }
  async items() { return failure<LibraryItem[]>('not_configured'); }
  async loans() { return failure<LibraryLoan[]>('not_configured'); }
  async members() { return failure<MemberOption[]>('not_configured'); }
  async availableItems() { return failure<ItemOption[]>('not_configured'); }
  async saveItem(): Promise<LibraryWrite> { return { ok: false, reason: 'error' }; }
  async archiveItem(): Promise<LibraryWrite> { return { ok: false, reason: 'error' }; }
  async createLoan(): Promise<LibraryWrite> { return { ok: false, reason: 'error' }; }
  async returnLoan(): Promise<LibraryWrite> { return { ok: false, reason: 'error' }; }
}

export class SupabaseLibraryRepository implements LibraryRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const { data } = await db.auth.getSession();
    return { db, session: data.session };
  }

  private async organization() {
    const { db, session } = await this.client();
    if (!session) return { ok: false as const, reason: 'no_session' as const };
    const { data: org, error } = await getOrganizationInFlight(db, session.user.id);
    if (error || !org) return { ok: false as const, reason: 'error' as const };
    return { ok: true as const, db, organizationId: org.id };
  }

  async capabilities(): Promise<LibraryResult<Capabilities>> {
    const context = await this.organization();
    if (!context.ok) return failure<Capabilities>(context.reason);
    const { data, error } = await context.db.rpc('library_capabilities');
    if (error) return failure<Capabilities>(error.code === '42501' ? 'forbidden' : 'error');
    const body = (data ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      data: {
        view: body.view === true,
        create: body.create === true,
        update: body.update === true,
        archive: body.archive === true,
        lend: body.lend === true,
        return: body.return === true,
      },
    };
  }

  async items(options: { includeArchived?: boolean; kind?: LibraryKind | null; query?: string | null } = {}): Promise<LibraryResult<LibraryItem[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<LibraryItem[]>(context.reason);
    const { data, error } = await context.db.rpc('library_items_list', {
      p_organization: context.organizationId,
      p_include_archived: options.includeArchived === true,
      p_kind: options.kind ?? null,
      p_query: options.query?.trim() ? options.query.trim() : null,
    });
    if (error) return failure<LibraryItem[]>(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: ((data ?? []) as ItemWire[]).map(asItem) };
  }

  async loans(state: LoanList, query?: string | null): Promise<LibraryResult<LibraryLoan[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<LibraryLoan[]>(context.reason);
    const { data, error } = await context.db.rpc('library_loans_list', {
      p_organization: context.organizationId,
      p_state: state,
      p_query: query?.trim() ? query.trim() : null,
    });
    if (error) return failure<LibraryLoan[]>(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: ((data ?? []) as LoanWire[]).map(asLoan) };
  }

  async members(query?: string | null): Promise<LibraryResult<MemberOption[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<MemberOption[]>(context.reason);
    const { data, error } = await context.db.rpc('library_members', {
      p_organization: context.organizationId,
      p_query: query?.trim() ? query.trim() : null,
      p_limit: 20,
    });
    if (error) return failure<MemberOption[]>(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as { member_id: string; label: string; detail: string | null }[]).map((row) => ({
        id: row.member_id,
        label: row.label,
        detail: row.detail ?? null,
      })),
    };
  }

  async availableItems(query?: string | null): Promise<LibraryResult<ItemOption[]>> {
    const context = await this.organization();
    if (!context.ok) return failure<ItemOption[]>(context.reason);
    const { data, error } = await context.db.rpc('library_available_items', {
      p_organization: context.organizationId,
      p_query: query?.trim() ? query.trim() : null,
      p_limit: 20,
    });
    if (error) return failure<ItemOption[]>(error.code === '42501' ? 'forbidden' : 'error');
    return {
      ok: true,
      data: ((data ?? []) as { item_id: string; code: string; label: string; kind: string }[]).map((row) => ({
        id: row.item_id,
        code: row.code,
        label: row.label,
        kind: row.kind as LibraryKind,
      })),
    };
  }

  /** One place that turns a Postgres error into either a refusal with its code or a failure. */
  private write(error: { code?: string; message?: string; details?: string | null } | null, body?: unknown): LibraryWrite {
    if (!error) {
      const result = (body ?? {}) as Record<string, unknown>;
      return {
        ok: true,
        itemId: typeof result.item_id === 'string' ? result.item_id : undefined,
        loanId: typeof result.loan_id === 'string' ? result.loan_id : undefined,
        code: typeof result.code === 'string' ? result.code : undefined,
        created: result.created === true ? true : undefined,
        returnedOn: typeof result.returned_on === 'string' ? result.returned_on : undefined,
        daysOverdue: asNumberOrNull(result.days_overdue as string | number | null | undefined),
      };
    }
    if (error.code === '42501') return { ok: false, reason: 'forbidden', refusal: refusalFrom(error.message ?? null, null) };
    if (error.code === '22023') return { ok: false, reason: 'invalid', refusal: refusalFrom(error.message ?? null, error.details ?? null) };
    // No SQLSTATE means the request never reached the database: a dropped network, not a refusal.
    if (!error.code) return { ok: false, reason: 'unknown' };
    return { ok: false, reason: 'error' };
  }

  async saveItem(input: ItemInput, itemId?: string | null): Promise<LibraryWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('library_item_save', {
      p_organization: context.organizationId,
      p_item: {
        code: input.code,
        name_ar: input.nameAr,
        name_en: input.nameEn,
        kind: input.kind,
        note: input.note,
      },
      p_item_id: itemId ?? null,
    });
    return this.write(error, data);
  }

  async archiveItem(itemId: string, archived: boolean): Promise<LibraryWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('library_item_archive', { p_item: itemId, p_archived: archived });
    return this.write(error, data);
  }

  async createLoan(itemId: string, memberId: string, dueOn: string, note?: string | null): Promise<LibraryWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('library_loan_create', {
      p_item: itemId,
      p_member: memberId,
      p_due_on: dueOn,
      p_note: note?.trim() ? note.trim() : null,
    });
    return this.write(error, data);
  }

  async returnLoan(loanId: string, condition: ReturnCondition, note?: string | null): Promise<LibraryWrite> {
    const context = await this.organization();
    if (!context.ok) return { ok: false, reason: context.reason === 'no_session' ? 'forbidden' : 'error' };
    const { data, error } = await context.db.rpc('library_loan_return', {
      p_loan: loanId,
      p_condition: condition,
      p_note: note?.trim() ? note.trim() : null,
    });
    return this.write(error, data);
  }
}

let cached: LibraryRepository | null = null;

export function getLibraryRepository(): LibraryRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseLibraryRepository(env) : new UnconfiguredLibraryRepository();
  return cached;
}

export function setLibraryRepository(repository: LibraryRepository | null): void {
  cached = repository;
}
