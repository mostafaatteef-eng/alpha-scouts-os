import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Login } from '../../src/app/pages/Login';
import { setAuthProvider } from '../../src/core/auth';
import { appBaseUrl, toRouterPath } from '../../src/core/auth/urls';
import type { AuthProvider } from '../../src/core/auth/provider';

afterEach(() => {
  setAuthProvider(null);
  vi.unstubAllEnvs();
});

describe('deployment URLs', () => {
  it('builds the return URL from the base path on a root deployment', () => {
    vi.stubEnv('BASE_URL', '/');
    expect(appBaseUrl()).toBe(`${window.location.origin}/`);
  });

  it('builds the return URL from the base path on the GitHub Pages sub-path', () => {
    vi.stubEnv('BASE_URL', '/alpha-scouts-os/');
    // The origin alone drops /alpha-scouts-os/, which is the defect this covers.
    expect(appBaseUrl()).toBe(`${window.location.origin}/alpha-scouts-os/`);
    expect(appBaseUrl()).not.toBe(`${window.location.origin}/`);
  });

  it('accepts only in-app routes as a return path', () => {
    expect(toRouterPath('#/admin/members')).toBe('/admin/members');
    expect(toRouterPath('#/admin/applications')).toBe('/admin/applications');
    expect(toRouterPath('https://evil.example/steal')).toBeNull();
    expect(toRouterPath('//evil.example')).toBeNull();
    expect(toRouterPath(null)).toBeNull();
  });
});

describe('sign-in completion', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('leaves the login screen for the portal after a successful sign-in', async () => {
    const provider: AuthProvider = {
      id: 'supabase',
      isConfigured: true,
      signInWithGoogle: async () => ({ ok: false, reason: 'provider_error', messageKey: 'auth.redirecting' }),
      signInWithMembershipNumber: async () => ({
        ok: true,
        session: { userId: 'u-1', expiresAt: new Date().toISOString(), verified: true },
      }),
      signOut: async () => {},
      getSession: async () => null,
      requiresMfa: async () => false,
      getMfaStatus: async () => ({ currentLevel: 'aal1', nextLevel: 'aal1', factors: [] }),
      enrollMfa: async () => ({ id: 'factor-1', qrCode: 'data:image/svg+xml,qr', secret: 'SECRET', uri: 'otpauth://totp/test' }),
      challengeMfa: async () => 'challenge-1',
      verifyMfa: async () => ({ ok: false, reason: 'provider_error', messageKey: 'mfa.errors.invalidCode' }),
      removeMfaFactor: async () => {},
      onSessionChange: () => () => {},
    };
    setAuthProvider(provider);

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/admin" element={<p>لوحة المتابعة</p>} />
        </Routes>
      </MemoryRouter>,
    );

    await userEvent.type(screen.getByLabelText('رقم العضوية أو كود الدخول'), 'AS-0001');
    await userEvent.type(screen.getByLabelText('كلمة المرور'), 'correct horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));

    expect(await screen.findByText('لوحة المتابعة')).toBeInTheDocument();
  });
});
