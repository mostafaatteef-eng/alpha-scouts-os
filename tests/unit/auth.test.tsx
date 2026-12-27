import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render as rtlRender, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { initI18n } from '../../src/app/i18n';
import { Login } from '../../src/app/pages/Login';
import { getAuthProvider, setAuthProvider } from '../../src/core/auth';
import { UnconfiguredAuthProvider } from '../../src/core/auth/unconfigured';
import { SupabaseAuthProvider } from '../../src/core/auth/supabase';
import { isAuthConfigured, readAuthEnv } from '../../src/core/auth/env';

// The login screen reads the router (it navigates after a successful sign-in), so every render
// goes through a router.
const render = (ui: React.ReactElement) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>);

// The suite must pass with and without real credentials in the environment, so
// every test states which provider it exercises instead of relying on the env.
afterEach(() => {
  setAuthProvider(null);
});

describe('authentication provider contract', () => {
  it('refuses every sign-in when nothing is configured, and never invents a session', async () => {
    const provider = new UnconfiguredAuthProvider();
    const password = await provider.signInWithMembershipNumber({ membershipNumber: 'S-001', password: 'correct horse' });
    const google = await provider.signInWithGoogle('/admin');
    expect(password).toEqual({ ok: false, reason: 'not_configured', messageKey: 'auth.notConfigured' });
    expect(google.ok).toBe(false);
    expect(await provider.getSession()).toBeNull();
    expect(provider.isConfigured).toBe(false);
  });

  it('treats missing environment values as unconfigured', () => {
    expect(isAuthConfigured(readAuthEnv({}))).toBe(false);
  });

  it('treats a present URL and anon key as configured', () => {
    const env = readAuthEnv({
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'anon-key-placeholder-value-123456',
    });
    expect(isAuthConfigured(env)).toBe(true);
  });

  it('uses the refusing provider when none is supplied', () => {
    setAuthProvider(new UnconfiguredAuthProvider());
    expect(getAuthProvider().id).toBe('unconfigured');
    expect(getAuthProvider().isConfigured).toBe(false);
  });

  it('builds the Supabase provider when a URL and anon key are configured', () => {
    const provider = new SupabaseAuthProvider({
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'anon-key-placeholder-value-123456',
    });
    expect(provider.id).toBe('supabase');
    expect(provider.isConfigured).toBe(true);
  });
});

describe('membership-number sign-in form', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('validates before calling the provider', async () => {
    setAuthProvider(new UnconfiguredAuthProvider());
    const user = userEvent.setup();
    render(<Login />);
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    expect(await screen.findByText('أدخل رقم العضوية')).toBeInTheDocument();
    expect(screen.getByText('كلمة المرور 8 أحرف على الأقل')).toBeInTheDocument();
  });

  it('states that sign-in is unavailable instead of pretending it worked', async () => {
    setAuthProvider(new UnconfiguredAuthProvider());
    const user = userEvent.setup();
    render(<Login />);
    await user.type(screen.getByLabelText('رقم العضوية أو كود الدخول'), 'S-001');
    await user.type(screen.getByLabelText('كلمة المرور'), 'a-long-password');
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    const alerts = await screen.findAllByText(/غير مفعّل في هذه النسخة/);
    expect(alerts.length).toBeGreaterThan(0);
  });

  it('keeps the Google button disabled while no provider exists', () => {
    setAuthProvider(new UnconfiguredAuthProvider());
    render(<Login />);
    expect(screen.getByRole('button', { name: 'الدخول بحساب Google' })).toBeDisabled();
  });

  it('enables Google sign-in once Supabase is configured', () => {
    const provider = new SupabaseAuthProvider({
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'anon-key-placeholder-value-123456',
    });
    setAuthProvider(provider);
    render(<Login />);
    expect(screen.getByRole('button', { name: 'الدخول بحساب Google' })).toBeEnabled();
    expect(screen.queryByText(/غير مفعّل في هذه النسخة/)).not.toBeInTheDocument();
    setAuthProvider(null);
  });
});

describe('sign-in failure recovery', () => {
  beforeAll(async () => { await initI18n('ar'); });
  afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks(); });

  it('re-enables membership sign-in after a rejected provider request', async () => {
    const provider = new UnconfiguredAuthProvider();
    vi.spyOn(provider, 'signInWithMembershipNumber').mockRejectedValue(new Error('network'));
    setAuthProvider(provider);
    const user = userEvent.setup();
    render(<Login />);
    await user.type(screen.getByLabelText('رقم العضوية أو كود الدخول'), 'S-001');
    await user.type(screen.getByLabelText('كلمة المرور'), 'a-long-password');
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('بيانات الدخول غير صحيحة');
    expect(screen.getByRole('button', { name: 'تسجيل الدخول' })).toBeEnabled();
  });

  it('keeps the original return route and reports Google provider failure', async () => {
    const provider = new SupabaseAuthProvider({
      VITE_SUPABASE_URL: 'https://example.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'anon-key-placeholder-value-123456',
    });
    vi.spyOn(provider, 'signInWithGoogle').mockRejectedValue(new Error('network'));
    setAuthProvider(provider);
    sessionStorage.setItem('asos.returnTo', '#/admin/members');
    const user = userEvent.setup();
    render(<Login />);
    await user.click(screen.getByRole('button', { name: 'الدخول بحساب Google' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(sessionStorage.getItem('asos.returnTo')).toBe('#/admin/members');
    expect(screen.getByRole('button', { name: 'الدخول بحساب Google' })).toBeEnabled();
  });
});
