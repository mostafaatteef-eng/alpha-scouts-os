/**
 * A signed-in session for the development harnesses only.
 *
 * The header shows a sign-in button when there is no session, so a harness that needs to show the
 * signed-in header has to install a session before the shell renders. This module is imported only
 * from `main.tsx`, only when the build is a development build and the URL asks for it, and it is
 * never part of a production bundle: `import.meta.env.DEV` is false there, so the branch and the
 * dynamic import behind it are dropped.
 *
 * It fabricates a session for a screenshot. It is not an authentication bypass, and it cannot be:
 * the stub exists in the browser only, it is not a provider the application can reach in a
 * production build, and every read that matters still goes to the server, which checks the real
 * token.
 */
import { setAuthProvider } from '../core/auth';
import type { AuthProvider, AuthSession } from '../core/auth/provider';

const SESSION: AuthSession = {
  userId: 'dev-session',
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  verified: true,
};

const STUB: AuthProvider = {
  id: 'unconfigured',
  isConfigured: true,
  async signInWithMembershipNumber() {
    return { ok: true, session: SESSION };
  },
  async updatePassword() {
    return { ok: true as const };
  },
  async verifyPassword() {
    // The synthetic session has no password to check against, so the change screen is never completed through it.
    return false;
  },
  async signOut() {},
  async getSession() {
    return SESSION;
  },
  async requiresMfa() {
    return false;
  },
  async getMfaStatus() {
    return { currentLevel: 'aal2', nextLevel: 'aal2', factors: [] };
  },
  async enrollMfa() {
    throw new Error('MFA is disabled in the development-only synthetic session');
  },
  async challengeMfa() {
    throw new Error('MFA is disabled in the development-only synthetic session');
  },
  async verifyMfa() {
    return { ok: false, reason: 'provider_error', messageKey: 'mfa.errors.invalidCode' };
  },
  async removeMfaFactor() {},

  onSessionChange() {
    return () => {};
  },
  async getAccount() {
    return { email: 'mostafa@example.test', name: 'مصطفى عاطف' };
  },
};

export function installDevSession(): void {
  setAuthProvider(STUB);
}
