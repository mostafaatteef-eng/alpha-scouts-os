import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import { getGuardianCertificateRepository } from '../../core/guardians/certificates';
import type { MyCertificatePaper } from '../../core/member/certificates';
import { CertificateSheet } from './CertificateSheet';
import './certificate-print.css';
import './member-certificates.css';

/**
 * One child's certificate, on the paper it was issued on.
 *
 * The page is the administrator's print run and the scout's own copy — same component, same design, same frozen
 * snapshot — with the facts coming from `app.guardian_certificate_print()` (0324). That function refuses a certificate
 * that does not belong to one of the caller's children, so the id in the address is the only thing this page trusts and
 * the database is what decides whether it may be read.
 *
 * The member id in the route is the child the link was drawn for; it is not sent to the server. The server answers for
 * the certificate, and the guardian link is the check.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; paper: MyCertificatePaper };

export function ParentCertificatePrint() {
  const { t } = useTranslation();
  const params = useParams<{ certificateId?: string }>();
  const id = params.certificateId;
  const repo = getGuardianCertificateRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [backgroundPending, setBackgroundPending] = useState(false);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'parent.states.not_configured' });
      return;
    }
    if (!id) {
      setLoad({ kind: 'failed', messageKey: 'parent.certificates.missing' });
      return;
    }
    setLoad({ kind: 'loading' });
    const result = await guard(() => repo.paper(id), () => setLoad({ kind: 'failed', messageKey: 'parent.states.error' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setLoad({ kind: 'ready', paper: result.data });
    // The sheet is not printable until its background has settled: a print fired between "the facts arrived" and "the
    // design arrived" produces a blank page. A refusal leaves it null and the control enabled — the paper draws itself.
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
        <Link className="cp-back" to="/parent/certificates">
          <ArrowRight size={16} aria-hidden="true" />
          {t('parent.certificates.print.back')}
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
          {t('parent.certificates.print.print')}
        </button>
      </div>

      {load.kind === 'loading' && <p className="cp-state" role="status">{t('parent.states.loading')}</p>}

      {load.kind === 'failed' && (
        <div className="cp-state cp-state--card" role="alert">
          <h2>{t('parent.certificates.print.unavailable')}</h2>
          <p>{t(load.messageKey)}</p>
          <button type="button" className="as-btn" onClick={() => void read()}>
            {t('parent.states.retry')}
          </button>
        </div>
      )}

      {load.kind === 'ready' && (
        <>
          <p className="cp-hint">{t('parent.certificates.print.hint')}</p>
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
