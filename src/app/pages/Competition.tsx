import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { RefreshCw, Trophy } from 'lucide-react';
import { getLeadershipRepository, type MonthlyCompetitionData } from '../../core/leadership';
import { formatNumber } from '../../core/format';
import { guard } from '../guard';
import './leadership.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: MonthlyCompetitionData };

const monthKey = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/**
 * المنافسة الشهرية — the best performance of a month, on the criteria the owner named.
 *
 * The score is over the four criteria that have a source (0335). Two of the six the owner named — member satisfaction
 * and the measured effect on members — have nothing behind them yet, and the screen says so instead of ranking on a
 * zero: an award defended with a missing number is not an award. The weighting is printed for the same reason; it is
 * this product's reading of "clear criteria", not the owner's own priorities.
 */
export function Competition() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getLeadershipRepository();

  const months = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 12 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
      return { key: monthKey(date), label: new Intl.DateTimeFormat(arabic ? 'ar-EG-u-nu-latn' : 'en-GB', { month: 'long', year: 'numeric' }).format(date) };
    });
  }, [arabic]);

  const [month, setMonth] = useState(months[0].key);
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const result = await guard(
      () => repo.monthlyCompetition(month),
      () => setState({ kind: 'failed', messageKey: 'leadership.states.error' }),
    );
    if (result === null) return;
    if (!result.ok) {
      setState({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setState({ kind: 'ready', data: result.data });
  }, [repo, month]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="lc-page">
      <header className="lc-head">
        <div>
          <p className="lc-eyebrow">{t('leadership.competition.eyebrow')}</p>
          <h1>{t('leadership.competition.title')}</h1>
          <p className="lc-sub">{t('leadership.competition.subtitle')}</p>
        </div>
      </header>

      <div className="lc-period">
        <label className="lc-field">
          <span>{t('leadership.competition.month')}</span>
          <select className="lc-select" value={month} onChange={(event) => setMonth(event.target.value)}>
            {months.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="as-btn as-btn--sm" onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" /> {t('leadership.competition.refresh')}
        </button>
      </div>

      {state.kind === 'loading' && (
        <div className="as-state" data-testid="competition-loading">
          <div className="as-skel as-skel--line" style={{ width: '160px' }} />
          <p className="as-sm as-muted">{t('leadership.competition.loading')}</p>
        </div>
      )}

      {state.kind === 'failed' && (
        <div className="as-state as-state--error" data-testid="competition-error">
          <div className="as-state__icon" aria-hidden="true">
            <Trophy size={20} />
          </div>
          <div className="as-state__title">{t(state.messageKey)}</div>
          <p className="as-state__body">{t('leadership.competition.errorBody')}</p>
          <div className="as-state__actions">
            <button type="button" className="as-btn as-btn--primary as-btn--sm" onClick={() => void load()}>
              {t('leadership.competition.retry')}
            </button>
          </div>
        </div>
      )}

      {state.kind === 'ready' && state.data.ranking.length === 0 && (
        <div className="as-state" data-testid="competition-empty">
          <div className="as-state__icon" aria-hidden="true">
            <Trophy size={20} />
          </div>
          <div className="as-state__title">{t('leadership.competition.emptyTitle')}</div>
          <p className="as-state__body">{t('leadership.competition.emptyBody')}</p>
          <div className="as-state__actions">
            <Link className="as-btn as-btn--sm" to="/admin/meetings">
              {t('leadership.competition.toMeetings')}
            </Link>
          </div>
        </div>
      )}

      {state.kind === 'ready' && state.data.ranking.length > 0 && (
        <>
          <p className="lc-note" data-testid="competition-weighting">
            {t('leadership.competition.weighting', { weighting: state.data.weighting })}
          </p>
          <ol className="lc-list" data-testid="competition-ranking">
            {state.data.ranking.map((entry, index) => (
              <li className="lc-item" key={entry.leader}>
                <div className="lc-item__head">
                  <strong className="lc-item__wording">
                    {formatNumber(index + 1)}. {entry.nameAr}
                  </strong>
                  <span className="lc-chip">
                    {t('leadership.competition.score')} {formatNumber(entry.score)}
                  </span>
                </div>
                <dl className="lc-counts">
                  <div>
                    <dt>{t('leadership.competition.criteria.commitment')}</dt>
                    <dd>{formatNumber(entry.criteria.commitment)}%</dd>
                  </div>
                  <div>
                    <dt>{t('leadership.competition.criteria.planning')}</dt>
                    <dd>{formatNumber(entry.criteria.planning)}%</dd>
                  </div>
                  <div>
                    <dt>{t('leadership.competition.criteria.execution')}</dt>
                    <dd>{formatNumber(entry.criteria.execution)}%</dd>
                  </div>
                  <div>
                    <dt>{t('leadership.competition.criteria.variety')}</dt>
                    <dd>
                      {entry.criteria.variety === null ? t('leadership.competition.noValue') : `${formatNumber(entry.criteria.variety)}%`}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('leadership.competition.meetings')}</dt>
                    <dd>{formatNumber(entry.meetings)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ol>
          <section className="lc-unscored" data-testid="competition-unscored">
            <h2>{t('leadership.competition.unscoredTitle')}</h2>
            <ul>
              {state.data.unscored.map((item) => (
                <li key={item.key}>
                  <strong>{t(`leadership.competition.criteria.${item.key}`)}</strong> {item.reason}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
