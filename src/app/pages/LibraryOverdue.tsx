import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { TriangleAlert } from 'lucide-react';
import { getLibraryRepository, type LibraryLoan as Loan } from '../../core/library';
import './library.css';

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; late: Loan[] };

/**
 * What is late: still out, and past its due day.
 *
 * The list is not a stored report and the screen does not filter anything — `app.library_loans_list(…, 'overdue')` is
 * the same predicate the shelf row uses, so the two screens cannot disagree about which copy is late.
 */
export function LibraryOverdue() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getLibraryRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'library.states.not_configured', reason: 'not_configured' });
      return;
    }
    const late = await repo.loans('overdue');
    if (!late.ok) {
      setLoad({ kind: 'failed', messageKey: late.messageKey, reason: late.reason });
      return;
    }
    setLoad({ kind: 'ready', late: late.data });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  if (load.kind === 'loading') return <p className="lb-empty">{t('library.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="lb-page">
        <h1 className="lb-title">{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('library.states.goToSignIn')}
          </Link>
        )}
        {load.reason === 'not_configured' && <p className="lb-hint">{t('library.states.notConfiguredHint')}</p>}
      </div>
    );
  }

  return (
    <div className="lb-page">
      <header>
        <p className="lb-eyebrow">{t('library.eyebrow')}</p>
        <h1 className="lb-title">{t('library.overdueTitle')}</h1>
        <p className="lb-sub">{t('library.overdueSub')}</p>
      </header>

      <section className="lb-card">
        <div className="lb-bar">
          <span className="lb-count lb-count--late">
            <TriangleAlert size={13} aria-hidden="true" /> {t('library.lateCount', { count: load.late.length })}
          </span>
          <span className="lb-bar__spacer" />
          <Link className="as-btn as-btn--sm" to="/admin/library/returns">
            {t('library.goToReturns')}
          </Link>
        </div>
        {load.late.length === 0 ? (
          <p className="lb-empty">{t('library.overdueEmpty')}</p>
        ) : (
          <table className="lb-table">
            <thead>
              <tr>
                <th scope="col">{t('library.columns.code')}</th>
                <th scope="col">{t('library.columns.name')}</th>
                <th scope="col">{t('library.columns.holder')}</th>
                <th scope="col">{t('library.columns.dueOn')}</th>
                <th scope="col">{t('library.columns.daysLate')}</th>
              </tr>
            </thead>
            <tbody>
              {load.late.map((loan) => (
                <tr key={loan.loanId} data-state="overdue">
                  <td data-label={t('library.columns.code')}>
                    <span className="lb-code" dir="ltr">
                      {loan.code}
                    </span>
                  </td>
                  <td data-label={t('library.columns.name')}>{arabic ? loan.nameAr : (loan.nameEn ?? loan.nameAr)}</td>
                  <td data-label={t('library.columns.holder')}>
                    {loan.memberName}
                    <span className="lb-meta" dir="ltr">
                      {loan.scoutCode}
                    </span>
                  </td>
                  <td data-label={t('library.columns.dueOn')} className="lb-num">
                    {loan.dueOn}
                  </td>
                  <td data-label={t('library.columns.daysLate')} className="lb-num lb-late">
                    {loan.daysOverdue == null ? t('library.unknown') : t('library.daysLate', { count: loan.daysOverdue })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
