import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, MonitorSmartphone } from 'lucide-react';
import { formatNumber, formatTime } from '../../core/format';
import { getPresenceRepository, type OnlinePerson } from '../../core/presence';

/**
 * «مين فاتح السيستم» — who has the system open right now.
 *
 * Two things this card refuses to do. It never blanks itself to refresh: the list on screen stays while the next read
 * is in flight, so a minute passing does not make the panel flash. And it never turns "nobody else" into a zero: the
 * empty state names the reader's own session and says the rest is quiet, because an empty list here means exactly that.
 *
 * The window is the database's (`who_is_online`, 0373) and so is the refusal: an account that may not ask gets nothing,
 * and the card says so in one sentence instead of pretending the office is empty.
 */
export function WhoIsOnline() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getPresenceRepository();

  const [people, setPeople] = useState<OnlinePerson[] | null>(null);
  const [failed, setFailed] = useState<'forbidden' | 'error' | null>(null);

  const read = useCallback(async () => {
    const result = await repo.online(5);
    if (result.ok) {
      setPeople(result.data);
      setFailed(null);
      return;
    }
    // Keep what is on screen; only a first failure with nothing to show changes the card.
    if (result.reason === 'forbidden' || result.reason === 'error') setFailed(result.reason);
  }, [repo]);

  useEffect(() => {
    if (!repo.isConfigured) return;
    void read();
    const timer = window.setInterval(() => { void read(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [repo, read]);

  return (
    <section className="dsh-card dsh-panel dsh-online" aria-labelledby="dsh-online-title">
      <div className="dsh-panel__head">
        <h2 id="dsh-online-title">
          <MonitorSmartphone size={15} aria-hidden="true" /> {t('dashboard.online.title')}
        </h2>
        <span className="dsh-panel__meta">{t('dashboard.online.window')}</span>
      </div>

      {failed === 'forbidden' && <p className="dsh-empty">{t('dashboard.online.forbidden')}</p>}
      {failed === 'error' && people === null && <p className="dsh-empty">{t('dashboard.online.error')}</p>}

      {people !== null && people.length === 0 && !failed && (
        <div className="dsh-online__empty">
          <p className="dsh-empty">{t('dashboard.online.empty')}</p>
          <p className="dsh-chart-hint">{t('dashboard.online.emptyNote')}</p>
        </div>
      )}

      {people !== null && people.length > 0 && (
        <ul className="dsh-list dsh-online__list">
          {people.map((person) => (
            <li key={person.userId}>
              <span className="dsh-online__dot" aria-hidden="true" />
              <span className="dsh-list__title">{person.fullName}</span>
              <span className="dsh-online__roles">
                {person.roles.length === 0
                  ? t('dashboard.online.noRole')
                  : person.roles.map((code) => t(`dashboard.online.roles.${code}`, { defaultValue: code })).join(' · ')}
              </span>
              <span className="dsh-online__when">
                <Clock size={13} aria-hidden="true" />
                {t('dashboard.online.minutesAgo', { minutes: formatNumber(person.minutesAgo) })}
              </span>
              {person.sessionStartedAt && (
                <span className="dsh-list__date">
                  {t('dashboard.online.since', { time: formatTime(new Date(person.sessionStartedAt), arabic ? 'ar' : 'en') })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
