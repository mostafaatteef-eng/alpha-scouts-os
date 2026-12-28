import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { BadgeCheck, ShieldAlert } from 'lucide-react';
import { getCertificateRepository, type VerifyResult } from '../../core/certificates';
import { formatDate } from '../../core/format';
import './verify-certificate.css';

/**
 * The public check: a serial and its code, and the answer a school or an employer needs.
 *
 * It sits outside the session gate on purpose — the person verifying has no account and never will. Two things it
 * keeps: it asks for both numbers (a serial alone finds nothing, so the page cannot be used to discover which serials
 * exist), and it prints only what the certificate itself already says out loud.
 *
 * A withdrawn certificate is not an error: it is a real answer, said plainly.
 */
type Answer = { kind: 'idle' } | { kind: 'checking' } | { kind: 'found'; result: VerifyResult } | { kind: 'none' };

export function VerifyCertificate() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getCertificateRepository();

  // A printed certificate's QR carries the two numbers, so a scanner lands on the answer rather than on an empty form.
  // The form stays editable: a number typed by hand is still the ordinary path, and a wrong scan is still correctable.
  const [params] = useSearchParams();
  const [serial, setSerial] = useState(() => params.get('s') ?? '');
  const [code, setCode] = useState(() => params.get('c') ?? '');
  const [answer, setAnswer] = useState<Answer>({ kind: 'idle' });
  const askedOnce = useRef(false);

  const ready = serial.trim() !== '' && code.trim() !== '';

  const check = async () => {
    setAnswer({ kind: 'checking' });
    const result = await repo.verify(serial.trim(), code.trim());
    setAnswer(result ? { kind: 'found', result } : { kind: 'none' });
  };

  useEffect(() => {
    if (askedOnce.current) return;
    if (serial.trim() === '' || code.trim() === '') return;
    askedOnce.current = true;
    void check();
    // Runs once, for a scan. A later edit is the visitor's own and must not re-ask behind their back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="vc-page" dir={arabic ? 'rtl' : 'ltr'}>
      <div className="vc-card">
        <p className="vc-eyebrow">{t('certificates.verify.eyebrow')}</p>
        <h1 className="vc-title">{t('certificates.verify.title')}</h1>
        <p className="vc-sub">{t('certificates.verify.sub')}</p>

        <form
          className="vc-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) void check();
          }}
        >
          <label className="vc-field">
            <span>{t('certificates.verify.serial')}</span>
            <input
              className="vc-input"
              dir="ltr"
              value={serial}
              placeholder="ASOS-2027-000042"
              autoComplete="off"
              onChange={(event) => setSerial(event.target.value)}
            />
          </label>
          <label className="vc-field">
            <span>{t('certificates.verify.code')}</span>
            <input
              className="vc-input"
              dir="ltr"
              value={code}
              placeholder="K7M2PQ9XRT"
              autoComplete="off"
              maxLength={10}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
            />
          </label>
          <button type="submit" className="as-btn as-btn--primary vc-submit" disabled={!ready || answer.kind === 'checking'}>
            {answer.kind === 'checking' ? t('certificates.verify.checking') : t('certificates.verify.check')}
          </button>
        </form>

        {answer.kind === 'none' && (
          <div className="vc-result vc-result--none" role="status">
            <ShieldAlert size={20} aria-hidden="true" />
            <div>
              <strong>{t('certificates.verify.notFound')}</strong>
              <p>{t('certificates.verify.notFoundHint')}</p>
            </div>
          </div>
        )}

        {answer.kind === 'found' && (
          <div
            className={`vc-result ${answer.result.state === 'revoked' ? 'vc-result--revoked' : 'vc-result--ok'}`}
            role="status"
          >
            {answer.result.state === 'revoked'
              ? <ShieldAlert size={20} aria-hidden="true" />
              : <BadgeCheck size={20} aria-hidden="true" />}
            <div className="vc-result__body">
              <strong>
                {answer.result.state === 'revoked'
                  ? t('certificates.verify.revoked')
                  : t('certificates.verify.valid')}
              </strong>
              <dl className="vc-facts">
                <div><dt>{t('certificates.verify.holder')}</dt><dd>{answer.result.memberName}</dd></div>
                <div><dt>{t('certificates.verify.subject')}</dt><dd>{answer.result.subjectAr}</dd></div>
                <div><dt>{t('certificates.verify.issuedOn')}</dt><dd>{formatDate(answer.result.issuedOn, arabic ? 'ar' : 'en')}</dd></div>
                <div><dt>{t('certificates.verify.org')}</dt><dd>{answer.result.orgNameAr}</dd></div>
                <div><dt>{t('certificates.verify.serial')}</dt><dd><bdi dir="ltr">{answer.result.serial}</bdi></dd></div>
                {answer.result.state === 'revoked' && answer.result.revokedOn && (
                  <div>
                    <dt>{t('certificates.verify.revokedOn')}</dt>
                    <dd>{formatDate(answer.result.revokedOn, arabic ? 'ar' : 'en')}</dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        )}

        <p className="vc-foot">
          {t('certificates.verify.foot')} <Link to="/login">{t('certificates.verify.toApp')}</Link>
        </p>
      </div>
    </main>
  );
}
