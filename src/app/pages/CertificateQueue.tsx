import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import {
  getCertificateRepository,
  type CertificateRequestRow,
  type Problem,
} from '../../core/certificates';
import { useCertificateCapabilities } from '../useCertificateCapabilities';
import { formatDate } from '../../core/format';
import './certificates.css';

/**
 * The queue the group's leader decides (0241, 0242): every pending ask, one open at a time, granted or refused with a
 * reason.
 *
 * The rule that shapes it: **the serial appears at the grant and is shown at that moment**, because that is when the
 * paper becomes real. Before it, the row has no number to show and the screen does not pretend otherwise.
 *
 * It never decides who may grant. `certificate_decide` refuses an asker deciding his own ask and refuses an account
 * without `progression.approve`; both refusals arrive as codes and are printed in the server's words.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: CertificateRequestRow[] };

export function CertificateQueue() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getCertificateRepository();
  const capabilities = useCertificateCapabilities();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [openId, setOpenId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [granted, setGranted] = useState<{ serial: string | null; memberName: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const read = useCallback(async () => {
    const result = await guard(() => repo.requests('pending'), () => setLoad({ kind: 'failed', messageKey: 'certificates.states.unknown' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setLoad({ kind: 'ready', rows: result.data });
  }, [repo]);

  useEffect(() => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'certificates.states.notConfigured' });
      return;
    }
    void read();
  }, [repo, read]);

  async function decide(row: CertificateRequestRow, decision: 'approved' | 'rejected') {
    setProblem(null);
    setBusy(true);
    const result = await repo.decide(row.id, decision, reason.trim() === '' ? null : reason.trim());
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    if (decision === 'approved') {
      setGranted({ serial: result.data.serial, memberName: row.memberName });
    }
    setOpenId(null);
    setReason('');
    await read();
  }

  const problemText = problem
    ? t(`certificates.problems.${problem.code}`, { ...problem.params, defaultValue: t('certificates.problems.unknown') })
    : null;

  return (
    <section className="cr-card">
      <p className="cr-eyebrow">{t('certificates.queue.eyebrow')}</p>
      <h2 className="cr-card__title">{t('certificates.queue.title')}</h2>
      <p className="cr-hint">{t('certificates.queue.hint')}</p>

      {problemText && <p className="cr-notice cr-notice--danger" role="alert">{problemText}</p>}
      {granted && (
        <p className="cr-notice" role="status">
          {t('certificates.queue.granted', { name: granted.memberName, serial: granted.serial ?? '—' })}
        </p>
      )}

      {!capabilities.approve && <p className="cr-hint">{t('certificates.queue.notYours')}</p>}

      {load.kind === 'loading' && <p className="cr-hint">{t('certificates.states.loading')}</p>}
      {load.kind === 'failed' && <p className="cr-notice cr-notice--danger">{t(load.messageKey)}</p>}
      {load.kind === 'ready' && load.rows.length === 0 && <p className="cr-hint">{t('certificates.queue.empty')}</p>}

      {load.kind === 'ready' && load.rows.length > 0 && (
        <ul className="cr-list">
          {load.rows.map((row) => (
            <li key={row.id} className="cr-list__row">
              <span className="cr-mono">{row.scoutCode}</span>
              <span>{row.memberName}</span>
              <span>{t(`certificates.kinds.${row.kind}`)}</span>
              <span>{row.subjectAr}</span>
              <span dir="ltr">{formatDate(row.issuedOn, arabic ? 'ar' : 'en')}</span>
              <span className="cr-chip">{t(`certificates.requests.states.${row.state}`)}</span>
              {capabilities.approve && openId !== row.id && (
                <button type="button" className="cr-link" onClick={() => { setOpenId(row.id); setReason(''); }}>
                  {t('certificates.queue.open')}
                </button>
              )}
              {openId === row.id && (
                <span className="cr-actions">
                  <input
                    className="cr-input"
                    value={reason}
                    placeholder={t('certificates.queue.reasonPlaceholder')}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void decide(row, 'approved')}>
                    {t('certificates.queue.grant')}
                  </button>
                  <button type="button" className="as-btn" disabled={busy} onClick={() => void decide(row, 'rejected')}>
                    {t('certificates.queue.refuse')}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
