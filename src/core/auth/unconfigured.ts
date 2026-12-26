import type { AuthProvider, AuthResult, AuthSession } from './provider';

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

  async signOut(): Promise<void> {
    return Promise.resolve();
  }

  onSessionChange(): () => void {
    return () => {};
  }

  async getSession(): Promise<AuthSession | null> {
    return null;
  }
}
