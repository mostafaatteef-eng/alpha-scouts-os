/**
 * The guardian's own portal: their children, and what they owe.
 *
 * The two reads here call `app.my_children()` and `app.my_child_fees()` (0180). None of
 * them takes a member id — not one argument, not an optional one — so there is no id for this layer to get wrong and
 * no id for a screen to pass. That is the permission: a function with no member parameter can only answer about the
 * person asking, and the link it reads is `guardians.user_id`, which the browser cannot set.
 *
 * A signed-in account with no guardian link is not an error. The server answers `linked: false` with an empty list,
 * because that state is reachable — an account given the parent role lands in this portal before a guardian row
 * exists — and a refusal on the home screen of a parent would read as a broken product rather than as "the register
 * has not been filled in yet". The screens say that sentence; this layer only carries the flag.
 *
 * Money is integer piastres, as everywhere else in the product (0006). The screen formats; nothing here divides.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface ParentChild {
  memberId: string;
  scoutCode: string;
  name: string;
  stageNameAr: string | null;
  unitNameAr: string | null;
  /** The register's own status: applicant / active / suspended / alumni / withdrawn. */
  status: string;
  birthDate: string | null;
  joinedOn: string | null;
  relation: string | null;
  isPrimary: boolean;
  /** Whether the scout has a login yet. Not a security fact: it decides whether the card offers "his own portal". */
  hasAccount: boolean;
}

export interface ChildInvoice {
  invoiceId: string;
  number: string;
  yearCode: string;
  kind: string;
  totalMinor: number;
  creditsMinor: number;
  paidMinor: number;
  balanceMinor: number;
  state: string;
  issuedOn: string;
  dueOn: string;
}

export interface ChildFees {
  memberId: string;
  name: string;
  scoutCode: string;
  outstandingMinor: number;
  invoices: ChildInvoice[];
}

export type ParentResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'; messageKey: string };

export interface ParentRepository {
  readonly isConfigured: boolean;
  children(): Promise<ParentResult<{ linked: boolean; children: ParentChild[] }>>;
  fees(): Promise<ParentResult<{ linked: boolean; children: ChildFees[]; outstandingMinor: number }>>;
}

const failure = <T,>(reason: 'not_configured' | 'no_session' | 'forbidden' | 'error'): ParentResult<T> => ({
  ok: false,
  reason,
  messageKey: `parent.states.${reason}`,
});

export class UnconfiguredParentRepository implements ParentRepository {
  readonly isConfigured = false;
  async children() { return failure<{ linked: boolean; children: ParentChild[] }>('not_configured'); }
  async fees() { return failure<{ linked: boolean; children: ChildFees[]; outstandingMinor: number }>('not_configured'); }
}

type Raw = Record<string, unknown>;

const toChild = (r: Raw): ParentChild => ({
  memberId: String(r.member_id ?? ''),
  scoutCode: String(r.scout_code ?? ''),
  name: String(r.name ?? ''),
  stageNameAr: (r.stage_name_ar as string | null) ?? null,
  unitNameAr: (r.unit_name_ar as string | null) ?? null,
  status: String(r.status ?? ''),
  birthDate: (r.birth_date as string | null) ?? null,
  joinedOn: (r.joined_on as string | null) ?? null,
  relation: (r.relation as string | null) ?? null,
  isPrimary: r.is_primary === true,
  hasAccount: r.has_account === true,
});

const toInvoice = (r: Raw): ChildInvoice => ({
  invoiceId: String(r.invoice_id ?? ''),
  number: String(r.number ?? ''),
  yearCode: String(r.year_code ?? ''),
  kind: String(r.kind ?? ''),
  totalMinor: Number(r.total_minor ?? 0),
  creditsMinor: Number(r.credits_minor ?? 0),
  paidMinor: Number(r.paid_minor ?? 0),
  balanceMinor: Number(r.balance_minor ?? 0),
  state: String(r.state ?? ''),
  issuedOn: String(r.issued_on ?? ''),
  dueOn: String(r.due_on ?? ''),
});

const toFees = (r: Raw): ChildFees => ({
  memberId: String(r.member_id ?? ''),
  name: String(r.name ?? ''),
  scoutCode: String(r.scout_code ?? ''),
  outstandingMinor: Number(r.outstanding_minor ?? 0),
  invoices: Array.isArray(r.invoices) ? (r.invoices as Raw[]).map(toInvoice) : [],
});

export class SupabaseParentRepository implements ParentRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  private async client() {
    const db = getSupabaseClient(this.env);
    const data = await currentSession(db);
    return { db, signedIn: Boolean(data.session) };
  }

  private async call<T>(
    rpc: 'my_children' | 'my_child_fees',
    read: (body: Raw) => T,
  ): Promise<ParentResult<T>> {
    const { db, signedIn } = await this.client();
    if (!signedIn) return failure<T>('no_session');
    const { data, error } = await db.rpc(rpc);
    if (error) return failure<T>(error.code === '42501' ? 'forbidden' : 'error');
    return { ok: true, data: read((data ?? {}) as Raw) };
  }

  async children() {
    return this.call('my_children', (body) => ({
      linked: body.linked === true,
      children: Array.isArray(body.children) ? (body.children as Raw[]).map(toChild) : [],
    }));
  }

  async fees() {
    return this.call('my_child_fees', (body) => ({
      linked: body.linked === true,
      children: Array.isArray(body.children) ? (body.children as Raw[]).map(toFees) : [],
      outstandingMinor: Number(body.outstanding_minor ?? 0),
    }));
  }
}

let cached: ParentRepository | null = null;

export function getParentRepository(): ParentRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseParentRepository(env) : new UnconfiguredParentRepository();
  return cached;
}

/** Test and preview seam: replace the repository without touching the environment. */
export function setParentRepository(repository: ParentRepository | null): void {
  cached = repository;
}
