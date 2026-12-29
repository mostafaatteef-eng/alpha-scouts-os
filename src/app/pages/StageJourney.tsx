import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { getProgrammeRepository, type ProgrammeLadderStep } from '../../core/programme';
import { formatNumber } from '../../core/format';
import './stage-journey.css';

/**
 * The individual's journey and the rules of promotion, drawn as one path and a card per stage.
 *
 * Every line here is a field of the curriculum's own ladder (`app.programme_ladder`, 0078): the age band, the unit,
 * the small group, the slogan, the stage colour, the leader's qualification, the kind of journey the stage runs and
 * the page it is printed on. Nothing is derived, rounded or invented — where the curriculum states no minimum badge
 * count (الأشبال، الفتيان، المتقدم) the line is absent rather than a «0».
 *
 * The stage colours are named, not painted. Yellow, green, crimson and red are the stages' identity colours, and
 * green and red already mean «fine» and «stopped» everywhere else in the product; the owner's decision on 27 December
 * was one teal-and-gold system with each stage's colour stated as a fact on its card.
 */
type Load = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; steps: ProgrammeLadderStep[] };

export function StageJourney() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getProgrammeRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'progression.states.notConfigured' });
      return;
    }
    const result = await guard(() => repo.ladder(), () => setLoad({ kind: 'failed', messageKey: 'progression.states.failed' }));
    if (!result) return;
    setLoad(result.ok ? { kind: 'ready', steps: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  const steps = load.kind === 'ready' ? load.steps : [];

  return (
    <div className="sj-page">
      <header>
        <p className="sj-eyebrow">{t('stageJourney.eyebrow')}</p>
        <h1 className="sj-title">{t('stageJourney.title')}</h1>
        <p className="sj-sub">{t('stageJourney.subtitle')}</p>
      </header>

      {load.kind === 'loading' && <p className="sj-state">{t('progression.states.loading')}</p>}
      {load.kind === 'failed' && <p className="sj-state">{t(load.messageKey)}</p>}
      {load.kind === 'ready' && steps.length === 0 && <p className="sj-state">{t('stageJourney.states.empty')}</p>}

      {steps.length > 0 && (
        <section className="sj-board" aria-label={t('stageJourney.path.aria')}>
          <h2 className="sj-h2">{t('stageJourney.path.title')}</h2>
          <ol className="sj-path">
            {steps.map((step) => (
              <li key={step.level} className="sj-step">
                <span className="sj-step__num" aria-hidden="true">{formatNumber(step.level)}</span>
                <span className="sj-step__text">
                  <span className="sj-step__top">
                    <span className="sj-step__name">{arabic ? step.nameAr : (step.nameEn ?? step.nameAr)}</span>
                    <span className="sj-step__band" dir="ltr">
                      {formatNumber(step.fromAge)}–{formatNumber(step.toAge)}
                    </span>
                  </span>
                  {step.journeyKind && <span className="sj-step__kind">{t(`stageJourney.kind.${step.journeyKind}`)}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {steps.length > 0 && (
        <ul className="sj-cards">
          {steps.map((step) => (
            <li key={step.level} className="sj-card">
              <div className="sj-card__head">
                <span className="sj-card__level">{t('stageJourney.card.level', { level: formatNumber(step.level) })}</span>
                <h2 className="sj-card__name">{arabic ? step.nameAr : (step.nameEn ?? step.nameAr)}</h2>
                <span className="sj-card__band" dir="ltr">
                  {formatNumber(step.fromAge)}–{formatNumber(step.toAge)}
                </span>
              </div>
              {step.sloganAr && <p className="sj-card__slogan">«{step.sloganAr}»</p>}
              <dl className="sj-facts">
                {step.unitNameAr && (
                  <>
                    <dt>{t('stageJourney.card.unit')}</dt>
                    <dd>{step.unitNameAr}</dd>
                  </>
                )}
                {step.smallGroupAr && (
                  <>
                    <dt>{t('stageJourney.card.group')}</dt>
                    <dd>{step.smallGroupAr}</dd>
                  </>
                )}
                {step.colourAr && (
                  <>
                    <dt>{t('stageJourney.card.colour')}</dt>
                    <dd>{step.colourAr}</dd>
                  </>
                )}
                {step.journeyKind && (
                  <>
                    <dt>{t('stageJourney.card.journey')}</dt>
                    <dd>{t(`progression.journey.${step.journeyKind}`)}</dd>
                  </>
                )}
                {step.leaderQualificationAr && (
                  <>
                    <dt>{t('stageJourney.card.qualification')}</dt>
                    <dd>{step.leaderQualificationAr}</dd>
                  </>
                )}
              </dl>
              {step.minBadgesPerStage !== null && (
                <p className="sj-card__badges">{t('progression.ladder.minBadges', { count: step.minBadgesPerStage })}</p>
              )}
              {step.sourceRef && <p className="sj-card__ref">{t('stageJourney.card.ref', { ref: step.sourceRef })}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
