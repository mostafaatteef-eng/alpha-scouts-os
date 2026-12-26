import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { getAuthProvider } from '../../core/auth';
import { appBaseUrl, rememberReturnRoute } from '../../core/auth/urls';
import type { AuthFailureReason } from '../../core/auth/provider';

const schema = z.object({
  membershipNumber: z.string().trim().min(3, 'auth.errors.membershipRequired'),
  password: z.string().min(8, 'auth.errors.passwordRequired'),
});

/**
 * Membership-number sign-in. Every failure is reported with the same generic
 * message, and validation runs before any provider call, so the form cannot be
 * used to probe whether a membership number exists.
 */
export function Login() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [membershipNumber, setMembershipNumber] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<AuthFailureReason | null>(null);
  const [busy, setBusy] = useState(false);

  const provider = getAuthProvider();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFailure(null);
    const parsed = schema.safeParse({ membershipNumber, password });
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === 'string') fieldErrors[key] = issue.message;
      }
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    setBusy(true);
    const result = await provider.signInWithMembershipNumber(parsed.data);
    setBusy(false);
    if (!result.ok) {
      setFailure(result.reason);
      return;
    }
    // A successful sign-in used to leave the visitor on the login screen.
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from && from.startsWith('/') ? from : '/admin', { replace: true });
  }

  return (
    <div className="as-root" style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 'var(--as-6)' }}>
      <div className="as-card" style={{ width: 'min(420px, 100%)' }}>
        <div className="as-card__body as-stack">
          <div className="as-brand" style={{ padding: 0 }}>
            <img src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`} alt="Alpha Scouts" />
          </div>
          <div>
            <h1 className="as-h2">{t('auth.title')}</h1>
            <p className="as-sm as-muted">{t('auth.subtitle')}</p>
          </div>

          {!provider.isConfigured && (
            <div className="as-panel" style={{ padding: 'var(--as-3)' }}>
              <p className="as-sm" style={{ color: 'var(--as-warning)' }}>{t('auth.notConfigured')}</p>
            </div>
          )}

          <form onSubmit={onSubmit} noValidate>
            <div className="as-stack">
              <div className="as-field">
                <label className="as-label" htmlFor="membership">{t('auth.membershipNumber')}</label>
                <input
                  id="membership"
                  className="as-input"
                  value={membershipNumber}
                  onChange={(e) => setMembershipNumber(e.target.value)}
                  aria-invalid={Boolean(errors['membershipNumber'])}
                  autoComplete="username"
                  dir="ltr"
                />
                {errors['membershipNumber'] && (
                  <span className="as-error-text">{t(errors['membershipNumber'])}</span>
                )}
              </div>

              <div className="as-field">
                <label className="as-label" htmlFor="password">{t('auth.password')}</label>
                <input
                  id="password"
                  className="as-input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={Boolean(errors['password'])}
                  autoComplete="current-password"
                />
                {errors['password'] && <span className="as-error-text">{t(errors['password'])}</span>}
              </div>

              {failure && (
                <p className="as-sm" role="alert" style={{ color: failure === 'not_configured' ? 'var(--as-warning)' : 'var(--as-danger)' }}>
                  {failure === 'not_configured'
                    ? t('auth.notConfigured')
                    : failure === 'rate_limited'
                      ? t('auth.errors.rateLimited')
                      : t('auth.errors.generic')}
                </p>
              )}

              <button className="as-btn as-btn--primary as-btn--block" type="submit" disabled={busy}>
                {busy ? t('auth.signingIn') : t('auth.signIn')}
              </button>
              <button
                className="as-btn as-btn--block"
                type="button"
                disabled={!provider.isConfigured || busy}
                onClick={() => {
                  // The return URL is the deployment base, not the origin: on a sub-path deploy the
                  // origin alone lands on the domain root and 404s. The intended route is remembered
                  // locally and restored when the provider returns.
                  //
                  // Where the visitor stands right now is the sign-in screen, and remembering that
                  // sends them back to it after a successful sign-in. The router path is the truth
                  // here: this is a hash router, so `location.hash` is a fragment *inside* the route
                  // and is empty on /login.
                  const here = `${location.pathname}${location.search}`;
                  rememberReturnRoute(here.startsWith('/login') || here === '/' ? '#/admin' : `#${here}`);
                  void provider.signInWithGoogle(appBaseUrl());
                }}
              >
                {t('auth.google')}
              </button>
              <p className="as-xs as-faint">{t('auth.genericNotice')}</p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
