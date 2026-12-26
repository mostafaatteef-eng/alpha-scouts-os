import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '../supabase/client';
import type { AuthEnv } from './env';
import type {
  AuthProvider,
  AuthResult,
  AuthSession,
  MembershipSignInInput,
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
export class SupabaseAuthProvider implements AuthProvider {
  readonly id = 'supabase' as const;
  readonly isConfigured = true;
  private readonly client: SupabaseClient;

  constructor(env: AuthEnv) {
    if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
      throw new Error('SupabaseAuthProvider requires a URL and an anon key');
    }
    this.client = getSupabaseClient(env);
  }

  /** Exposed for data access; row level security is the boundary, not this object. */
  get db(): SupabaseClient {
    return this.client;
  }

  async signInWithGoogle(redirectTo: string): Promise<AuthResult> {
    const { error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) return { ok: false, reason: 'provider_error', messageKey: 'auth.errors.generic' };
    // The browser is redirected to Google; no session exists yet.
    return { ok: false, reason: 'provider_error', messageKey: 'auth.redirecting' };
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
  async getAccount(): Promise<{ email: string | null; name: string | null } | null> {
    const { data } = await this.client.auth.getUser();
    if (!data.user) return null;
    return {
      email: data.user.email ?? null,
      name: (data.user.user_metadata?.full_name_ar as string | undefined) ?? null,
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
