import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import { getAnnouncementRepository, type AnnouncementFeedItem } from '../../core/announcements';
import { formatDate } from '../../core/format';
import './announcement-feed.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; items: AnnouncementFeedItem[] };

/**
 * The announcements a person is meant to read.
 *
 * The list is the server's answer to one question — what is live and addressed to me — so this screen has no audience
 * filter, no date comparison and no permission check of its own. A draft, one scheduled for tomorrow and one whose
 * last day has passed are all absent because the database did not return them, not because the screen hid them.
 */
export function AnnouncementFeed() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getAnnouncementRepository();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void repo.loadFeed().then((result) => {
      if (!alive) return;
      setState(result.ok ? { kind: 'ready', items: result.data } : { kind: 'failed', messageKey: result.messageKey });
    });
    return () => {
      alive = false;
    };
  }, [repo]);

  useEffect(() => load(), [load]);

  const name = (ar: string, en: string | null | undefined) => (arabic ? ar : (en || ar));

  if (state.kind === 'loading') return <p className="af-state">{t('announcements.states.loadingFeed')}</p>;
  if (state.kind === 'failed') {
    return (
      <div className="af-state af-state--card">
        <h1>{t(state.messageKey)}</h1>
        {state.messageKey === 'announcements.states.noSession' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('announcements.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="af-page">
      <header className="af-head">
        <p className="af-eyebrow">{t('announcements.feed.eyebrow')}</p>
        <h1 className="af-title">
          <Megaphone size={22} aria-hidden="true" /> {t('announcements.feed.title')}
        </h1>
        <p className="af-sub">{t('announcements.feed.subtitle')}</p>
      </header>

      {state.items.length === 0 ? (
        <p className="af-empty">{t('announcements.feed.empty')}</p>
      ) : (
        <ul className="af-list">
          {state.items.map((item) => (
            <li key={item.id} className="af-card">
              <h2 className="af-card__title">{name(item.titleAr, item.titleEn)}</h2>
              <p className="af-card__body">{name(item.bodyAr, item.bodyEn)}</p>
              <p className="af-card__meta">
                <span>{t('announcements.feed.published', { date: formatDate(item.publishOn, arabic ? 'ar' : 'en') })}</span>
                {item.expiresOn && (
                  <>
                    <span className="af-card__dot" aria-hidden="true">·</span>
                    <span>{t('announcements.feed.until', { date: formatDate(item.expiresOn, arabic ? 'ar' : 'en') })}</span>
                  </>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
