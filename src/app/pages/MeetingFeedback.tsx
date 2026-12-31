import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { Copy, Link2, MessageSquareHeart } from 'lucide-react';
import {
  FEEDBACK_ITEMS,
  feedbackUrl,
  getFeedbackRepository,
  type FeedbackItem,
  type FeedbackSummary,
} from '../../core/feedback';
import { formatNumber } from '../../core/format';
import { guard } from '../guard';
import { useAreaBase } from '../portalBase';
import './feedback.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; notFound?: boolean }
  | { kind: 'ready'; data: FeedbackSummary; link: string | null };

/**
 * تقييم الأعضاء للاجتماع — the administration's read of what the members said.
 *
 * The numbers are per item, not one average: a meeting whose time was managed badly and whose content was useful is two
 * different facts, and one average hides both. The weakest item is named because that is the one thing a leader can act
 * on before the next meeting. When fewer than five people answered, the screen says so instead of printing a verdict
 * from three people — `smallSample` comes from the server, not from the screen's own arithmetic.
 */
export function MeetingFeedback() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const { meetingId = '' } = useParams();
  const base = useAreaBase();
  const repo = getFeedbackRepository();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const [summary, link] = await Promise.all([
      guard(
        () => repo.summary(meetingId),
        () => setState({ kind: 'failed', messageKey: 'feedback.states.error' }),
      ),
      guard(
        () => repo.link(meetingId),
        () => null,
      ),
    ]);
    if (summary === null) return;
    if (!summary.ok) {
      setState({ kind: 'failed', messageKey: summary.messageKey, notFound: summary.reason === 'not_found' });
      return;
    }
    setState({
      kind: 'ready',
      data: summary.data,
      link: link && link.ok ? feedbackUrl(link.data.token) : null,
    });
  }, [repo, meetingId]);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async () => {
    if (state.kind !== 'ready' || !state.link) return;
    try {
      await navigator.clipboard.writeText(state.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fb-admin">
      <header className="fb-admin__head">
        <div>
          <p className="fb-admin__eyebrow">{t('feedback.admin.eyebrow')}</p>
          <h1>{t('feedback.admin.title')}</h1>
          <p className="fb-admin__sub">{t('feedback.admin.subtitle')}</p>
        </div>
        <Link className="as-btn as-btn--sm" to={`${base}/meetings/${meetingId}`}>
          {t('feedback.admin.back')}
        </Link>
      </header>

      {state.kind === 'loading' && (
        <div className="as-state" data-testid="feedback-admin-loading">
          <div className="as-skel as-skel--line" style={{ width: '160px' }} />
          <p className="as-sm as-muted">{t('feedback.admin.loading')}</p>
        </div>
      )}

      {state.kind === 'failed' && (
        <div className="as-state as-state--error" data-testid="feedback-admin-failed">
          <div className="as-state__icon" aria-hidden="true">
            <MessageSquareHeart size={20} />
          </div>
          <div className="as-state__title">{t(state.messageKey)}</div>
          {/* A missing meeting is not a read that can be retried: the words say so and the way out is the list. */}
          <p className="as-state__body">{t(state.notFound ? 'feedback.admin.notFoundBody' : 'feedback.admin.failedBody')}</p>
          <div className="as-state__actions">
            {state.notFound ? (
              <Link className="as-btn as-btn--primary as-btn--sm" to={`${base}/meetings`}>
                {t('feedback.admin.backToMeetings')}
              </Link>
            ) : (
              <button type="button" className="as-btn as-btn--primary as-btn--sm" onClick={() => void load()}>
                {t('feedback.admin.retry')}
              </button>
            )}
          </div>
        </div>
      )}

      {state.kind === 'ready' && (
        <>
          <section className="fb-admin__counts" data-testid="feedback-admin-counts">
            <div>
              <span>{t('feedback.admin.responses')}</span>
              <strong>{formatNumber(state.data.responses)}</strong>
            </div>
            <div>
              <span>{t('feedback.admin.attendees')}</span>
              <strong>{formatNumber(state.data.attendees)}</strong>
            </div>
            <div>
              <span>{t('feedback.admin.share')}</span>
              <strong>
                {state.data.attendees > 0
                  ? `${formatNumber(Math.round((state.data.responses / state.data.attendees) * 100))}%`
                  : t('feedback.admin.noValue')}
              </strong>
            </div>
          </section>

          {state.data.responses === 0 && (
            <div className="as-state" data-testid="feedback-admin-empty">
              <div className="as-state__title">{t('feedback.admin.emptyTitle')}</div>
              <p className="as-state__body">{t('feedback.admin.emptyBody')}</p>
            </div>
          )}

          {state.data.responses > 0 && state.data.averages && (
            <section className="fb-admin__items" data-testid="feedback-admin-items">
              {FEEDBACK_ITEMS.map((item: FeedbackItem) => {
                const value = state.data.averages?.[item] ?? 0;
                const weakest = state.data.weakest === item;
                return (
                  <div className={`fb-admin__item${weakest ? ' fb-admin__item--weak' : ''}`} key={item}>
                    <div className="fb-admin__itemHead">
                      <span>{t(`feedback.items.${item}`)}</span>
                      <strong>{formatNumber(value)} / 5</strong>
                    </div>
                    <div className="fb-admin__bar" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, (value / 5) * 100)}%` }} />
                    </div>
                    {weakest ? <p className="fb-admin__weak">{t('feedback.admin.weakest')}</p> : null}
                  </div>
                );
              })}
            </section>
          )}

          {state.data.smallSample && state.data.responses > 0 && (
            <p className="fb-admin__small" data-testid="feedback-admin-small">
              {t('feedback.admin.smallSample', { responses: formatNumber(state.data.responses) })}
            </p>
          )}

          <section className="fb-admin__link">
            <div className="fb-admin__linkHead">
              <Link2 size={16} aria-hidden="true" />
              <strong>{t('feedback.admin.linkTitle')}</strong>
            </div>
            <p className="fb-admin__sub">{t('feedback.admin.linkBody')}</p>
            {state.link ? (
              <>
                <code className="fb-admin__code" data-testid="feedback-admin-link">
                  {state.link}
                </code>
                <button type="button" className="as-btn as-btn--sm" onClick={() => void copy()}>
                  <Copy size={14} aria-hidden="true" /> {copied ? t('feedback.admin.copied') : t('feedback.admin.copy')}
                </button>
              </>
            ) : (
              <p className="fb-admin__small">{t('feedback.admin.linkUnavailable')}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
