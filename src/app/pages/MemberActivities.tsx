import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarCheck } from 'lucide-react';
import { formatDate } from '../../core/format';
import { usePortal } from './member/usePortal';
import { BadgeCard, EmptyLine, SectionCard, StatePill } from './member/Pieces';
import './member-portal.css';

/**
 * The activities of the member's own unit, and the badges they are working towards.
 *
 * The list is the server's answer (`app.my_activities`): the unit's activities and the organisation-wide ones, never
 * a draft, never another unit's. The screen does not filter by unit — it has no reason to know the rule.
 */
export function MemberActivities() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const { state, reload } = usePortal(50);

  if (state.kind === 'loading') return <p className="mp-state">{t('memberPortal.states.loading')}</p>;
  if (state.kind === 'failed') {
    return (
      <div className="mp-state mp-state--card">
        <h1>{t(state.messageKey)}</h1>
        <p className="mp-state__note">{t('memberPortal.states.explain')}</p>
        <button type="button" className="as-btn as-btn--primary" onClick={reload}>
          {t('memberPortal.states.retry')}
        </button>
      </div>
    );
  }

  const { activities, badges } = state.portal;
  const now = Date.now();
  const upcoming = activities.filter((activity) => new Date(activity.startsAt).getTime() >= now).reverse();
  const past = activities.filter((activity) => new Date(activity.startsAt).getTime() < now);

  const row = (activity: (typeof activities)[number]) => (
    <li key={activity.id} className="mp-row">
      <div>
        <p className="mp-row__title">
          <Link to={`/member/activities/${activity.id}`}>
            <CalendarCheck size={13} aria-hidden="true" /> {arabic ? activity.titleAr : (activity.titleEn ?? activity.titleAr)}
          </Link>
        </p>
        <p className="mp-row__meta">
          {formatDate(activity.startsAt, arabic ? 'ar' : 'en')}
          {activity.location ? ` · ${activity.location}` : ''}
        </p>
      </div>
      {activity.registrationState ? (
        <StatePill
          kind={activity.registrationState === 'attended' ? 'good' : activity.registrationState === 'registered' ? 'warn' : 'muted'}
          label={t(`memberPortal.registration.${activity.registrationState}`)}
        />
      ) : (
        <StatePill kind="muted" label={t('memberPortal.registration.none')} />
      )}
    </li>
  );

  return (
    <div className="mp-page">
      <header className="mp-head">
        <div>
          <p className="mp-eyebrow">{t('memberPortal.activities.eyebrow')}</p>
          <h1 className="mp-title">{t('memberPortal.activities.title')}</h1>
          <p className="mp-sub">{t('memberPortal.activities.subtitle')}</p>
        </div>
        <Link className="as-btn mp-head__link" to="/member">
          <ArrowRight size={15} aria-hidden="true" /> {t('memberPortal.activities.back')}
        </Link>
      </header>

      <div className="mp-grid">
        <SectionCard title={t('memberPortal.activities.upcoming')} subtitle={t('memberPortal.activities.upcomingSub')}>
          {upcoming.length === 0 ? (
            <EmptyLine>{t('memberPortal.activities.upcomingEmpty')}</EmptyLine>
          ) : (
            <ul className="mp-list">{upcoming.map(row)}</ul>
          )}
        </SectionCard>
        <SectionCard title={t('memberPortal.activities.past')} subtitle={t('memberPortal.activities.pastSub')}>
          {past.length === 0 ? (
            <EmptyLine>{t('memberPortal.activities.pastEmpty')}</EmptyLine>
          ) : (
            <ul className="mp-list">{past.map(row)}</ul>
          )}
        </SectionCard>
      </div>

      <SectionCard title={t('memberPortal.badges.title')} subtitle={t('memberPortal.badges.subtitle')}>
        <div className="mp-badges">
          {badges.map((badge) => (
            <BadgeCard key={badge.code} badge={badge} />
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
