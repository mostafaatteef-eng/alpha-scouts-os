import { useCallback, useEffect, useMemo, useState } from 'react';
import { SkeletonStack } from '../../ui/Skeleton';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Award, Check, Footprints, Medal, TriangleAlert } from 'lucide-react';
import {
  blockerUnit,
  getProgrammeRepository,
  openBlockers,
  shortfallText,
  progressPercent,
  type ProgrammeBadge,
  type ProgrammeLadderStep,
  type ProgrammeState,
  type ProgrammeUnit,
  type Requirement,
} from '../../core/programme';
import { formatNumber } from '../../core/format';
import { StageAdvance } from './StageAdvance';
import './progression.css';

/**
 * The leader's screen for progression: who is where, what the next rank still asks for, and the three records that
 * move a scout on — a rank, a badge and a step.
 *
 * Three rules this screen keeps, and why:
 *
 *  * **it decides nothing.** The rank, the conditions and whether they are met all come from one server answer
 *    (`app.programme_state`, 0080). The screen cannot offer a promotion the server would refuse, because it reads the
 *    same eligibility the server reads.
 *  * **it never invents a condition.** Where the curriculum states no number — the badge count of المتقدم/الثاني, the
 *    steps of الكشافة — there is no bar, no zero and no «0 من 0»: the line is absent, and the rank's page is shown
 *    instead.
 *  * **it writes no sentence the database wrote.** A refusal arrives as a code; the sentence is a locale key. So a
 *    rule changes in one place and a wording change is never a migration.
 *
 * Attendance and service hours are deliberately absent: the owner's decision is that promotion is on the curriculum
 * only, and those two are indicators on the centre's dashboard, not gates.
 */
type LadderLoad = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; steps: ProgrammeLadderStep[] };
type RosterLoad = { kind: 'idle' } | { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: ProgrammeState[] };

export function Progression() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getProgrammeRepository();

  const [ladder, setLadder] = useState<LadderLoad>({ kind: 'loading' });
  const [units, setUnits] = useState<ProgrammeUnit[]>([]);
  const [unitId, setUnitId] = useState('');
  const [roster, setRoster] = useState<RosterLoad>({ kind: 'idle' });
  const [selected, setSelected] = useState<string | null>(null);
  const [catalogue, setCatalogue] = useState<ProgrammeBadge[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stepText, setStepText] = useState('');
  const [badgeId, setBadgeId] = useState('');

  const readLadder = useCallback(async () => {
    if (!repo.isConfigured) {
      setLadder({ kind: 'failed', messageKey: 'progression.states.notConfigured' });
      return;
    }
    const result = await guard(() => repo.ladder(), () => setRoster({ kind: 'failed', messageKey: 'progression.states.failed' }));
    if (!result) return;;
    setLadder(result.ok ? { kind: 'ready', steps: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo]);

  const readUnits = useCallback(async () => {
    const result = await guard(() => repo.units(), () => setRoster({ kind: 'failed', messageKey: 'progression.states.failed' }));
    if (!result) return;;
    if (!result.ok) return;
    setUnits(result.data);
    setUnitId((current) => (current === '' ? result.data[0]?.id ?? '' : current));
  }, [repo]);

  useEffect(() => {
    void readLadder();
    void readUnits();
  }, [readLadder, readUnits]);

  const readRoster = useCallback(
    async (unit: string) => {
      if (!unit) return;
      setRoster({ kind: 'loading' });
      const result = await guard(() => repo.roster(unit), () => setRoster({ kind: 'failed', messageKey: 'progression.states.failed' }));
      if (!result) return;
      if (!result.ok) {
        setRoster({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setRoster({ kind: 'ready', rows: result.data });
      setSelected((current) =>
        current && result.data.some((row) => row.member.id === current) ? current : result.data[0]?.member.id ?? null,
      );
    },
    [repo],
  );

  useEffect(() => {
    void readRoster(unitId);
  }, [readRoster, unitId]);

  const rows = roster.kind === 'ready' ? roster.rows : [];
  const member = useMemo(() => rows.find((row) => row.member.id === selected) ?? null, [rows, selected]);

  // The catalogue belongs to the member's level, so it is read when the selection changes level — not per member.
  useEffect(() => {
    if (!member || member.level === null) {
      setCatalogue([]);
      setBadgeId('');
      return;
    }
    let alive = true;
    void (async () => {
      const result = await repo.catalogue(member.level as number);
      if (!alive) return;
      setCatalogue(result.ok ? result.data : []);
      setBadgeId('');
    })();
    return () => {
      alive = false;
    };
  }, [repo, member?.level, member?.member.id]);

  const applyState = (next: ProgrammeState) => {
    setRoster((current) =>
      current.kind === 'ready'
        ? { kind: 'ready', rows: current.rows.map((row) => (row.member.id === next.member.id ? next : row)) }
        : current,
    );
  };

  const run = async (action: () => Promise<{ ok: boolean; data?: ProgrammeState; messageKey?: string }>) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await action();
    setBusy(false);
    if (result.ok && result.data) {
      applyState(result.data);
      setNotice(t('progression.notice.saved'));
      return;
    }
    setProblem(t(result.messageKey ?? 'progression.problem.failed'));
  };

  const stepNumber = Number(stepText);
  const stepValid = stepText.trim() !== '' && Number.isInteger(stepNumber) && stepNumber >= 1;

  return (
    <div className="pg-page">
      <header>
        <p className="pg-eyebrow">{t('progression.eyebrow')}</p>
        <h1 className="pg-title">{t('progression.title')}</h1>
        <p className="pg-sub">{t('progression.subtitle')}</p>
      </header>

      {ladder.kind === 'ready' && (
        <section className="pg-ladder" aria-label={t('progression.ladder.title')}>
          {ladder.steps.map((step) => (
            <article key={step.level} className="pg-stage">
              <p className="pg-stage__band" dir="ltr">
                {formatNumber(step.fromAge)}–{formatNumber(step.toAge)}
              </p>
              <h2 className="pg-stage__name">{arabic ? step.nameAr : (step.nameEn ?? step.nameAr)}</h2>
              {step.unitNameAr && <p className="pg-stage__line">{step.unitNameAr}</p>}
              {step.smallGroupAr && <p className="pg-stage__line">{step.smallGroupAr}</p>}
              {step.sloganAr && <p className="pg-stage__slogan">«{step.sloganAr}»</p>}
              {step.colourAr && <p className="pg-stage__line">{t('progression.ladder.colour', { colour: step.colourAr })}</p>}
              {step.leaderQualificationAr && <p className="pg-stage__line">{step.leaderQualificationAr}</p>}
              {step.journeyKind && (
                <p className="pg-stage__journey">
                  {t(`progression.journey.${step.journeyKind}`)}
                  {step.minBadgesPerStage !== null && (
                    <span> · {t('progression.ladder.minBadges', { count: step.minBadgesPerStage })}</span>
                  )}
                </p>
              )}
            </article>
          ))}
        </section>
      )}
      {ladder.kind === 'ready' && ladder.steps.some((step) => step.sourceRef) && (
        <p className="pg-ladder__refs">
          {t('progression.ladder.refs', {
            refs: ladder.steps.map((step) => step.sourceRef).filter(Boolean).join(' · '),
          })}
        </p>
      )}

      <div className="pg-toolbar">
        <label className="pg-field">
          <span>{t('progression.units.label')}</span>
          <select className="pg-input" value={unitId} onChange={(event) => setUnitId(event.target.value)}>
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.nameAr}
              </option>
            ))}
          </select>
        </label>
        {roster.kind === 'ready' && (
          <p className="pg-count">{t('progression.roster.count', { count: rows.length })}</p>
        )}
      </div>

      <div className="pg-grid">
        <section className="pg-card" aria-label={t('progression.roster.title')}>
          <h2 className="pg-card__title">{t('progression.roster.title')}</h2>
          {roster.kind === 'loading' && <SkeletonStack rows={5} label={t('progression.states.loading')} />}
          {roster.kind === 'failed' && <p className="pg-state">{t(roster.messageKey)}</p>}
          {roster.kind === 'ready' && rows.length === 0 && <p className="pg-state">{t('progression.roster.empty')}</p>}
          {rows.length > 0 && (
            <ul className="pg-roster">
              {rows.map((row) => (
                <li key={row.member.id}>
                  <button
                    type="button"
                    className={`pg-row${row.member.id === selected ? ' is-on' : ''}`}
                    onClick={() => setSelected(row.member.id)}
                  >
                    <span className="pg-row__name">
                      {arabic ? `${row.member.firstNameAr} ${row.member.lastNameAr}` : (row.member.firstNameEn ?? row.member.firstNameAr)}
                    </span>
                    <span className="pg-row__meta">
                      {row.rank ? row.rank.nameAr : t('progression.rank.none')}
                      {row.next ? ` ← ${row.next.nameAr}` : ''}
                    </span>
                    <span className={`pg-row__flag${row.next?.eligible ? ' is-ready' : ''}`}>
                      {row.next?.eligible ? <Check size={14} aria-hidden="true" /> : null}
                      {row.next?.eligible
                        ? t('progression.roster.ready')
                        : row.next
                          ? t('progression.roster.notReady')
                          : t('progression.roster.top')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {member && (
          <section className="pg-card pg-panel" aria-label={t('progression.panel.title')}>
            <h2 className="pg-card__title">
              {arabic ? `${member.member.firstNameAr} ${member.member.lastNameAr}` : (member.member.firstNameEn ?? member.member.firstNameAr)}
            </h2>
            <p className="pg-panel__meta">
              <span dir="ltr">{member.member.scoutCode}</span> · {member.member.stageNameAr} ·{' '}
              {t('progression.panel.age', { age: formatNumber(member.member.age) })}
            </p>

            {member.level === null ? (
              <p className="pg-state">{t('progression.panel.noProgramme')}</p>
            ) : (
              <>
                <p className="pg-panel__rank">
                  {t('progression.rank.current')}: <strong>{member.rank?.nameAr ?? t('progression.rank.none')}</strong>
                  {member.rank?.monthsInRank !== null && member.rank?.monthsInRank !== undefined && (
                    <span className="pg-panel__since">
                      {' '}
                      · {t('progression.rank.monthsCount', { count: member.rank.monthsInRank })}
                    </span>
                  )}
                </p>
                {member.rank?.sinceSource === 'created_at' && (
                  <p className="pg-panel__warn">
                    <TriangleAlert size={14} aria-hidden="true" /> {t('progression.rank.startFromRecord')}
                  </p>
                )}

                {member.next === null ? (
                  <p className="pg-panel__top">{t('progression.next.none')}</p>
                ) : (
                  <div className="pg-next">
                    <h3 className="pg-next__title">{t('progression.next.title', { rank: member.next.nameAr })}</h3>
                    <ul className="pg-requirements">
                      <RequirementLine
                        label={t('progression.requirement.months')}
                        requirement={member.next.months}
                        unit={t('progression.unit.months')}
                      />
                      <RequirementLine
                        label={t('progression.requirement.badges')}
                        requirement={member.next.badges}
                        unit={t('progression.unit.badges')}
                        note={member.next.badges.noteAr}
                      />
                      {member.next.steps && (
                        <RequirementLine
                          label={t('progression.requirement.steps')}
                          requirement={member.next.steps}
                          unit={t('progression.unit.steps')}
                        />
                      )}
                    </ul>

                    {openBlockers(member.next).length === 0 ? (
                      <p className="pg-eligible">
                        <Check size={15} aria-hidden="true" /> {t('progression.next.eligible')}
                      </p>
                    ) : (
                      <ul className="pg-blockers">
                        {openBlockers(member.next).map((blocker) => (
                          <li key={blocker.code} className="pg-blocker">
                            {blockerUnit(blocker.code) === null
                              ? t('progression.blocker.rankStartUnknown')
                              : shortfallText(t, blockerUnit(blocker.code) as 'months' | 'badges' | 'steps', blocker.missing)}
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="pg-actions">
                      <button
                        type="button"
                        className="as-btn as-btn--primary"
                        disabled={busy || !member.next.eligible}
                        onClick={() => void run(() => repo.awardRank(member.member.id, ''))}
                      >
                        <Award size={15} aria-hidden="true" /> {t('progression.actions.awardRank')}
                      </button>
                    </div>

                    <div className="pg-record">
                      <label className="pg-field">
                        <span>{t('progression.actions.badgeLabel')}</span>
                        <select className="pg-input" value={badgeId} onChange={(event) => setBadgeId(event.target.value)}>
                          <option value="">{t('progression.actions.badgePick')}</option>
                          {catalogue
                            .filter((badge) => badge.reviewState === 'verified')
                            .map((badge) => (
                              <option key={badge.id} value={badge.id}>
                                {badge.nameAr ?? t('progression.badges.unnamed')}
                                {badge.page !== null ? ` · ${t('progression.badges.page', { page: formatNumber(badge.page) })}` : ''}
                              </option>
                            ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        className="as-btn"
                        disabled={busy || badgeId === ''}
                        onClick={() => void run(() => repo.awardBadge(member.member.id, badgeId, ''))}
                      >
                        <Medal size={15} aria-hidden="true" /> {t('progression.actions.awardBadge')}
                      </button>
                    </div>

                    {member.next.steps && (
                      <div className="pg-record">
                        <label className="pg-field">
                          <span>{t('progression.actions.stepLabel')}</span>
                          <input
                            className="pg-input"
                            dir="ltr"
                            inputMode="numeric"
                            value={stepText}
                            onChange={(event) => setStepText(event.target.value)}
                            placeholder={t('progression.actions.stepPlaceholder')}
                          />
                        </label>
                        <button
                          type="button"
                          className="as-btn"
                          disabled={busy || !stepValid}
                          onClick={() =>
                            void run(() => repo.recordStep(member.member.id, member.next?.id ?? '', stepNumber))
                          }
                        >
                          <Footprints size={15} aria-hidden="true" /> {t('progression.actions.recordStep')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            <StageAdvance memberId={member.member.id} onPromoted={applyState} />

            {problem && <p className="pg-problem">{problem}</p>}
            {notice && <p className="pg-notice">{notice}</p>}
          </section>
        )}
      </div>
    </div>
  );
}

/** One condition, with its numbers. No number in the source means no bar — not an empty one. */
function RequirementLine({
  label,
  requirement,
  unit,
  note,
}: {
  label: string;
  requirement: Requirement;
  unit: string;
  note?: string | null;
}) {
  const { t } = useTranslation();
  const percent = progressPercent(requirement);
  return (
    <li className="pg-req">
      <span className="pg-req__label">{label}</span>
      <span className="pg-req__value" dir="ltr">
        {requirement.need === null
          ? t('progression.requirement.unstated')
          : `${formatNumber(requirement.have ?? 0)} / ${formatNumber(requirement.need)} ${unit}`}
      </span>
      {percent !== null && (
        <span className="pg-req__track" aria-hidden="true">
          <span className="pg-req__fill" style={{ width: `${percent}%` }} />
        </span>
      )}
      {note && <span className="pg-req__note">{note}</span>}
    </li>
  );
}
