import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Trophy } from 'lucide-react';
import { getLeadershipRepository, type MonthlyCompetitionData } from '../../core/leadership';
import { formatNumber } from '../../core/format';
import { guard } from '../guard';
import './leader-pulse.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; data: MonthlyCompetitionData };

const monthKey = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/**
 * The leader dimension on the administration dashboard.
 *
 * It answers one question the dashboard could not: who is running the meetings well this month, and on what basis. The
 * numbers are 0335's — the same four criteria the competition ranks on, computed from the post-meeting reports — and
 * the two criteria with no source are named here rather than left out, because a dashboard that shows four of six
 * without saying so reads as a complete judgement of a leader.
 *
 * It reads on its own, so a leadership read that fails cannot take the dashboard's own numbers down with it, and an
 * empty month is drawn as an empty month with its reason, never as a zero.
 */
export function LeaderPulse() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await guard(
        () => getLeadershipRepository().monthlyCompetition(monthKey(new Date())),
        () => {
          if (alive) setState({ kind: 'failed' });
        },
      );
      if (!alive || result === null) return;
      if (!result.ok) {
        setState({ kind: 'failed' });
        return;
      }
      setState({ kind: 'ready', data: result.data });
    })();
    return () => {
      alive = false;
    };
  }, []);

  const top = state.kind === 'ready' ? state.data.ranking[0] : undefined;

  return (
    <section className="dsh-card lp" aria-label={t('leadership.pulse.title')} data-testid="leader-pulse">
      <header className="lp__head">
        <div className="lp__title">
          <Trophy size={16} aria-hidden="true" />
          <strong>{t('leadership.pulse.title')}</strong>
        </div>
        <Link className="as-btn as-btn--sm" to="/admin/meetings/competition">
          {t('leadership.pulse.open')}
        </Link>
      </header>

      {state.kind === 'loading' && <p className="lp__note" data-testid="leader-pulse-loading">{t('leadership.pulse.loading')}</p>}

      {state.kind === 'failed' && (
        <p className="lp__note" data-testid="leader-pulse-failed">
          {t('leadership.pulse.failed')}
        </p>
      )}

      {state.kind === 'ready' && !top && (
        <p className="lp__note" data-testid="leader-pulse-empty">
          {t('leadership.pulse.empty')}
        </p>
      )}

      {state.kind === 'ready' && top && (
        <div className="lp__body" data-testid="leader-pulse-body">
          <p className="lp__leader">
            <strong>{top.nameAr}</strong>
            <span className="lp__score">
              {t('leadership.pulse.score')} {formatNumber(top.score)}
            </span>
          </p>
          <dl className="lp__criteria">
            <div>
              <dt>{t('leadership.competition.criteria.commitment')}</dt>
              <dd>{formatNumber(top.criteria.commitment)}%</dd>
            </div>
            <div>
              <dt>{t('leadership.competition.criteria.planning')}</dt>
              <dd>{formatNumber(top.criteria.planning)}%</dd>
            </div>
            <div>
              <dt>{t('leadership.competition.criteria.execution')}</dt>
              <dd>{formatNumber(top.criteria.execution)}%</dd>
            </div>
            <div>
              <dt>{t('leadership.competition.criteria.variety')}</dt>
              <dd>{top.criteria.variety === null ? t('leadership.competition.noValue') : `${formatNumber(top.criteria.variety)}%`}</dd>
            </div>
          </dl>
          <p className="lp__note">
            {t('leadership.pulse.competitors', { competitors: formatNumber(state.data.candidates) })}
          </p>
          <p className="lp__note" data-testid="leader-pulse-unscored">
            {t('leadership.pulse.unscored', {
              criteria: state.data.unscored
                .map((item) => t(`leadership.competition.criteria.${item.key}`))
                .join(arabic ? '، ' : ', '),
            })}
          </p>
        </div>
      )}
    </section>
  );
}
