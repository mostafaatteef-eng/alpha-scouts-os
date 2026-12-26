import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { RequireSession } from '../../src/app/RequireSession';
import { setAuthProvider } from '../../src/core/auth';
import type { AuthProvider, AuthSession } from '../../src/core/auth/provider';
import { rememberReturnRoute } from '../../src/core/auth/urls';

const session: AuthSession = { userId: 'u-1', expiresAt: new Date().toISOString(), verified: true };

function provider(overrides: Partial<AuthProvider>): AuthProvider {
  return {
    id: 'supabase',
    isConfigured: true,
    signInWithGoogle: async () => ({ ok: false, reason: 'provider_error', messageKey: 'auth.redirecting' }),
    signInWithMembershipNumber: async () => ({ ok: false, reason: 'invalid_credentials', messageKey: 'auth.errors.generic' }),
    signOut: async () => {},
    getSession: async () => null,
    onSessionChange: () => () => {},
    ...overrides,
  };
}

afterEach(() => {
  setAuthProvider(null);
  sessionStorage.clear();
});

describe('session gate', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('asks for sign-in instead of showing a 404', async () => {
    setAuthProvider(provider({}));
    render(
      <MemoryRouter initialEntries={['/admin/members']}>
        <Routes>
          <Route
            path="/admin/members"
            element={
              <RequireSession>
                <p>سجل الأعضاء</p>
              </RequireSession>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('sign-in-required')).toBeInTheDocument();
    expect(screen.queryByText('سجل الأعضاء')).toBeNull();
  });

  it('returns to the remembered route once the session arrives after an OAuth return', async () => {
    rememberReturnRoute('#/admin/members');
    let fire: ((value: AuthSession | null) => void) | null = null;
    // A provider that has delivered a session returns it on the next ask. The mock has to model
    // that: the page the gate restores mounts its own gate, which asks again, and a mock that kept
    // answering "no session" would fail a working app for a reason that cannot happen in practice.
    let current: AuthSession | null = null;
    setAuthProvider(
      provider({
        getSession: async () => current,
        onSessionChange: (listener) => {
          fire = listener;
          return () => {};
        },
      }),
    );

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin" element={<RequireSession><p>لوحة المتابعة</p></RequireSession>} />
          <Route path="/admin/members" element={<RequireSession><p>سجل الأعضاء</p></RequireSession>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('sign-in-required')).toBeInTheDocument();
    current = session;
    fire?.(session);
    expect(await screen.findByText('سجل الأعضاء')).toBeInTheDocument();
  });

  it('opens immediately when a session is already present', async () => {
    setAuthProvider(provider({ getSession: async () => session }));
    render(
      <MemoryRouter initialEntries={['/admin/members']}>
        <Routes>
          <Route path="/admin/members" element={<RequireSession><p>سجل الأعضاء</p></RequireSession>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('سجل الأعضاء')).toBeInTheDocument();
  });
});
