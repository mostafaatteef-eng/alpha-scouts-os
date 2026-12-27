import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { AuthReturn } from '../../src/app/AuthReturn';
import { setAuthProvider } from '../../src/core/auth';
import type { AuthProvider, AuthSession } from '../../src/core/auth/provider';
import { isProviderReturn } from '../../src/core/auth/urls';

const session: AuthSession = { userId: 'u-1', expiresAt: new Date().toISOString(), verified: true };

function provider(overrides: Partial<AuthProvider>): AuthProvider {
  return {
    id: 'supabase',
    isConfigured: true,
    signInWithGoogle: async () => ({ ok: false, reason: 'provider_error', messageKey: 'auth.redirecting' }),
    signInWithMembershipNumber: async () => ({ ok: false, reason: 'invalid_credentials', messageKey: 'auth.errors.generic' }),
    signOut: async () => {},
    getSession: async () => null,
    requiresMfa: async () => false,
    getMfaStatus: async () => ({ currentLevel: 'aal1', nextLevel: 'aal1', factors: [] }),
    enrollMfa: async () => ({ id: 'factor-1', qrCode: 'data:image/svg+xml,qr', secret: 'SECRET', uri: 'otpauth://totp/test' }),
    challengeMfa: async () => 'challenge-1',
    verifyMfa: async () => ({ ok: false, reason: 'provider_error', messageKey: 'mfa.errors.invalidCode' }),
    removeMfaFactor: async () => {},
    onSessionChange: () => () => {},
    ...overrides,
  };
}

/** Puts a provider return in the URL, the way Google hands the browser back. */
function arriveFromProvider(query: string) {
  window.history.replaceState({}, '', `/${query}`);
}

afterEach(() => {
  setAuthProvider(null);
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
});

describe('provider return', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('reads the return from the URL the provider uses', () => {
    arriveFromProvider('?code=abc123');
    expect(isProviderReturn()).toBe(true);
    arriveFromProvider('');
    expect(isProviderReturn()).toBe(false);
  });

  it('exchanges a valid code and lands on the portal, not on the public page', async () => {
    arriveFromProvider('?code=abc123');
    sessionStorage.setItem('asos.returnTo', '#/admin/members');
    setAuthProvider(provider({ getSession: async () => session }));

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<AuthReturn pollMs={10} timeoutMs={2000} />} />
          <Route path="/admin/members" element={<p>سجل الأعضاء</p>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('سجل الأعضاء')).toBeInTheDocument();
    // The one-time code is gone from the URL, so a reload cannot replay it.
    expect(window.location.search).not.toContain('code=');
  });

  it('lands on the portal home when no route was remembered', async () => {
    arriveFromProvider('?code=abc123');
    setAuthProvider(provider({ getSession: async () => session }));

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<AuthReturn pollMs={10} timeoutMs={2000} />} />
          <Route path="/admin" element={<p>لوحة المتابعة</p>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('لوحة المتابعة')).toBeInTheDocument();
  });

  it('shows the provider\'s own failure instead of returning silently to the home page', async () => {
    arriveFromProvider('?error=access_denied&error_description=User%20cancelled');
    setAuthProvider(provider({}));

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<AuthReturn pollMs={10} timeoutMs={200} />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('auth-return-failed')).toBeInTheDocument();
    expect(screen.getByText('User cancelled')).toBeInTheDocument();
  });

  it('reports an expired or unexchanged code instead of leaving the visitor signed out in silence', async () => {
    arriveFromProvider('?code=expired');
    setAuthProvider(provider({ getSession: async () => null }));

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<AuthReturn pollMs={10} timeoutMs={60} />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('auth-return-failed')).toBeInTheDocument();
  });
});

describe('provider return transport failures', () => {
  beforeAll(async () => { await initI18n('ar'); });
  for (const [name, getSession] of [
    ['rejected', async () => { throw new Error('network'); }],
    ['never resolved', () => new Promise<AuthSession | null>(() => {})],
  ] as const) {
    it('shows a bounded failure for a ' + name + ' session read', async () => {
      arriveFromProvider('?code=synthetic');
      setAuthProvider(provider({ getSession }));
      render(<MemoryRouter><AuthReturn pollMs={10} timeoutMs={60} /></MemoryRouter>);
      expect(await screen.findByTestId('auth-return-failed')).toBeInTheDocument();
      expect(screen.queryByTestId('auth-return-working')).toBeNull();
    });
  }
});
