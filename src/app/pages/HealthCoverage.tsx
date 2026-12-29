import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, ClipboardPlus, TriangleAlert } from 'lucide-react';
import { getHealthRepository, type Coverage } from '../../core/health';
import { formatNumber } from '../../core/format';
import './health.css';

/**
 * Members with no medical data (M17).
 *
 * The alert the owner asked for, as a screen: an active member whose record does not exist, or exists and holds
 * nothing, is a member a leader cannot help in the first five minutes of an incident. The list is the server's, and the
 * counts above it are the server's own — the same function that produced the rows produced the numbers, so the strip
 * and the list cannot disagree.
 *
 * No medical value is shown here, because none is needed to answer the question "who is missing". A member's own record
 * is one click away, behind the same gate as everything else in the module.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; coverage: Coverage };

export function HealthCoverage() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getHealthRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'health.states.not_configured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.coverage(), () => setLoad({ kind: 'failed', messageKey: 'health.states.error', reason: 'error' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setLoad({ kind: 'ready', coverage: result.data });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  const name = (first: string, last: string, firstEn: string | null, lastEn: string | null) =>
    arabic ? `${last} ${first}`.trim() : `${firstEn ?? first} ${lastEn ?? last}`.trim();

  if (load.kind === 'loading') return <p className="hs-state">{t('health.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="hs-page">
        <h1 className="hs-title">{t(load.messageKey)}</h1>
        {load.reason === 'no_session' ? (
          <Link className="hs-button" to="/login">
            {t('health.states.goToSignIn')}
          </Link>
        ) : (
          <button type="button" className="hs-button hs-button--quiet" onClick={() => void read()}>
            {t('health.states.retry')}
          </button>
        )}
      </div>
    );
  }

  const { coverage } = load;

  return (
    <div className="hs-page">
      <header>
        <p className="hs-eyebrow">{t('health.eyebrow')}</p>
        <h1 className="hs-title">
          <TriangleAlert size={22} aria-hidden="true" /> {t('health.coverage.title')}
        </h1>
        <p className="hs-sub">{t('health.coverage.subtitle')}</p>
      </header>

      <dl className="hs-summary">
        <div className="hs-summary__cell">
          <dt>{t('health.summary.members')}</dt>
          <dd>{formatNumber(coverage.members)}</dd>
        </div>
        <div className="hs-summary__cell">
          <dt>{t('health.summary.withRecord')}</dt>
          <dd>{formatNumber(coverage.withRecord)}</dd>
        </div>
        <div className={`hs-summary__cell${coverage.missing > 0 ? ' is-attention' : ''}`}>
          <dt>{t('health.summary.missing')}</dt>
          <dd>{formatNumber(coverage.missing)}</dd>
        </div>
      </dl>

      <section className="hs-card">
        <div className="hs-card__head">
          <h2 className="hs-card__title">{t('health.coverage.list')}</h2>
          <span className="hs-card__count">{formatNumber(coverage.rows.length)}</span>
        </div>
        {coverage.rows.length === 0 ? (
          <p className="hs-empty">{t('health.coverage.empty')}</p>
        ) : (
          <table className="hs-table">
            <thead>
              <tr>
                <th scope="col">{t('health.columns.member')}</th>
                <th scope="col">{t('health.columns.code')}</th>
                <th scope="col">{t('health.columns.stage')}</th>
                <th scope="col">{t('health.columns.unit')}</th>
                <th scope="col">{t('health.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {coverage.rows.map((row) => (
                <tr key={row.memberId}>
                  <td data-label={t('health.columns.member')}>{name(row.firstNameAr, row.lastNameAr, row.firstNameEn, row.lastNameEn)}</td>
                  <td data-label={t('health.columns.code')}>
                    <bdi dir="ltr" className="hs-table__code">{row.scoutCode}</bdi>
                  </td>
                  <td data-label={t('health.columns.stage')}>{row.stageNameAr}</td>
                  <td data-label={t('health.columns.unit')}>{row.unitNameAr}</td>
                  <td data-label={t('health.columns.actions')}>
                    <Link className="hs-link" to={`/admin/health/member/${row.memberId}`}>
                      <ClipboardPlus size={13} aria-hidden="true" /> {t('health.coverage.openRecord')}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {coverage.truncated ? <p className="hs-hint">{t('health.coverage.truncated')}</p> : null}
      </section>

      <p className="hs-hint">
        <Link className="hs-link" to="/admin/health">
          <ArrowRight size={13} aria-hidden="true" /> {t('health.backToIncidents')}
        </Link>
      </p>
    </div>
  );
}
