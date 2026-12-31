import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CalendarDays, ClipboardCheck, MapPin, Users, Wallet } from 'lucide-react';
import { formatDate, formatMoneyMinor, formatNumber } from '../../core/format';
import {
  getCampsRepository,
  type CampBudgetLine,
  type CampBudgetTotals,
  type CampBudgetInput,
  type CampEvaluation,
  type CampEvaluationInput,
  type CampHeader,
  type CampMove,
  type CampParticipant,
  type CampRisk,
  type CampRiskInput,
  type CampWorkflow,
} from '../../core/camps';
import { guard } from '../guard';
import { useAreaBase } from '../portalBase';
import './camps.css';

/**
 * One camp, in the four sections the owner asked for: risks, budget, the guardian's answer per participant, and the
 * evaluation after it.
 *
 * Three things this screen will not do:
 *
 *  * it never prints «الولي وافق» for an answer the administration took. The guardian portal has no consents screen, so
 *    every answer here was recorded by a person; the «طريقة التسجيل» column says «إداري» or «بوابة الولي» from the row
 *    itself (`recorded_channel`, 0319), and a row with no answer says «لسه» rather than «رافض».
 *  * it never shows an unknown as a zero: a budget line with no actual reads «مش معروف», and the totals say how many
 *    lines are still unknown instead of counting them as zero.
 *  * it never shows an evaluation before the camp has ended: the section says the evaluation is written after it, and
 *    shows one only if one exists.
 */

type Section<T> =
  | { kind: 'loading' }
  | { kind: 'ready'; data: T }
  | { kind: 'failed'; messageKey: string };

type Header =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | { kind: 'ready'; data: CampHeader };

const CONSENT_TONE: Record<string, string> = { granted: 'good', refused: 'bad', none: 'muted' };

export function CampDetail() {
  const { activityId = '' } = useParams();
  const { t, i18n } = useTranslation();
  const base = useAreaBase();
  const arabic = i18n.language !== 'en';
  const repo = getCampsRepository();

  const [header, setHeader] = useState<Header>({ kind: 'loading' });
  const [risks, setRisks] = useState<Section<CampRisk[]>>({ kind: 'loading' });
  const [budget, setBudget] = useState<Section<{ lines: CampBudgetLine[]; totals: CampBudgetTotals }>>({ kind: 'loading' });
  const [participants, setParticipants] = useState<Section<CampParticipant[]>>({ kind: 'loading' });
  const [evaluation, setEvaluation] = useState<Section<CampEvaluation | null>>({ kind: 'loading' });
  const [saving, setSaving] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [workflow, setWorkflow] = useState<Section<CampWorkflow>>({ kind: 'loading' });
  const [riskDraft, setRiskDraft] = useState({ hazard: '', likelihood: '3', severity: '3', mitigation: '' });
  const [budgetDraft, setBudgetDraft] = useState({ label: '', planned: '', actual: '', category: 'other' });
  const [evalDraft, setEvalDraft] = useState({ summary: '', worked: '', change: '', attendance: '', incidents: '' });
  const [notice, setNotice] = useState<string | null>(null);
  // Whether this reader may write the registers at all. The forms are drawn only when the answer is yes, so a level
  // that reads the camp (the assistant) is not shown controls the database would refuse.
  const [canWrite, setCanWrite] = useState(false);

  const readParticipants = useCallback(async () => {
    const result = await guard(
      () => repo.participants(activityId),
      () => setParticipants({ kind: 'failed', messageKey: 'camps.states.error' }),
    );
    if (!result) return;
    setParticipants(result.ok ? { kind: 'ready', data: result.data } : { kind: 'failed', messageKey: result.messageKey });
  }, [repo, activityId]);

  const read = useCallback(async () => {
    setHeader({ kind: 'loading' });
    const head = await guard(
      () => repo.detail(activityId),
      () => setHeader({ kind: 'failed', messageKey: 'camps.states.error' }),
    );
    if (head) setHeader(head.ok ? { kind: 'ready', data: head.data } : { kind: 'failed', messageKey: head.messageKey });

    const riskRead = await guard(() => repo.risks(activityId), () => setRisks({ kind: 'failed', messageKey: 'camps.states.error' }));
    if (riskRead) setRisks(riskRead.ok ? { kind: 'ready', data: riskRead.data } : { kind: 'failed', messageKey: riskRead.messageKey });

    const budgetRead = await guard(() => repo.budget(activityId), () => setBudget({ kind: 'failed', messageKey: 'camps.states.error' }));
    if (budgetRead) setBudget(budgetRead.ok ? { kind: 'ready', data: budgetRead.data } : { kind: 'failed', messageKey: budgetRead.messageKey });

    const evalRead = await guard(() => repo.evaluation(activityId), () => setEvaluation({ kind: 'failed', messageKey: 'camps.states.error' }));
    if (evalRead) setEvaluation(evalRead.ok ? { kind: 'ready', data: evalRead.data } : { kind: 'failed', messageKey: evalRead.messageKey });

    const writable = await guard(() => repo.canWrite(), () => setCanWrite(false));
    if (writable?.ok) setCanWrite(writable.data);

    // The moves this reader may make come from the published workflow (0052), not from a list kept in the screen.
    const flow = await guard(() => repo.workflow(activityId), () => setWorkflow({ kind: 'failed', messageKey: 'camps.states.error' }));
    if (flow) setWorkflow(flow.ok ? { kind: 'ready', data: flow.data } : { kind: 'failed', messageKey: flow.messageKey });
  }, [repo, activityId, readParticipants]);

  useEffect(() => {
    void read();
  }, [read]);

  // The participants are their own read, so a failing consent list does not blank the camp header.
  useEffect(() => {
    void readParticipants();
  }, [readParticipants]);

  const record = async (memberId: string, answer: 'granted' | 'refused') => {
    setSaving(memberId);
    setSaveError(null);
    const result = await guard(
      () => repo.recordConsent(activityId, memberId, answer),
      () => setSaveError('camps.consent.error'),
    );
    if (result && !result.ok) setSaveError(result.messageKey);
    if (result?.ok) await readParticipants();
    setSaving(null);
  };

  // Every write below goes through the product's own function: the screen composes a row and the database decides
  // whether this reader may write it, what it means, and who wrote it. Nothing here writes a status or a table.
  const addRisk = async () => {
    if (riskDraft.hazard.trim() === '' || riskDraft.mitigation.trim() === '') {
      setSaveError('camps.risks.form.needsBoth');
      return;
    }
    setSaving('risk');
    setSaveError(null);
    setNotice(null);
    const existing: CampRiskInput[] = risks.kind === 'ready'
      ? risks.data.map((risk) => ({
          hazardAr: risk.hazardAr,
          likelihood: risk.likelihood,
          severity: risk.severity,
          mitigationAr: risk.mitigationAr,
          reviewedOn: risk.reviewedOn,
        }))
      : [];
    const rows: CampRiskInput[] = [
      ...existing,
      {
        hazardAr: riskDraft.hazard.trim(),
        likelihood: Number(riskDraft.likelihood),
        severity: Number(riskDraft.severity),
        mitigationAr: riskDraft.mitigation.trim(),
        reviewedOn: null,
      },
    ];
    const result = await guard(() => repo.saveRisks(activityId, rows), () => setSaveError('camps.states.error'));
    if (result?.ok) {
      setRiskDraft({ hazard: '', likelihood: '3', severity: '3', mitigation: '' });
      setNotice('camps.risks.saved');
      await read();
    } else if (result) {
      setSaveError(result.messageKey);
    }
    setSaving(null);
  };

  const addBudgetLine = async () => {
    if (budgetDraft.label.trim() === '') {
      setSaveError('camps.budget.form.needsLabel');
      return;
    }
    setSaving('budget');
    setSaveError(null);
    setNotice(null);
    const existing: CampBudgetInput[] = budget.kind === 'ready'
      ? budget.data.lines.map((line) => ({
          category: line.category,
          labelAr: line.labelAr,
          plannedEgp: line.plannedEgp,
          actualEgp: line.actualEgp,
          note: line.note,
        }))
      : [];
    const rows: CampBudgetInput[] = [
      ...existing,
      {
        category: budgetDraft.category,
        labelAr: budgetDraft.label.trim(),
        plannedEgp: Number(budgetDraft.planned || '0'),
        // Empty means "not known yet", which the totals read as not counted — never as zero spent.
        actualEgp: budgetDraft.actual.trim() === '' ? null : Number(budgetDraft.actual),
        note: null,
      },
    ];
    const result = await guard(() => repo.saveBudget(activityId, rows), () => setSaveError('camps.states.error'));
    if (result?.ok) {
      setBudgetDraft({ label: '', planned: '', actual: '', category: 'other' });
      setNotice('camps.budget.saved');
      await read();
    } else if (result) {
      setSaveError(result.messageKey);
    }
    setSaving(null);
  };

  const saveEvaluation = async () => {
    if (evalDraft.summary.trim() === '') {
      setSaveError('camps.evaluation.form.needsSummary');
      return;
    }
    setSaving('evaluation');
    setSaveError(null);
    setNotice(null);
    const payload: CampEvaluationInput = {
      summaryAr: evalDraft.summary.trim(),
      whatWorkedAr: evalDraft.worked.trim() === '' ? null : evalDraft.worked.trim(),
      whatToChangeAr: evalDraft.change.trim() === '' ? null : evalDraft.change.trim(),
      attendanceCount: evalDraft.attendance.trim() === '' ? null : Number(evalDraft.attendance),
      incidentsCount: evalDraft.incidents.trim() === '' ? null : Number(evalDraft.incidents),
    };
    const result = await guard(() => repo.saveEvaluation(activityId, payload), () => setSaveError('camps.states.error'));
    if (result?.ok) {
      setEvalDraft({ summary: '', worked: '', change: '', attendance: '', incidents: '' });
      setNotice('camps.evaluation.saved');
      await read();
    } else if (result) {
      setSaveError(result.messageKey);
    }
    setSaving(null);
  };

  const move = async (target: CampMove) => {
    setSaving('move');
    setSaveError(null);
    setNotice(null);
    const result = await guard(() => repo.transition(activityId, target.to), () => setSaveError('camps.states.error'));
    if (result?.ok) {
      setNotice('camps.move.done');
      await read();
    } else if (result) {
      setSaveError(result.messageKey);
    }
    setSaving(null);
  };

  if (header.kind === 'loading') {
    return <div className="cp-page"><p className="cp-state">{t('camps.states.loading')}</p></div>;
  }

  if (header.kind === 'failed') {
    return (
      <div className="cp-page">
        <div className="cp-state cp-state--card">
          <p>{t(header.messageKey)}</p>
          <Link className="as-btn" to={`${base}/camps`}>{t('camps.back')}</Link>
        </div>
      </div>
    );
  }

  const camp = header.data;
  const ended = camp.endsAt ? new Date(camp.endsAt).getTime() < Date.now() : new Date(camp.startsAt).getTime() < Date.now();

  return (
    <div className="cp-page">
      <nav className="cp-crumbs">
        <Link to={`${base}/camps`}>{t('camps.title')}</Link>
      </nav>

      <header className="cp-head cp-head--camp">
        <h1 className="cp-title">{camp.titleAr}</h1>
        <p className="cp-hint">
          <span className="cp-inline">
            <CalendarDays size={14} aria-hidden="true" />
            <span dir="ltr">{formatDate(camp.startsAt, arabic ? 'ar' : 'en')}</span>
            {camp.endsAt && <span dir="ltr">— {formatDate(camp.endsAt, arabic ? 'ar' : 'en')}</span>}
          </span>
          {camp.location && (
            <span className="cp-inline">
              <MapPin size={14} aria-hidden="true" />
              {camp.location}
            </span>
          )}
          <span className="cp-inline">
            <Users size={14} aria-hidden="true" />
            <span dir="ltr">
              {formatNumber(camp.registered)}
              {camp.capacity !== null ? ` / ${formatNumber(camp.capacity)}` : ''}
            </span>
          </span>
        </p>
      </header>

      <div className="cp-campbar">
        <span className={`cp-pill is-${camp.status === 'open' ? 'good' : camp.status === 'approved' ? 'info' : 'muted'}`}>
          {t(`camps.status.${camp.status}`, { defaultValue: camp.status })}
        </span>
        {workflow.kind === 'ready' && workflow.data.moves.length > 0 && (
          <div className="cp-row__actions">
            {workflow.data.moves.map((m) => (
              <button
                key={m.to}
                type="button"
                className="as-btn as-btn--sm"
                disabled={saving === 'move'}
                onClick={() => void move(m)}
              >
                {m.labelAr || t(`camps.move.${m.to}`, { defaultValue: m.to })}
              </button>
            ))}
          </div>
        )}
        {/* The moves are the workflow's, never the screen's. From `approved` the published workflow has no next edge —
            the owner's decision of 31 Dec 2026 (DECISIONS.md, ADR-CAMP-03), so this line states the configuration
            instead of offering a button the database would refuse. */}
        {workflow.kind === 'ready' && workflow.data.published && workflow.data.moves.length === 0 && (
          <p className="cp-state__note">{t('camps.move.none')}</p>
        )}
        {workflow.kind === 'ready' && !workflow.data.published && (
          <p className="cp-state__note">{t('camps.move.unpublished')}</p>
        )}
      </div>
      {notice && <p className="cp-state cp-state--good">{t(notice)}</p>}
      {saveError && <p className="cp-state cp-state--warn">{t(saveError)}</p>}

      {/* ---------------------------------------------------------------- risks */}
      <section className="cp-section" aria-labelledby="camp-risks">
        <h2 className="cp-section__title" id="camp-risks">
          <AlertTriangle size={16} aria-hidden="true" /> {t('camps.risks.title')}
        </h2>
        {risks.kind === 'loading' && <p className="cp-state">{t('camps.states.loading')}</p>}
        {risks.kind === 'failed' && <p className="cp-state">{t(risks.messageKey)}</p>}
        {risks.kind === 'ready' && risks.data.length === 0 && <p className="cp-state__note">{t('camps.risks.empty')}</p>}
        {risks.kind === 'ready' && risks.data.length > 0 && (
          <ul className="cp-rows">
            {risks.data.map((risk) => (
              <li key={risk.id} className="cp-row">
                <div className="cp-row__head">
                  <span className="cp-row__name">{risk.hazardAr}</span>
                  <span className="cp-score" dir="ltr">
                    {formatNumber(risk.likelihood)} × {formatNumber(risk.severity)}
                  </span>
                </div>
                <p className="cp-row__body">{risk.mitigationAr}</p>
                <p className="cp-row__meta">
                  {risk.ownerName && <span>{t('camps.risks.owner')}: {risk.ownerName}</span>}
                  {risk.reviewedOn && (
                    <span>{t('camps.risks.reviewed')}: <span dir="ltr">{formatDate(risk.reviewedOn, arabic ? 'ar' : 'en')}</span></span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}

        {canWrite && (
        <form
          className="cp-form"
          onSubmit={(event) => {
            event.preventDefault();
            void addRisk();
          }}
        >
          <p className="cp-form__title">{t('camps.risks.form.title')}</p>
          <label className="cp-field">
            <span>{t('camps.risks.form.hazard')}</span>
            <input
              className="cp-input"
              value={riskDraft.hazard}
              onChange={(event) => setRiskDraft({ ...riskDraft, hazard: event.target.value })}
            />
          </label>
          <div className="cp-form__row">
            <label className="cp-field">
              <span>{t('camps.risks.form.likelihood')}</span>
              <select
                className="cp-input"
                value={riskDraft.likelihood}
                onChange={(event) => setRiskDraft({ ...riskDraft, likelihood: event.target.value })}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={String(n)}>{formatNumber(n)}</option>
                ))}
              </select>
            </label>
            <label className="cp-field">
              <span>{t('camps.risks.form.severity')}</span>
              <select
                className="cp-input"
                value={riskDraft.severity}
                onChange={(event) => setRiskDraft({ ...riskDraft, severity: event.target.value })}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={String(n)}>{formatNumber(n)}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="cp-field">
            <span>{t('camps.risks.form.mitigation')}</span>
            <input
              className="cp-input"
              value={riskDraft.mitigation}
              onChange={(event) => setRiskDraft({ ...riskDraft, mitigation: event.target.value })}
            />
          </label>
          <button type="submit" className="as-btn as-btn--sm" disabled={saving === 'risk'}>
            {t('camps.risks.form.add')}
          </button>
        </form>
        )}
      </section>

      {/* ---------------------------------------------------------------- budget */}
      <section className="cp-section" aria-labelledby="camp-budget">
        <h2 className="cp-section__title" id="camp-budget">
          <Wallet size={16} aria-hidden="true" /> {t('camps.budget.title')}
        </h2>
        {budget.kind === 'loading' && <p className="cp-state">{t('camps.states.loading')}</p>}
        {budget.kind === 'failed' && <p className="cp-state">{t(budget.messageKey)}</p>}
        {budget.kind === 'ready' && (
          <>
            <dl className="cp-totals">
              <div>
                <dt>{t('camps.budget.planned')}</dt>
                <dd dir="ltr">{formatMoneyMinor(Math.round(budget.data.totals.plannedEgp * 100))}</dd>
              </div>
              <div>
                <dt>{t('camps.budget.actual')}</dt>
                <dd dir="ltr">{formatMoneyMinor(Math.round(budget.data.totals.actualEgp * 100))}</dd>
              </div>
              <div>
                <dt>{t('camps.budget.difference')}</dt>
                <dd dir="ltr">{formatMoneyMinor(Math.round(budget.data.totals.remainingEgp * 100))}</dd>
              </div>
            </dl>
            {budget.data.totals.linesWithoutActual > 0 && (
              <p className="cp-state__note">
                {t('camps.budget.unknownLines', { count: budget.data.totals.linesWithoutActual })}
              </p>
            )}
            {budget.data.lines.length === 0 ? (
              <p className="cp-state__note">{t('camps.budget.empty')}</p>
            ) : (
              <ul className="cp-rows">
                {budget.data.lines.map((line) => (
                  <li key={line.id} className="cp-row cp-row--budget">
                    <span className="cp-row__name">{line.labelAr}</span>
                    <span className="cp-tag">{t(`camps.budget.category.${line.category}`, { defaultValue: line.category })}</span>
                    <span className="cp-amount" dir="ltr">{formatMoneyMinor(Math.round(line.plannedEgp * 100))}</span>
                    <span className="cp-amount cp-amount--actual" dir="ltr">
                      {line.actualEgp === null ? t('camps.budget.unknown') : formatMoneyMinor(Math.round(line.actualEgp * 100))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {canWrite && (
        <form
          className="cp-form"
          onSubmit={(event) => {
            event.preventDefault();
            void addBudgetLine();
          }}
        >
          <p className="cp-form__title">{t('camps.budget.form.title')}</p>
          <label className="cp-field">
            <span>{t('camps.budget.form.label')}</span>
            <input
              className="cp-input"
              value={budgetDraft.label}
              onChange={(event) => setBudgetDraft({ ...budgetDraft, label: event.target.value })}
            />
          </label>
          <div className="cp-form__row">
            <label className="cp-field">
              <span>{t('camps.budget.form.planned')}</span>
              <input
                className="cp-input"
                dir="ltr"
                inputMode="decimal"
                value={budgetDraft.planned}
                onChange={(event) => setBudgetDraft({ ...budgetDraft, planned: event.target.value })}
              />
            </label>
            <label className="cp-field">
              <span>{t('camps.budget.form.actual')}</span>
              <input
                className="cp-input"
                dir="ltr"
                inputMode="decimal"
                value={budgetDraft.actual}
                onChange={(event) => setBudgetDraft({ ...budgetDraft, actual: event.target.value })}
              />
            </label>
          </div>
          <label className="cp-field">
            <span>{t('camps.budget.form.category')}</span>
            <select
              className="cp-input"
              value={budgetDraft.category}
              onChange={(event) => setBudgetDraft({ ...budgetDraft, category: event.target.value })}
            >
              {['other', 'transport', 'food', 'equipment', 'fees'].map((c) => (
                <option key={c} value={c}>{t(`camps.budget.category.${c}`, { defaultValue: c })}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="as-btn as-btn--sm" disabled={saving === 'budget'}>
            {t('camps.budget.form.add')}
          </button>
        </form>
        )}
      </section>

      {/* ---------------------------------------------------------------- guardian consent */}
      <section className="cp-section" aria-labelledby="camp-consents">
        <h2 className="cp-section__title" id="camp-consents">
          <ClipboardCheck size={16} aria-hidden="true" /> {t('camps.consent.title')}
        </h2>
        <p className="cp-section__note">{t('camps.consent.note')}</p>
        {participants.kind === 'loading' && <p className="cp-state">{t('camps.states.loading')}</p>}
        {participants.kind === 'failed' && <p className="cp-state">{t(participants.messageKey)}</p>}
        {participants.kind === 'ready' && participants.data.length === 0 && (
          <p className="cp-state__note">{t('camps.consent.empty')}</p>
        )}
        {participants.kind === 'ready' && participants.data.length > 0 && (
          <ul className="cp-rows">
            {participants.data.map((person) => (
              <li key={person.memberId} className="cp-row cp-row--consent">
                <div className="cp-row__head">
                  <span className="cp-row__name">{person.name}</span>
                  <span className="cp-code" dir="ltr">{person.scoutCode}</span>
                  <span className={`cp-pill is-${CONSENT_TONE[person.consentStatus] ?? 'muted'}`}>
                    {t(`camps.consent.state.${person.consentStatus}`)}
                  </span>
                </div>
                <p className="cp-row__meta">
                  <span>
                    {t('camps.consent.channel')}:{' '}
                    {person.recordedChannel === 'staff'
                      ? t('camps.consent.channelStaff')
                      : person.recordedChannel === 'guardian_portal'
                        ? t('camps.consent.channelPortal')
                        : t('camps.consent.channelNone')}
                  </span>
                  {person.answeredAt && (
                    <span>
                      {t('camps.consent.answered')}:{' '}
                      <span dir="ltr">{formatDate(person.answeredAt, arabic ? 'ar' : 'en')}</span>
                    </span>
                  )}
                </p>
                <div className="cp-row__actions">
                  <button
                    type="button"
                    className="as-btn as-btn--sm"
                    disabled={saving === person.memberId}
                    onClick={() => void record(person.memberId, 'granted')}
                  >
                    {t('camps.consent.recordGranted')}
                  </button>
                  <button
                    type="button"
                    className="as-btn as-btn--sm"
                    disabled={saving === person.memberId}
                    onClick={() => void record(person.memberId, 'refused')}
                  >
                    {t('camps.consent.recordRefused')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---------------------------------------------------------------- evaluation */}
      <section className="cp-section" aria-labelledby="camp-evaluation">
        <h2 className="cp-section__title" id="camp-evaluation">
          <ClipboardCheck size={16} aria-hidden="true" /> {t('camps.evaluation.title')}
        </h2>
        {evaluation.kind === 'loading' && <p className="cp-state">{t('camps.states.loading')}</p>}
        {evaluation.kind === 'failed' && <p className="cp-state">{t(evaluation.messageKey)}</p>}
        {evaluation.kind === 'ready' && evaluation.data === null && (
          <p className="cp-state__note">{ended ? t('camps.evaluation.missing') : t('camps.evaluation.after')}</p>
        )}
        {evaluation.kind === 'ready' && evaluation.data !== null && (
          <div className="cp-evaluation">
            <p className="cp-row__body">{evaluation.data.summaryAr}</p>
            {evaluation.data.whatWorkedAr && (
              <p className="cp-row__body">
                <strong>{t('camps.evaluation.worked')}: </strong>
                {evaluation.data.whatWorkedAr}
              </p>
            )}
            {evaluation.data.whatToChangeAr && (
              <p className="cp-row__body">
                <strong>{t('camps.evaluation.change')}: </strong>
                {evaluation.data.whatToChangeAr}
              </p>
            )}
            <p className="cp-row__meta">
              {evaluation.data.attendanceCount !== null && (
                <span>{t('camps.evaluation.attendance')}: <span dir="ltr">{formatNumber(evaluation.data.attendanceCount)}</span></span>
              )}
              {evaluation.data.incidentsCount !== null && (
                <span>{t('camps.evaluation.incidents')}: <span dir="ltr">{formatNumber(evaluation.data.incidentsCount)}</span></span>
              )}
              <span>
                {t('camps.evaluation.writtenBy')}:{' '}
                {evaluation.data.evaluatedByName ?? '—'} ·{' '}
                <span dir="ltr">{formatDate(evaluation.data.evaluatedOn, arabic ? 'ar' : 'en')}</span>
              </span>
            </p>
          </div>
        )}

        {canWrite && (
        <form
          className="cp-form"
          onSubmit={(event) => {
            event.preventDefault();
            void saveEvaluation();
          }}
        >
          <p className="cp-form__title">{t('camps.evaluation.form.title')}</p>
          <label className="cp-field">
            <span>{t('camps.evaluation.form.summary')}</span>
            <textarea
              className="cp-input"
              rows={3}
              value={evalDraft.summary}
              onChange={(event) => setEvalDraft({ ...evalDraft, summary: event.target.value })}
            />
          </label>
          <label className="cp-field">
            <span>{t('camps.evaluation.form.worked')}</span>
            <input
              className="cp-input"
              value={evalDraft.worked}
              onChange={(event) => setEvalDraft({ ...evalDraft, worked: event.target.value })}
            />
          </label>
          <label className="cp-field">
            <span>{t('camps.evaluation.form.change')}</span>
            <input
              className="cp-input"
              value={evalDraft.change}
              onChange={(event) => setEvalDraft({ ...evalDraft, change: event.target.value })}
            />
          </label>
          <div className="cp-form__row">
            <label className="cp-field">
              <span>{t('camps.evaluation.form.attendance')}</span>
              <input
                className="cp-input"
                dir="ltr"
                inputMode="numeric"
                value={evalDraft.attendance}
                onChange={(event) => setEvalDraft({ ...evalDraft, attendance: event.target.value })}
              />
            </label>
            <label className="cp-field">
              <span>{t('camps.evaluation.form.incidents')}</span>
              <input
                className="cp-input"
                dir="ltr"
                inputMode="numeric"
                value={evalDraft.incidents}
                onChange={(event) => setEvalDraft({ ...evalDraft, incidents: event.target.value })}
              />
            </label>
          </div>
          <button type="submit" className="as-btn as-btn--sm" disabled={saving === 'evaluation'}>
            {t('camps.evaluation.form.save')}
          </button>
        </form>
        )}
      </section>
    </div>
  );
}
