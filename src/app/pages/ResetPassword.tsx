import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ShieldQuestion } from 'lucide-react';
import { getRecoveryRepository, MIN_RECOVERY_PASSWORD, type RecoveryFailure } from '../../core/recovery';
import './activate.css';

type State = { kind: 'form' } | { kind: 'busy' } | { kind: 'done' } | { kind: 'failed'; reason: RecoveryFailure };

/**
 * The public recovery page: login code, the one-time code an administrator handed over, and a new password.
 *
 * Every failure looks the same on purpose, except the one the person can fix: a password under the floor is named,
 * because telling them "wrong code" when the code was right and the password was short would burn an attempt and send
 * them back to the administrator for nothing. A wrong login code and a wrong recovery code are indistinguishable here,
 * which is what keeps this page from answering whether a code exists.
 *
 * The recovery code is never put in the URL, in storage or in a log: it is typed, used once, and gone from this screen
 * the moment the password is set.
 */
export function ResetPassword() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getRecoveryRepository();

  const [state, setState] = useState<State>({ kind: 'form' });
  const [loginCode, setLoginCode] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [mismatch, setMismatch] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== confirm) {
      setMismatch(true);
      return;
    }
    setMismatch(false);
    setState({ kind: 'busy' });
    const result = await repo.redeem({ loginCode, code, password });
    if (result.ok) {
      setState({ kind: 'done' });
      setCode('');
      setPassword('');
      setConfirm('');
      return;
    }
    setState({ kind: 'failed', reason: result.reason });
  };

  return (
    <main className="av-page" dir={arabic ? 'rtl' : 'ltr'}>
      <div className="av-card">
        <div className="av-head">
          <span className="av-badge" aria-hidden="true">
            <ShieldQuestion size={18} />
          </span>
          <p className="av-eyebrow">{t('recovery.eyebrow')}</p>
          <h1 className="av-title">
            <span className="av-title__gold">{t('recovery.title')}</span>
            <span className="av-title__sub">{t('recovery.subtitle')}</span>
          </h1>
        </div>

        {state.kind === 'done' ? (
          <div className="av-done" role="status">
            <h2 className="av-done__title">{t('recovery.done.title')}</h2>
            <p className="av-done__body">{t('recovery.done.body')}</p>
            <Link className="as-btn as-btn--primary av-done__link" to="/login">
              {t('recovery.done.signIn')}
            </Link>
          </div>
        ) : (
          <form className="av-form" onSubmit={submit} noValidate>
            <label className="av-field">
              <span className="av-label">{t('recovery.fields.loginCode')}</span>
              <input
                className="as-input"
                value={loginCode}
                onChange={(e) => setLoginCode(e.target.value)}
                inputMode="text"
                autoComplete="username"
                dir="ltr"
                required
                placeholder="L-XXXXXX"
              />
            </label>

            <label className="av-field">
              <span className="av-label">{t('recovery.fields.code')}</span>
              <input
                className="as-input av-input--code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="text"
                autoComplete="one-time-code"
                dir="ltr"
                required
                placeholder="XXXXXXXXXX"
                aria-describedby="rc-code-hint"
              />
              <span className="av-hint" id="rc-code-hint">
                {t('recovery.fields.codeHint')}
              </span>
            </label>

            <label className="av-field">
              <span className="av-label">{t('recovery.fields.password')}</span>
              <input
                className="as-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                required
                minLength={MIN_RECOVERY_PASSWORD}
                dir="ltr"
              />
              <span className="av-hint">{t('recovery.fields.passwordHint', { count: MIN_RECOVERY_PASSWORD })}</span>
            </label>

            <label className="av-field">
              <span className="av-label">{t('recovery.fields.confirm')}</span>
              <input
                className="as-input"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                required
                dir="ltr"
                aria-invalid={mismatch}
              />
            </label>

            {mismatch && <p className="av-error" role="alert">{t('recovery.errors.mismatch')}</p>}
            {state.kind === 'failed' && (
              <p className="av-error" role="alert">
                {t(`recovery.errors.${state.reason}`)}
              </p>
            )}

            <button type="submit" className="as-btn as-btn--primary av-submit" disabled={state.kind === 'busy'}>
              {state.kind === 'busy' ? t('recovery.submitting') : t('recovery.submit')}
            </button>

            <p className="av-foot">
              {t('recovery.needCode')}{' '}
              <Link className="as-link" to="/login">{t('recovery.backToSignIn')}</Link>
            </p>
          </form>
        )}
      </div>
    </main>
  );
}
