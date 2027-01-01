import { useCallback, useEffect, useState } from 'react';
import { SkeletonStack } from '../../ui/Skeleton';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarDays, MapPin, Tent, Users } from 'lucide-react';
import { formatDate, formatNumber } from '../../core/format';
import { getActivitiesRepository, type ActivityRow } from '../../core/activities';
import { guard } from '../guard';
import { useAreaBase } from '../portalBase';
import './camps.css';

/**
 * The camps: the activities whose kind is `camp`, and nothing else.
 *
 * The list is the activities read with `kind = 'camp'` — the same rows, the same permission, the same counts the
 * activities screen shows. A camp is not a second kind of thing; it is an activity with four sections of its own, so
 * this screen exists to reach those sections, not to keep a second register.
 */

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; rows: ActivityRow[]; canCreate: boolean };

export function Camps() {
  const { t, i18n } = useTranslation();
  const base = useAreaBase();
  const arabic = i18n.language !== 'en';
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const result = await guard(
      () => getActivitiesRepository().list({ kind: 'camp' }),
      () => setLoad({ kind: 'failed', messageKey: 'camps.states.error' }),
    );
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey });
      return;
    }
    setLoad({ kind: 'ready', rows: result.page.rows, canCreate: result.canCreate });
  }, []);

  useEffect(() => {
    void read();
  }, [read]);

  return (
    <div className="cp-page">
      <header className="cp-head">
        <p className="cp-eyebrow">{t('camps.eyebrow')}</p>
        <h1 className="cp-title">{t('camps.title')}</h1>
        <p className="cp-hint">{t('camps.hint')}</p>
      </header>

      {load.kind === 'loading' && <SkeletonStack rows={5} label={t('camps.states.loading')} />}

      {load.kind === 'failed' && (
        <div className="cp-state cp-state--card">
          <p>{t(load.messageKey)}</p>
          <button type="button" className="as-btn as-btn--primary" onClick={() => void read()}>
            {t('camps.states.retry')}
          </button>
        </div>
      )}

      {load.kind === 'ready' && load.rows.length === 0 && (
        <div className="cp-state cp-state--card">
          <Tent size={20} aria-hidden="true" />
          <h2>{t('camps.empty.title')}</h2>
          <p className="cp-state__note">{t('camps.empty.body')}</p>
          {load.canCreate && (
            <Link className="as-btn as-btn--primary" to={`${base}/activities/new`}>
              {t('camps.empty.create')}
            </Link>
          )}
        </div>
      )}

      {load.kind === 'ready' && load.rows.length > 0 && (
        <ul className="cp-list">
          {load.rows.map((row) => (
            <li key={row.activityId} className="cp-item">
              <Link className="cp-item__link" to={`${base}/camps/${row.activityId}`}>
                <span className="cp-item__title">{row.titleAr}</span>
                <span className={`cp-chip cp-chip--${row.status}`}>{t(`camps.status.${row.status}`, { defaultValue: row.status })}</span>
              </Link>
              <div className="cp-item__meta">
                <span className="cp-item__fact">
                  <CalendarDays size={14} aria-hidden="true" />
                  <span dir="ltr">{formatDate(row.startsAt, arabic ? 'ar' : 'en')}</span>
                  {row.endsAt && <span dir="ltr">— {formatDate(row.endsAt, arabic ? 'ar' : 'en')}</span>}
                </span>
                {row.location && (
                  <span className="cp-item__fact">
                    <MapPin size={14} aria-hidden="true" />
                    {row.location}
                  </span>
                )}
                <span className="cp-item__fact">
                  <Users size={14} aria-hidden="true" />
                  <span dir="ltr">
                    {formatNumber(row.registered)}
                    {row.capacity !== null ? ` / ${formatNumber(row.capacity)}` : ''}
                  </span>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
