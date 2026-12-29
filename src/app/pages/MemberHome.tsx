import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, CalendarCheck, ClipboardCheck, HandHeart, Megaphone, UserRound } from 'lucide-react';
import { formatDate, formatNumber } from '../../core/format';
import { usePortal } from './member/usePortal';
import { BadgeCard, EmptyLine, SectionCard, StatCard, StatePill } from './member/Pieces';
import { BadgeRings, MeetingChart, NearestStep, PromotionBar } from './member/Dashboard';
import { getProgrammeRepository, type MemberProgramme } from '../../core/member/programme';
import { getPatrolsRepository } from '../../core/patrols';
import './member-portal.css';

/**
 * The scout's own page.
 *
 * It answers four questions in the order a scout asks them: who am I here, am I attending, how many hours do I have,
 * and what am I close to earning. Every number comes from one server read (`my_member_home`, 0065) and every rule is
 * the database's — this screen decides nothing about who may see what, because it can only be given the caller's own
 * row in the first place.
 */
/**
 * The way into the roll call, drawn only for a scout who leads a patrol.
 *
 * `my_led_patrol` is the whole test, asked here, asked again by the screen, and asked a third time by the write, so a
 * scout moved out of the patrol loses the card and cannot save from it either. No capability key and nothing to keep
 * in sync: the assignment itself is the permission (0252). A patrol that cannot be read draws nothing, because a card
 * that says «your patrol» without naming it would be a guess.
 */
function LedPatrolCard() {
  const { t } = useTranslation();
  const [patrolName, setPatrolName] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const repo = getPatrolsRepository();
    void repo.ledPatrol().then(async (led) => {
      if (!alive || !led.ok || led.data === null) return;
      const detail = await repo.detail(led.data);
      if (alive && detail.ok) setPatrolName(detail.data.patrol.nameAr);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (patrolName === null) return null;

  return (
    <Link className="mp-led" to="/member/patrol">
      <span className="mp-led__icon" aria-hidden="true">
        <ClipboardCheck size={18} />
      </span>
      <span className="mp-led__body">
        <span className="mp-led__title">{t('patrols.rollCall.cardTitle')}</span>
        <span className="mp-led__sub">{t('patrols.rollCall.cardBody', { name: patrolName })}</span>
      </span>
      <span className="mp-led__go">
        {t('patrols.rollCall.cardAction')} <ArrowLeft size={14} aria-hidden="true" />
      </span>
    </Link>
  );
}

export function MemberHome() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const { state, reload } = usePortal();
  // The rank is a second read on purpose: `my_member_home` answers who I am and what I attended, `my_programme`
  // answers which rank I hold and what is left for the next one. Failing to load the second must not blank the first,
  // so a programme that cannot be read simply draws nothing instead of an error over the whole page.
  const [programme, setProgramme] = useState<MemberProgramme | null>(null);

  useEffect(() => {
    let alive = true;
    void getProgrammeRepository()
      .load()
      .then((answer) => {
        if (alive && answer.ok) setProgramme(answer.data);
      });
    return () => {
      alive = false;
    };
  }, []);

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

  const { member, attendance, service, announcements, activities, badges } = state.portal;
  const nameAr = [member.firstNameAr, member.fatherNameAr, member.grandfatherNameAr, member.lastNameAr].filter(Boolean).join(' ');
  const nameEn = [member.firstNameEn, member.fatherNameEn, member.grandfatherNameEn, member.lastNameEn].filter(Boolean).join(' ');
  const name = arabic || !nameEn ? nameAr : nameEn;
  const stage = arabic ? member.stageNameAr : (member.stageNameEn ?? member.stageNameAr);
  const unit = arabic ? member.unitNameAr : (member.unitNameEn ?? member.unitNameAr);
  const earned = badges.filter((badge) => badge.earned);
  const nextBadge = badges.find((badge) => !badge.earned);
  const upcoming = activities.filter((activity) => new Date(activity.startsAt).getTime() >= Date.now());

  const attendanceTone = attendance.ratePercent === null ? undefined : attendance.ratePercent >= 90 ? 'good' : 'warn';

  return (
    <div className="mp-page">
      <header className="mp-head">
        <div className="mp-head__identity">
          <span className="mp-avatar" aria-hidden="true">{member.firstNameAr.slice(0, 1)}</span>
          <div>
            <p className="mp-eyebrow">{t('memberPortal.home.eyebrow')}</p>
            <h1 className="mp-title">{name}</h1>
            <div className="mp-chips">
              <span className="mp-chip" dir="ltr">{member.scoutCode}</span>
              <span className="mp-chip">{stage}</span>
              <span className="mp-chip">{unit}</span>
            </div>
          </div>
        </div>
        <Link className="as-btn mp-head__link" to="/member/profile">
          <UserRound size={15} aria-hidden="true" /> {t('memberPortal.home.openFile')}
        </Link>
      </header>

      <LedPatrolCard />

      {programme && <NearestStep programme={programme} />}
      {programme && <PromotionBar programme={programme} />}

      <div className="mp-stats">
        <StatCard
          label={t('memberPortal.home.stats.attendance')}
          value={attendance.ratePercent === null ? '—' : `${formatNumber(attendance.ratePercent)}٪`}
          hint={
            // The same two facts as the card below: no meeting yet, or meetings held without a mark for this scout.
            // A null rate means "nothing to divide by", and it has two causes — the first one used to print «no
            // meetings» for both, which reads as if the unit had done nothing when in fact the mark is missing.
            attendance.meetings === 0
              ? t('memberPortal.home.stats.noMeetings')
              : attendance.ratePercent === null
                ? t('memberPortal.home.stats.attendanceNotMarked')
                : t('memberPortal.home.stats.attendanceHint', {
                  count: attendance.meetings,
                  present: formatNumber(attendance.present + attendance.late),
                })
          }
          tone={attendanceTone}
        />
        <StatCard
          label={t('memberPortal.home.stats.hours')}
          value={formatNumber(service.approvedHours)}
          hint={
            service.pendingHours > 0
              ? t('memberPortal.home.stats.hoursPending', { count: service.pendingHours })
              : t('memberPortal.home.stats.hoursHint')
          }
        />
        <StatCard
          label={t('memberPortal.home.stats.badges')}
          value={`${formatNumber(earned.length)} / ${formatNumber(badges.length)}`}
          hint={nextBadge ? t('memberPortal.home.stats.nextBadge', { name: t(`memberPortal.badges.items.${nextBadge.code}.name`) }) : t('memberPortal.home.stats.allBadges')}
        />
      </div>

      <SectionCard title={t('memberPortal.badges.title')} subtitle={t('memberPortal.badges.subtitle')}>
        <div className="mp-badges">
          {badges.map((badge) => (
            <BadgeCard key={badge.code} badge={badge} />
          ))}
        </div>
      </SectionCard>

      <MeetingChart meetings={attendance.recent} title={t('memberPortal.sections.attendance')} />
      <BadgeRings badges={badges} />

      <div className="mp-grid">
        <SectionCard
          title={t('memberPortal.sections.attendance')}
          subtitle={t('memberPortal.sections.attendanceSub')}
          action={
            <span className="mp-section__icon" aria-hidden="true">
              <CalendarCheck size={16} />
            </span>
          }
        >
          {/* Two different facts, and a scout (and his parent) must be able to tell them apart: a unit where no meeting
              has happened yet, and a unit whose meetings were held without this scout ever being marked. One sentence
              for both would be wrong in the second case, and the second case is the one somebody has to fix. */}
          {attendance.recent.length === 0 ? (
            <EmptyLine>{t('memberPortal.sections.attendanceEmpty')}</EmptyLine>
          ) : attendance.recent.every((meeting) => meeting.state === null) ? (
            <EmptyLine>{t('memberPortal.sections.attendanceUnrecorded')}</EmptyLine>
          ) : (
            <ul className="mp-list">
              {attendance.recent.map((meeting) => (
                <li key={meeting.id} className="mp-row">
                  <div>
                    <p className="mp-row__title">{arabic ? meeting.titleAr : (meeting.titleEn ?? meeting.titleAr)}</p>
                    <p className="mp-row__meta">{formatDate(meeting.startsAt, arabic ? 'ar' : 'en')}</p>
                  </div>
                  {meeting.state ? (
                    <StatePill
                      kind={
                        meeting.state === 'present' ? 'good' : meeting.state === 'late' ? 'warn' : meeting.state === 'excused' ? 'muted' : 'bad'
                      }
                      label={t(`memberPortal.attendance.${meeting.state}`)}
                    />
                  ) : (
                    <StatePill kind="muted" label={t('memberPortal.attendance.unrecorded')} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <div className="mp-stack">
          <SectionCard
            title={t('memberPortal.sections.hours')}
            subtitle={t('memberPortal.sections.hoursSub')}
            action={
              <span className="mp-section__icon" aria-hidden="true">
                <HandHeart size={16} />
              </span>
            }
          >
            {service.recent.length === 0 ? (
              <EmptyLine>{t('memberPortal.sections.hoursEmpty')}</EmptyLine>
            ) : (
              <ul className="mp-list">
                {service.recent.slice(0, 5).map((entry) => (
                  <li key={entry.id} className="mp-row">
                    <div>
                      <p className="mp-row__title">{t('memberPortal.sections.hoursEntry', { count: entry.hours })}</p>
                      <p className="mp-row__meta">{formatDate(entry.servedOn, arabic ? 'ar' : 'en')}</p>
                    </div>
                    <StatePill
                      kind={entry.state === 'approved' ? 'good' : entry.state === 'recorded' ? 'warn' : 'bad'}
                      label={t(`memberPortal.service.${entry.state}`)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title={t('memberPortal.sections.announcements')}
            subtitle={t('memberPortal.sections.announcementsSub')}
            action={
              <Link className="mp-section__link" to="/member/announcements">
                {t('memberPortal.sections.all')} <ArrowLeft size={14} aria-hidden="true" />
              </Link>
            }
          >
            {announcements.length === 0 ? (
              <EmptyLine>{t('memberPortal.sections.announcementsEmpty')}</EmptyLine>
            ) : (
              <ul className="mp-list">
                {announcements.map((item) => (
                  <li key={item.id} className="mp-note">
                    <p className="mp-row__title">
                      <Megaphone size={13} aria-hidden="true" /> {arabic ? item.titleAr : (item.titleEn ?? item.titleAr)}
                    </p>
                    <p className="mp-note__body">{arabic ? item.bodyAr : (item.bodyEn ?? item.bodyAr)}</p>
                    <p className="mp-row__meta">{formatDate(item.publishOn, arabic ? 'ar' : 'en')}</p>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title={t('memberPortal.sections.activities')}
            subtitle={t('memberPortal.sections.activitiesSub')}
            action={
              <Link className="mp-section__link" to="/member/activities">
                {t('memberPortal.sections.all')} <ArrowLeft size={14} aria-hidden="true" />
              </Link>
            }
          >
            {upcoming.length === 0 ? (
              <EmptyLine>{t('memberPortal.sections.activitiesEmpty')}</EmptyLine>
            ) : (
              <ul className="mp-list">
                {upcoming.slice(0, 4).map((activity) => (
                  <li key={activity.id} className="mp-row">
                    <div>
                      <p className="mp-row__title">{arabic ? activity.titleAr : (activity.titleEn ?? activity.titleAr)}</p>
                      <p className="mp-row__meta">{formatDate(activity.startsAt, arabic ? 'ar' : 'en')}</p>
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
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
