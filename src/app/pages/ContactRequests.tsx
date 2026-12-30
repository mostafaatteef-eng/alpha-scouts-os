import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Check, Inbox } from 'lucide-react';
import { getContactRepository, type ContactBoard, type ContactRequest } from '../../core/contact';
import { formatDateTime, formatNumber } from '../../core/format';
import './contact-requests.css';

/**
 * What strangers wrote, and the count of what is still unanswered.
 *
 * The count and the rows come from one call, so the figure at the top cannot disagree with the list below it. A request
 * is marked handled rather than deleted: the group may need to answer the same person twice, and a form nobody can see
 * is worse than no form - the visitor believes they reached someone.
 *
 * Loading always ends. The repository answers instead of throwing, and this screen has three states: the rows, the empty
 * state, and a sentence naming the failure.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; board: ContactBoard };

export function ContactRequests() {
  const { t, i18n } = useTranslation();
  const repo = getContactRepository();
  const locale = i18n.language === 'en' ? 'en' : 'ar';
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [showHandled, setShowHandled] = useState(false);

  const read = useCallback(async () => {
    const answer = await guard(() => repo.board(showHandled), () => setLoad({ kind: 'failed', messageKey: 'contact.states.failed' }));
    if (!answer) return;
    setLoad(answer.ok ? { kind: 'ready', board: answer.data } : { kind: 'failed', messageKey: answer.messageKey });
  }, [repo, showHandled]);

  useEffect(() => { void read(); }, [read]);

  const handle = async (row: ContactRequest) => {
    setBusy(row.id);
    const answer = await guard(() => repo.markHandled(row.id), () => setLoad({ kind: 'failed', messageKey: 'contact.states.failed' }));
    if (!answer) return;;
    setBusy(null);
    if (answer.ok) await read();
    else setLoad({ kind: 'failed', messageKey: answer.messageKey });
  };

  const header = (
    <header className="cr-head">
      <p className="cr-eyebrow">{t('contact.eyebrow')}</p>
      <h1 className="cr-title">{t('contact.title')}</h1>
      <p className="cr-sub">{t('contact.sub')}</p>
    </header>
  );

  if (load.kind !== 'ready') {
    return (
      <div className="cr-page">
        {header}
        {load.kind === 'loading'
          ? <p className="cr-state">{t('contact.states.loading')}</p>
          : (
            <div className="cr-state cr-state--card">
              <h2>{t(load.messageKey)}</h2>
              <Link className="as-btn as-btn--primary" to="/login">{t('contact.states.goToSignIn')}</Link>
            </div>
          )}
      </div>
    );
  }

  const { open, requests } = load.board;

  return (
    <div className="cr-page">
      {header}

      <section className="cr-summary" aria-live="polite">
        <span className="cr-summary__figure" dir="ltr">{formatNumber(open)}</span>
        <span className="cr-summary__label">{t('contact.open', { count: open })}</span>
        <button className="as-btn as-btn--sm" type="button" onClick={() => setShowHandled((v) => !v)}>
          {showHandled ? t('contact.hideHandled') : t('contact.showHandled')}
        </button>
      </section>

      {requests.length === 0 ? (
        <div className="cr-empty">
          <Inbox size={22} aria-hidden="true" />
          <p>{t('contact.empty')}</p>
        </div>
      ) : (
        <ul className="cr-list">
          {requests.map((row) => (
            <li key={row.id} className={row.handledAt ? 'cr-row cr-row--handled' : 'cr-row'}>
              <div className="cr-row__head">
                <strong>{row.name}</strong>
                <span className="cr-row__contact" dir="ltr">{row.contact}</span>
                <time dateTime={row.createdAt}>{formatDateTime(row.createdAt, locale)}</time>
              </div>
              <p className="cr-row__body">{row.message}</p>
              <div className="cr-row__foot">
                {row.handledAt
                  ? <span className="cr-row__done">{t('contact.handled', { date: formatDateTime(row.handledAt, locale) })}</span>
                  : (
                    <button className="as-btn as-btn--sm as-btn--primary" type="button" disabled={busy !== null}
                      onClick={() => void handle(row)}>
                      <Check size={15} aria-hidden="true" />{t('contact.markHandled')}
                    </button>
                  )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
