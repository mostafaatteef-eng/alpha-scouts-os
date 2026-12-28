import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Layout } from '../../src/app/Layout';
import { setAuthProvider, type AuthProvider } from '../../src/core/auth';
import { ALL_CAPABILITIES, setCapabilityRepository } from '../../src/core/capabilities';

/**
 * The bar answers "who am I signed in as", and an address is not an answer.
 *
 * The owner photographed `cu7f37a@login.alpha-scouts.invalid` in the top bar on #/leader/awards on 2026-12-28. The
 * accounts are created with a generated login address, and for an account created without a name that address was
 * written into `full_name` - so the bar drew the address as if it were the person. Two guards are tested here: the
 * provider refuses to call an address a name, and the bar refuses to draw one whatever it is handed.
 */
const provider = (account: { email: string | null; name: string | null; loginCode?: string | null } | null): AuthProvider => ({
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
  getAccount: async () => account,
});

const renderAt = async (path: string) => {
  const router = createMemoryRouter([{ path: '/', element: <Layout />, children: [{ path: '*', element: null }] }], {
    initialEntries: [path],
  });
  render(<RouterProvider router={router} />);
  return screen.findByTestId('account');
};

afterEach(() => {
  setAuthProvider(null);
  setCapabilityRepository(null);
});

describe('the identity in the header', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('shows the person, not the login address, on the leader portal', async () => {
    setCapabilityRepository({ isConfigured: true, load: async () => ALL_CAPABILITIES });
    setAuthProvider(provider({ email: 'cu7f37a@login.alpha-scouts.invalid', name: 'مصطفى عاطف', loginCode: 'AS-1042' }));
    const account = await renderAt('/leader/awards');
    expect(account.textContent).toContain('مصطفى عاطف');
    expect(account.textContent).not.toContain('@');
  });

  it('falls back to the login code when the account has no name', async () => {
    setCapabilityRepository({ isConfigured: true, load: async () => ALL_CAPABILITIES });
    setAuthProvider(provider({ email: 'cu7f37a@login.alpha-scouts.invalid', name: null, loginCode: 'AS-1042' }));
    const account = await renderAt('/leader/awards');
    expect(account.textContent).toContain('AS-1042');
    expect(account.textContent).not.toContain('@');
  });

  it('draws no address even when the provider hands one over as a name', async () => {
    setCapabilityRepository({ isConfigured: true, load: async () => ALL_CAPABILITIES });
    setAuthProvider(provider({ email: 'cu7f37a@login.alpha-scouts.invalid', name: 'cu7f37a@login.alpha-scouts.invalid' }));
    const account = await renderAt('/leader/awards');
    expect(account.textContent).not.toContain('@');
  });
});
