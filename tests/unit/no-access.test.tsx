import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { NoAccess } from '../../src/app/pages/NoAccess';
import { PortalGuard } from '../../src/app/PortalGuard';
import { setAuthProvider } from '../../src/core/auth';
import type { AuthProvider, AuthSession } from '../../src/core/auth/provider';
import {
  portalHomePath,
  resolveHomePath,
  setMemberPortalRepository,
  type MemberPortalRepository,
} from '../../src/core/member/portal';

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

/** The server's answer for an account that holds nothing: no home portal, no areas. */
const holdsNothing: MemberPortalRepository = {
  isConfigured: true,
  load: async () => ({ ok: false, reason: 'forbidden' }),
  portal: async () => ({ ok: true, data: null }),
  portalAccess: async () => ({ ok: true, data: { home: null, areas: [] } }),
};

/** The owner's own answer: a home portal, so this address is not his refusal to read. */
const hasAdmin: MemberPortalRepository = {
  isConfigured: true,
  load: async () => ({ ok: false, reason: 'error' }),
  portal: async () => ({ ok: true, data: 'admin' }),
  portalAccess: async () => ({ ok: true, data: { home: 'admin', areas: ['admin', 'leader'] } }),
};

const noSession: MemberPortalRepository = {
  isConfigured: true,
  load: async () => ({ ok: false, reason: 'no_session' }),
  portal: async () => ({ ok: false, reason: 'no_session' }),
  portalAccess: async () => ({ ok: false, reason: 'no_session' }),
};

afterEach(() => {
  setAuthProvider(null);
  setMemberPortalRepository(null);
});

describe('the no-access screen', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('sends a visitor with no session to the sign-in screen instead of showing the refusal', async () => {
    setAuthProvider(provider({ getSession: async () => null }));
    render(
      <MemoryRouter initialEntries={['/no-access']}>
        <Routes>
          <Route path="/no-access" element={<NoAccess />} />
          <Route path="/login" element={<p>تسجيل الدخول</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('تسجيل الدخول')).toBeInTheDocument();
    expect(screen.queryByTestId('no-access')).toBeNull();
  });

  it('names the refusal and offers the way back to a signed-in account with no portal', async () => {
    setAuthProvider(provider({ getSession: async () => session }));
    setMemberPortalRepository(holdsNothing);
    render(
      <MemoryRouter initialEntries={['/no-access']}>
        <Routes>
          <Route path="/no-access" element={<NoAccess />} />
          <Route path="/login" element={<p>تسجيل الدخول</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('no-access')).toBeInTheDocument();
    expect(screen.getByText('مش عندك صلاحية للصفحة دي')).toBeInTheDocument();
    // What the person needs is named, not just refused: a role or a permission the administrator sets.
    expect(screen.getByText(/دور أو صلاحية/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'رجوع للوحة' })).toBeInTheDocument();
    expect(screen.queryByText('تسجيل الدخول')).toBeNull();
  });

  it('sends an account that does hold a portal to that portal instead of refusing it', async () => {
    setAuthProvider(provider({ getSession: async () => session }));
    // The defect the owner met: the screen asserted "no role" without asking the server, for an account whose home is
    // the administration portal.
    setMemberPortalRepository(hasAdmin);
    render(
      <MemoryRouter initialEntries={['/no-access']}>
        <Routes>
          <Route path="/no-access" element={<NoAccess />} />
          <Route path="/admin" element={<p>لوحة المتابعة</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('لوحة المتابعة')).toBeInTheDocument();
    expect(screen.queryByTestId('no-access')).toBeNull();
  });

  it('is where the guard sends an account the server gives no area, and not a 404', async () => {
    setAuthProvider(provider({ getSession: async () => session }));
    setMemberPortalRepository(holdsNothing);
    render(
      <MemoryRouter initialEntries={['/admin/members']}>
        <Routes>
          <Route element={<PortalGuard />}>
            <Route path="/admin/members" element={<p>سجل الأعضاء</p>} />
          </Route>
          <Route path="/no-access" element={<NoAccess />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('no-access')).toBeInTheDocument();
    expect(screen.queryByText('سجل الأعضاء')).toBeNull();
    // The refusal carries the path that was refused, so the person can tell an administrator what to open.
    expect(screen.getByText(/\/admin\/members/)).toBeInTheDocument();
  });

  it('never sends a visitor without a session to the refusal screen', async () => {
    // A refused call is not a refusal of the account: with no session the sign-in redirect keeps its old answer.
    setMemberPortalRepository(noSession);
    expect(await resolveHomePath()).toBe('/admin');
    // And an account that holds nothing is the only one whose home is the refusal screen.
    expect(portalHomePath(null)).toBe('/no-access');
    expect(portalHomePath('member')).toBe('/member');
  });
});
