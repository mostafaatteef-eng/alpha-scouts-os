/**
 * Staff accounts: the ones an administrator creates, and the code that signs them in.
 *
 * The database owns the rules (0171): it generates the code, it refuses a name-less or duplicate account, it writes the
 * auth row, the profile and the role in one transaction, and it decides who may call it (`app.has_permission('roles')`).
 * This module only carries the answer to the screen and keeps the one secret the screen has to show — the temporary
 * password — in memory, never in storage.
 */
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export interface StaffAccountRow {
  userId: string;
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

export interface AccountsRepository {
  readonly isConfigured: boolean;
  list(): Promise<AccountsResult<StaffAccountRow[]>>;
  create(input: NewAccount): Promise<AccountsResult<CreatedAccount>>;
}

const NOT_CONFIGURED = { ok: false as const, reason: 'not_configured', messageKey: 'accounts.states.notConfigured' };

export class UnconfiguredAccountsRepository implements AccountsRepository {
  readonly isConfigured = false;
  async list(): Promise<AccountsResult<StaffAccountRow[]>> { return NOT_CONFIGURED; }
  async create(): Promise<AccountsResult<CreatedAccount>> { return NOT_CONFIGURED; }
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
    const { data: session } = await db.auth.getSession();
    if (!session.session) return { ok: false, reason: 'no_session', messageKey: 'accounts.states.noSession' };
    const { data, error } = await db
      .from('staff_accounts')
      .select('user_id, full_name, phone, login_code, must_change_password, disabled_at, created_at')
      .order('created_at', { ascending: false });
    if (error) return { ok: false, reason: 'error', messageKey: 'accounts.states.error' };
    const rows = (data ?? []) as Record<string, unknown>[];
    const { data: roles } = await db.from('user_roles').select('user_id, role_code');
    const roleOf = new Map<string, string>();
    for (const r of (roles ?? []) as Record<string, unknown>[]) roleOf.set(String(r.user_id), String(r.role_code));
    return {
      ok: true,
      value: rows.map((row) => ({
        userId: String(row.user_id),
        fullName: String(row.full_name),
        phone: (row.phone as string | null) ?? null,
        loginCode: (row.login_code as string | null) ?? null,
        role: roleOf.get(String(row.user_id)) ?? null,
        mustChangePassword: row.must_change_password === true,
        disabledAt: (row.disabled_at as string | null) ?? null,
        createdAt: String(row.created_at),
      })),
    };
  }

  async create(input: NewAccount): Promise<AccountsResult<CreatedAccount>> {
    const db = getSupabaseClient(this.env);
    const { data: session } = await db.auth.getSession();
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
