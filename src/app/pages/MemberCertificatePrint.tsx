import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import { getMyCertificateRepository, type MyCertificatePaper } from '../../core/member/certificates';
import { CertificateSheet } from './CertificateSheet';
import './certificate-print.css';
import './member-certificates.css';

/**
 * The scout's own certificate, on the paper it was issued on.
 *
 * The page is the one the administrator's print run draws — same component, same design, same frozen snapshot — so a
 * certificate printed by a scout is the certificate that was issued, not a second rendering of it. The only difference
 * is where the facts come from: `app.my_certificate_print` answers for the caller's own certificate and refuses an id
 * that is not his.
 *
 * The toolbar disappears when the paper comes out; the serial and the verification code stay on the sheet itself, so
 * the printed page still carries what a verifier needs.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; paper: MyCertificatePaper };

export function MemberCertificatePrint({ certificateId }: { certificateId?: string } = {}) {
  const { t } = useTranslation();
  const params = useParams<{ certificateId?: string }>();
  // The route carries the id; the preview harness passes it directly, because a preview has no route parameter.
  const id = certificateId ?? params.certificateId;
  const repo = getMyCertificateRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [backgroundPending, setBackgroundPending] = useState(false);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'memberPortal.states.not_configured' });
      return;
    }
    if (!id) {
      setLoad({ kind: 'failed', messageKey: 'memberPortal.certificates.missing' });
      return;
    }
    setLoad({ kind: 'loading' });
    const result = await guard(() => repo.paper(id), () => setLoad({ kind: 'failed', messageKey: 'memberPortal.states.error' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setLoad({ kind: 'ready', paper: result.data });
    // The sheet is not printable until its background is in hand: a print fired between "the facts arrived" and "the
    // design arrived" produces a blank page, which is exactly what the gate's first PDF was. So the control stays
    // disabled until this settles, whether the background resolves or fails.
    const path = result.data.template.backgroundPath;
    if (!path) {
      setBackgroundUrl(null);
      setBackgroundPending(false);
      return;
    }
    setBackgroundPending(true);
    const url = await guard(() => repo.backgroundUrl(path), () => setBackgroundPending(false));
    if (url === null) return;
    setBackgroundUrl(url);
    setBackgroundPending(false);
  }, [id, repo]);

  useEffect(() => {
    void read();
  }, [read]);

  return (
    <div className="cp-page">
      <div className="cp-bar">
        <Link className="cp-back" to="/member/certificates">
          <ArrowRight size={16} aria-hidden="true" />
          {t('memberPortal.certificates.print.back')}
        </Link>
        {load.kind === 'ready' && (
          <span className="cp-count">
            {load.paper.certificate.serial}
            {' · '}
            {load.paper.template.nameAr}
          </span>
        )}
        <button
          type="button"
          className="as-btn as-btn--primary"
          disabled={load.kind !== 'ready' || backgroundPending}
          onClick={() => window.print()}
        >
          <Printer size={16} aria-hidden="true" />
          {t('memberPortal.certificates.print.print')}
        </button>
      </div>

      {load.kind === 'loading' && <p className="cp-state" role="status">{t('memberPortal.states.loading')}</p>}

      {load.kind === 'failed' && (
        <div className="cp-state cp-state--card" role="alert">
          <h2>{t('memberPortal.certificates.print.unavailable')}</h2>
          <p>{t(load.messageKey)}</p>
          <button type="button" className="as-btn" onClick={() => void read()}>
            {t('memberPortal.states.retry')}
          </button>
        </div>
      )}

      {load.kind === 'ready' && (
        <>
          <p className="cp-hint">{t('memberPortal.certificates.print.hint')}</p>
          <div className="cp-stack">
            <div className="cp-sheet">
              <CertificateSheet
                template={load.paper.template}
                sheet={{
                  snapshot: load.paper.certificate.snapshot,
                  serial: load.paper.certificate.serial,
                  verificationCode: load.paper.certificate.verificationCode,
                  state: load.paper.certificate.state,
                }}
                backgroundUrl={backgroundUrl}
              />
              <p className="cp-sheet__label" aria-hidden="true">
                {load.paper.certificate.serial}
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
