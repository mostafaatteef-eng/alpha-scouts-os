import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, ClipboardList, TriangleAlert, UserPlus } from 'lucide-react';
import { formatDate, formatNumber } from '../../core/format';
import {
  getAdmissionRepository, OPEN_STATUSES,
  type AdmissionRow, type AdmissionStatus,
} from '../../core/admission';
import './admission.css';
import { SkeletonStack } from '../../ui/Skeleton';

/**
 * M03 — the intake queue.
 *
 * One row per person who came to the counter, newest first, with the applications still open above the ones already
 * decided (the server orders them that way, so the screen does not re-sort a list it did not produce). A row carries
 * the two facts that decide what to do next: how many papers are on file, and how many of those have expired.
 *
 * The count above the table and the rows below it come from the same answer, so they cannot disagree.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: AdmissionRow[] };

const FILTERS: (AdmissionStatus | null)[] = [null, 'received', 'under_review', 'info_requested', 'accepted', 'rejected', 'withdrawn'];

export function Admissions({ initialStatus = null }: { initialStatus?: AdmissionStatus | null } = {}) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getAdmissionRepository();
  const [status, setStatus] = useState<AdmissionStatus | null>(initialStatus);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const result = await guard(() => repo.queue(status), () => setLoad({ kind: 'failed', messageKey: 'admission.states.error' }));
    if (!result) return;
    if (!result.ok) { setLoad({ kind: 'failed', messageKey: result.messageKey }); return; }
    setLoad({ kind: 'ready', rows: result.data });
  }, [repo, status]);

  useEffect(() => { void read(); }, [read]);

  const date = (value: string | null) => (value ? formatDate(value, arabic ? 'ar' : 'en') : '—');

  if (load.kind === 'loading') {
    return (
      <div className="ad-state">
        <SkeletonStack rows={5} label={t('admission.states.loading')} />
      </div>
    );
  }
  if (load.kind === 'failed') {
    return (
      <div className="ad-page">
        <h1 className="ad-title">{t(load.messageKey)}</h1>
        <button type="button" className="as-btn" onClick={() => void read()}>{t('admission.states.retry')}</button>
      </div>
    );
  }

  const { rows } = load;
  const open = rows.filter((row) => OPEN_STATUSES.includes(row.status)).length;

  return (
    <div className="ad-page">
      <header className="ad-head">
        <div>
          <p className="ad-eyebrow">{t('admission.queue.eyebrow')}</p>
          <h1 className="ad-title">{t('admission.queue.title')}</h1>
          <p className="ad-sub">{t('admission.queue.subtitle')}</p>
        </div>
        <Link className="as-btn as-btn--primary" to="/admin/admissions/new">
          <UserPlus size={15} />{t('admission.queue.new')}
        </Link>
      </header>

      <div className="ad-strip">
        <div><span>{t('admission.queue.openLabel')}</span><b>{formatNumber(open)}</b></div>
        <div><span>{t('admission.queue.totalLabel')}</span><b>{formatNumber(rows.length)}</b></div>
      </div>

      <nav className="ad-filters" aria-label={t('admission.queue.filterLabel')}>
        {FILTERS.map((value) => (
          <button
            key={value ?? 'all'}
            type="button"
            className={`ad-chip${status === value ? ' is-on' : ''}`}
            aria-pressed={status === value}
            onClick={() => setStatus(value)}
          >
            {t(value ? `admission.status.${value}` : 'admission.queue.all')}
          </button>
        ))}
      </nav>

      {rows.length === 0 ? (
        <section className="ad-empty">
          <ClipboardList size={26} />
          <p>{t('admission.queue.empty')}</p>
          <Link className="as-btn" to="/admin/admissions/new">{t('admission.queue.new')}</Link>
        </section>
      ) : (
        <div className="ad-table" role="table">
          <div className="ad-row ad-row--head" role="row">
            <span role="columnheader">{t('admission.fields.reference')}</span>
            <span role="columnheader">{t('admission.fields.applicant')}</span>
            <span role="columnheader">{t('admission.fields.stageUnit')}</span>
            <span role="columnheader">{t('admission.fields.guardian')}</span>
            <span role="columnheader">{t('admission.fields.documents')}</span>
            <span role="columnheader">{t('admission.fields.status')}</span>
            <span role="columnheader">{t('admission.fields.received')}</span>
          </div>
          {rows.map((row) => (
            <Link className="ad-row" role="row" key={row.id} to={`/admin/admissions/${row.id}`}>
              <span className="ad-ref" role="cell" dir="ltr">{row.reference}</span>
              <span role="cell"><b>{row.fullNameAr}</b><small>{date(row.birthDate)}</small></span>
              <span role="cell">{[row.stageAr, row.unitAr].filter(Boolean).join(' · ') || '—'}</span>
              <span role="cell">{row.guardianName}<small dir="ltr">{row.guardianPhone}</small></span>
              <span role="cell">
                {formatNumber(row.documents)}
                {row.documentsExpired > 0 && (
                  <small className="ad-warn"><TriangleAlert size={12} />{t('admission.queue.expired', { count: row.documentsExpired })}</small>
                )}
              </span>
              <span role="cell"><span className={`ad-status ad-status--${row.status}`}>{t(`admission.status.${row.status}`)}</span></span>
              <span role="cell">{date(row.receivedAt)}</span>
            </Link>
          ))}
        </div>
      )}

      <p className="ad-note"><ArrowRight size={14} />{t('admission.queue.footnote')}</p>
    </div>
  );
}
