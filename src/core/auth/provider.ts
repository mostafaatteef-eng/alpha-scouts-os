/**
 * Authentication provider contract.
 *
 * The application never talks to a vendor SDK directly: it talks to this
 * interface. The production implementation is Supabase (Google OAuth plus
 * password sign-in); when it is not configured the application uses
 * `UnconfiguredAuthProvider`, which refuses every attempt with a typed reason.
 * It never returns a fabricated session: a fake sign-in is worse than a refused one.
 */

export type AuthFailureReason =
  | 'not_configured'
  | 'invalid_credentials'
  | 'rate_limited'
  | 'account_suspended'
  | 'account_pending'
  | 'mfa_required'
  | 'provider_error';

export interface AuthSession {
  userId: string;
  expiresAt: string;
  /** True when the provider has confirmed the session, not merely requested it. */
  verified: boolean;
}

export type AuthResult =
  | { ok: true; session: AuthSession }
  | { ok: false; reason: AuthFailureReason; messageKey: string };

export interface MembershipSignInInput {
  membershipNumber: string;
  password: string;
}

export interface AuthProvider {
  readonly id: 'supabase' | 'unconfigured';
  readonly isConfigured: boolean;
  signInWithGoogle(redirectTo: string): Promise<AuthResult>;
  signInWithMembershipNumber(input: MembershipSignInInput): Promise<AuthResult>;
  signOut(): Promise<void>;
  getSession(): Promise<AuthSession | null>;
  /**
   * Notifies when the session appears or disappears. The gate needs this: after an OAuth return
   * the code exchange finishes asynchronously, so a single getSession() can legitimately return
   * null for a moment and then a session.
   */
  onSessionChange(listener: (session: AuthSession | null) => void): () => void;
  /** The signed-in account, for the header. Absent when the provider cannot describe it. */
  getAccount?(): Promise<{ email: string | null; name: string | null } | null>;
}
