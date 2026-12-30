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

/**
 * The answer to a password change. It is not an `AuthResult` on purpose: the session is not replaced by a password
 * change, and returning one would mean inventing a session this call does not create.
 */
export type PasswordChangeResult =
  | { ok: true }
  | { ok: false; reason: AuthFailureReason; messageKey: string };

export interface MembershipSignInInput {
  membershipNumber: string;
  password: string;
}

export interface MfaFactorSummary {
  id: string;
  status: 'verified' | 'unverified';
  friendlyName: string | null;
}

export interface MfaStatus {
  currentLevel: 'aal1' | 'aal2' | null;
  nextLevel: 'aal1' | 'aal2' | null;
  factors: MfaFactorSummary[];
}

export interface MfaEnrollment {
  id: string;
  qrCode: string;
  secret: string;
  uri: string;
}

export interface AuthProvider {
  readonly id: 'supabase' | 'unconfigured';
  readonly isConfigured: boolean;
  signInWithMembershipNumber(input: MembershipSignInInput): Promise<AuthResult>;
  /** Replaces the signed-in account's password. Used by the forced change after a temporary one (0176) and by the
   * ordinary change from the account menu. */
  updatePassword(password: string): Promise<PasswordChangeResult>;
  /**
   * True when the given password is the signed-in account's current one. The change screen asks before replacing, so a
   * person who walked up to an open session cannot set a new password without knowing the old one.
   */
  verifyPassword(password: string): Promise<boolean>;
  signOut(): Promise<void>;
  getSession(): Promise<AuthSession | null>;
  /** Server-side role check; true for administrators and active finance-authorised accounts. */
  requiresMfa(): Promise<boolean>;
  /** Supabase Auth assurance level and the caller's own TOTP factors. */
  getMfaStatus(): Promise<MfaStatus>;
  enrollMfa(): Promise<MfaEnrollment>;
  challengeMfa(factorId: string): Promise<string>;
  verifyMfa(factorId: string, challengeId: string, code: string): Promise<AuthResult>;
  removeMfaFactor(factorId: string): Promise<void>;
  /**
   * Notifies when the session appears or disappears. The gate needs this: after an OAuth return
   * the code exchange finishes asynchronously, so a single getSession() can legitimately return
   * null for a moment and then a session.
   */
  onSessionChange(listener: (session: AuthSession | null) => void): () => void;
  /** The signed-in account, for the header. Absent when the provider cannot describe it. */
  getAccount?(): Promise<{ email: string | null; name: string | null; loginCode?: string | null } | null>;
}
