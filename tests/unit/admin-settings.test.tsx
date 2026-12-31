import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { AdminSettings } from '../../src/app/pages/AdminSettings';
import { setAuthProvider, type AuthProvider } from '../../src/core/auth';

/**
 * The «ملفي» card states which of three things is true.
 *
 * It used to draw «—» for both "still reading" and "the read failed", and «—» already means "this account has no login
 * code" — the owner's own account has no code in its session metadata. A person looking at the card could not tell
 * whether to wait, reload, or accept that there is no code. Each ending is asserted here.
 */
const providerWith = (account: { name: string | null; loginCode?: string | null } | null, delay = 0): AuthProvider => ({
  id: 'supabase',
  isConfigured: true,
  signInWithMembershipNumber: async () => ({ ok: false, reason: 'invalid_credentials', messageKey: 'auth.errors.generic' }),
  updatePassword: async () => ({ ok: false, reason: 'error', messageKey: 'auth.errors.generic' }),
  signOut: async () => {},
  getSession: async () => ({ userId: 'u1', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), verified: true }),
  requiresMfa: async () => false,
  getMfaStatus: async () => ({ level: 'aal1', factors: [] }),
  enrollMfa: async () => ({ factorId: '', qr: '', secret: '' }),
  challengeMfa: async () => '',
  verifyMfa: async () => ({ ok: false, reason: 'invalid_credentials', messageKey: 'auth.errors.generic' }),
  removeMfaFactor: async () => {},
  onSessionChange: () => () => {},
  getAccount: async () => {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    return account ? { email: null, name: account.name, loginCode: account.loginCode ?? null } : null;
  },
});

const renderCard = () =>
  render(
    <MemoryRouter>
      <AdminSettings />
    </MemoryRouter>,
  );

beforeAll(async () => {
  await initI18n('ar');
});

afterEach(() => {
  setAuthProvider(null);
});

describe('«ملفي» — the three endings', () => {
  it('says it is loading while the account is being read', async () => {
    setAuthProvider(providerWith({ name: 'مصطفى عاطف', loginCode: 'L-DC85XG' }, 40));
    renderCard();
    expect(screen.getByText(/جارٍ تحميل بيانات حسابك/)).toBeTruthy();
    expect(await screen.findByText('L-DC85XG')).toBeTruthy();
  });

  it('shows the name and the login code when the read succeeds', async () => {
    setAuthProvider(providerWith({ name: 'مصطفى عاطف', loginCode: 'L-DC85XG' }));
    renderCard();
    expect(await screen.findByText('مصطفى عاطف')).toBeTruthy();
    expect(await screen.findByText('L-DC85XG')).toBeTruthy();
  });

  it('says the read failed rather than drawing an empty code', async () => {
    setAuthProvider(providerWith(null));
    renderCard();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/مش قادر أقرا بيانات حسابك/);
  });
});
