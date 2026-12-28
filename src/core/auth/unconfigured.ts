import type { AuthProvider, AuthResult, AuthSession, MfaStatus, PasswordChangeResult } from './provider';

const refusal = (): AuthResult => ({
  ok: false,
  reason: 'not_configured',
  messageKey: 'auth.notConfigured',
});

/**
 * Used when no authentication backend is configured. Every method refuses;
 * `getSession` returns null rather than a placeholder user.
 */
export class UnconfiguredAuthProvider implements AuthProvider {
  readonly id = 'unconfigured' as const;
  readonly isConfigured = false;

  async signInWithGoogle(): Promise<AuthResult> {
    return refusal();
  }

  async signInWithMembershipNumber(): Promise<AuthResult> {
    return refusal();
  }

  async updatePassword(): Promise<PasswordChangeResult> {
    return { ok: false, reason: 'not_configured', messageKey: 'auth.notConfigured' };
  }

  async signOut(): Promise<void> {
    return Promise.resolve();
  }

  onSessionChange(): () => void {
    return () => {};
  }

  async getSession(): Promise<AuthSession | null> {
    return null;
  }

  async requiresMfa(): Promise<boolean> {
    return false;
  }

  async getMfaStatus(): Promise<MfaStatus> {
    return { currentLevel: null, nextLevel: null, factors: [] };
  }

  async enrollMfa(): Promise<never> {
    throw new Error('Authentication is not configured');
  }

  async challengeMfa(): Promise<never> {
    throw new Error('Authentication is not configured');
  }

  async verifyMfa(): Promise<AuthResult> {
    return refusal();
  }

  async removeMfaFactor(): Promise<void> {
    throw new Error('Authentication is not configured');
  }
}
