import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Sparkles, Target } from 'lucide-react';
import { formatDate, formatNumber } from '../../../core/format';
import type { MemberProgramme, ProgrammeCount } from '../../../core/member/programme';
import type { AttendanceMeeting, MemberBadge } from '../../../core/member/portal';

/**
 * The four things that make the scout's page a dashboard rather than a form: the bar to the next rank, the one step
 * that is closest, the last six meetings, and how full each badge is.
 *
 * Every figure here is a row the database sent. Nothing is invented, and nothing is extrapolated: a condition with no
 * `need` is not drawn as a full bar, and a badge with no counted measure is not drawn as a ring at all — it is listed
 * with «المتطلبات تحت المراجعة» instead, because a ring at zero would say "you have nothing" when the truth is
 * "nobody has written the requirement down yet".
 */

/** How far along one counted condition is, 0..1. Null when the database states no target. */
function fraction(condition: ProgrammeCount): number | null {
  if (condition.need === null || condition.need <= 0) return null;
  const have = condition.have ?? 0;
  return Math.max(0, Math.min(1, have / condition.need));
}

/** The bar is the weakest condition, because a rank is reached when every condition is met, not on average. */
export function overallProgress(next: MemberProgramme['next']): number | null {
  if (!next) return null;
  const parts = next.blockers.map(fraction).filter((f): f is number => f !== null);
  if (!parts.length) return null;
  return Math.min(...parts);
}

export function nearestStep(next: MemberProgramme['next']): ProgrammeCount | null {
  if (!next) return null;
  const open = next.blockers.filter((c) => (c.missing ?? 0) > 0);
  if (!open.length) return null;
  return open.reduce((best, c) => ((c.missing ?? 0) < (best.missing ?? 0) ? c : best));
}

export function NearestStep({ programme }: { programme: MemberProgramme }) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const next = programme.next;
  const step = nearestStep(next);

  if (!next) {
    return (
      <section className="mp-nearest mp-nearest--calm">
        <Sparkles size={18} aria-hidden="true" />
        <div>
          <p className="mp-nearest__label">{t('memberPortal.dash.nearest.label')}</p>
          <p className="mp-nearest__body">
            {programme.stageDue ? t('memberPortal.dash.nearest.stageDue') : t('memberPortal.dash.nearest.top')}
          </p>
        </div>
      </section>
    );
  }

  if (!step) {
    return (
      <section className="mp-nearest mp-nearest--ready">
        <Target size={18} aria-hidden="true" />
        <div>
          <p className="mp-nearest__label">{t('memberPortal.dash.nearest.label')}</p>
          <p className="mp-nearest__body">
            {t('memberPortal.dash.nearest.ready', { rank: arabic ? next.nameAr : (next.nameEn ?? next.nameAr) })}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="mp-nearest">
      <ArrowUpRight size={18} aria-hidden="true" />
      <div>
        <p className="mp-nearest__label">{t('memberPortal.dash.nearest.label')}</p>
        <p className="mp-nearest__body">
          {t(`memberPortal.dash.nearest.${step.code}`, {
            count: step.missing ?? 0,
            rank: arabic ? next.nameAr : (next.nameEn ?? next.nameAr),
          })}
        </p>
      </div>
    </section>
  );
}

export function PromotionBar({ programme }: { programme: MemberProgramme }) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const next = programme.next;
  const rankName = programme.rank
    ? (arabic ? programme.rank.nameAr : (programme.rank.nameEn ?? programme.rank.nameAr))
    : null;
  const nextName = next ? (arabic ? next.nameAr : (next.nameEn ?? next.nameAr)) : null;
  const progress = overallProgress(next);

  return (
    <section className="mp-promo" aria-label={t('memberPortal.dash.promo.aria')}>
      <div className="mp-promo__row">
        <span className="mp-promo__rank">{rankName ?? t('memberPortal.dash.promo.noRank')}</span>
        {nextName && (
          <>
            <span className="mp-promo__arrow" aria-hidden="true">←</span>
            <span className="mp-promo__next">{nextName}</span>
          </>
        )}
      </div>

      {progress === null ? (
        <p className="mp-promo__note">
          {next ? t('memberPortal.dash.promo.noCounted') : t('memberPortal.dash.promo.lastRank')}
        </p>
      ) : (
        <>
          <div
            className="mp-promo__track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-label={t('memberPortal.dash.promo.aria')}
          >
            <span className="mp-promo__fill" style={{ inlineSize: `${Math.round(progress * 100)}%` }} />
          </div>
          <ul className="mp-promo__counts">
            {(next?.blockers ?? []).map((condition) => (
              <li key={condition.code}>
                <span>{t(`memberPortal.dash.promo.count.${condition.code}`)}</span>
                <strong dir="ltr">
                  {formatNumber(condition.have ?? 0)}
                  {condition.need !== null && ` / ${formatNumber(condition.need)}`}
                </strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const MEETING_TONE: Record<string, string> = {
  present: 'good',
  late: 'warn',
  excused: 'muted',
  absent: 'bad',
};

/**
 * The last six meetings, newest last so the bars read left to right like a calendar.
 *
 * A meeting with no row for this scout is drawn as an empty outline, not as an absence: nobody recorded them either
 * way, and a red bar for a register nobody filled would blame the scout for the leader's gap.
 */
export function MeetingChart({ meetings, title }: { meetings: AttendanceMeeting[]; title: string }) {
  const { t } = useTranslation();
  const last = meetings.slice(-6);

  if (!last.length) {
    return (
      <section className="mp-chart mp-chart--empty">
        <h2 className="mp-chart__title">{title}</h2>
        <p className="mp-chart__note">{t('memberPortal.dash.chart.empty')}</p>
      </section>
    );
  }

  return (
    <section className="mp-chart">
      <h2 className="mp-chart__title">{title}</h2>
      <ol className="mp-chart__bars">
        {last.map((meeting) => {
          const tone = meeting.state ? (MEETING_TONE[meeting.state] ?? 'muted') : 'none';
          return (
            <li key={meeting.id} className={`mp-chart__bar mp-chart__bar--${tone}`}>
              <span className="mp-chart__fill" aria-hidden="true" />
              <span className="mp-sr">
                {t(`memberPortal.dash.chart.state.${meeting.state ?? 'not_recorded'}`)} —{' '}
                {formatDate(meeting.startsAt.slice(0, 10))}
              </span>
              <span className="mp-chart__day" aria-hidden="true">
                {formatDate(meeting.startsAt.slice(0, 10))}
              </span>
            </li>
          );
        })}
      </ol>
      <ul className="mp-chart__legend">
        <li><span className="mp-dot mp-dot--good" /> {t('memberPortal.dash.chart.state.present')}</li>
        <li><span className="mp-dot mp-dot--warn" /> {t('memberPortal.dash.chart.state.late')}</li>
        <li><span className="mp-dot mp-dot--bad" /> {t('memberPortal.dash.chart.state.absent')}</li>
        <li><span className="mp-dot mp-dot--muted" /> {t('memberPortal.dash.chart.state.excused')}</li>
        <li><span className="mp-dot mp-dot--none" /> {t('memberPortal.dash.chart.state.not_recorded')}</li>
      </ul>
    </section>
  );
}

const RING = 44;
const STROKE = 5;
const RADIUS = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * A ring per badge, filled by the weakest of its counted measures.
 *
 * A badge with no measure is not a ring: it is a row that says the requirements are still under review, which is the
 * truth — the extraction that filled `badges.requirements` is machine-read and visibly imperfect, so the product
 * cannot claim a scout has met a line nobody has reviewed.
 */
export function BadgeRings({ badges }: { badges: MemberBadge[] }) {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const withMeasures = badges.filter((badge) => badge.measures.length > 0);
  const without = badges.filter((badge) => badge.measures.length === 0);
  /**
   * What the badge is called in the reader's language. The ring used to print `badge.code` — the database's own
   * identifier — straight onto the screen, so a scout read «regular_attendance» under a ring while the card above it
   * said «حضور منتظم». The code is still the fallback: a badge whose text has not been written yet is better named by
   * the code the register uses than by a missing-key path.
   */
  const nameOf = (code: string): string => {
    const key = `memberPortal.badges.items.${code}.name`;
    return i18n.exists(key) ? t(key) : code;
  };

  if (!badges.length) {
    return (
      <section className="mp-rings">
        <h2 className="mp-chart__title">{t('memberPortal.dash.rings.title')}</h2>
        <p className="mp-chart__note">{t('memberPortal.dash.rings.empty')}</p>
      </section>
    );
  }

  return (
    <section className="mp-rings">
      <h2 className="mp-chart__title">{t('memberPortal.dash.rings.title')}</h2>
      <ul className="mp-rings__list">
        {withMeasures.map((badge) => {
          const ratios = badge.measures
            .map((m) => (m.need > 0 ? Math.min(1, m.have / m.need) : null))
            .filter((r): r is number => r !== null);
          const value = badge.earned ? 1 : ratios.length ? Math.min(...ratios) : 0;
          const weak = badge.measures.reduce(
            (best, m) => (m.need > 0 && m.have / m.need < best.have / Math.max(best.need, 1) ? m : best),
            badge.measures[0],
          );
          return (
            <li key={badge.code} className="mp-ring">
              <svg viewBox={`0 0 ${RING} ${RING}`} width={RING} height={RING} role="img"
                   aria-label={t('memberPortal.dash.rings.aria', {
                     code: nameOf(badge.code),
                     percent: Math.round(value * 100),
                   })}>
                <circle cx={RING / 2} cy={RING / 2} r={RADIUS} className="mp-ring__track" strokeWidth={STROKE} fill="none" />
                <circle
                  cx={RING / 2}
                  cy={RING / 2}
                  r={RADIUS}
                  className="mp-ring__value"
                  strokeWidth={STROKE}
                  fill="none"
                  strokeDasharray={CIRCUMFERENCE}
                  strokeDashoffset={CIRCUMFERENCE * (1 - value)}
                  transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
                />
              </svg>
              <div>
                <p className="mp-ring__code">{nameOf(badge.code)}</p>
                <p className="mp-ring__note">
                  {badge.earned
                    ? t('memberPortal.dash.rings.earned')
                    : t('memberPortal.dash.rings.left', {
                        count: Math.max((weak?.need ?? 0) - (weak?.have ?? 0), 0),
                        unit: t(`memberPortal.dash.unit.${weak?.unit ?? 'meetings'}`),
                      })}
                </p>
              </div>
            </li>
          );
        })}
      </ul>

      {without.length > 0 && (
        <div className="mp-rings__review">
          <p className="mp-chart__note">{t('memberPortal.dash.rings.underReview', { count: without.length })}</p>
          <ul className="mp-rings__codes">
            {without.map((badge) => (
              <li key={badge.code} dir={arabic ? undefined : 'ltr'}>{nameOf(badge.code)}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
