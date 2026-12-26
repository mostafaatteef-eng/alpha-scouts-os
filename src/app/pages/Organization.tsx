import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Network, TriangleAlert } from 'lucide-react';
import { formatNumber } from '../../core/format';
import {
  getOrgRepository,
  type OrgFailureReason,
  type OrgSnapshot,
  type OrgUnitRow,
} from '../../core/org';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: OrgFailureReason }
  | { kind: 'ready'; snapshot: OrgSnapshot };

interface StageGroup {
  stageId: string;
  stageNameAr: string;
  stageNameEn: string;
  stageGender: string;
  units: OrgUnitRow[];
}

interface SectionGroup {
  sectionId: string;
  sectionNameAr: string;
  sectionNameEn: string;
  synthetic: boolean;
  stages: StageGroup[];
}

function groupTree(rows: OrgUnitRow[]): SectionGroup[] {
  const sections = new Map<string, SectionGroup>();
  for (const row of rows) {
    let section = sections.get(row.sectionId);
    if (!section) {
      section = {
        sectionId: row.sectionId,
        sectionNameAr: row.sectionNameAr,
        sectionNameEn: row.sectionNameEn,
        synthetic: row.sectionSynthetic,
        stages: [],
      };
      sections.set(row.sectionId, section);
    }
    let stage = section.stages.find((s) => s.stageId === row.stageId);
    if (!stage) {
      stage = {
        stageId: row.stageId,
        stageNameAr: row.stageNameAr,
        stageNameEn: row.stageNameEn,
        stageGender: row.stageGender,
        units: [],
      };
      section.stages.push(stage);
    }
    stage.units.push(row);
  }
  return [...sections.values()];
}

/**
 * The organisational screen.
 *
 * It draws the hierarchy the database holds, and nothing else: no example chart, no
 * invented reporting line. When there is no backend, no session, or no structure yet,
 * it says exactly that (AGENTS.md rules 7 and 9).
 */
export function Organization() {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const repo = getOrgRepository();

  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void repo.load().then((result) => {
      if (!alive) return;
      setState(result.ok ? { kind: 'ready', snapshot: result.snapshot } : { kind: 'failed', reason: result.reason });
    });
    return () => {
      alive = false;
    };
  }, [repo, attempt]);

  const sections = useMemo(
    () => (state.kind === 'ready' ? groupTree(state.snapshot.rows) : []),
    [state],
  );

  const arabic = i18n.language !== 'en';
  const name = (ar: string, en: string) => (arabic ? ar : en);

  if (state.kind === 'loading') {
    return (
      <>
        <div className="as-pagehead">
          <div className="as-pagehead__text">
            <h1 className="as-h1">{t('org.title')}</h1>
          </div>
        </div>
        <p className="as-sm as-muted">{t('org.states.loading')}</p>
      </>
    );
  }

  if (state.kind === 'failed') {
    const key =
      state.reason === 'not_configured'
        ? 'org.states.notConfigured'
        : state.reason === 'no_session'
          ? 'org.states.noSession'
          : 'org.states.error';
    return (
      <>
        <div className="as-pagehead">
          <div className="as-pagehead__text">
            <h1 className="as-h1">{t('org.title')}</h1>
          </div>
        </div>
        <div className={`as-state${state.reason === 'error' ? ' as-state--error' : ''}`}>
          <TriangleAlert aria-hidden="true" className="as-state__icon" />
          <div className="as-state__title">{t(key)}</div>
          <p className="as-state__body">{t(`${key}Body`)}</p>
          {state.reason === 'no_session' ? (
            <Link className="as-btn as-btn--primary" to="/login">
              {t('org.states.goToSignIn')}
            </Link>
          ) : (
            <button className="as-btn" type="button" onClick={() => setAttempt((n) => n + 1)}>
              {t('org.states.retry')}
            </button>
          )}
        </div>
      </>
    );
  }

  const { snapshot } = state;
  const units = snapshot.rows;
  const undefinedPositions = snapshot.positions.filter((p) => !p.isDefined);
  const hasSynthetic = units.some((u) => u.synthetic || u.sectionSynthetic);

  if (!snapshot.organization) {
    return (
      <>
        <div className="as-pagehead">
          <div className="as-pagehead__text">
            <h1 className="as-h1">{t('org.title')}</h1>
          </div>
        </div>
        <div className="as-state">
          <Network aria-hidden="true" className="as-state__icon" />
          <div className="as-state__title">{t('org.states.noOrganization')}</div>
          <p className="as-state__body">{t('org.states.noOrganizationBody')}</p>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="as-pagehead">
        <div className="as-pagehead__text">
          <h1 className="as-h1">{t('org.title')}</h1>
          <span className="as-sm as-muted">
            {name(snapshot.organization.nameAr, snapshot.organization.nameEn)}
          </span>
        </div>
        {hasSynthetic ? <span className="as-synthetic">{t('org.syntheticBanner')}</span> : null}
      </div>

      {units.length === 0 ? (
        <div className="as-state">
          <Network aria-hidden="true" className="as-state__icon" />
          <div className="as-state__title">{t('org.states.empty')}</div>
          <p className="as-state__body">{t('org.states.emptyBody')}</p>
        </div>
      ) : (
        <>
          <div className="as-metrics" data-testid="org-summary">
            <div className="as-metric">
              <span className="as-metric__label">{t('org.metrics.sections')}</span>
              <span className="as-metric__value">{formatNumber(sections.length)}</span>
            </div>
            <div className="as-metric">
              <span className="as-metric__label">{t('org.metrics.units')}</span>
              <span className="as-metric__value">{formatNumber(units.length)}</span>
            </div>
            <div className="as-metric">
              <span className="as-metric__label">{t('org.metrics.members')}</span>
              <span className="as-metric__value">
                {formatNumber(units.reduce((total, unit) => total + unit.activeMembers, 0))}
              </span>
            </div>
            <div className="as-metric">
              <span className="as-metric__label">{t('org.metrics.undefinedPositions')}</span>
              <span className="as-metric__value">{formatNumber(undefinedPositions.length)}</span>
            </div>
          </div>

          {sections.map((section) => (
            <section className="as-card" key={section.sectionId}>
              <div className="as-card__head">
                <h2 className="as-h2">{name(section.sectionNameAr, section.sectionNameEn)}</h2>
                {section.synthetic ? <span className="as-badge as-badge--warning">{t('org.syntheticRow')}</span> : null}
              </div>
              <div className="as-card__body">
                {section.stages.map((stage) => (
                  <div className="as-stack" key={stage.stageId}>
                    <h3 className="as-h3">
                      {name(stage.stageNameAr, stage.stageNameEn)}
                      <span className="as-xs as-faint"> · {t(`org.gender.${stage.stageGender}`)}</span>
                    </h3>
                    <div className="as-tablewrap">
                      <table className="as-table as-table--compact">
                        <thead>
                          <tr>
                            <th scope="col">{t('org.table.unit')}</th>
                            <th scope="col">{t('org.table.capacity')}</th>
                            <th scope="col" data-col="optional">
                              {t('org.table.subunits')}
                            </th>
                            <th scope="col">{t('org.table.status')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stage.units.map((unit) => (
                            <tr key={unit.unitId}>
                              <td>
                                {name(unit.unitNameAr, unit.unitNameEn)}
                                <span className="as-table__sub"> {unit.unitCode}</span>
                                {unit.synthetic ? (
                                  <span className="as-badge as-badge--warning"> {t('org.syntheticRow')}</span>
                                ) : null}
                              </td>
                              <td className="as-num">
                                {/* bdi keeps "18/24" reading left to right inside an RTL cell:
                                    without it the slash reorders the two numbers. */}
                                <bdi dir="ltr">
                                  {formatNumber(unit.activeMembers)}/{formatNumber(unit.capacity)}
                                </bdi>
                              </td>
                              <td className="as-num" data-col="optional">
                                {formatNumber(unit.subunits)}
                              </td>
                              <td>
                                {unit.capacityLeft <= 0 ? (
                                  <span className="as-badge as-badge--danger">{t('org.status.full')}</span>
                                ) : unit.active ? (
                                  <span className="as-badge as-badge--success">{t('org.status.open')}</span>
                                ) : (
                                  <span className="as-badge as-badge--plain">{t('org.status.closed')}</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </>
      )}

      {snapshot.positions.length > 0 ? (
        <section className="as-card">
          <div className="as-card__head">
            <h2 className="as-h2">{t('org.positions.title')}</h2>
            <span className="as-badge as-badge--warning">
              {t('org.positions.pending', { count: undefinedPositions.length })}
            </span>
          </div>
          <div className="as-card__body">
            <p className="as-sm as-muted">{t('org.positions.body')}</p>
            <div className="as-toolbar">
              {snapshot.positions.map((position) => (
                <span
                  key={position.code}
                  className={position.isDefined ? 'as-chip as-chip--static' : 'as-chip as-chip--static as-chip--muted'}
                  title={position.isDefined ? (position.source ?? '') : t('org.positions.undefined')}
                >
                  {position.code}
                  {position.isDefined
                    ? ` — ${name(position.titleAr ?? '', position.titleEn ?? '')}`
                    : ` · ${t('org.positions.undefined')}`}
                </span>
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}
