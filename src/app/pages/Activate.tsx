import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { getActivationRepository } from '../../core/activation';
import './activate.css';

type State =
  | { kind: 'form' }
  | { kind: 'busy' }
  | { kind: 'done' }
  | { kind: 'failed'; reason: 'invalid' | 'rate_limited' | 'weak_password' | 'not_configured' | 'error' };

/**
 * The public activation page. One member, one code, one password of their own.
 *
 * Every failure looks the same on purpose: the same sentence for a wrong membership number, a wrong
 * code, an expired code and a used code. Telling them apart would turn this page into a way to test
 * whether a membership number exists.
 */
export function Activate() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getActivationRepository();

  const [state, setState] = useState<State>({ kind: 'form' });
  const [number, setNumber] = useState('');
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
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password)) {
      setState({ kind: 'failed', reason: 'weak_password' });
      return;
    }
    setState({ kind: 'busy' });
    const result = await repo.activate({ membershipNumber: number, code, password });
    if (result.ok) {
      setState({ kind: 'done' });
      setPassword('');
      setConfirm('');
      setCode('');
      return;
    }
    setState({ kind: 'failed', reason: result.reason });
  };

  return (
    <main className="av-page" dir={arabic ? 'rtl' : 'ltr'}>
      <div className="av-card">
        <div className="av-head">
          <span className="av-badge" aria-hidden="true">
            <KeyRound size={18} />
          </span>
          <p className="av-eyebrow">{t('activate.eyebrow')}</p>
          <h1 className="av-title">
            <span className="av-title__gold">{t('activate.title')}</span>
            <span className="av-title__sub">{t('activate.subtitle')}</span>
          </h1>
        </div>

        {state.kind === 'done' ? (
          <div className="av-done" role="status">
            <h2 className="av-done__title">{t('activate.done.title')}</h2>
            <p className="av-done__body">{t('activate.done.body')}</p>
            <Link className="as-btn as-btn--primary av-done__link" to="/login">
              {t('activate.done.signIn')}
            </Link>
          </div>
        ) : (
          <form className="av-form" onSubmit={submit} noValidate>
            <label className="av-field">
              <span className="av-label">{t('activate.fields.number')}</span>
              <input
                className="as-input"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                inputMode="text"
                autoComplete="username"
                dir="ltr"
                required
                placeholder={t('activate.fields.numberHint')}
              />
            </label>

            <label className="av-field">
              <span className="av-label">{t('activate.fields.code')}</span>
              <input
                className="as-input av-input--code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="text"
                autoComplete="one-time-code"
                dir="ltr"
                required
                placeholder="XXXX-XXXX"
                aria-describedby="av-code-hint"
              />
              <span className="av-hint" id="av-code-hint">
                {t('activate.fields.codeHint')}
              </span>
            </label>

            <label className="av-field">
              <span className="av-label">{t('activate.fields.password')}</span>
              <input
                className="as-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                required
                minLength={8}
                dir="ltr"
              />
              <span className="av-hint">{t('activate.fields.passwordHint')}</span>
            </label>

            <label className="av-field">
              <span className="av-label">{t('activate.fields.confirm')}</span>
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

            {mismatch && <p className="av-error" role="alert">{t('activate.errors.mismatch')}</p>}
            {state.kind === 'failed' && (
              <p className="av-error" role="alert">
                {t(`activate.errors.${state.reason}`)}
              </p>
            )}

            <button type="submit" className="as-btn as-btn--primary av-submit" disabled={state.kind === 'busy'}>
              {state.kind === 'busy' ? t('activate.submitting') : t('activate.submit')}
            </button>

            <p className="av-lost">{t('activate.lostCode')}</p>
            <p className="av-note">{t('activate.note')}</p>
            <p className="av-back">
              <Link to="/login">{t('activate.back')}</Link>
            </p>
          </form>
        )}
      </div>
    </main>
  );
}
