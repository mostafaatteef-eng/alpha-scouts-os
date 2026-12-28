import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, CalendarCheck, MapPin, Users } from 'lucide-react';
import { formatDate } from '../../core/format';
import { usePortal } from './member/usePortal';
import { StatePill } from './member/Pieces';
import './member-portal.css';

/**
 * One activity, opened from the member's own list.
 *
 * The id comes from the route, but the activity does **not** come from a read keyed by that id: it is looked up in the
 * list the server already answered for this member (`app.my_activities`, 0065), which contains their unit's activities
 * and the organisation-wide ones and nothing else. An id that is not in that list is not an activity this scout may
 * see, so the page says so instead of asking the server a question whose answer would depend on a policy being right
 * on every call. That is the same rule the guardian screens follow: no member id, and no id that can be pointed at
 * somebody else's row.
 *
 * What this page does not yet carry is the activity's description and fee: `my_activities` sends the schedule, place
 * and the scout's own registration state, and not those two. They are the next addition to that read, and this page
 * will show them the day it lands — rather than inventing an empty paragraph today.
 */
export function MemberActivityDetail() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const { activityId } = useParams<{ activityId: string }>();
  const { state, reload } = usePortal(50);

  if (state.kind === 'loading') return <p className="mp-state">{t('memberPortal.states.loading')}</p>;
  if (state.kind === 'failed') {
    return (
      <div className="mp-state mp-state--card">
        <h1>{t(state.messageKey)}</h1>
        <button type="button" className="as-btn as-btn--primary" onClick={reload}>
          {t('memberPortal.states.retry')}
        </button>
      </div>
    );
  }

  const activity = state.portal.activities.find((row) => row.id === activityId);

  if (!activity) {
    return (
      <div className="mp-page">
        <header className="mp-head">
          <div>
            <p className="mp-eyebrow">{t('memberPortal.activity.eyebrow')}</p>
            <h1 className="mp-title">{t('memberPortal.activity.notFoundTitle')}</h1>
            <p className="mp-sub">{t('memberPortal.activity.notFound')}</p>
          </div>
        </header>
        <Link className="as-btn" to="/member/activities">
          <ArrowRight size={15} aria-hidden="true" /> {t('memberPortal.activities.back')}
        </Link>
      </div>
    );
  }

  const title = arabic ? activity.titleAr : (activity.titleEn ?? activity.titleAr);
  const starts = new Date(activity.startsAt);
  const ends = activity.endsAt ? new Date(activity.endsAt) : null;
  const upcoming = starts.getTime() >= Date.now();

  return (
    <div className="mp-page">
      <header className="mp-head">
        <div>
          <p className="mp-eyebrow">{t('memberPortal.activity.eyebrow')}</p>
          <h1 className="mp-title">
            <CalendarCheck size={18} aria-hidden="true" /> {title}
          </h1>
          <div className="mp-chips">
            <span className="mp-chip">{t(`memberPortal.activity.kind.${activity.kind}`, activity.kind)}</span>
            <span className="mp-chip">{t(`memberPortal.activity.status.${activity.status}`)}</span>
            {upcoming && <span className="mp-chip mp-chip--upcoming">{t('memberPortal.activity.upcoming')}</span>}
          </div>
        </div>
        <Link className="as-btn mp-head__link" to="/member/activities">
          <ArrowRight size={15} aria-hidden="true" /> {t('memberPortal.activities.back')}
        </Link>
      </header>

      <dl className="mp-facts">
        <div>
          <dt>{t('memberPortal.activity.starts')}</dt>
          <dd>{formatDate(activity.startsAt, arabic ? 'ar' : 'en')}</dd>
        </div>
        {ends && (
          <div>
            <dt>{t('memberPortal.activity.ends')}</dt>
            <dd>{formatDate(activity.endsAt!, arabic ? 'ar' : 'en')}</dd>
          </div>
        )}
        <div>
          <dt>{t('memberPortal.activity.place')}</dt>
          <dd>
            <MapPin size={13} aria-hidden="true" /> {activity.location ?? t('memberPortal.activity.placeUnset')}
          </dd>
        </div>
        <div>
          <dt>{t('memberPortal.activity.myPlace')}</dt>
          <dd>
            {activity.registrationState ? (
              <StatePill
                kind={
                  activity.registrationState === 'attended'
                    ? 'good'
                    : activity.registrationState === 'registered'
                      ? 'warn'
                      : 'muted'
                }
                label={t(`memberPortal.registration.${activity.registrationState}`)}
              />
            ) : (
              <StatePill kind="muted" label={t('memberPortal.registration.none')} />
            )}
          </dd>
        </div>
      </dl>

      <section className="mp-note-card">
        <Users size={16} aria-hidden="true" />
        <p>{t('memberPortal.activity.registerWithLeader')}</p>
      </section>
    </div>
  );
}
