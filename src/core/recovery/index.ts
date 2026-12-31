/**
 * Password recovery without an email address.
 *
 * Every code-based account is created with a synthetic address (`c<code>@login.alpha-scouts.invalid`, 0171), so a
 * reset link can never reach the person it is for. The product's own answer (owner's decision, 2026-12-31) is a
 * one-time code an administrator issues and hands over: the person enters their login code, that code, and a new
 * password of their own on `#/reset-password`.
 *
 * Two rules this module keeps:
 * 1. The recovery code is never stored, logged or put in a URL: it lives in the response of the edge function long
 *    enough to be read out or copied once, and nothing here writes it anywhere else.
 * 2. The password is never sent anywhere but the edge function, which hands it to GoTrue. This module does not hash,
 *    compare or keep it.
 */
import { getSupabaseClient } from '../supabase/client';
import { isAuthConfigured, readAuthEnv, type AuthEnv } from '../auth/env';

export type RecoveryFailure =
  | 'invalid'
  | 'rate_limited'
  | 'password_too_short'
  | 'not_allowed'
  | 'not_configured'
  | 'error';

export type RedeemResult =
  | { ok: true }
  | { ok: false; reason: RecoveryFailure; messageKey: string };

export type IssueRecoveryResult =
  | { ok: true; code: string; expiresAt: string }
  | { ok: false; reason: RecoveryFailure; messageKey: string };

export interface RedeemInput {
  loginCode: string;
  code: string;
  password: string;
}

/** The password floor the database and the edge function both enforce for an account (0171, 0191). */
export const MIN_RECOVERY_PASSWORD = 12;

export interface RecoveryRepository {
  readonly isConfigured: boolean;
  redeem(input: RedeemInput): Promise<RedeemResult>;
  issue(userId: string): Promise<IssueRecoveryResult>;
}

const MESSAGE_KEY: Record<RecoveryFailure, string> = {
  invalid: 'recovery.errors.invalid',
  rate_limited: 'recovery.errors.rateLimited',
  password_too_short: 'recovery.errors.passwordTooShort',
  not_allowed: 'recovery.errors.notAllowed',
  not_configured: 'recovery.states.notConfigured',
  error: 'recovery.errors.generic',
};

const fail = (reason: RecoveryFailure): RedeemResult =>
  ({ ok: false, reason, messageKey: MESSAGE_KEY[reason] });

export class UnconfiguredRecoveryRepository implements RecoveryRepository {
  readonly isConfigured = false;
  async redeem(): Promise<RedeemResult> {
    return fail('not_configured');
  }
  async issue(): Promise<IssueRecoveryResult> {
    return { ok: false, reason: 'not_configured', messageKey: MESSAGE_KEY.not_configured };
  }
}

/**
 * What went wrong, from the two places an answer can arrive: a non-2xx status on the response, and the body's own
 * `error` word. The status is what a rate limit and a refusal look like; the body names the one failure the person can
 * fix themselves, a password under the floor.
 */
async function failureOf(error: unknown): Promise<RecoveryFailure> {
  const context = (error as { context?: { status?: number; json?: () => Promise<unknown> } } | null)?.context;
  const status = context?.status;
  let word: string | undefined;
  try {
    const body = (await context?.json?.()) as { error?: string } | undefined;
    word = body?.error;
  } catch {
    // The body was already read, or was not JSON: the status still answers.
  }
  if (word === 'password_too_short') return 'password_too_short';
  if (status === 429) return 'rate_limited';
  if (status === 403) return 'not_allowed';
  if (status === 401 || status === 400) return 'invalid';
  return 'error';
}

export class SupabaseRecoveryRepository implements RecoveryRepository {
  readonly isConfigured = true;
  constructor(private readonly env: AuthEnv) {}

  async redeem(input: RedeemInput): Promise<RedeemResult> {
    if (input.password.length < MIN_RECOVERY_PASSWORD) return fail('password_too_short');
    const db = getSupabaseClient(this.env);
    const gatewayKey = this.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const { data, error } = await db.functions.invoke('password-recovery', {
      body: {
        action: 'redeem',
        login_code: input.loginCode.trim(),
        code: input.code.trim(),
        password: input.password,
      },
      ...(gatewayKey ? { headers: { apikey: gatewayKey } } : {}),
    });
    if (error) return fail(await failureOf(error));
    const body = data as { ok?: boolean; error?: string } | null;
    if (body?.ok) return { ok: true };
    const word = body?.error;
    if (word === 'password_too_short') return fail('password_too_short');
    if (word === 'rate_limited') return fail('rate_limited');
    return fail('invalid');
  }

  async issue(userId: string): Promise<IssueRecoveryResult> {
    const db = getSupabaseClient(this.env);
    const gatewayKey = this.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const { data, error } = await db.functions.invoke('password-recovery', {
      body: { action: 'issue', user_id: userId },
      ...(gatewayKey ? { headers: { apikey: gatewayKey } } : {}),
    });
    if (error) {
      const reason = await failureOf(error);
      return { ok: false, reason, messageKey: MESSAGE_KEY[reason] };
    }
    const body = data as { ok?: boolean; code?: string; expires_at?: string } | null;
    if (!body?.ok || !body.code) {
      return { ok: false, reason: 'invalid', messageKey: MESSAGE_KEY.invalid };
    }
    return { ok: true, code: body.code, expiresAt: body.expires_at ?? '' };
  }
}

let cached: RecoveryRepository | null = null;

export function getRecoveryRepository(): RecoveryRepository {
  if (cached) return cached;
  const env = readAuthEnv();
  cached = isAuthConfigured(env) ? new SupabaseRecoveryRepository(env) : new UnconfiguredRecoveryRepository();
  return cached;
}

/** Test seam: replace the repository without touching the environment. */
export function setRecoveryRepository(repository: RecoveryRepository | null): void {
  cached = repository;
}
