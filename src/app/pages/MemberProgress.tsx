import { useCallback, useEffect, useState } from 'react';
import { BadgeRequirements } from './member/BadgeRequirements';
import { useTranslation } from 'react-i18next';
import { Award, Footprints, Medal, Route } from 'lucide-react';
import {
  blockerUnit,
  getProgrammeRepository,
  openBlockers,
  shortfallText,
  progressPercent,
  type MyProgramme,
  type Requirement,
} from '../../core/programme';
import { formatNumber } from '../../core/format';
import './member-progress.css';
import { guard } from '../guard';

/**
 * The scout's own progression page: the rank the curriculum puts them in, what the next one asks for, and the hobby
 * badges of their stage.
 *
 * It is a **separate section** from the four badges on the home page, and the two never mix: those four are the
 * product's own indicators, derived from attendance and approved service hours (`app.my_badges`, 0065), and these are
 * the curriculum's record. One is a nudge, the other is a rank. Showing them in one list would make the scout read
 * «عضو نشط» as a step toward الترقية, which it is not.
 *
 * The page takes no member id: the server's answer is about the caller only, so the screen has no id to get wrong.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: MyProgramme };

export function MemberProgress() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getProgrammeRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const result = await guard(() => repo.myProgramme(), () => setLoad({ kind: 'failed', messageKey: 'progress.states.unknown' }));
    if (!result) return;
    setLoad(result.ok ? { kind: 'ready', data: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  if (load.kind === 'loading') return <p className="mg-state">{t('progression.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="mg-state mg-state--card">
        <h1>{t(load.messageKey)}</h1>
        <p className="mg-state__note">{t('progression.states.explain')}</p>
        <button type="button" className="as-btn as-btn--primary" onClick={() => void read()}>
          {t('progression.states.retry')}
        </button>
      </div>
    );
  }

  const data = load.data;
  const earned = data.badges.filter((badge) => badge.earned);
  const open = data.badges.filter((badge) => !badge.earned);

  return (
    <div className="mg-page">
      <header>
        <p className="mg-eyebrow">{t('progression.portal.eyebrow')}</p>
        <h1 className="mg-title">{t('progression.portal.title')}</h1>
        <p className="mg-sub">
          {data.ladder
            ? t('progression.portal.stageLine', {
                stage: arabic ? data.ladder.nameAr : (data.ladder.nameEn ?? data.ladder.nameAr),
                from: formatNumber(data.ladder.fromAge),
                to: formatNumber(data.ladder.toAge),
              })
            : t('progression.panel.noProgramme')}
        </p>
      </header>

      {data.level !== null && (
        <>
          <section className="mg-card">
            <h2 className="mg-card__title">
              <Award size={16} aria-hidden="true" /> {t('progression.rank.current')}
            </h2>
            <p className="mg-rank">{data.rank?.nameAr ?? t('progression.rank.none')}</p>
            {data.rank?.monthsInRank !== null && data.rank?.monthsInRank !== undefined && (
              <p className="mg-meta">{t('progression.rank.monthsCount', { count: data.rank.monthsInRank })}</p>
            )}

            {data.next === null ? (
              <p className="mg-meta">{t('progression.next.none')}</p>
            ) : (
              <>
                <h3 className="mg-next">{t('progression.next.title', { rank: data.next.nameAr })}</h3>
                <ul className="mg-reqs">
                  <RequirementRow label={t('progression.requirement.months')} requirement={data.next.months} unit={t('progression.unit.months')} />
                  <RequirementRow label={t('progression.requirement.badges')} requirement={data.next.badges} unit={t('progression.unit.badges')} />
                  {data.next.steps && (
                    <RequirementRow label={t('progression.requirement.steps')} requirement={data.next.steps} unit={t('progression.unit.steps')} />
                  )}
                </ul>
                {openBlockers(data.next).length === 0 ? (
                  <p className="mg-ok">{t('progression.next.eligible')}</p>
                ) : (
                  <ul className="mg-blockers">
                    {openBlockers(data.next).map((blocker) => (
                      <li key={blocker.code}>
                        {blockerUnit(blocker.code) === null
                          ? t('progression.blocker.rankStartUnknown')
                          : shortfallText(t, blockerUnit(blocker.code) as 'months' | 'badges' | 'steps', blocker.missing)}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>

          {data.tracks.length > 0 && (
            <section className="mg-card">
              <h2 className="mg-card__title">
                <Route size={16} aria-hidden="true" /> {t('progression.portal.tracks')}
              </h2>
              <p className="mg-meta">{t('progression.portal.tracksNote')}</p>
              <ul className="mg-tracks">
                {data.tracks.map((track) => (
                  <li key={track.code}>{track.nameAr}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="mg-card">
            <h2 className="mg-card__title">
              <Medal size={16} aria-hidden="true" /> {t('progression.portal.badgesTitle')}
            </h2>
            <p className="mg-meta">{t('progression.portal.badgesNote')}</p>
            <p className="mg-count">
              {t('progression.portal.badgesEarned', {
                count: earned.length,
                total: formatNumber(data.badges.length),
              })}
              {data.stageBadgesMin !== null && (
                <span> · {t('progression.ladder.minBadges', { count: data.stageBadgesMin })}</span>
              )}
            </p>
            {earned.length > 0 && (
              <ul className="mg-badges">
                {earned.map((badge) => (
                  <li key={badge.id} className="mg-badge is-earned">
                    <span className="mg-badge__name">{badge.nameAr ?? t('progression.badges.unnamed')}</span>
                    {badge.page !== null && (
                      <span className="mg-badge__page">{t('progression.badges.page', { page: formatNumber(badge.page) })}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <h3 className="mg-sub2">{t('progression.portal.badgesOpen')}</h3>
            {open.length === 0 ? (
              <p className="mg-meta">{t('progression.portal.badgesAll')}</p>
            ) : (
              <ul className="mg-badges">
                {open.map((badge) => (
                  <li key={badge.id} className="mg-badge">
                    <span className="mg-badge__name">{badge.nameAr ?? t('progression.badges.unnamed')}</span>
                    {badge.page !== null && (
                      <span className="mg-badge__page">{t('progression.badges.page', { page: formatNumber(badge.page) })}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <BadgeRequirements />

      <p className="mg-note">
        <Footprints size={14} aria-hidden="true" /> {t('progression.portal.indicatorNote')}
      </p>
    </div>
  );
}

function RequirementRow({ label, requirement, unit }: { label: string; requirement: Requirement; unit: string }) {
  const { t } = useTranslation();
  const percent = progressPercent(requirement);
  return (
    <li className="mg-req">
      <span className="mg-req__label">{label}</span>
      <span className="mg-req__value" dir="ltr">
        {requirement.need === null
          ? t('progression.requirement.unstated')
          : `${formatNumber(requirement.have ?? 0)} / ${formatNumber(requirement.need)} ${unit}`}
      </span>
      {percent !== null && (
        <span className="mg-req__track" aria-hidden="true">
          <span className="mg-req__fill" style={{ width: `${percent}%` }} />
        </span>
      )}
    </li>
  );
}
