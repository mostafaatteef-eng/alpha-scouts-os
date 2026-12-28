import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Award, Printer, ShieldOff } from 'lucide-react';
import {
  CERTIFICATE_KINDS,
  CERTIFICATE_STATES,
  EMPTY_FILTER,
  getCertificateRepository,
  type CertificateFilter,
  type CertificateKind,
  type CertificateRow,
  type CertificateState,
  type Problem,
} from '../../core/certificates';
import { formatDate } from '../../core/format';
import { useAreaBase } from '../portalBase';
import './certificates.css';

/**
 * The certificate register: what was issued, to whom, on which design, and whether it still stands.
 *
 * Three things this screen refuses to do:
 *
 *  * it does not offer «إلغاء» on a row the server said this person may not revoke (`canRevoke` is the server's own
 *    answer, from the same expression the write function asks);
 *  * it does not decide what a serial means — the serial is stored, not built here;
 *  * it does not hide a withdrawn certificate. A register that drops a revoked row is a register that cannot answer
 *    «did this serial exist».
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: CertificateRow[] };

export function Certificates() {
  const { t, i18n } = useTranslation();
  const base = useAreaBase();
  const arabic = i18n.language !== 'en';
  const repo = getCertificateRepository();

  const [filter, setFilter] = useState<CertificateFilter>({ ...EMPTY_FILTER });
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [revoking, setRevoking] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const read = useCallback(async (next: CertificateFilter) => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'certificates.states.notConfigured' });
      return;
    }
    setLoad({ kind: 'loading' });
    const result = await repo.certificates(next);
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setLoad({ kind: 'ready', rows: result.data });
  }, [repo]);

  useEffect(() => {
    void read(filter);
  }, [read, filter]);

  const rows = load.kind === 'ready' ? load.rows : [];
  const counts = useMemo(() => ({
    issued: rows.filter((row) => row.state === 'issued').length,
    revoked: rows.filter((row) => row.state === 'revoked').length,
  }), [rows]);

  const sentence = (given: Problem) => t(`certificates.problem.${given.code}`, given.params);

  const submitRevoke = async (row: CertificateRow) => {
    setBusy(true);
    setProblem(null);
    const result = await repo.revoke(row.id, reason);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setRevoking(null);
    setReason('');
    setNotice(t('certificates.notices.revoked', { serial: row.serial }));
    void read(filter);
  };

  const verificationUrl = `${window.location.origin}${import.meta.env.BASE_URL}#/verify`;

  return (
    <div className="cr-page">
      <header className="cr-head">
        <p className="cr-eyebrow">{t('certificates.eyebrow')}</p>
        <h1 className="cr-title">{t('certificates.register.title')}</h1>
        <p className="cr-sub">{t('certificates.register.sub')}</p>
        <div className="cr-actions">
          <Link className="as-btn as-btn--primary" to={`${base}/certificates/new`}>
            <Award size={16} aria-hidden="true" />
            {t('certificates.register.issue')}
          </Link>
          <Link className="as-btn" to={`${base}/certificates/templates`}>
            {t('certificates.register.designs')}
          </Link>
        </div>
      </header>

      <section className="cr-card" aria-label={t('certificates.register.filters')}>
        <div className="cr-filters">
          <label className="cr-field">
            <span>{t('certificates.register.search')}</span>
            <input
              className="cr-input"
              type="search"
              value={filter.search}
              placeholder={t('certificates.register.searchPlaceholder')}
              onChange={(event) => setFilter({ ...filter, search: event.target.value })}
            />
          </label>
          <label className="cr-field">
            <span>{t('certificates.register.kind')}</span>
            <select
              className="cr-input"
              value={filter.kind ?? ''}
              onChange={(event) => setFilter({ ...filter, kind: (event.target.value || null) as CertificateKind | null })}
            >
              <option value="">{t('certificates.register.allKinds')}</option>
              {CERTIFICATE_KINDS.map((kind) => (
                <option key={kind} value={kind}>{t(`certificates.kinds.${kind}`)}</option>
              ))}
            </select>
          </label>
          <div className="cr-field">
            <span>{t('certificates.register.state')}</span>
            <div className="cr-chips">
              <button
                type="button"
                className="cr-chip"
                aria-pressed={filter.state === null}
                onClick={() => setFilter({ ...filter, state: null })}
              >
                {t('certificates.register.allStates')}
              </button>
              {CERTIFICATE_STATES.map((state) => (
                <button
                  key={state}
                  type="button"
                  className="cr-chip"
                  aria-pressed={filter.state === state}
                  onClick={() => setFilter({ ...filter, state })}
                >
                  {t(`certificates.state.${state}`)}
                </button>
              ))}
            </div>
          </div>
        </div>
        <p className="cr-hint">
          {t('certificates.register.counts', { issued: counts.issued, revoked: counts.revoked })}
        </p>
      </section>

      {problem && <p className="cr-problem" role="alert">{sentence(problem)}</p>}
      {notice && <p className="cr-notice" role="status">{notice}</p>}

      {load.kind === 'loading' && <p className="cr-state" role="status">{t('certificates.states.loading')}</p>}

      {load.kind === 'failed' && (
        <div className="cr-state cr-state--card" role="alert">
          <h2>{t('certificates.register.unavailable')}</h2>
          <p>{t(load.messageKey)}</p>
          <button type="button" className="as-btn" onClick={() => void read(filter)}>
            {t('certificates.actions.retry')}
          </button>
        </div>
      )}

      {load.kind === 'ready' && rows.length === 0 && (
        <div className="cr-state cr-state--card">
          <h2>{t('certificates.register.empty')}</h2>
          <p>{t('certificates.register.emptyHint')}</p>
          <Link className="as-btn as-btn--primary" to={`${base}/certificates/new`}>
            {t('certificates.register.issue')}
          </Link>
        </div>
      )}

      {load.kind === 'ready' && rows.length > 0 && (
        <ul className="cr-list" aria-label={t('certificates.register.title')}>
          {rows.map((row) => (
            <li key={row.id} className="cr-row" data-state={row.state}>
              <div className="cr-row__who">
                <strong>{row.memberName}</strong>
                <span className="cr-mono" dir="ltr">{row.scoutCode}</span>
              </div>
              <div className="cr-row__what">
                <span>{row.subjectAr}</span>
                <span className="cr-row__meta">
                  {t(`certificates.kinds.${row.kind}`)} · {formatDate(row.issuedOn, arabic ? 'ar' : 'en')}
                </span>
              </div>
              <div className="cr-row__serial">
                <bdi dir="ltr" className="cr-mono">{row.serial}</bdi>
                <span className={`cr-badge cr-badge--${row.state}`}>{t(`certificates.state.${row.state}`)}</span>
              </div>
              <div className="cr-row__actions">
                {row.batchId && (
                  <Link className="cr-link" to={`/admin/certificates/print/batch/${row.batchId}`}>
                    <Printer size={15} aria-hidden="true" />
                    {t('certificates.actions.printBatch')}
                  </Link>
                )}
                <Link className="cr-link" to={`/admin/certificates/print/certificate/${row.id}`}>
                  {t('certificates.actions.printOne')}
                </Link>
                {row.state === 'issued' && row.canRevoke && (
                  <button
                    type="button"
                    className="cr-link cr-link--danger"
                    onClick={() => { setRevoking(row.id); setReason(''); setProblem(null); }}
                  >
                    <ShieldOff size={15} aria-hidden="true" />
                    {t('certificates.actions.revoke')}
                  </button>
                )}
              </div>
              {row.state === 'revoked' && (
                <p className="cr-row__reason">
                  {t('certificates.register.revokedLine', {
                    date: row.revokedOn ? formatDate(row.revokedOn, arabic ? 'ar' : 'en') : '',
                    reason: row.revokeReason ?? '',
                  })}
                </p>
              )}
              {revoking === row.id && (
                <div className="cr-revoke" role="group" aria-label={t('certificates.revoke.title', { serial: row.serial })}>
                  <label className="cr-field cr-field--wide">
                    <span>{t('certificates.revoke.reason')}</span>
                    <input
                      className="cr-input"
                      value={reason}
                      placeholder={t('certificates.revoke.reasonPlaceholder')}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="as-btn as-btn--primary"
                    disabled={busy || reason.trim() === ''}
                    onClick={() => void submitRevoke(row)}
                  >
                    {busy ? t('certificates.revoke.busy') : t('certificates.revoke.confirm')}
                  </button>
                  <button type="button" className="as-btn" onClick={() => { setRevoking(null); setReason(''); }}>
                    {t('certificates.actions.cancel')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <section className="cr-card cr-verify-card">
        <h2 className="cr-card__title">{t('certificates.register.verifyTitle')}</h2>
        <p className="cr-hint">{t('certificates.register.verifyHint')}</p>
        <div className="cr-verify-card__row">
          <code className="cr-mono" dir="ltr">{verificationUrl}</code>
          <Link className="cr-link" to="/verify">{t('certificates.register.openVerify')}</Link>
        </div>
      </section>
    </div>
  );
}
