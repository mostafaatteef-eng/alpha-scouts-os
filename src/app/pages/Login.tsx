import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { getAuthProvider } from '../../core/auth';
import { appBaseUrl, hasReturnRoute, rememberReturnRoute, takeReturnRoute, toRouterPath } from '../../core/auth/urls';
import { resolveHomePath } from '../../core/member/portal';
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
    if (busy) return;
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
    try {
      const result = await provider.signInWithMembershipNumber(parsed.data);
      if (!result.ok) {
        setFailure(result.reason);
        return;
      }
      const from = (location.state as { from?: string } | null)?.from;
      const remembered = takeReturnRoute();
      // Where this account belongs is the server's answer (`app.my_portal`, 0065), not the browser's guess: a scout
      // lands on their own portal, everyone else keeps the administrative area. A route they were sent here to reach
      // still wins, so a deep link is not lost by signing in.
      const home = await resolveHomePath();
      navigate(remembered ?? (from ? toRouterPath(`#${from}`) : null) ?? home, { replace: true });
    } catch {
      setFailure('provider_error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="as-root" style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 'var(--as-6)' }}>
      <div className="as-card" style={{ width: 'min(420px, 100%)' }}>
        <div className="as-card__body as-stack">
          <Link className="as-brand" to="/" style={{ padding: 0, display: 'block' }} aria-label={t('auth.backHome')}>
            <img src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.png`} alt="Alpha Scouts" />
          </Link>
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
                onClick={async () => {
                  if (busy) return;
                  setFailure(null);
                  setBusy(true);
                  if (!hasReturnRoute()) rememberReturnRoute('#/admin');
                  try {
                    const result = await provider.signInWithGoogle(appBaseUrl());
                    // The provider reports an initiated redirect separately from a failure.
                    if (!result.ok && result.messageKey !== 'auth.redirecting') setFailure(result.reason);
                  } catch {
                    setFailure('provider_error');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t('auth.google')}
              </button>
              <p className="as-xs as-faint">{t('auth.genericNotice')}</p>
            </div>
          </form>
          {/* Signing in is not the only way out of this screen: the public page is one link away. */}
          <Link className="as-sm as-link" to="/" data-testid="back-home">{t('auth.backHome')}</Link>
        </div>
      </div>
    </div>
  );
}
