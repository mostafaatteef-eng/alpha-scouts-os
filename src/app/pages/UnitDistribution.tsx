import { useCallback, useEffect, useState } from 'react';
import { SkeletonStack } from '../../ui/Skeleton';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ChevronDown, History, Inbox, TriangleAlert, Users } from 'lucide-react';
import { formatCode, formatDateTime, formatNumber } from '../../core/format';
import {
  getMembersRepository,
  type MemberRow,
} from '../../core/members';
import {
  getDistributionRepository,
  type DistributionFailureReason,
  type DistributionStage,
  type DistributionUnit,
  type MoveRecord,
} from '../../core/members/distribution';
import type { MemberProblem } from '../../core/members/form';
import { getAuthProvider } from '../../core/auth';
import { useCapabilities } from '../useCapabilities';
import { useAreaBase } from '../portalBase';
import './unit-distribution.css';
import { guard } from '../guard';

type Panel = 'waiting' | 'units' | 'moves';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: DistributionFailureReason }
  | { kind: 'ready'; stages: DistributionStage[] };

type ListState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; rows: MemberRow[]; total: number };

type MovesState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; rows: MoveRecord[] };

/** One request per unit, and `app.search_members` stops at 200: a list longer than that says so rather than lying. */
const PAGE = 200;

interface Selection {
  key: string;
  unitIds: string[];
  stageId: string;
  label: string;
}

/**
 * The distribution screen.
 *
 * It exists because placing members one at a time was the only way: forty imported members meant forty screens, and the
 * members list could not even be narrowed to a unit. Here the units of a stage are counted, the members waiting to be
 * placed are listed, a selection is moved in one act, and every move is written down.
 *
 * The screen decides nothing about placement. Whether a member may enter a unit — stage, gender, capacity, scope — is
 * the database's answer, and a refusal arrives as a code this screen turns into a sentence.
 */
export function UnitDistribution() {
  const { t, i18n } = useTranslation();
  const capabilities = useCapabilities();
  const base = useAreaBase();
  const arabic = i18n.language !== 'en';
  const name = (ar: string, en: string | null) => (arabic ? ar : (en ?? ar));

  const repo = getDistributionRepository();
  const memberRepo = getMembersRepository();
  const canMove = capabilities.membersUpdate === true;
  const canCreateUnit = capabilities.organization === true;
  // Naming the waiting room is a configuration act (0095); the answer the shell holds for the configuration area is
  // the closest question it can ask, and the database refuses the call if the account may read but not publish.
  const canDesignate = capabilities.configuration === true;

  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [panel, setPanel] = useState<Panel>('waiting');
  const [openStageId, setOpenStageId] = useState<string | null>(null);
  const [openUnitId, setOpenUnitId] = useState<string | null>(null);
  const [lists, setLists] = useState<Record<string, ListState>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [source, setSource] = useState<Selection | null>(null);
  const [target, setTarget] = useState('');
  const [pending, setPending] = useState<{ ids: string[]; unit: DistributionUnit; from: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [moves, setMoves] = useState<MovesState>({ kind: 'idle' });
  const [sections, setSections] = useState<Record<string, string>>({});
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [version, setVersion] = useState(0);
  const [attempt, setAttempt] = useState(0);

  // The structure, with the counts the screen groups by stage.
  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void repo.load().then((result) => {
      if (!alive) return;
      setState(result.ok ? { kind: 'ready', stages: result.snapshot.stages } : { kind: 'failed', reason: result.reason });
    }).catch(() => {
      if (alive) setState({ kind: 'failed', reason: 'error' });
    });
    return () => {
      alive = false;
    };
  }, [repo, version, attempt]);

  // The session is watched, not assumed. A read that lands before a sign-in finishes — or as an account that holds
  // nothing — is an answer about that moment, not about the person: without this, a screen that was refused stays
  // refused after the right account signs in, and the only way out is a reload the person has no reason to know about.
  useEffect(() => {
    const provider = getAuthProvider();
    if (!provider.isConfigured) return;
    return provider.onSessionChange(() => setAttempt((value) => value + 1));
  }, []);

  const stages = state.kind === 'ready' ? state.stages : [];

  // Open the first stage that has somebody waiting: the reason the screen was opened.
  useEffect(() => {
    if (state.kind !== 'ready' || openStageId) return;
    const first = state.stages.find((stage) =>
      stage.units.some((unit) => unit.isIntake && unit.members > 0));
    if (first) setOpenStageId(first.stageId);
  }, [state, openStageId]);

  const loadList = useCallback(
    async (key: string, unitIds: string[]) => {
      setLists((prev) => ({ ...prev, [key]: { kind: 'loading' } }));
      const answers = await guard(() => Promise.all(unitIds.map((unitId) => memberRepo.search({ unitId, limit: PAGE, offset: 0 }))), () => setLists((prev) => ({ ...prev, [key]: { kind: 'failed' } })));
      if (!answers) return;
      const failed = answers.some((answer) => !answer.ok);
      if (failed) {
        setLists((prev) => ({ ...prev, [key]: { kind: 'failed' } }));
        return;
      }
      const rows = answers.flatMap((answer) => (answer.ok ? answer.page.rows : []));
      const total = answers.reduce((sum, answer) => sum + (answer.ok ? answer.page.total : 0), 0);
      setLists((prev) => ({ ...prev, [key]: { kind: 'ready', rows, total } }));
    },
    [memberRepo],
  );

  const openStage = stages.find((stage) => stage.stageId === openStageId) ?? null;
  const openStageIntake = openStage ? openStage.units.filter((unit) => unit.isIntake) : [];
  const openStageKey = openStage ? `stage:${openStage.stageId}` : null;
  // A string, not the array: an array is a new value on every render, and an effect that depends on one re-reads the
  // list forever.
  const openStageIntakeKey = openStageIntake.map((unit) => unit.unitId).join(',');
  const openUnit = stages.flatMap((stage) => stage.units).find((unit) => unit.unitId === openUnitId) ?? null;
  const openUnitStage = stages.find((stage) => stage.units.some((unit) => unit.unitId === openUnitId)) ?? null;
  const openUnitKey = openUnit ? `unit:${openUnit.unitId}` : null;

  // The members of whatever is open, read when it opens and re-read after every move.
  useEffect(() => {
    if (state.kind !== 'ready') return;
    if (panel === 'waiting' && openStageKey && openStageIntakeKey) {
      void loadList(openStageKey, openStageIntakeKey.split(','));
    }
    if (panel === 'units' && openUnitKey) {
      void loadList(openUnitKey, [openUnitKey.slice('unit:'.length)]);
    }
  }, [state, panel, openStageKey, openStageIntakeKey, openUnitKey, loadList]);

  // The record of moves, read when the panel is opened and after each move.
  useEffect(() => {
    if (panel !== 'moves') return;
    let alive = true;
    setMoves({ kind: 'loading' });
    void repo.moves(100).then((result) => {
      if (!alive) return;
      setMoves(result.ok ? { kind: 'ready', rows: result.moves } : { kind: 'failed' });
    }).catch(() => {
      if (alive) setMoves({ kind: 'failed' });
    });
    return () => {
      alive = false;
    };
  }, [panel, repo, version]);

  const sentence = (problem: MemberProblem): string => {
    const key = `members.distribution.problem.${problem.code}`;
    const params = { ...problem.params };
    const text = t(key, params);
    return text === key ? t('members.distribution.problem.unknown') : text;
  };

  const clearSelection = () => {
    setSelected([]);
    setSource(null);
    setTarget('');
  };

  const toggle = (id: string, selection: Selection) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((value) => value !== id);
      return [...prev, id];
    });
    setSource(selection);
    setProblem(null);
  };

  const toggleAll = (rows: MemberRow[], selection: Selection) => {
    setSelected((prev) => (prev.length === rows.length ? [] : rows.map((row) => row.memberId)));
    setSource(selection);
    setProblem(null);
  };

  const sourceStage = stages.find((stage) => stage.stageId === source?.stageId) ?? null;
  const targets = (sourceStage?.units ?? []).filter(
    (unit) => unit.active && !(source?.unitIds ?? []).includes(unit.unitId),
  );

  const runMove = async () => {
    if (!pending) return;
    setBusy(true);
    setProblem(null);
    const result = await repo.move(pending.ids, pending.unit.unitId);
    setBusy(false);
    setPending(null);
    if (!result.ok) {
      setProblem(sentence(result.problem));
      return;
    }
    const moved = result.outcome.moved;
    const unitName = name(pending.unit.unitNameAr, pending.unit.unitNameEn);
    setNotice(
      moved > 0
        ? `${t('members.distribution.done', { count: moved, unit: unitName })}${
            result.outcome.unchanged > 0
              ? ` ${t('members.distribution.unchanged', { count: result.outcome.unchanged })}`
              : ''
          }`
        : t('members.distribution.doneNone'),
    );
    clearSelection();
    setVersion((value) => value + 1);
  };

  const createIntake = async (stage: DistributionStage, sectionId: string) => {    setBusy(true);
    setProblem(null);
    const result = await repo.createIntakeUnit({
      stageId: stage.stageId,
      code: stage.intakeCode,
      sectionId,
      nameAr: t('members.distribution.intakeName', { stage: stage.nameAr }),
      nameEn: t('members.distribution.intakeNameEn', { stage: stage.nameEn }),
    });
    setBusy(false);
    if (!result.ok) {
      setProblem(sentence(result.problem));
      return;
    }
    setNotice(t('members.distribution.intakeCreated', { stage: name(stage.nameAr, stage.nameEn) }));
    setVersion((value) => value + 1);
  };

  // The waiting room is named by the person, not guessed from a code: the live organisation's unplaced members sit in
  // units it called `UN-ASHBAL` and the like, and a screen that only reads codes counted zero of them.
  const designate = async (stage: DistributionStage, unitId: string) => {
    setBusy(true);
    setProblem(null);
    const result = await repo.designateIntake(stage.stageId, unitId);
    setBusy(false);
    if (!result.ok) {
      setProblem(sentence(result.problem));
      return;
    }
    const unit = stage.units.find((candidate) => candidate.unitId === unitId);
    setNotice(t('members.distribution.intakeDesignated', {
      stage: name(stage.nameAr, stage.nameEn),
      unit: unit ? name(unit.unitNameAr, unit.unitNameEn) : '',
    }));
    setVersion((value) => value + 1);
  };

  const header = (
    <div className="ud-head">
      <div className="ud-head__text">
        <p className="ud-eyebrow">{t('members.distribution.eyebrow')}</p>
        <h1 className="ud-title">
          <span className="ud-title__gold">{t('members.distribution.title')}</span>
          <span className="ud-title__sub">{t('members.distribution.subtitle')}</span>
        </h1>
      </div>
      <Link className="as-btn ud-head__action" to={`${base}/members`}>
        <Users size={16} aria-hidden="true" /> {t('members.distribution.toRegistry')}
      </Link>
    </div>
  );

  const stateBlock = (reason: DistributionFailureReason) => {
    const key = `members.distribution.states.${reason}`;
    return (
      <div className={`as-state${reason === 'error' ? ' as-state--error' : ''}`}>
        <TriangleAlert aria-hidden="true" className="as-state__icon" />
        <div className="as-state__title">{t(key)}</div>
        {reason === 'no_session' || reason === 'forbidden' ? (
          <Link className="as-btn as-btn--primary" to="/login">{t('members.distribution.goToSignIn')}</Link>
        ) : null}
        {reason === 'error' || reason === 'forbidden' ? (
          <button className="as-btn" type="button" onClick={() => setAttempt((value) => value + 1)}>
            {t('members.distribution.retry')}
          </button>
        ) : null}
      </div>
    );
  };

  const picker = (key: string, selection: Selection) => {
    const list = lists[key];
    if (!list || list.kind === 'loading') return <p className="as-sm as-muted">{t('members.distribution.stage.loading')}</p>;
    if (list.kind === 'failed') return <p className="as-error-text">{t('members.distribution.stage.loadFailed')}</p>;
    if (list.rows.length === 0) return <p className="as-sm as-muted">{t('members.distribution.list.empty')}</p>;

    const all = selected.length === list.rows.length && list.rows.length > 0;
    return (
      <div className="ud-list">
        <div className="ud-list__bar">
          {list.total > list.rows.length ? (
            <span className="ud-list__total">
              {t('members.distribution.list.showing', {
                shown: formatNumber(list.rows.length),
                total: formatNumber(list.total),
              })}
            </span>
          ) : (
            <span className="ud-list__total" />
          )}
          {canMove ? (
            <button className="as-btn as-btn--sm" type="button" onClick={() => toggleAll(list.rows, selection)}>
              {all ? t('members.distribution.list.clearAll') : t('members.distribution.list.selectAll')}
            </button>
          ) : null}
        </div>
        <ul className="ud-list__rows">
          {list.rows.map((row) => (
            <li key={row.memberId} className={`ud-row${selected.includes(row.memberId) ? ' is-picked' : ''}`}>
              {canMove ? (
                <label className="ud-row__check">
                  <input
                    type="checkbox"
                    className="ud-row__box"
                    checked={selected.includes(row.memberId)}
                    onChange={() => toggle(row.memberId, selection)}
                    aria-label={t('members.distribution.list.selectOne', { name: name(row.nameAr, row.nameEn) })}
                  />
                </label>
              ) : null}
              <span className="ud-row__name">{name(row.nameAr, row.nameEn)}</span>
              <bdi dir="ltr" className="ud-row__code">{formatCode(row.scoutCode)}</bdi>
              <span className={`ud-row__status ud-row__status--${row.status}`}>
                {t(`members.status.${row.status}`)}
              </span>
              {/* The unit is on the stage header when the list is one unit's members; it is shown only when the list
                  spans more than one, which is the case for a stage whose sections each have an intake unit. */}
              {selection.unitIds.length > 1 ? (
                <span className="ud-row__unit">{name(row.unitNameAr, row.unitNameEn)}</span>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    );
  };

  if (state.kind === 'failed') {
    return (
      <>
        {header}
        {stateBlock(state.reason)}
      </>
    );
  }

  return (
    <>
      {header}

      <div className="ud-toolbar">
        <div className="ud-seg" role="group" aria-label={t('members.distribution.tabs.label')}>
          {(['waiting', 'units', 'moves'] as Panel[]).map((key) => (
            <button
              key={key}
              type="button"
              className="ud-seg__btn"
              aria-pressed={panel === key}
              onClick={() => {
                setPanel(key);
                clearSelection();
                setProblem(null);
                setNotice(null);
              }}
            >
              {t(`members.distribution.tabs.${key}`)}
            </button>
          ))}
        </div>
      </div>

      {notice ? <p className="ud-notice" role="status">{notice}</p> : null}
      {problem ? <p className="ud-problem" role="alert">{problem}</p> : null}

      {state.kind === 'loading' ? <SkeletonStack rows={4} label={t('members.distribution.states.loading')} /> : null}

      {state.kind === 'ready' && stages.length === 0 ? (
        <div className="as-state">
          <Inbox aria-hidden="true" className="as-state__icon" />
          <div className="as-state__title">{t('members.distribution.empty.title')}</div>
          {/* The structure screen is the administrative portal's, and only an account that governs may open it: the
              link is drawn from the same answer that screen's own gate reads. */}
          {capabilities.organization && (
            <Link className="as-btn as-btn--primary" to="/admin/organization">
              {t('members.distribution.empty.action')}
            </Link>
          )}
        </div>
      ) : null}

      {panel === 'waiting' && state.kind === 'ready' && stages.length > 0 ? (
        <div className="ud-stages">
          {stages.map((stage) => {
            const intake = stage.units.filter((unit) => unit.isIntake);
            const waiting = intake.reduce((sum, unit) => sum + unit.members, 0);
            const places = stage.units
              .filter((unit) => !unit.isIntake && unit.active)
              .reduce((sum, unit) => sum + Math.max(0, unit.capacityLeft), 0);
            const open = openStageId === stage.stageId;
            const key = `stage:${stage.stageId}`;
            const selection: Selection = {
              key,
              unitIds: intake.map((unit) => unit.unitId),
              stageId: stage.stageId,
              label: t('members.distribution.fromIntake', { stage: name(stage.nameAr, stage.nameEn) }),
            };
            const usedSections = [...new Map(stage.units.map((unit) => [unit.sectionId, unit.sectionNameAr])).entries()];
            const missing = usedSections.filter(([sectionId]) => !intake.some((unit) => unit.sectionId === sectionId));

            return (
              <article className={`ud-stage${open ? ' is-open' : ''}`} key={stage.stageId}>
                <button
                  type="button"
                  className="ud-stage__head"
                  aria-expanded={open}
                  onClick={() => {
                    setOpenStageId(open ? null : stage.stageId);
                    clearSelection();
                    setProblem(null);
                  }}
                >
                  <ChevronDown size={16} className="ud-stage__chev" aria-hidden="true" />
                  <span className="ud-stage__name">{name(stage.nameAr, stage.nameEn)}</span>
                  {/* With no waiting room the stage cannot say how many are waiting, and a zero here would read as an
                      answer. It asks for the room instead — the count follows once one is named. */}
                  <span className="ud-stage__count">
                    {intake.length === 0
                      ? t('members.distribution.stage.needIntake')
                      : t('members.distribution.waiting', { count: waiting })}
                  </span>
                  <span className="ud-stage__places">{t('members.distribution.places', { count: places })}</span>
                </button>

                {open ? (
                  <div className="ud-stage__body">
                    {intake.length === 0 ? (
                      <div className="ud-intake">
                        <p className="ud-intake__title">{t('members.distribution.stage.noIntake')}</p>
                        {canDesignate && stage.units.length > 0 ? (
                          <div className="ud-intake__form">
                            <label className="ud-field">
                              <span>{t('members.distribution.stage.designateIn')}</span>
                              <select
                                className="as-input ud-field__select"
                                value={choices[stage.stageId] ?? stage.units[0].unitId}
                                onChange={(event) =>
                                  setChoices((prev) => ({ ...prev, [stage.stageId]: event.target.value }))
                                }
                              >
                                {stage.units.map((unit) => (
                                  <option key={unit.unitId} value={unit.unitId}>
                                    {`${name(unit.unitNameAr, unit.unitNameEn)} · ${formatNumber(unit.members)}`}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <button
                              className="as-btn as-btn--primary"
                              type="button"
                              disabled={busy}
                              onClick={() => void designate(stage, choices[stage.stageId] ?? stage.units[0].unitId)}
                            >
                              {t('members.distribution.stage.designate')}
                            </button>
                          </div>
                        ) : null}
                        {canCreateUnit && missing.length > 0 ? (
                          <div className="ud-intake__form">
                            <label className="ud-field">
                              <span>{t('members.distribution.stage.createIn')}</span>
                              <select
                                className="as-input ud-field__select"
                                value={sections[stage.stageId] ?? missing[0][0]}
                                onChange={(event) =>
                                  setSections((prev) => ({ ...prev, [stage.stageId]: event.target.value }))
                                }
                              >
                                {missing.map(([sectionId, sectionName]) => (
                                  <option key={sectionId} value={sectionId}>{sectionName}</option>
                                ))}
                              </select>
                            </label>
                            <button
                              className="as-btn as-btn--primary"
                              type="button"
                              disabled={busy}
                              onClick={() => void createIntake(stage, sections[stage.stageId] ?? missing[0][0])}
                            >
                              {t('members.distribution.stage.createIntake')}
                            </button>
                          </div>
                        ) : null}
                        {/* The rule is on the screen, not only in the decision log: the person who creates the units is the
                            person who has to know that the code is what makes one an intake unit. */}
                        <p className="ud-intake__hint">{t('members.distribution.stage.intakeHint', { code: stage.intakeCode })}</p>
                        {!canCreateUnit ? (
                          <p className="ud-intake__hint">{t('members.distribution.stage.noCreatePermission')}</p>
                        ) : null}
                      </div>
                    ) : (
                      <>
                        {intake.some((unit) => unit.intakeDesignated) ? (
                          <p className="ud-intake__hint">
                            {t('members.distribution.stage.designatedHint', {
                              unit: name(intake[0].unitNameAr, intake[0].unitNameEn),
                            })}
                          </p>
                        ) : null}
                        {picker(key, selection)}
                      </>
                    )}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : null}

      {panel === 'units' && state.kind === 'ready' && stages.length > 0 ? (
        <div className="ud-units">
          <div className="ud-units__list">
            {stages.map((stage) => (
              <div className="ud-units__group" key={stage.stageId}>
                <p className="ud-units__stage">{name(stage.nameAr, stage.nameEn)}</p>
                {stage.units.length === 0 ? (
                  <p className="ud-units__none">{t('members.distribution.stage.noUnits')}</p>
                ) : null}
                {stage.units.map((unit) => (
                  <button
                    key={unit.unitId}
                    type="button"
                    className={`ud-unit${openUnitId === unit.unitId ? ' is-open' : ''}`}
                    aria-pressed={openUnitId === unit.unitId}
                    onClick={() => {
                      setOpenUnitId(unit.unitId);
                      clearSelection();
                      setProblem(null);
                    }}
                  >
                    <span className="ud-unit__name">{name(unit.unitNameAr, unit.unitNameEn)}</span>
                    {unit.isIntake ? (
                      <span className="as-badge as-badge--gold">{t('members.distribution.units.intakeBadge')}</span>
                    ) : null}
                    {unit.capacityLeft <= 0 ? (
                      <span className="as-badge as-badge--warning">{t('members.distribution.units.full')}</span>
                    ) : null}
                    <span className="ud-unit__nums" dir="ltr">
                      {formatNumber(unit.activeMembers)}/{formatNumber(unit.capacity)}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>

          <div className="ud-units__body">
            {openUnit && openUnitKey && openUnitStage ? (
              <>
                <div className="ud-units__head">
                  <h2 className="ud-units__title">{name(openUnit.unitNameAr, openUnit.unitNameEn)}</h2>
                  <span className="ud-units__meta">
                    {name(openUnitStage.nameAr, openUnitStage.nameEn)} · {openUnit.sectionNameAr} ·{' '}
                    <bdi dir="ltr">
                      {formatNumber(openUnit.activeMembers)}/{formatNumber(openUnit.capacity)}
                    </bdi>
                  </span>
                </div>
                {picker(openUnitKey, {
                  key: openUnitKey,
                  unitIds: [openUnit.unitId],
                  stageId: openUnitStage.stageId,
                  label: name(openUnit.unitNameAr, openUnit.unitNameEn),
                })}
              </>
            ) : (
              <p className="as-sm as-muted">{t('members.distribution.units.pick')}</p>
            )}
          </div>
        </div>
      ) : null}

      {panel === 'moves' ? (
        <section className="ud-moves">
          <div className="ud-moves__head">
            <h2 className="ud-moves__title">
              <History size={16} aria-hidden="true" /> {t('members.distribution.moves.title')}
            </h2>
            <p className="ud-moves__sub">{t('members.distribution.moves.sub')}</p>
          </div>
          {moves.kind === 'loading' ? <p className="as-sm as-muted">{t('members.distribution.moves.loading')}</p> : null}
          {moves.kind === 'failed' ? <p className="as-error-text">{t('members.distribution.moves.failed')}</p> : null}
          {moves.kind === 'ready' && moves.rows.length === 0 ? (
            <p className="as-sm as-muted">{t('members.distribution.moves.empty')}</p>
          ) : null}
          {moves.kind === 'ready' && moves.rows.length > 0 ? (
            <div className="ud-card">
              <table className="as-table ud-table">
                <thead>
                  <tr>
                    <th scope="col">{t('members.distribution.moves.time')}</th>
                    <th scope="col">{t('members.distribution.moves.actor')}</th>
                    <th scope="col">{t('members.distribution.moves.member')}</th>
                    <th scope="col">{t('members.distribution.moves.from')}</th>
                    <th scope="col">{t('members.distribution.moves.to')}</th>
                  </tr>
                </thead>
                <tbody>
                  {moves.rows.map((row) => (
                    <tr key={`${row.batch}:${row.memberId}`}>
                      <td className="ud-table__time">{formatDateTime(row.occurredAt, arabic ? 'ar' : 'en')}</td>
                      <td>{row.actorName ?? t('members.distribution.moves.unknownActor')}</td>
                      <td>
                        <span className="ud-table__member">
                          <span>{row.memberName}</span>
                          <bdi dir="ltr" className="ud-table__code">{formatCode(row.scoutCode)}</bdi>
                        </span>
                      </td>
                      <td>
                        <span className="ud-table__unit" title={row.fromUnitCode ?? undefined}>
                          <span>{row.fromUnit ?? '—'}</span>
                          {row.fromUnitCode && row.fromUnitCode !== row.fromUnit ? (
                            <bdi dir="ltr" className="ud-table__code">{row.fromUnitCode}</bdi>
                          ) : null}
                        </span>
                      </td>
                      <td>
                        <span className="ud-table__unit" title={row.toUnitCode ?? undefined}>
                          <span>{row.toUnit ?? '—'}</span>
                          {row.toUnitCode && row.toUnitCode !== row.toUnit ? (
                            <bdi dir="ltr" className="ud-table__code">{row.toUnitCode}</bdi>
                          ) : null}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      {canMove && selected.length > 0 && source && panel !== 'moves' ? (
        <div className="ud-bar" role="region" aria-label={t('members.distribution.bar.label')}>
          <span className="ud-bar__count">{t('members.distribution.selected', { count: selected.length })}</span>
          <label className="ud-bar__target">
            <span>{t('members.distribution.target.label')}</span>
            <select className="as-input ud-bar__select" value={target} onChange={(event) => setTarget(event.target.value)}>
              <option value="">{t('members.distribution.target.choose')}</option>
              {targets.map((unit) => (
                <option key={unit.unitId} value={unit.unitId}>
                  {name(unit.unitNameAr, unit.unitNameEn)}
                  {unit.isIntake ? ` · ${t('members.distribution.units.intakeBadge')}` : ''}
                  {` · ${formatNumber(unit.activeMembers)}/${formatNumber(unit.capacity)}`}
                </option>
              ))}
            </select>
          </label>
          <button
            className="as-btn as-btn--primary"
            type="button"
            disabled={!target || busy}
            onClick={() => {
              const unit = targets.find((candidate) => candidate.unitId === target);
              if (unit) setPending({ ids: selected, unit, from: source.label });
            }}
          >
            {t('members.distribution.move')}
          </button>
        </div>
      ) : null}

      {pending ? (
        <div className="ud-dialog" role="dialog" aria-modal="true" aria-labelledby="ud-dialog-title">
          <div className="ud-dialog__box">
            <h2 id="ud-dialog-title" className="ud-dialog__title">{t('members.distribution.dialog.title')}</h2>
            <p className="ud-dialog__body">
              {t('members.distribution.dialog.body', {
                count: pending.ids.length,
                from: pending.from,
                to: name(pending.unit.unitNameAr, pending.unit.unitNameEn),
              })}
            </p>
            <div className="ud-dialog__actions">
              <button className="as-btn" type="button" disabled={busy} onClick={() => setPending(null)}>
                {t('members.distribution.dialog.cancel')}
              </button>
              <button className="as-btn as-btn--primary" type="button" disabled={busy} onClick={() => void runMove()}>
                {busy ? t('members.distribution.dialog.busy') : t('members.distribution.dialog.confirm')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
