import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate , Link} from 'react-router-dom';
import { getAuthProvider } from '../../core/auth';
import { getAccountsRepository } from '../../core/accounts';
import { resolveHomePath } from '../../core/member/portal';

/**
 * The one screen that replaces a password: the forced change after an administrator hands over a temporary one, and
 * the ordinary change a person starts from the account menu in the header.
 *
 * The accounts screen says the temporary password is handed over once and changed on the first sign-in, and
 * `staff_accounts.must_change_password` is what makes that true rather than a promise. The gate in
 * `RequireSession` sends the account here while the flag is set; this screen replaces the password and then asks the
 * database to record it (0176). If the record fails, the screen says so instead of letting the person believe the
 * change took effect — the flag is the thing that decides whether they are asked again.
 *
 * The current password is required either way and is checked against the account before anything is replaced: a
 * session left open on a shared machine is not permission to take the account over.
 */
export function ChangePassword() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (current === '') {
      setError(t('password.errors.currentRequired'));
      return;
    }
    if (password.length < 12) {
      setError(t('password.errors.tooShort'));
      return;
    }
    if (password !== confirm) {
      setError(t('password.errors.mismatch'));
      return;
    }
    setBusy(true);
    try {
      // The current password is checked before anything is replaced. Without it, anyone who walked up to an open
      // session could set a new password and lock the owner out of his own account.
      const known = await getAuthProvider().verifyPassword(current);
      if (!known) {
        setError(t('password.errors.currentWrong'));
        return;
      }
      const changed = await getAuthProvider().updatePassword(password);
      if (!changed.ok) {
        setError(t('password.errors.failed'));
        return;
      }
      const recorded = await getAccountsRepository().markPasswordChanged();
      if (!recorded.ok) {
        setError(t('password.errors.notRecorded'));
        return;
      }
      const home = await resolveHomePath();
      navigate(home, { replace: true });
    } catch {
      setError(t('password.errors.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="as-root" style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 'var(--as-6)' }}>
      <div className="as-card" style={{ width: 'min(460px, 100%)' }}>
        <div className="as-card__body as-stack">
          <div className="as-brand" style={{ padding: 0 }}>
            <img src={`${import.meta.env.BASE_URL}branding/logo-horizontal-teal.webp`} alt="Alpha Scouts" />
          </div>
          <div>
            <h1 className="as-h2">{t('password.title')}</h1>
            <p className="as-sm as-muted">{t('password.subtitle')}</p>
          </div>
          <form className="as-stack" onSubmit={onSubmit} noValidate>
            <div className="as-field">
              <label className="as-label" htmlFor="current-password">{t('password.current')}</label>
              <input
                id="current-password"
                className="as-input"
                type="password"
                autoComplete="current-password"
                dir="ltr"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </div>
            <div className="as-field">
              <label className="as-label" htmlFor="new-password">{t('password.new')}</label>
              <input
                id="new-password"
                className="as-input"
                type="password"
                autoComplete="new-password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="as-field">
              <label className="as-label" htmlFor="confirm-password">{t('password.confirm')}</label>
              <input
                id="confirm-password"
                className="as-input"
                type="password"
                autoComplete="new-password"
                dir="ltr"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
            {error ? <p className="as-error-text" role="alert">{error}</p> : null}
            <button type="submit" className="as-btn as-btn--primary" disabled={busy}>
              {busy ? t('password.saving') : t('password.save')}
            </button>
          </form>
          <Link className="as-sm as-link" to="/" data-testid="back-home">{t('auth.backHome')}</Link>
        </div>
      </div>
    </div>
  );
}
