import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CalendarDays, ClipboardCheck, MapPin, Users, Wallet } from 'lucide-react';
import { formatDate, formatMoneyMinor, formatNumber } from '../../core/format';
import {
  getCampsRepository,
  type CampBudgetLine,
  type CampBudgetTotals,
  type CampEvaluation,
  type CampHeader,
  type CampParticipant,
  type CampRisk,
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
                {t('camps.budget.unknownLines', { count: formatNumber(budget.data.totals.linesWithoutActual) })}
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
      </section>

      {/* ---------------------------------------------------------------- guardian consent */}
      <section className="cp-section" aria-labelledby="camp-consents">
        <h2 className="cp-section__title" id="camp-consents">
          <ClipboardCheck size={16} aria-hidden="true" /> {t('camps.consent.title')}
        </h2>
        <p className="cp-section__note">{t('camps.consent.note')}</p>
        {saveError && <p className="cp-state cp-state--warn">{t(saveError)}</p>}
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
      </section>
    </div>
  );
}
