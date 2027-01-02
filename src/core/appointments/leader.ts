/**
 * Creating a leader: the account and the post, in one submit.
 *
 * A leader is two rows that only mean anything together — an account with a profile, and the post that gives that
 * profile its authority. The database composes them in one function (0409), so a refusal anywhere leaves neither, and
 * this module carries the answer to the screen and keeps the one secret the screen has to show — the temporary
 * password — in memory, never in storage.
 *
 * The role is not chosen here: it comes from the post. A screen that let the two disagree would create an account whose
 * role says one thing and whose post grants another, and the permission model reads both.
 */
import { getSupabaseClient } from '../supabase/client';
import { currentSession } from '../supabase/session';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';
import { generateTemporaryPassword } from '../accounts';
import type { ScopeType } from './index';

export interface LeaderCreationInput {
  fullName: string;
  phone: string | null;
  /** The post's role code (from the chosen position): the account is created with the role the post carries. */
  role: string;
  positionCode: string;
  scopeType: ScopeType;
  scopeId: string | null;
  startsOn: string;
  endsOn: string | null;
  reason: string;
}

export type LeaderCreation =
  | { ok: true; userId: string; loginCode: string; password: string; appointmentId: string }
  | { ok: false; reason: 'forbidden' | 'error' | 'not_configured'; message: string };

export interface LeadersRepository {
  readonly isConfigured: boolean;
  create(input: LeaderCreationInput): Promise<LeaderCreation>;
}

export class UnconfiguredLeadersRepository implements LeadersRepository {
  readonly isConfigured = false;
  async create(): Promise<LeaderCreation> {
    return { ok: false, reason: 'not_configured', message: 'leaders.states.notConfigured' };
  }
}

export class SupabaseLeadersRepository implements LeadersRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async create(input: LeaderCreationInput): Promise<LeaderCreation> {
    const db = getSupabaseClient(this.env);
    const session = await currentSession(db);
    if (!session.session) return { ok: false, reason: 'not_configured', message: 'leaders.states.noSession' };

    const password = generateTemporaryPassword();
    const { data, error } = await db.rpc('create_leader_with_post', {
      p_full_name: input.fullName,
      p_role: input.role,
      p_password: password,
      p_phone: input.phone,
      p_scope_type: input.scopeType,
      p_scope_id: input.scopeType === 'organization' ? null : input.scopeId,
      p_position_code: input.positionCode,
      p_post_scope_type: input.scopeType,
      p_post_scope_id: input.scopeType === 'organization' ? null : input.scopeId,
      p_starts_on: input.startsOn,
      p_ends_on: input.endsOn,
      p_reason: input.reason,
    });
    if (error) {
      if (error.code === '42501' || /permission|not allowed/i.test(error.message)) {
        return { ok: false, reason: 'forbidden', message: 'leaders.writes.forbidden' };
      }
      // The database's own sentence names what to change ("phone_taken", "unknown position code", "role_unknown"),
      // and a generic failure would hide exactly that.
      return { ok: false, reason: 'error', message: error.message };
    }
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
    const userId = String(row?.user_id ?? '');
    const appointmentId = String(row?.appointment_id ?? '');
    if (!userId || !appointmentId) return { ok: false, reason: 'error', message: 'leaders.writes.error' };
    return { ok: true, userId, loginCode: String(row?.login_code ?? ''), password, appointmentId };
  }
}

let cached: LeadersRepository | null = null;

export function getLeadersRepository(): LeadersRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseLeadersRepository(env) : new UnconfiguredLeadersRepository();
  return cached;
}

/** Test seam: replace the repository without touching the environment. */
export function setLeadersRepository(repository: LeadersRepository | null): void {
  cached = repository;
}
