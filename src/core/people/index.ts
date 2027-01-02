import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

/**
 * One list of people, without merging the two tables behind it.
 *
 * The member record and the login account have different lifecycles (the owner's decision, 2026-12-28): a scout is a
 * record that signs in by membership number, a leader is an account an administrator created. The screen shows both
 * in one place and says, per person, which of the two exists — it never invents a row in either table.
 *
 * The read is `public.people_directory` (0178), which runs with the caller's own permissions, so a leader sees the
 * members they may see and no staff account at all.
 */
export interface PersonRow {
  /** Stable across the two sources: the member id when there is a record, the account's user id otherwise. */
  key: string;
  memberId: string | null;
  userId: string | null;
  fullName: string;
  scoutCode: string | null;
  loginCode: string | null;
  roleCode: string | null;
  hasRecord: boolean;
  /** True for a pending account too: the account exists from the day the record is made (0387). */
  hasAccount: boolean;
  /** `pending` / `active`, or null for a person with no account at all. */
  accountState: string | null;
}

export type PeopleResult =
  | { ok: true; rows: PersonRow[] }
  | { ok: false; reason: string; messageKey: string };

export interface PeopleRepository {
  readonly isConfigured: boolean;
  list(): Promise<PeopleResult>;
}

const NOT_CONFIGURED: PeopleResult = { ok: false, reason: 'not_configured', messageKey: 'people.states.notConfigured' };

export class UnconfiguredPeopleRepository implements PeopleRepository {
  readonly isConfigured = false;
  async list(): Promise<PeopleResult> { return NOT_CONFIGURED; }
}

export class SupabasePeopleRepository implements PeopleRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async list(): Promise<PeopleResult> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return { ok: false, reason: 'no_session', messageKey: 'people.states.noSession' };
    const { data, error } = await db.rpc('people_directory', { p_limit: 500, p_offset: 0 });
    if (error) return { ok: false, reason: 'error', messageKey: 'people.states.error' };
    const rows = ((data ?? []) as Record<string, unknown>[]).map((r) => {
      const memberId = (r.member_id as string | null) ?? null;
      const userId = (r.user_id as string | null) ?? null;
      return {
        key: memberId ?? userId ?? String(r.full_name ?? ''),
        memberId,
        userId,
        fullName: String(r.full_name ?? ''),
        scoutCode: (r.scout_code as string | null) ?? null,
        loginCode: (r.login_code as string | null) ?? null,
        roleCode: (r.role_code as string | null) ?? null,
        hasRecord: r.has_record === true,
        hasAccount: r.has_account === true,
        accountState: (r.account_state as string | null) ?? null,
      };
    });
    return { ok: true, rows };
  }
}

let cached: PeopleRepository | null = null;

export function getPeopleRepository(): PeopleRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabasePeopleRepository(env) : new UnconfiguredPeopleRepository();
  return cached;
}

/** Test and preview seam: replace the repository without touching the environment. */
export function setPeopleRepository(repository: PeopleRepository | null): void {
  cached = repository;
}
