import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '../supabase/client';
import type { AuthEnv } from './env';
import type {
  AuthProvider,
  AuthResult,
  PasswordChangeResult,
  AuthSession,
  MembershipSignInInput,
  MfaEnrollment,
  MfaStatus,
} from './provider';

/**
 * Production authentication: Supabase Auth.
 *
 * Google sign-in goes through `signInWithOAuth`, so the token exchange happens
 * inside Supabase and the Google client secret never reaches this code.
 *
 * Membership-number sign-in does NOT resolve the number here. The client sends
 * the number and password to the `membership-signin` Edge Function, which
 * resolves the number server-side, performs the password grant and returns a
 * session or one generic error. The client can therefore never ask the backend
 * whether a membership number exists.
 */
const normalizeAssuranceLevel = (value: string | null | undefined): 'aal1' | 'aal2' | null =>
  value === 'aal1' || value === 'aal2' ? value : null;

export class SupabaseAuthProvider implements AuthProvider {
  readonly id = 'supabase' as const;
  readonly isConfigured = true;
  private readonly client: SupabaseClient;
  private readonly env: AuthEnv;

  constructor(env: AuthEnv) {
    if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
      throw new Error('SupabaseAuthProvider requires a URL and an anon key');
    }
    this.env = env;
    this.client = getSupabaseClient(env);
  }

  /** Exposed for data access; row level security is the boundary, not this object. */
  get db(): SupabaseClient {
    return this.client;
  }

  async signInWithMembershipNumber(input: MembershipSignInInput): Promise<AuthResult> {
    const { data, error } = await this.client.functions.invoke('membership-signin', {
      body: { membershipNumber: input.membershipNumber, password: input.password },
    });
    if (error || !data) {
      return { ok: false, reason: 'invalid_credentials', messageKey: 'auth.errors.generic' };
    }
    const payload = data as {
      access_token?: string;
      refresh_token?: string;
      error?: string;
    };
    if (payload.error || !payload.access_token || !payload.refresh_token) {
      const reason = payload.error === 'rate_limited' ? 'rate_limited' : 'invalid_credentials';
      return { ok: false, reason, messageKey: reason === 'rate_limited' ? 'auth.errors.rateLimited' : 'auth.errors.generic' };
    }
    const { data: sessionData, error: sessionError } = await this.client.auth.setSession({
      access_token: payload.access_token,
      refresh_token: payload.refresh_token,
    });
    if (sessionError || !sessionData.session) {
      return { ok: false, reason: 'provider_error', messageKey: 'auth.errors.generic' };
    }
    return {
      ok: true,
      session: {
        userId: sessionData.session.user.id,
        expiresAt: new Date((sessionData.session.expires_at ?? 0) * 1000).toISOString(),
        verified: true,
      },
    };
  }

  async requiresMfa(): Promise<boolean> {
    const { data, error } = await this.client.rpc('mfa_required');
    if (!error) return data === true;

    // Compatibility while the additive enforcement migration is awaiting its reviewed production apply.
    // The existing capability door already answers these two privileged areas; the migration adds the backend AAL2 gate.
    const fallback = await this.client.rpc('my_capabilities');
    if (fallback.error || !fallback.data) throw error;
    const capabilities = fallback.data as Record<string, unknown>;
    return (capabilities.roles === true && capabilities.configuration === true) || capabilities.finance === true;
  }

  async getMfaStatus(): Promise<MfaStatus> {
    const [assurance, factors] = await Promise.all([
      this.client.auth.mfa.getAuthenticatorAssuranceLevel(),
      this.client.auth.mfa.listFactors(),
    ]);
    if (assurance.error) throw assurance.error;
    if (factors.error) throw factors.error;
    return {
      currentLevel: normalizeAssuranceLevel(assurance.data.currentLevel),
      nextLevel: normalizeAssuranceLevel(assurance.data.nextLevel),
      factors: factors.data.all
        .filter((factor) => factor.factor_type === 'totp')
        .map((factor) => ({
          id: factor.id,
          status: factor.status === 'verified' ? 'verified' : 'unverified',
          friendlyName: factor.friendly_name ?? null,
        })),
    };
  }

  async enrollMfa(): Promise<MfaEnrollment> {
    const { data, error } = await this.client.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Alpha Scouts authenticator',
    });
    if (error) throw error;
    if (!data.totp?.qr_code || !data.totp.secret || !data.totp.uri) {
      throw new Error('Supabase did not return a complete TOTP enrollment payload');
    }
    return { id: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri };
  }

  async challengeMfa(factorId: string): Promise<string> {
    const { data, error } = await this.client.auth.mfa.challenge({ factorId });
    if (error) throw error;
    return data.id;
  }

  async verifyMfa(factorId: string, challengeId: string, code: string): Promise<AuthResult> {
    const { error } = await this.client.auth.mfa.verify({ factorId, challengeId, code });
    if (error) {
      return { ok: false, reason: 'provider_error', messageKey: 'mfa.errors.invalidCode' };
    }
    // MFA verify updates the client's stored session; read it back to confirm the AAL2 token is now active.
    const { data, error: sessionError } = await this.client.auth.getSession();
    if (sessionError || !data.session) {
      return { ok: false, reason: 'provider_error', messageKey: 'mfa.errors.invalidCode' };
    }
    const { data: assurance, error: assuranceError } = await this.client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceError || assurance.currentLevel !== 'aal2') {
      return { ok: false, reason: 'provider_error', messageKey: 'mfa.errors.invalidCode' };
    }
    return {
      ok: true,
      session: {
        userId: data.session.user.id,
        expiresAt: new Date((data.session.expires_at ?? 0) * 1000).toISOString(),
        verified: true,
      },
    };
  }

  async removeMfaFactor(factorId: string): Promise<void> {
    const { error } = await this.client.auth.mfa.unenroll({ factorId });
    if (error) throw error;
  }

  /**
   * Replaces the password of the session in hand. GoTrue keeps the session valid across a password change, so the
   * answer says only whether the password was replaced: asking for a session afterwards and reporting "failed" when it
   * is not there would tell the person to try again with a password that no longer works. That is what happened on the
   * live site before this shape: the change had gone through, and the screen still said it had not.
   */
  async updatePassword(password: string): Promise<PasswordChangeResult> {
    const { data, error } = await this.client.auth.updateUser({ password });
    if (error || !data.user) return { ok: false, reason: 'provider_error', messageKey: 'auth.errors.generic' };
    return { ok: true };
  }

  /**
   * True when the password belongs to the signed-in account.
   *
   * The check runs on a second client, not the one holding the session: a password grant replaces the session in hand,
   * and on an account with a second factor it would leave the shell on a session that has not passed it. This probe
   * keeps its answer in memory only and is dropped straight away.
   */
  async verifyPassword(password: string): Promise<boolean> {
    const url = this.env.VITE_SUPABASE_URL;
    const anonKey = this.env.VITE_SUPABASE_ANON_KEY;
    if (password === '' || !url || !anonKey) return false;
    const { data } = await this.client.auth.getUser();
    const email = data.user?.email;
    if (!email) return false;
    const probe = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce' },
    });
    const { error } = await probe.auth.signInWithPassword({ email, password });
    if (error) return false;
    // Ends the probe's own session; the session in hand is untouched.
    await probe.auth.signOut().catch(() => undefined);
    return true;
  }

  async signOut(): Promise<void> {
    await this.client.auth.signOut();
  }

  onSessionChange(listener: (session: AuthSession | null) => void): () => void {
    const { data } = this.client.auth.onAuthStateChange((_event, session) => {
      listener(
        session
          ? {
              userId: session.user.id,
              expiresAt: new Date((session.expires_at ?? 0) * 1000).toISOString(),
              verified: true,
            }
          : null,
      );
    });
    return () => data.subscription.unsubscribe();
  }

  /** The signed-in account, for the header. */
  async getAccount(): Promise<{ email: string | null; name: string | null; loginCode: string | null } | null> {
    const { data } = await this.client.auth.getUser();
    if (!data.user) return null;
    const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
    // The account is created by `app.admin_create_account`, which writes `full_name` into the metadata — not
    // `full_name_ar`. Reading only the second left every account without a name, and the bar fell back to the generated
    // address, which is the long string the owner objected to. Both keys are read, and the login code is the last
    // resort so the bar never shows an address as if it were a person.
    // A name that is an address is not a name. `app.admin_create_account` writes `full_name` into the metadata, and
    // for an account created without one the value written was the generated login address — so the bar drew
    // `cu7f37a@login.alpha-scouts.invalid` as if it were the person. An address-shaped value is treated as absent, and
    // the login code is what the bar falls back to.
    const candidates = [meta.full_name_ar, meta.full_name]
      .map((value) => (typeof value === 'string' ? value.trim() : ''))
      .filter((value) => value !== '' && !value.includes('@'));
    return {
      email: data.user.email ?? null,
      name: candidates[0] ?? null,
      loginCode: (meta.login_code as string | undefined) ?? null,
    };
  }

  async getSession(): Promise<AuthSession | null> {
    const { data } = await this.client.auth.getSession();
    const session = data.session;
    if (!session) return null;
    return {
      userId: session.user.id,
      expiresAt: new Date((session.expires_at ?? 0) * 1000).toISOString(),
      verified: true,
    };
  }
}
