import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ExternalLink, FileText, FolderLock, ShieldAlert } from 'lucide-react';
import { formatDate, formatNumber } from '../../core/format';
import {
  getMemberFilesRepository,
  type DocumentState, type MemberFileRow, type MemberFilesCapabilities,
} from '../../core/memberFiles';
import './member-files.css';

/**
 * M19 — the office's view of the papers it holds, over the links 0122 stores.
 *
 * Four states, one screen: everything live, the ones expiring inside sixty days, the ones already past their day, and
 * what was taken down. The count above the list is the count of the rows below it, because both come from the same
 * answer.
 *
 * **Nothing is deleted.** A wrong link is archived with a reason: the row stays, the audit keeps who did it and why,
 * and the sentence at the foot of the screen says so in plain Arabic, because the office has to know the record is
 * kept and only the link expires.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: MemberFileRow[]; can: MemberFilesCapabilities };

export function MemberFiles({ state = null }: { state?: DocumentState | null } = {}) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getMemberFilesRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const read = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const answers = await guard(() => Promise.all([repo.capabilities(), repo.overview(state)]), () => setLoad({ kind: 'failed', messageKey: 'documents.states.error' }));
    if (!answers) return;
    const [caps, rows] = answers;
    if (!caps.ok) { setLoad({ kind: 'failed', messageKey: caps.messageKey }); return; }
    if (!rows.ok) { setLoad({ kind: 'failed', messageKey: rows.messageKey }); return; }
    setLoad({ kind: 'ready', rows: rows.data, can: caps.data });
  }, [repo, state]);

  useEffect(() => { void read(); }, [read]);

  const date = (value: string | null) => (value ? formatDate(value, arabic ? 'ar' : 'en') : '—');

  const archive = async (documentId: string) => {
    if (busy) return;
    if (!reason.trim()) { setNotice(t('documents.list.reasonRequired')); return; }
    setBusy(true); setNotice('');
    const result = await repo.archive(documentId, reason);
    setBusy(false);
    if (!result.ok) { setNotice(t(result.messageKey)); return; }
    setReason(''); setOpen(null);
    setNotice(t('documents.list.archived'));
    await read();
  };

  if (load.kind === 'loading') return <p className="mf-state">{t('documents.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="mf-page">
        <h1 className="mf-title">{t(load.messageKey)}</h1>
        <button type="button" className="as-btn" onClick={() => void read()}>{t('documents.states.retry')}</button>
      </div>
    );
  }

  const { rows, can } = load;

  return (
    <div className="mf-page">
      <header className="mf-head">
        <div>
          <p className="mf-eyebrow">{t('documents.eyebrow')}</p>
          <h1 className="mf-title">{t('documents.title')}</h1>
          <p className="mf-sub">{t('documents.subtitle')}</p>
        </div>
        <div className="mf-total">
          <span>{t('documents.list.totalLabel')}</span>
          <b>{formatNumber(rows.length)}</b>
        </div>
      </header>

      {notice && <p className="mf-notice" role="status">{notice}</p>}

      {rows.length === 0 ? (
        <section className="mf-empty">
          <FolderLock size={26} />
          <p>{t(`documents.empty.${state ?? 'valid'}`)}</p>
        </section>
      ) : (
        <div className="mf-table" role="table">
          <div className="mf-row mf-row--head" role="row">
            <span role="columnheader">{t('documents.fields.member')}</span>
            <span role="columnheader">{t('documents.fields.kind')}</span>
            <span role="columnheader">{t('documents.fields.documentDate')}</span>
            <span role="columnheader">{t('documents.fields.expiry')}</span>
            <span role="columnheader">{t('documents.fields.state')}</span>
            <span role="columnheader">{t('documents.fields.actions')}</span>
          </div>
          {rows.map((doc) => (
            <div className="mf-row" role="row" key={doc.documentId}>
              <span role="cell">
                <Link to={`/admin/members/${doc.memberId}`}><b>{doc.memberNameAr}</b></Link>
                <small dir="ltr">{doc.scoutCode}</small>
              </span>
              <span role="cell">
                <b>{t(`members.detail.kinds.${doc.kind}`, t('members.detail.kinds.other'))}</b>
                <small>{doc.description}</small>
              </span>
              <span role="cell">{date(doc.documentDate)}</span>
              <span role="cell">
                {date(doc.expiresOn)}
                {doc.state === 'expired' && <small className="mf-bad">{t('documents.list.expiredOn', { count: Math.abs(doc.daysLeft ?? 0) })}</small>}
                {doc.state === 'expiring' && <small className="mf-soon">{t('documents.list.expiringIn', { count: doc.daysLeft ?? 0 })}</small>}
              </span>
              <span role="cell"><span className={`mf-state-chip mf-state-chip--${doc.state}`}>{t(`documents.state.${doc.state}`)}</span></span>
              <span role="cell" className="mf-actions">
                <a className="as-btn" href={doc.externalUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
                  <ExternalLink size={14} />{t('documents.list.open')}
                </a>
                {can.update && doc.state !== 'archived' && (
                  <button type="button" className="as-btn mf-quiet" onClick={() => { setOpen(open === doc.documentId ? null : doc.documentId); setReason(''); }}>
                    <FileText size={14} />{t('documents.list.archive')}
                  </button>
                )}
                {doc.state === 'archived' && doc.archivedReason && <small>{doc.archivedReason}</small>}
              </span>
              {open === doc.documentId && (
                <div className="mf-archive">
                  <label>{t('documents.list.reason')}
                    <input className="mf-input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
                  </label>
                  <button type="button" className="as-btn as-btn--primary" onClick={() => void archive(doc.documentId)} disabled={busy}>
                    {t('documents.list.archiveConfirm')}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="mf-note"><ShieldAlert size={14} />{t('documents.retention')}</p>
    </div>
  );
}
