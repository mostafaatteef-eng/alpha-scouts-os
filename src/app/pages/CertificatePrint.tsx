import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import { getCertificateRepository, type PrintDocument, type SheetData } from '../../core/certificates';
import { CertificateSheet } from './CertificateSheet';
import { useAreaBase } from '../portalBase';
import './certificate-print.css';

/**
 * The printed document: one A4 page per certificate, drawn from the frozen snapshot.
 *
 * The screen is a print surface first and a page second — the toolbar is the only part that disappears when the paper
 * comes out, and the paper itself is measured in millimetres so the browser's own PDF export is the PDF. That is the
 * deliberate choice over a PDF library: the browser shapes Arabic correctly (joined letters, RTL, mixed numbers), and a
 * library that shapes it itself is the usual way an Arabic certificate comes out with broken letters.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; document: PrintDocument };

export function CertificatePrint() {
  const { t } = useTranslation();
  const base = useAreaBase();
  const params = useParams<{ batchId?: string; certificateId?: string }>();
  const repo = getCertificateRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'certificates.states.notConfigured' });
      return;
    }
    setLoad({ kind: 'loading' });
    const result = await guard(() => repo.printDocument({
      batchId: params.batchId ?? null,
      certificateId: params.certificateId ?? null,
    }), () => setLoad({ kind: 'failed', messageKey: 'certificates.states.unknown' }));
    if (!result) return;;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setLoad({ kind: 'ready', document: result.data });
    const path = result.data.template.backgroundPath;
    const url = path ? await guard(() => repo.backgroundUrl(path), () => setLoad({ kind: 'failed', messageKey: 'certificates.states.unknown' })) : null;
    if (path && url === null) return;
    setBackgroundUrl(url);
  }, [params.batchId, params.certificateId, repo]);

  useEffect(() => {
    void read();
  }, [read]);

  const sheets: SheetData[] = load.kind === 'ready'
    ? load.document.certificates.map((certificate) => ({
        snapshot: certificate.snapshot,
        serial: certificate.serial,
        verificationCode: certificate.verificationCode,
        state: certificate.state,
      }))
    : [];

  return (
    <div className="cp-page">
      <div className="cp-bar">
        <Link className="cp-back" to={`${base}/certificates`}>
          <ArrowRight size={16} aria-hidden="true" />
          {t('certificates.print.back')}
        </Link>
        {load.kind === 'ready' && (
          <span className="cp-count">
            {t('certificates.print.count', { count: load.document.certificates.length })}
            {' · '}
            {load.document.template.nameAr}
            {' · '}
            {t(`certificates.orientation.${load.document.template.orientation}`)}
          </span>
        )}
        <button
          type="button"
          className="as-btn as-btn--primary"
          disabled={load.kind !== 'ready' || sheets.length === 0}
          onClick={() => window.print()}
        >
          <Printer size={16} aria-hidden="true" />
          {t('certificates.print.print')}
        </button>
      </div>

      {load.kind === 'loading' && <p className="cp-state" role="status">{t('certificates.states.loading')}</p>}

      {load.kind === 'failed' && (
        <div className="cp-state cp-state--card" role="alert">
          <h2>{t('certificates.print.unavailable')}</h2>
          <p>{t(load.messageKey)}</p>
          <button type="button" className="as-btn" onClick={() => void read()}>{t('certificates.actions.retry')}</button>
        </div>
      )}

      {load.kind === 'ready' && sheets.length === 0 && (
        <div className="cp-state cp-state--card">
          <h2>{t('certificates.print.empty')}</h2>
          <p>{t('certificates.print.emptyHint')}</p>
        </div>
      )}

      {load.kind === 'ready' && sheets.length > 0 && (
        <>
          <p className="cp-hint">{t('certificates.print.hint')}</p>
          <div className="cp-stack">
            {sheets.map((sheet) => (
              <div key={sheet.serial} className="cp-sheet">
                <CertificateSheet template={load.document.template} sheet={sheet} backgroundUrl={backgroundUrl} />
                <p className="cp-sheet__label" aria-hidden="true">{sheet.serial}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
