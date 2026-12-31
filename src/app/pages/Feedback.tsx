import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { MessageSquareHeart } from 'lucide-react';
import {
  FEEDBACK_ITEMS,
  getFeedbackRepository,
  type FeedbackAnswers,
  type FeedbackForm,
  type FeedbackItem,
} from '../../core/feedback';
import { formatDate } from '../../core/format';
import { guard } from '../guard';
import './feedback.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: FeedbackForm }
  | { kind: 'sent' };

const SCALE = [1, 2, 3, 4, 5];

/**
 * تقييم الاجتماع — the form a member opens from a link, with no account.
 *
 * Forty-two members have no login yet; that is not a reason they cannot say whether the meeting was worth their time.
 * The token in the address is the whole key, so the page asks for nothing else: no name, no number, nothing that ties an
 * answer to a child. Five items on one scale, a comment if they want, and one button.
 *
 * The three states are the screen: a read that has not answered, a link that is not valid or is closed (said plainly,
 * with the reason), and the form itself. A submit that fails keeps the answers on screen so nothing typed is lost.
 */
export function Feedback() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const { token = '' } = useParams();
  const repo = getFeedbackRepository();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [answers, setAnswers] = useState<Partial<FeedbackAnswers>>({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await guard(
        () => repo.open(token),
        () => {
          if (alive) setState({ kind: 'failed', messageKey: 'feedback.states.error' });
        },
      );
      if (!alive || result === null) return;
      if (!result.ok) {
        setState({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setState({ kind: 'ready', data: result.data });
    })();
    return () => {
      alive = false;
    };
  }, [repo, token]);

  const complete = FEEDBACK_ITEMS.every((item) => typeof answers[item] === 'number');

  const send = async () => {
    if (!complete || busy) return;
    setBusy(true);
    setProblem('');
    const result = await guard(
      () => repo.submit(token, answers as FeedbackAnswers, comment),
      () => {
        setProblem(t('feedback.states.error'));
      },
    );
    setBusy(false);
    if (result === null) return;
    if (!result.ok) {
      setProblem(t(result.messageKey));
      return;
    }
    setState({ kind: 'sent' });
  };

  return (
    <main className="fb" dir={arabic ? 'rtl' : 'ltr'}>
      <div className="fb__card">
        {state.kind === 'loading' && (
          <div className="as-state" data-testid="feedback-loading">
            <div className="as-skel as-skel--line" style={{ width: '180px' }} />
            <p className="as-sm as-muted">{t('feedback.loading')}</p>
          </div>
        )}

        {state.kind === 'failed' && (
          <div className="as-state as-state--error" data-testid="feedback-failed">
            <div className="as-state__icon" aria-hidden="true">
              <MessageSquareHeart size={20} />
            </div>
            <div className="as-state__title">{t(state.messageKey)}</div>
            <p className="as-state__body">{t('feedback.failedBody')}</p>
          </div>
        )}

        {state.kind === 'sent' && (
          <div className="as-state" data-testid="feedback-sent">
            <div className="as-state__icon" aria-hidden="true">
              <MessageSquareHeart size={20} />
            </div>
            <div className="as-state__title">{t('feedback.sentTitle')}</div>
            <p className="as-state__body">{t('feedback.sentBody')}</p>
          </div>
        )}

        {state.kind === 'ready' && state.data.closed && (
          <div className="as-state" data-testid="feedback-closed">
            <div className="as-state__title">{t('feedback.states.closed')}</div>
            <p className="as-state__body">{t('feedback.closedBody')}</p>
          </div>
        )}

        {state.kind === 'ready' && !state.data.closed && (
          <>
            <header className="fb__head">
              <p className="fb__eyebrow">{t('feedback.eyebrow')}</p>
              <h1 className="fb__title">{state.data.meetingTitle}</h1>
              {state.data.startsAt ? (
                <p className="fb__meta">{formatDate(state.data.startsAt, arabic ? 'ar' : 'en')}</p>
              ) : null}
              <p className="fb__intro">{t('feedback.intro')}</p>
            </header>

            <ol className="fb__items" data-testid="feedback-form">
              {FEEDBACK_ITEMS.map((item: FeedbackItem) => (
                <li className="fb__item" key={item}>
                  <p className="fb__question">{t(`feedback.items.${item}`)}</p>
                  <div className="fb__scale" role="radiogroup" aria-label={t(`feedback.items.${item}`)}>
                    {SCALE.map((value) => (
                      <label className={`fb__choice${answers[item] === value ? ' fb__choice--on' : ''}`} key={value}>
                        <input
                          className="fb__choiceInput"
                          type="radio"
                          name={item}
                          value={value}
                          checked={answers[item] === value}
                          onChange={() => setAnswers((current) => ({ ...current, [item]: value }))}
                        />
                        <span className="fb__choiceValue">{value}</span>
                        <span className="fb__choiceLabel">{t(`feedback.scale.${value}`)}</span>
                      </label>
                    ))}
                  </div>
                </li>
              ))}
            </ol>

            <label className="fb__comment">
              <span>{t('feedback.comment')}</span>
              <textarea
                className="fb__textarea"
                rows={3}
                value={comment}
                maxLength={600}
                onChange={(event) => setComment(event.target.value)}
                placeholder={t('feedback.commentPlaceholder')}
              />
            </label>

            {problem ? (
              <p className="fb__problem" role="alert">
                {problem}
              </p>
            ) : null}

            <button
              type="button"
              className="as-btn as-btn--primary fb__send"
              onClick={() => void send()}
              disabled={!complete || busy}
            >
              {busy ? t('feedback.sending') : t('feedback.send')}
            </button>
            {!complete ? <p className="fb__hint">{t('feedback.incomplete')}</p> : null}
          </>
        )}
      </div>
    </main>
  );
}
