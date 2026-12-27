import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ShieldCheck } from 'lucide-react';
import { getAuthProvider } from '../../core/auth';
import type { MfaEnrollment, MfaFactorSummary, MfaStatus } from '../../core/auth/provider';
import { takeReturnRoute } from '../../core/auth/urls';
import './mfa.css';

export function Mfa() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const auth = getAuthProvider();
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const verifiedFactor = status?.factors.find((factor) => factor.status === 'verified') ?? null;
  const pendingFactor = status?.factors.find((factor) => factor.status === 'unverified') ?? null;
  const factorId = enrollment?.id ?? verifiedFactor?.id ?? null;

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const session = await auth.getSession();
        if (!session) {
          navigate('/login', { replace: true });
          return;
        }
        const required = await auth.requiresMfa();
        if (!required) {
          navigate(takeReturnRoute() ?? '/admin', { replace: true });
          return;
        }
        const assurance = await auth.getMfaStatus();
        if (assurance.currentLevel === 'aal2') {
          navigate(takeReturnRoute() ?? '/admin', { replace: true });
          return;
        }
        if (alive) setStatus(assurance);
      } catch {
        if (alive) setProblem(t('mfa.errors.unavailable'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [auth, navigate, t]);

  const beginEnrollment = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      if (pendingFactor) await auth.removeMfaFactor(pendingFactor.id);
      const next = await auth.enrollMfa();
      setEnrollment(next);
      setCode('');
    } catch {
      setProblem(t('mfa.errors.unavailable'));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!factorId || !/^\d{6}$/.test(code)) {
      setProblem(t('mfa.errors.codeRequired'));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const challengeId = await auth.challengeMfa(factorId);
      const result = await auth.verifyMfa(factorId, challengeId, code);
      if (!result.ok) {
        setProblem(t('mfa.errors.invalidCode'));
        return;
      }
      navigate(takeReturnRoute() ?? '/admin', { replace: true });
    } catch {
      setProblem(t('mfa.errors.invalidCode'));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <main className="mfa-page"><div className="mfa-card" role="status">{t('mfa.loading')}</div></main>;
  }

  return (
    <main className="mfa-page">
      <section className="mfa-card" aria-labelledby="mfa-title">
        <div className="mfa-mark"><ShieldCheck aria-hidden="true" size={26} /></div>
        <h1 id="mfa-title" className="mfa-title">{t('mfa.title')}</h1>
        <p className="mfa-subtitle">{t('mfa.subtitle')}</p>
        {problem && <p className="mfa-error" role="alert">{problem}</p>}

        {!status && (
          <button className="as-btn as-btn--primary as-btn--block" type="button" onClick={() => window.location.reload()}>
            {t('mfa.retry')}
          </button>
        )}

        {status && !verifiedFactor && !enrollment && (
          <div className="mfa-step">
            {pendingFactor && <p className="mfa-note">{t('mfa.pendingSetup')}</p>}
            <h2 className="mfa-step__title">{t('mfa.setupTitle')}</h2>
            <p className="mfa-note">{t('mfa.setupBody')}</p>
            <button className="as-btn as-btn--primary as-btn--block" type="button" disabled={busy} onClick={() => void beginEnrollment()}>
              {busy ? t('mfa.working') : t('mfa.setupAction')}
            </button>
          </div>
        )}

        {enrollment && (
          <div className="mfa-step">
            <h2 className="mfa-step__title">{t('mfa.scanTitle')}</h2>
            <p className="mfa-note">{t('mfa.scanBody')}</p>
            <img className="mfa-qr" src={enrollment.qrCode} alt={t('mfa.qrAlt')} />
            <label className="mfa-secret">
              <span>{t('mfa.secretLabel')}</span>
              <code dir="ltr">{enrollment.secret}</code>
            </label>
            <p className="mfa-note">{t('mfa.securityNote')}</p>
          </div>
        )}

        {status && (verifiedFactor || enrollment) && (
          <form className="mfa-step" onSubmit={verify}>
            <label className="mfa-label" htmlFor="mfa-code">{t('mfa.codeLabel')}</label>
            <input
              id="mfa-code"
              className="mfa-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]{6}"
              dir="ltr"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              aria-describedby="mfa-code-help"
            />
            <p className="mfa-note" id="mfa-code-help">{t('mfa.codeHelp')}</p>
            <button className="as-btn as-btn--primary as-btn--block" type="submit" disabled={busy || code.length !== 6}>
              {busy ? t('mfa.working') : t('mfa.verifyAction')}
            </button>
          </form>
        )}

        {status && verifiedFactor && (
          <p className="mfa-note">{t('mfa.factorReady', { name: verifiedFactor.friendlyName ?? t('mfa.authenticator') })}</p>
        )}
      </section>
    </main>
  );
}
