import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Mfa } from '../../src/app/pages/Mfa';
import { setAuthProvider } from '../../src/core/auth';
import type { AuthProvider, AuthSession } from '../../src/core/auth/provider';

const session: AuthSession = { userId: 'admin-1', expiresAt: new Date(Date.now() + 3600_000).toISOString(), verified: true };

afterEach(() => {
  setAuthProvider(null);
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('privileged MFA step', () => {
  beforeAll(async () => { await initI18n('ar'); });

  it('enrols a TOTP factor, verifies the six-digit challenge and returns to the intended route', async () => {
    const challengeMfa = vi.fn(async () => 'challenge-1');
    const verifyMfa = vi.fn(async () => ({ ok: true as const, session }));
    const provider: AuthProvider = {
      id: 'supabase',
      isConfigured: true,
      signInWithGoogle: async () => ({ ok: false, reason: 'provider_error', messageKey: 'auth.redirecting' }),
      signInWithMembershipNumber: async () => ({ ok: false, reason: 'invalid_credentials', messageKey: 'auth.errors.generic' }),
      signOut: async () => {},
      getSession: async () => session,
      onSessionChange: () => () => {},
      requiresMfa: async () => true,
      getMfaStatus: async () => ({ currentLevel: 'aal1', nextLevel: 'aal2', factors: [] }),
      enrollMfa: async () => ({
        id: 'factor-1',
        qrCode: 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22/%3E',
        secret: 'SYNTHETIC-SECRET',
        uri: 'otpauth://totp/Alpha%20Scouts:test',
      }),
      challengeMfa,
      verifyMfa,
      removeMfaFactor: async () => {},
    };
    setAuthProvider(provider);
    sessionStorage.setItem('asos.returnTo', '#/admin/finance');

    render(
      <MemoryRouter initialEntries={['/mfa']}>
        <Routes>
          <Route path="/mfa" element={<Mfa />} />
          <Route path="/admin/finance" element={<p>المالية بعد التحقق</p>} />
        </Routes>
      </MemoryRouter>,
    );

    await userEvent.click(await screen.findByRole('button', { name: 'إعداد تطبيق المصادقة' }));
    expect(await screen.findByText('SYNTHETIC-SECRET')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('رمز التحقق'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'تأكيد ومتابعة' }));

    expect(await screen.findByText('المالية بعد التحقق')).toBeInTheDocument();
    expect(challengeMfa).toHaveBeenCalledWith('factor-1');
    expect(verifyMfa).toHaveBeenCalledWith('factor-1', 'challenge-1', '123456');
  });

  it('does not accept a short code', async () => {
    const verifyMfa = vi.fn(async () => ({ ok: true as const, session }));
    setAuthProvider({
      id: 'supabase',
      isConfigured: true,
      signInWithGoogle: async () => ({ ok: false, reason: 'provider_error', messageKey: 'auth.redirecting' }),
      signInWithMembershipNumber: async () => ({ ok: false, reason: 'invalid_credentials', messageKey: 'auth.errors.generic' }),
      signOut: async () => {},
      getSession: async () => session,
      onSessionChange: () => () => {},
      requiresMfa: async () => true,
      getMfaStatus: async () => ({
        currentLevel: 'aal1',
        nextLevel: 'aal2',
        factors: [{ id: 'factor-verified', status: 'verified', friendlyName: 'Phone' }],
      }),
      enrollMfa: async () => ({ id: 'factor-1', qrCode: 'data:image/svg+xml,qr', secret: 'SECRET', uri: 'otpauth://totp/test' }),
      challengeMfa: async () => 'challenge-1',
      verifyMfa,
      removeMfaFactor: async () => {},
    });

    render(
      <MemoryRouter initialEntries={['/mfa']}>
        <Routes>
          <Route path="/mfa" element={<Mfa />} />
          <Route path="/admin" element={<p>لوحة المتابعة</p>} />
        </Routes>
      </MemoryRouter>,
    );

    const code = await screen.findByLabelText('رمز التحقق');
    await userEvent.type(code, '123');
    expect(screen.getByRole('button', { name: 'تأكيد ومتابعة' })).toBeDisabled();
    expect(verifyMfa).not.toHaveBeenCalled();
  });
});
