import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Archive, ArchiveRestore, Minus, MoveRight, Plus, UserPlus, ZoomIn, ZoomOut } from 'lucide-react';
import { formatNumber } from '../../core/format';
import {
  getOrgRepository,
  type ChartSection,
  type ChartUnit,
  type OrgCapabilities,
  type OrgChartSnapshot,
  type OrgFailureReason,
  type StageOption,
} from '../../core/org';
import { getPatrolsRepository, type PatrolCandidate } from '../../core/patrols';
import './organization.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: OrgFailureReason }
  | { kind: 'ready'; chart: OrgChartSnapshot; capabilities: OrgCapabilities };

interface Pending {
  kind: 'archive' | 'move' | 'restore';
  unit?: ChartUnit;
  section?: ChartSection;
}

/**
 * The organisation, drawn.
 *
 * Sections sit across the top, their units hang beneath them, and every node says what it is and how
 * many people are under it. The drawing is HTML rather than canvas so it stays readable by a screen
 * reader, and the connectors are CSS, so the same structure reflows into a single column on a phone
 * instead of being a wide picture squeezed into 390px.
 *
 * Nothing here decides who may do what: the capabilities come from the database, and an action is only
 * offered when the database would accept it. A person without them sees the same tree, read-only.
 */
export function Organization() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getOrgRepository();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState('');
  const [targetSection, setTargetSection] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showCreateSection, setShowCreateSection] = useState(false);
  const [showCreatePatrol, setShowCreatePatrol] = useState(false);
  const [stages, setStages] = useState<StageOption[]>([]);
  const [sectionDraft, setSectionDraft] = useState({ code: '', nameAr: '', nameEn: '' });
  const [draft, setDraft] = useState({ sectionId: '', stageId: '', code: '', nameAr: '', nameEn: '', capacity: 40 });
  const [patrolDraft, setPatrolDraft] = useState({ unitId: '', code: '', nameAr: '', nameEn: '', capacity: 8, leaderMemberId: '' });
  const [patrolCandidates, setPatrolCandidates] = useState<PatrolCandidate[]>([]);

  const load = useCallback(() => {
    let alive = true;
    setState({ kind: 'loading' });
    setProblem(null);
    void guard(() => repo.chart(), () => { if (alive) setState({ kind: 'failed', reason: 'error' }); }).then((result) => {
      if (!alive || !result) return;
      setState(result.ok ? { kind: 'ready', chart: result.chart, capabilities: result.capabilities } : { kind: 'failed', reason: result.reason });
    });
    return () => {
      alive = false;
    };
  }, [repo]);

  useEffect(() => load(), [load]);

  // The stages come from the catalogue, not from the units that happen to exist: on a new organisation there are no
  // units, and the unit form must still be able to offer the nine stages the organisation has.
  useEffect(() => {
    let alive = true;
    // A read that throws here used to leave the form's stage list empty with nothing said. The screen's own failure
    // state is the chart's, so the catalogue failing quietly leaves the form without stages - which the form already
    // treats as "no stages yet" - but it no longer throws into the void.
    void guard(() => repo.stages(), () => { if (alive) setStages([]); }).then((result) => {
      if (alive && result && result.ok) setStages(result.stages);
    });
    return () => {
      alive = false;
    };
  }, [repo]);

  const sections = state.kind === 'ready' ? state.chart.sections : [];
  const activeSections = useMemo(() => sections.filter((s) => s.active), [sections]);
  const activeUnits = useMemo(
    () => sections.flatMap((s) => s.units.filter((u) => u.active)),
    [sections],
  );
  const archivedSections = useMemo(() => sections.filter((s) => !s.active), [sections]);
  const totals = useMemo(
    () => ({
      units: sections.reduce((n, s) => n + s.units.filter((u) => u.active).length, 0),
      members: sections.reduce((n, s) => n + s.units.reduce((m, u) => m + u.members, 0), 0),
      unled: sections.reduce((n, s) => n + s.units.filter((u) => u.active && !u.leaderAr && !u.leaderEn).length, 0),
    }),
    [sections],
  );

  // The leader pool is the unit's own scouts of the unit's stage: the same question `patrol_set_leader` asks again
  // when the form submits, so the list offers nobody the database would refuse.
  useEffect(() => {
    const unitId = patrolDraft.unitId;
    if (!unitId) {
      setPatrolCandidates([]);
      return;
    }
    let alive = true;
    void guard(
      () => getPatrolsRepository().candidates(unitId),
      () => { if (alive) setPatrolCandidates([]); },
    ).then((result) => {
      if (alive && result && result.ok) setPatrolCandidates(result.data);
    });
    return () => {
      alive = false;
    };
  }, [patrolDraft.unitId]);

  const name = (ar: string, en: string | null) => (arabic ? ar : (en ?? ar));

  const run = async (fn: () => Promise<{ ok: boolean; message?: string }>) => {
    setBusy(true);
    const result = await fn();
    setBusy(false);
    if (!result.ok) {
      setProblem(result.message ?? 'org.writes.error');
      return false;
    }
    setPending(null);
    setReason('');
    setShowCreate(false);
    setShowCreatePatrol(false);
    load();
    return true;
  };

  if (state.kind === 'loading') {
    return <p className="og-state">{t('org.states.loading')}</p>;
  }

  if (state.kind === 'failed') {
    const key = state.reason;
    if (key === 'not_configured') {
      return (
        <div className="og-state og-state--card">
          <h1>{t('org.states.notConfigured')}</h1>
        </div>
      );
    }
    if (key === 'no_session') {
      return (
        <div className="og-state og-state--card">
          <h1>{t('org.states.noSession')}</h1>
          <p>{t('org.states.noSessionBody')}</p>
          <Link className="as-btn as-btn--primary" to="/login">
            {t('org.states.goToSignIn')}
          </Link>
        </div>
      );
    }
    return (
      <div className="og-state og-state--card">
        <h1>{t('org.states.error')}</h1>
        <p>{t('org.states.errorBody')}</p>
        <button type="button" className="as-btn" onClick={load}>
          {t('org.states.retry')}
        </button>
      </div>
    );
  }

  const { chart, capabilities } = state;
  const canAct = capabilities.canArchive || capabilities.canAssign || capabilities.canCreate;

  return (
    <div className="og-page">
      <div className="og-head">
        <p className="og-eyebrow">{t('org.eyebrow')}</p>
        <h1 className="og-title">
          <span className="og-title__gold">{t('org.title')}</span>
          <span className="og-title__sub">
            {chart.organization ? name(chart.organization.nameAr, chart.organization.nameEn) : t('org.states.noOrganization')}
          </span>
        </h1>
        <svg className="og-squiggle" viewBox="0 0 260 12" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M2 8C20 2 32 12 52 6s30-4 48 2 34 3 52-3 32 2 50 5 34 1 56-4"
            fill="none"
            stroke="var(--as-gold)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <div className="og-toolbar">
        <div className="og-metrics">
          <span className="og-metric">
            <b>{formatNumber(activeSections.length)}</b> {t('org.metrics.sections')}
          </span>
          <span className="og-metric">
            <b>{formatNumber(totals.units)}</b> {t('org.metrics.units')}
          </span>
          <span className="og-metric">
            <b>{formatNumber(totals.members)}</b> {t('org.metrics.members')}
          </span>
          {totals.unled > 0 && (
            <span className="og-metric og-metric--warn">
              <b>{formatNumber(totals.unled)}</b> {t('org.metrics.unled')}
            </span>
          )}
        </div>

        <div className="og-zoom" role="group" aria-label={t('org.zoom.label')}>
          <button type="button" className="og-zoom__btn" onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))} aria-label={t('org.zoom.in')}>
            <ZoomIn size={16} aria-hidden="true" />
          </button>
          <button type="button" className="og-zoom__btn" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(2)))} aria-label={t('org.zoom.out')}>
            <ZoomOut size={16} aria-hidden="true" />
          </button>
          <button type="button" className="og-zoom__btn" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} aria-label={t('org.zoom.reset')}>
            <Minus size={16} aria-hidden="true" />
          </button>
        </div>

        {capabilities.canCreate && (
          <>
            <button type="button" className="as-btn og-add" onClick={() => setShowCreateSection((v) => !v)}>
              <Plus size={16} aria-hidden="true" />
              {t('org.actions.createSection')}
            </button>
            <button type="button" className="as-btn as-btn--primary og-add" onClick={() => setShowCreate((v) => !v)}>
              <Plus size={16} aria-hidden="true" />
              {t('org.actions.createUnit')}
            </button>
            <button type="button" className="as-btn og-add" onClick={() => setShowCreatePatrol((v) => !v)}>
              <Plus size={16} aria-hidden="true" />
              {t('org.actions.createPatrol')}
            </button>
          </>
        )}
      </div>

      {!canAct && <p className="og-readonly">{t('org.readOnly')}</p>}
      {problem && (
        <p className="og-problem" role="alert">
          {t(problem)}
        </p>
      )}

      {showCreateSection && capabilities.canCreate && (
        <form
          className="og-create"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const result = await repo.createSection({
                code: sectionDraft.code.trim(),
                nameAr: sectionDraft.nameAr.trim(),
                nameEn: sectionDraft.nameEn.trim(),
              });
              if (result.ok) {
                setSectionDraft({ code: '', nameAr: '', nameEn: '' });
                setShowCreateSection(false);
              }
              return result;
            });
          }}
        >
          <h2 className="og-create__title">{t('org.actions.createSection')}</h2>
          <div className="og-create__grid">
            <label className="og-field">
              <span>{t('org.create.code')}</span>
              <input
                className="as-input"
                value={sectionDraft.code}
                onChange={(e) => setSectionDraft({ ...sectionDraft, code: e.target.value })}
                required
                dir="ltr"
                placeholder="boys"
              />
            </label>
            <label className="og-field">
              <span>{t('org.create.nameAr')}</span>
              <input
                className="as-input"
                value={sectionDraft.nameAr}
                onChange={(e) => setSectionDraft({ ...sectionDraft, nameAr: e.target.value })}
                required
              />
            </label>
            <label className="og-field">
              <span>{t('org.create.nameEn')}</span>
              <input
                className="as-input"
                value={sectionDraft.nameEn}
                onChange={(e) => setSectionDraft({ ...sectionDraft, nameEn: e.target.value })}
                dir="ltr"
              />
            </label>
            <button type="submit" className="as-btn as-btn--primary" disabled={busy}>
              {busy ? t('org.create.saving') : t('org.create.save')}
            </button>
          </div>
          <p className="og-hint">{t('org.create.sectionHint')}</p>
        </form>
      )}

      {showCreate && capabilities.canCreate && (
        <form
          className="og-create"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => repo.createUnit(draft));
          }}
        >
          <h2 className="og-create__title">{t('org.actions.createUnit')}</h2>
          <div className="og-create__grid">
            <label className="og-field">
              <span>{t('org.create.section')}</span>
              <select className="as-input" value={draft.sectionId} onChange={(e) => setDraft({ ...draft, sectionId: e.target.value })} required>
                <option value="">—</option>
                {activeSections.map((s) => (
                  <option key={s.sectionId} value={s.sectionId}>
                    {name(s.nameAr, s.nameEn)}
                  </option>
                ))}
              </select>
            </label>
            <label className="og-field">
              <span>{t('org.create.stage')}</span>
              <select className="as-input" value={draft.stageId} onChange={(e) => setDraft({ ...draft, stageId: e.target.value })} required>
                <option value="">—</option>
                {stages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {name(stage.nameAr, stage.nameEn)}
                  </option>
                ))}
              </select>
            </label>
            <label className="og-field">
              <span>{t('org.create.code')}</span>
              <input className="as-input" value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} required dir="ltr" />
            </label>
            <label className="og-field">
              <span>{t('org.create.nameAr')}</span>
              <input className="as-input" value={draft.nameAr} onChange={(e) => setDraft({ ...draft, nameAr: e.target.value })} required />
            </label>
            <label className="og-field">
              <span>{t('org.create.nameEn')}</span>
              <input className="as-input" value={draft.nameEn} onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })} dir="ltr" />
            </label>
            <label className="og-field">
              <span>{t('org.create.capacity')}</span>
              <input
                className="as-input"
                type="number"
                min={1}
                max={500}
                value={draft.capacity}
                onChange={(e) => setDraft({ ...draft, capacity: Number(e.target.value) })}
              />
            </label>
          </div>
          <div className="og-create__buttons">
            <button type="button" className="as-btn" onClick={() => setShowCreate(false)}>
              {t('org.create.cancel')}
            </button>
            <button type="submit" className="as-btn as-btn--primary" disabled={busy}>
              {busy ? t('org.create.saving') : t('org.create.save')}
            </button>
          </div>
        </form>
      )}

      {showCreatePatrol && capabilities.canCreate && (
        <form
          className="og-create"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() =>
              repo.createPatrol({
                unitId: patrolDraft.unitId,
                code: patrolDraft.code.trim(),
                nameAr: patrolDraft.nameAr.trim(),
                nameEn: patrolDraft.nameEn.trim(),
                capacity: patrolDraft.capacity,
                leaderMemberId: patrolDraft.leaderMemberId || null,
              }),
            ).then((ok) => {
              if (ok) setPatrolDraft({ unitId: '', code: '', nameAr: '', nameEn: '', capacity: 8, leaderMemberId: '' });
            });
          }}
        >
          <h2 className="og-create__title">{t('org.actions.createPatrol')}</h2>
          <div className="og-create__grid">
            <label className="og-field">
              <span>{t('org.create.patrolUnit')}</span>
              <select
                className="as-input"
                value={patrolDraft.unitId}
                onChange={(e) => setPatrolDraft({ ...patrolDraft, unitId: e.target.value, leaderMemberId: '' })}
                required
              >
                <option value="">—</option>
                {activeUnits.map((u) => (
                  <option key={u.unitId} value={u.unitId}>
                    {name(u.nameAr, u.nameEn)}
                  </option>
                ))}
              </select>
            </label>
            <label className="og-field">
              <span>{t('org.create.code')}</span>
              <input
                className="as-input"
                value={patrolDraft.code}
                onChange={(e) => setPatrolDraft({ ...patrolDraft, code: e.target.value })}
                required
                dir="ltr"
              />
            </label>
            <label className="og-field">
              <span>{t('org.create.nameAr')}</span>
              <input
                className="as-input"
                value={patrolDraft.nameAr}
                onChange={(e) => setPatrolDraft({ ...patrolDraft, nameAr: e.target.value })}
                required
              />
            </label>
            <label className="og-field">
              <span>{t('org.create.nameEn')}</span>
              <input
                className="as-input"
                value={patrolDraft.nameEn}
                onChange={(e) => setPatrolDraft({ ...patrolDraft, nameEn: e.target.value })}
                dir="ltr"
              />
            </label>
            <label className="og-field">
              <span>{t('org.create.capacity')}</span>
              <input
                className="as-input"
                type="number"
                min={1}
                max={100}
                value={patrolDraft.capacity}
                onChange={(e) => setPatrolDraft({ ...patrolDraft, capacity: Number(e.target.value) })}
              />
            </label>
            <label className="og-field">
              <span>{t('org.create.patrolLeader')}</span>
              <select
                className="as-input"
                value={patrolDraft.leaderMemberId}
                onChange={(e) => setPatrolDraft({ ...patrolDraft, leaderMemberId: e.target.value })}
                disabled={!patrolDraft.unitId}
              >
                <option value="">{t('org.create.patrolNoLeader')}</option>
                {patrolCandidates.map((c) => (
                  <option key={c.memberId} value={c.memberId}>
                    {c.nameAr} — {c.scoutCode}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="og-create__buttons">
            <button type="button" className="as-btn" onClick={() => setShowCreatePatrol(false)}>
              {t('org.create.cancel')}
            </button>
            <button type="submit" className="as-btn as-btn--primary" disabled={busy}>
              {busy ? t('org.create.saving') : t('org.create.save')}
            </button>
          </div>
          <p className="og-hint">{t('org.create.patrolHint')}</p>
        </form>
      )}

      {activeSections.length === 0 ? (
        <div className="og-empty">
          <h2>{t('org.empty.title')}</h2>
          <p>{t('org.empty.body')}</p>
        </div>
      ) : (
        <div
          className="og-viewport"
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            setPan({ x: drag.current.px + (e.clientX - drag.current.x), y: drag.current.py + (e.clientY - drag.current.y) });
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
        >
          <div className="og-canvas" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
            <div className="og-root">
              <span className="og-root__label">{chart.organization ? name(chart.organization.nameAr, chart.organization.nameEn) : t('org.states.noOrganization')}</span>
            </div>

            <div className="og-sections">
              {activeSections.map((section) => (
                <section className="og-section" key={section.sectionId} aria-label={name(section.nameAr, section.nameEn)}>
                  <header className="og-section__head">
                    <div className="og-section__text">
                      <h2 className="og-section__name">{name(section.nameAr, section.nameEn)}</h2>
                      <p className="og-section__meta">
                        <span className="og-chip">{t('org.node.section')}</span>
                        <bdi>{formatNumber(section.units.filter((u) => u.active).length)}</bdi> {t('org.node.units')}
                      </p>
                    </div>
                    {capabilities.assign({ type: 'section', id: section.sectionId }) && (
                      <Link
                        className="og-icon"
                        to={`/admin/appointments?scope=section:${section.sectionId}`}
                        aria-label={t('org.actions.appointSection')}
                        title={t('org.actions.appointSection')}
                      >
                        <UserPlus size={15} aria-hidden="true" />
                      </Link>
                    )}
                    {capabilities.archive({ type: 'section', id: section.sectionId }) && (
                      <button
                        type="button"
                        className="og-icon"
                        aria-label={t('org.actions.archiveSection')}
                        title={t('org.actions.archiveSection')}
                        onClick={() => { setPending({ kind: 'archive', section }); setReason(''); }}
                      >
                        <Archive size={15} aria-hidden="true" />
                      </button>
                    )}
                  </header>

                  {section.units.filter((u) => u.active).length === 0 ? (
                    <p className="og-section__empty">{t('org.empty.section')}</p>
                  ) : (
                    <ul className="og-units">
                      {section.units.filter((u) => u.active).map((unit) => {
                        const leader = unit.leaderAr || unit.leaderEn ? name(unit.leaderAr ?? '', unit.leaderEn) : null;
                        const full = unit.members >= unit.capacity;
                        return (
                          <li className="og-unit" key={unit.unitId}>
                            <div className="og-unit__top">
                              <h3 className="og-unit__name">{name(unit.nameAr, unit.nameEn)}</h3>
                              <span className="og-chip og-chip--quiet">{t('org.node.unit')}</span>
                            </div>
                            <p className="og-unit__stage">{name(unit.stageNameAr, unit.stageNameEn)}</p>
                            <p className={`og-unit__leader${leader ? '' : ' is-missing'}`}>
                              {leader ?? t('org.node.noLeader')}
                            </p>
                            <div className="og-unit__count">
                              <bdi className="og-unit__members">{formatNumber(unit.members)}</bdi>
                              <span>/ {formatNumber(unit.capacity)}</span>
                              <span className={`og-bar${full ? ' is-full' : ''}`} aria-hidden="true">
                                <span style={{ width: `${Math.min(100, Math.round((unit.members / Math.max(1, unit.capacity)) * 100))}%` }} />
                              </span>
                            </div>
                            <div className="og-unit__actions">
                              {capabilities.assign({ type: 'unit', id: unit.unitId }) && (
                                <Link className="og-link" to={`/admin/appointments?scope=unit:${unit.unitId}`}>
                                  <UserPlus size={13} aria-hidden="true" />
                                  {t('org.actions.appoint')}
                                </Link>
                              )}
                              {capabilities.assign({ type: 'unit', id: unit.unitId }) && activeSections.length > 1 && (
                                <button
                                  type="button"
                                  className="og-link"
                                  onClick={() => { setPending({ kind: 'move', unit }); setReason(''); setTargetSection(''); }}
                                >
                                  <MoveRight size={13} aria-hidden="true" />
                                  {t('org.actions.move')}
                                </button>
                              )}
                              {capabilities.archive({ type: 'unit', id: unit.unitId }) && (
                                <button
                                  type="button"
                                  className="og-link"
                                  onClick={() => { setPending({ kind: 'archive', unit }); setReason(''); }}
                                >
                                  <Archive size={13} aria-hidden="true" />
                                  {t('org.actions.archive')}
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          </div>
        </div>
      )}

      {archivedSections.length > 0 && (
        <section className="og-archived">
          <h2 className="og-archived__title">{t('org.archived.title')}</h2>
          <ul className="og-archived__list">
            {archivedSections.flatMap((s) =>
              s.units.map((u) => (
                <li key={u.unitId} className="og-archived__row">
                  <span>{name(u.nameAr, u.nameEn)}</span>
                  <span className="og-archived__section">{name(s.nameAr, s.nameEn)}</span>
                  {capabilities.canUpdate && (
                    <button type="button" className="og-link" onClick={() => void run(() => repo.restoreUnit(u.unitId))}>
                      <ArchiveRestore size={13} aria-hidden="true" />
                      {t('org.actions.restore')}
                    </button>
                  )}
                </li>
              )),
            )}
          </ul>
        </section>
      )}

      {pending && (
        <div className="og-dialog" role="dialog" aria-modal="true" aria-labelledby="og-dialog-title">
          <div className="og-dialog__box">
            <h2 id="og-dialog-title" className="og-dialog__title">
              {pending.kind === 'move' ? t('org.dialog.moveTitle') : t('org.dialog.archiveTitle')}
            </h2>
            <p className="og-dialog__body">
              {pending.kind === 'move'
                ? name(pending.unit?.nameAr ?? '', pending.unit?.nameEn ?? null)
                : name((pending.unit ?? pending.section)?.nameAr ?? '', (pending.unit ?? pending.section)?.nameEn ?? null)}
            </p>
            {pending.kind === 'move' && (
              <label className="og-field">
                <span>{t('org.dialog.toSection')}</span>
                <select className="as-input" value={targetSection} onChange={(e) => setTargetSection(e.target.value)}>
                  <option value="">—</option>
                  {activeSections
                    .filter((s) => s.sectionId !== pending.unit?.unitId)
                    .map((s) => (
                      <option key={s.sectionId} value={s.sectionId}>
                        {name(s.nameAr, s.nameEn)}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label className="og-field">
              <span>{t('org.dialog.reason')}</span>
              <input className="as-input" value={reason} onChange={(e) => setReason(e.target.value)} />
              <span className="og-hint">{t('org.dialog.reasonHint')}</span>
            </label>
            <div className="og-dialog__buttons">
              <button type="button" className="as-btn" onClick={() => setPending(null)} disabled={busy}>
                {t('org.dialog.cancel')}
              </button>
              <button
                type="button"
                className="as-btn as-btn--primary"
                disabled={busy || reason.trim().length === 0 || (pending.kind === 'move' && !targetSection)}
                onClick={() => {
                  if (pending.kind === 'move' && pending.unit) {
                    void run(() => repo.moveUnit(pending.unit!.unitId, targetSection, reason));
                  } else if (pending.unit) {
                    void run(() => repo.archiveUnit(pending.unit!.unitId, reason));
                  } else if (pending.section) {
                    void run(() => repo.archiveSection(pending.section!.sectionId, reason));
                  }
                }}
              >
                {busy ? t('org.dialog.working') : t('org.dialog.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
