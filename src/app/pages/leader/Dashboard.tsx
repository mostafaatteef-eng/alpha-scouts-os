import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CalendarCheck, ClipboardList, Medal, TriangleAlert, Users } from 'lucide-react';
import { formatDateTime, formatNumber } from '../../../core/format';
import { getLeaderDashboardRepository, type LeaderUnit } from '../../../core/leader/dashboard';
import './leader-dashboard.css';

/**
 * The leader's unit figures, and what is waiting on them.
 *
 * Everything here is one read (`app.my_leader_dashboard`, 0231) and the units in it are the units the caller holds
 * authority over, decided by the database. Two rules the screen keeps:
 *
 *  * **A rate that does not exist is a dash, not a zero.** A unit with no meeting has no attendance rate; printing 0%
 *    would tell a leader their unit is failing when nothing has happened yet.
 *  * **An account with no unit is a sentence, not an error.** A deputy whose permission was withdrawn, or a leader
 *    appointed before their unit was assigned, lands here — and what they need is to know who to ask, not a red box.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; units: LeaderUnit[] };

export function LeaderDashboard() {
  const { t } = useTranslation();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  useEffect(() => {
    let alive = true;
    void getLeaderDashboardRepository()
      .load()
      .then((answer) => {
        if (!alive) return;
        setLoad(answer.ok ? { kind: 'ready', units: answer.data } : { kind: 'failed' });
      });
    return () => {
      alive = false;
    };
  }, []);

  if (load.kind === 'loading') return <p className="ld-state">{t('leaderCentre.states.loading')}</p>;
  if (load.kind === 'failed') return null;

  if (load.units.length === 0) {
    return (
      <section className="ld-empty">
        <TriangleAlert size={18} aria-hidden="true" />
        <div>
          <p className="ld-empty__title">{t('leaderCentre.dash.noUnitTitle')}</p>
          <p className="ld-empty__body">{t('leaderCentre.dash.noUnitBody')}</p>
        </div>
      </section>
    );
  }

  return (
    <div className="ld-units">
      {load.units.map((unit) => {
        const pendingTotal = unit.pending.badges + unit.pending.service;
        return (
          <section key={unit.unitId} className="ld-unit">
            <header className="ld-unit__head">
              <h2 className="ld-unit__name">{unit.unitNameAr}</h2>
              <span className="ld-unit__code" dir="ltr">{unit.unitCode}</span>
            </header>

            <div className="ld-figures">
              <div className="ld-figure">
                <Users size={15} aria-hidden="true" />
                <span className="ld-figure__value">{formatNumber(unit.membersActive)}</span>
                <span className="ld-figure__label">{t('leaderCentre.dash.members')}</span>
              </div>
              <div className="ld-figure">
                <CalendarCheck size={15} aria-hidden="true" />
                <span className="ld-figure__value">
                  {unit.lastMeeting?.rate === null || unit.lastMeeting === null
                    ? '—'
                    : `${formatNumber(unit.lastMeeting.rate ?? 0)}٪`}
                </span>
                <span className="ld-figure__label">{t('leaderCentre.dash.lastRate')}</span>
              </div>
              <div className="ld-figure">
                <ClipboardList size={15} aria-hidden="true" />
                <span className="ld-figure__value">{unit.rate6 === null ? '—' : `${formatNumber(unit.rate6)}٪`}</span>
                <span className="ld-figure__label">{t('leaderCentre.dash.rate6')}</span>
              </div>
              <div className="ld-figure">
                <Medal size={15} aria-hidden="true" />
                <span className="ld-figure__value">{formatNumber(unit.badgesMonth)}</span>
                <span className="ld-figure__label">{t('leaderCentre.dash.badgesMonth')}</span>
              </div>
            </div>

            <div className="ld-needs">
              <p className="ld-needs__title">{t('leaderCentre.dash.needsYou')}</p>
              {pendingTotal === 0 ? (
                <p className="ld-needs__none">{t('leaderCentre.dash.nothingWaiting')}</p>
              ) : (
                <ul className="ld-needs__list">
                  {unit.pending.badges > 0 && (
                    <li>
                      <Link to="/leader/badges">
                        {t('leaderCentre.dash.pendingBadges', { count: formatNumber(unit.pending.badges) })}
                      </Link>
                    </li>
                  )}
                  {unit.pending.service > 0 && (
                    <li>
                      <Link to="/leader/service">
                        {t('leaderCentre.dash.pendingService', { count: formatNumber(unit.pending.service) })}
                      </Link>
                    </li>
                  )}
                </ul>
              )}
            </div>

            {unit.needsFollowUp.length > 0 && (
              <div className="ld-follow">
                <p className="ld-needs__title">{t('leaderCentre.dash.followUp')}</p>
                <ul className="ld-follow__list">
                  {unit.needsFollowUp.map((row) => (
                    <li key={row.memberId}>
                      <span className="ld-follow__name">{row.name}</span>
                      <span className="ld-follow__meta" dir="ltr">{row.scoutCode}</span>
                      <span className="ld-follow__why">
                        {row.absentLast
                          ? t('leaderCentre.dash.whyAbsent')
                          : t('leaderCentre.dash.whyRate', {
                              rate: row.rate6 === null ? '—' : `${formatNumber(row.rate6)}٪`,
                            })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="ld-next">
              {unit.nextMeeting ? (
                <>
                  <div>
                    <p className="ld-needs__title">{t('leaderCentre.dash.nextMeeting')}</p>
                    <p className="ld-next__title">{unit.nextMeeting.titleAr}</p>
                    <p className="ld-next__meta">
                      {formatDateTime(unit.nextMeeting.startsAt)}
                      {unit.nextMeeting.place ? ` · ${unit.nextMeeting.place}` : ''}
                    </p>
                  </div>
                  <Link className="as-btn as-btn--primary" to="/leader/attendance">
                    {t('leaderCentre.dash.prepare')}
                  </Link>
                </>
              ) : (
                <p className="ld-needs__none">{t('leaderCentre.dash.noNext')}</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
