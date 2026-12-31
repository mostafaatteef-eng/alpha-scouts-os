import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { RefreshCw, Repeat2 } from 'lucide-react';
import { getLeadershipRepository, type ChallengeBankData } from '../../core/leadership';
import { guard } from '../guard';
import { formatDate, formatNumber } from '../../core/format';
import { DateField } from '../components/DateField';
import './leadership.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: ChallengeBankData };

const isoDay = (date: Date): string => date.toISOString().slice(0, 10);
const daysAgo = (days: number): string => isoDay(new Date(Date.now() - days * 24 * 60 * 60 * 1000));

/**
 * بنك التحديات المتكررة — what the post-meeting reports recorded, grouped so the recurring ones surface.
 *
 * The bank groups by the text a leader wrote, after trimming and collapsing spaces (0334). It does not decide that two
 * different sentences mean the same problem, so the screen prints how it grouped rather than implying it understood:
 * the person reading is the one who can merge two wordings, and a screen that merged them for him would be inventing
 * a fact about his organisation.
 *
 * The three states are the whole point of a read that can be empty: nothing recorded yet is not "no problems", and a
 * failed read is not an empty bank.
 */
export function Challenges() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getLeadershipRepository();

  const [from, setFrom] = useState(daysAgo(90));
  const [to, setTo] = useState(isoDay(new Date()));
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    // A read that throws or never answers ends in the error state, not in a spinner nobody can leave.
    const result = await guard(
      () => repo.challengeBank(from, to),
      () => setState({ kind: 'failed', messageKey: 'leadership.states.error' }),
    );
    if (result === null) return;
    if (!result.ok) {
      setState({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setState({ kind: 'ready', data: result.data });
  }, [repo, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="lc-page">
      <header className="lc-head">
        <div>
          <p className="lc-eyebrow">{t('leadership.challenges.eyebrow')}</p>
          <h1>{t('leadership.challenges.title')}</h1>
          <p className="lc-sub">{t('leadership.challenges.subtitle')}</p>
        </div>
      </header>

      <div className="lc-period">
        <DateField mode="date" label={t('leadership.challenges.from')} value={from} onChange={setFrom} />
        <DateField mode="date" label={t('leadership.challenges.to')} value={to} onChange={setTo} />
        <button type="button" className="as-btn as-btn--sm" onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" /> {t('leadership.challenges.refresh')}
        </button>
      </div>

      {state.kind === 'loading' && (
        <div className="as-state" data-testid="challenges-loading">
          <div className="as-skel as-skel--line" style={{ width: '160px' }} />
          <p className="as-sm as-muted">{t('leadership.challenges.loading')}</p>
        </div>
      )}

      {state.kind === 'failed' && (
        <div className="as-state as-state--error" data-testid="challenges-error">
          <div className="as-state__icon" aria-hidden="true">
            <Repeat2 size={20} />
          </div>
          <div className="as-state__title">{t(state.messageKey)}</div>
          <p className="as-state__body">{t('leadership.challenges.errorBody')}</p>
          <div className="as-state__actions">
            <button type="button" className="as-btn as-btn--primary as-btn--sm" onClick={() => void load()}>
              {t('leadership.challenges.retry')}
            </button>
          </div>
        </div>
      )}

      {state.kind === 'ready' && state.data.challenges.length === 0 && (
        <div className="as-state" data-testid="challenges-empty">
          <div className="as-state__icon" aria-hidden="true">
            <Repeat2 size={20} />
          </div>
          <div className="as-state__title">{t('leadership.challenges.emptyTitle')}</div>
          <p className="as-state__body">{t('leadership.challenges.emptyBody')}</p>
          <div className="as-state__actions">
            <Link className="as-btn as-btn--sm" to="/admin/meetings">
              {t('leadership.challenges.toMeetings')}
            </Link>
          </div>
        </div>
      )}

      {state.kind === 'ready' && state.data.challenges.length > 0 && (
        <>
          <p className="lc-note" data-testid="challenges-grouping">
            {t('leadership.challenges.grouping', { grouping: state.data.grouping })}
          </p>
          <ol className="lc-list" data-testid="challenges-list">
            {state.data.challenges.map((challenge) => (
              <li className="lc-item" key={challenge.challenge}>
                <div className="lc-item__head">
                  <strong className="lc-item__wording">{challenge.wording}</strong>
                  <span className="lc-chip">{t(`leadership.challenges.kind.${challenge.kind}`)}</span>
                </div>
                <dl className="lc-counts">
                  <div>
                    <dt>{t('leadership.challenges.times')}</dt>
                    <dd>{formatNumber(challenge.occurrences)}</dd>
                  </div>
                  <div>
                    <dt>{t('leadership.challenges.meetings')}</dt>
                    <dd>{formatNumber(challenge.meetings)}</dd>
                  </div>
                  <div>
                    <dt>{t('leadership.challenges.units')}</dt>
                    <dd>{formatNumber(challenge.units)}</dd>
                  </div>
                  <div>
                    <dt>{t('leadership.challenges.leaders')}</dt>
                    <dd>{formatNumber(challenge.leaders)}</dd>
                  </div>
                </dl>
                <p className="lc-item__meta">
                  {t('leadership.challenges.lastSeen')}{' '}
                  {challenge.lastSeen ? formatDate(challenge.lastSeen, arabic ? 'ar' : 'en') : t('leadership.challenges.noDate')}
                </p>
                {challenge.support ? (
                  <p className="lc-item__support">
                    <span>{t('leadership.challenges.support')}</span> {challenge.support}
                  </p>
                ) : (
                  <p className="lc-item__support lc-item__support--none">{t('leadership.challenges.noSupport')}</p>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
