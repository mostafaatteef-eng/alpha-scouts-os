/**
 * Staff accounts: the ones an administrator creates, and the code that signs them in.
 *
 * The database owns the rules (0171): it generates the code, it refuses a name-less or duplicate account, it writes the
 * auth row, the profile and the role in one transaction, and it decides who may call it (`app.has_permission('roles')`).
 * This module only carries the answer to the screen and keeps the one secret the screen has to show — the temporary
 * password — in memory, never in storage.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface StaffAccountRow {
  userId: string;
  /** The member behind the account, when the account is a member's. Null for a staff account (0387). */
  memberId: string | null;
  /** `pending` until the person activates with a code; `active` after; `suspended` for a staff account that was closed. */
  state: 'pending' | 'active' | 'suspended';
  fullName: string;
  phone: string | null;
  loginCode: string | null;
  role: string | null;
  mustChangePassword: boolean;
  disabledAt: string | null;
  createdAt: string;
}

export interface NewAccount {
  fullName: string;
  role: string;
  phone: string | null;
}

export interface CreatedAccount {
  userId: string;
  loginCode: string;
  password: string;
}

export type AccountsResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: string; messageKey: string };

/** What the signed-in account may know about its own credential. */
export interface PasswordState {
  /** True while the account still carries the temporary password an administrator handed over. */
  mustChange: boolean;
  /** False for anyone who is not a staff account (a member, a guardian): they have no temporary password to replace. */
  isStaffAccount: boolean;
}

export interface AccountsRepository {
  readonly isConfigured: boolean;
  list(): Promise<AccountsResult<StaffAccountRow[]>>;
  create(input: NewAccount): Promise<AccountsResult<CreatedAccount>>;
  passwordState(): Promise<AccountsResult<PasswordState>>;
  markPasswordChanged(): Promise<AccountsResult<boolean>>;
  /**
   * Replaces an existing account's password. The new password is generated here and returned to the caller in memory,
   * exactly as `create` does: the database stores a hash and returns nothing secret, so the value exists only in this
   * process and only until the screen that called it re-renders. Refusals come from the database (0191) and are shown
   * as they arrive.
   */
  reset(userId: string, mustChange: boolean): Promise<AccountsResult<CreatedAccount>>;
}

const NOT_CONFIGURED = { ok: false as const, reason: 'not_configured', messageKey: 'accounts.states.notConfigured' };

export class UnconfiguredAccountsRepository implements AccountsRepository {
  readonly isConfigured = false;
  async list(): Promise<AccountsResult<StaffAccountRow[]>> { return NOT_CONFIGURED; }
  async create(): Promise<AccountsResult<CreatedAccount>> { return NOT_CONFIGURED; }
  async passwordState(): Promise<AccountsResult<PasswordState>> { return NOT_CONFIGURED; }
  async markPasswordChanged(): Promise<AccountsResult<boolean>> { return NOT_CONFIGURED; }
  async reset(): Promise<AccountsResult<CreatedAccount>> { return NOT_CONFIGURED; }
}

/** A temporary password a person can read out loud without ambiguity: no 0/O, 1/I/l. */
export function generateTemporaryPassword(): string {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  let out = '';
  const bytes = new Uint32Array(16);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 16; i += 1) out += alphabet.charAt(bytes[i] % alphabet.length);
  return out;
}

export class SupabaseAccountsRepository implements AccountsRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async list(): Promise<AccountsResult<StaffAccountRow[]>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return { ok: false, reason: 'no_session', messageKey: 'accounts.states.noSession' };
    // One source for the screen: the staff accounts and the member accounts in one list (0387). Reading the two tables
    // here with two rules is what made a member's account invisible to this screen.
    const { data, error } = await db
      .from('accounts_overview')
      .select('user_id, member_id, full_name, phone, login_code, state, created_at, activated_at, source')
      .order('created_at', { ascending: false });
    if (error) return { ok: false, reason: 'error', messageKey: 'accounts.states.error' };
    const rows = (data ?? []) as Record<string, unknown>[];
    const { data: roles } = await db.from('user_roles').select('user_id, role_code');
    const roleOf = new Map<string, string>();
    for (const r of (roles ?? []) as Record<string, unknown>[]) roleOf.set(String(r.user_id), String(r.role_code));
    return {
      ok: true,
      value: rows.map((row) => ({
        // A pending account has no identity yet, so its row is keyed by the member it belongs to.
        userId: String(row.user_id ?? row.member_id ?? ''),
        memberId: (row.member_id as string | null) ?? null,
        state: (row.state as 'pending' | 'active' | 'suspended') ?? 'pending',
        fullName: String(row.full_name ?? ''),
        phone: (row.phone as string | null) ?? null,
        loginCode: (row.login_code as string | null) ?? null,
        role: roleOf.get(String(row.user_id)) ?? null,
        mustChangePassword: false,
        disabledAt: row.state === 'suspended' ? String(row.created_at) : null,
        createdAt: String(row.created_at),
      })),
    };
  }

  /**
   * Whether this session still owes a password change. Read from the account's own row: the policy on `staff_accounts`
   * lets a caller see their own record, so this needs no routine and no extra privilege.
   */
  async passwordState(): Promise<AccountsResult<PasswordState>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    const userId = session.session?.user.id;
    if (!userId) return { ok: false, reason: 'no_session', messageKey: 'accounts.states.noSession' };
    const { data, error } = await db
      .from('staff_accounts')
      .select('must_change_password')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) return { ok: false, reason: 'error', messageKey: 'accounts.states.error' };
    const row = data as { must_change_password?: boolean } | null;
    return { ok: true, value: { mustChange: row?.must_change_password === true, isStaffAccount: row !== null } };
  }

  /** Records that the password was replaced (0176). Own row only; the database decides, not this call. */
  async markPasswordChanged(): Promise<AccountsResult<boolean>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return { ok: false, reason: 'no_session', messageKey: 'accounts.states.noSession' };
    const { data, error } = await db.rpc('mark_password_changed');
    if (error) return { ok: false, reason: error.message, messageKey: 'accounts.states.refused' };
    return { ok: true, value: data === true };
  }

  async create(input: NewAccount): Promise<AccountsResult<CreatedAccount>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return { ok: false, reason: 'no_session', messageKey: 'accounts.states.noSession' };
    const password = generateTemporaryPassword();
    const { data, error } = await db.rpc('admin_create_account', {
      p_full_name: input.fullName,
      p_role: input.role,
      p_password: password,
      p_phone: input.phone,
    });
    if (error) {
      // The database names the refusal; the screen shows it rather than a generic failure.
      return { ok: false, reason: error.message, messageKey: 'accounts.states.refused' };
    }
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
    return {
      ok: true,
      value: {
        userId: String(row?.user_id ?? ''),
        loginCode: String(row?.login_code ?? ''),
        password,
      },
    };
  }

  async reset(userId: string, mustChange: boolean): Promise<AccountsResult<CreatedAccount>> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return { ok: false, reason: 'no_session', messageKey: 'accounts.states.noSession' };
    const password = generateTemporaryPassword();
    const { data, error } = await db.rpc('admin_reset_password', {
      p_user_id: userId,
      p_password: password,
      p_must_change: mustChange,
    });
    if (error) return { ok: false, reason: error.message, messageKey: 'accounts.states.refused' };
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
    if (!row) return { ok: false, reason: 'no_row', messageKey: 'accounts.states.refused' };
    return {
      ok: true,
      value: { userId: String(row.user_id ?? userId), loginCode: String(row.login_code ?? ''), password },
    };
  }
}

let cached: AccountsRepository | null = null;

export function getAccountsRepository(): AccountsRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseAccountsRepository(env) : new UnconfiguredAccountsRepository();
  return cached;
}

export function setAccountsRepository(repository: AccountsRepository | null): void {
  cached = repository;
}
