import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, HeartPulse, Lock, Save } from 'lucide-react';
import {
  BLOOD_TYPES,
  RECORD_PROBLEM_FIELD,
  getHealthRepository,
  type HealthCapabilities,
  type HealthProblem,
  type HealthRecord,
  type HealthRecordInput,
  type IncidentRow,
} from '../../core/health';
import { formatDate, formatNumber } from '../../core/format';
import './health.css';

/**
 * One member's medical record (M17).
 *
 * The only screen in the product that shows a medical value. It is reached from the member's own file and from the
 * coverage alert — never from a list — and the server refuses it to an account without `health.view` at that member's
 * unit. Every time this screen opens, the read is written to the audit trail; the line under the form says so, because
 * a person typing a child's allergy should know the record of who read it exists.
 *
 * A field that was never recorded reads «مش مسجل», not a zero and not an empty box: "no allergy recorded" and "no
 * allergies" are different facts about a child, and the screen must not blur them.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; caps: HealthCapabilities; record: HealthRecord; incidents: IncidentRow[] };

const fromRecord = (record: HealthRecord): HealthRecordInput => ({
  blood_type: record.bloodType ?? '',
  allergies: record.allergies ?? '',
  conditions: record.conditions ?? '',
  medication: record.medication ?? '',
  emergency_contact_name: record.emergencyContactName ?? '',
  emergency_contact_phone: record.emergencyContactPhone ?? '',
});

export function MemberHealth() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const { memberId = '' } = useParams();
  const repo = getHealthRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [values, setValues] = useState<HealthRecordInput | null>(null);
  const [saved, setSaved] = useState<HealthRecordInput | null>(null);
  const [problem, setProblem] = useState<HealthProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'health.states.not_configured', reason: 'not_configured' });
      return;
    }
    const answers = await guard(() => Promise.all([repo.capabilities(), repo.record(memberId)]), () => setLoad({ kind: 'failed', messageKey: 'health.states.error', reason: 'error' }));
    if (!answers) return;
    const [caps, record] = answers;
    if (!caps.ok) {
      setLoad({ kind: 'failed', messageKey: caps.messageKey, reason: caps.reason });
      return;
    }
    if (!record.ok) {
      setLoad({ kind: 'failed', messageKey: record.messageKey, reason: record.reason });
      return;
    }
    const incidents = await guard(() => repo.incidents(memberId, null), () => setLoad({ kind: 'failed', messageKey: 'health.states.error', reason: 'error' }));
    if (!incidents) return;
    const next = fromRecord(record.data);
    setValues(next);
    setSaved(next);
    setLoad({
      kind: 'ready',
      caps: caps.data,
      record: record.data,
      incidents: incidents.ok ? incidents.data : [],
    });
  }, [repo, memberId]);

  useEffect(() => {
    void read();
  }, [read]);

  const sentence = (given: HealthProblem) => {
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(given.params ?? {})) params[key] = value;
    const text = t(`health.problem.${given.code}`, params);
    return text === `health.problem.${given.code}` ? given.code : text;
  };

  const name = (first: string, last: string, firstEn: string | null, lastEn: string | null) =>
    arabic ? `${last} ${first}`.trim() : `${firstEn ?? first} ${lastEn ?? last}`.trim();

  const set = (key: keyof HealthRecordInput, value: string) => {
    setValues((current) => (current ? { ...current, [key]: value } : current));
    setProblem(null);
    setNotice(null);
  };

  const dirty = Boolean(values && saved && (Object.keys(values) as (keyof HealthRecordInput)[]).some((key) => values[key] !== saved[key]));

  const submit = async () => {
    if (!values) return;
    setBusy(true);
    setProblem(null);
    const result = await repo.saveRecord(memberId, values);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    const next = fromRecord(result.data);
    setValues(next);
    setSaved(next);
    setNotice(t('health.record.saved'));
    setLoad((current) => (current.kind === 'ready' ? { ...current, record: result.data } : current));
  };

  if (load.kind === 'loading') return <p className="hs-state">{t('health.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="hs-page">
        <h1 className="hs-title">{t(load.messageKey)}</h1>
        {load.reason === 'no_session' ? (
          <Link className="hs-button" to="/login">
            {t('health.states.goToSignIn')}
          </Link>
        ) : (
          <button type="button" className="hs-button hs-button--quiet" onClick={() => void read()}>
            {t('health.states.retry')}
          </button>
        )}
      </div>
    );
  }

  const { caps, record, incidents } = load;
  const member = record.member;
  const fieldProblem = (key: keyof HealthRecordInput) =>
    problem && RECORD_PROBLEM_FIELD[problem.code] === key ? sentence(problem) : null;
  const general = problem && !RECORD_PROBLEM_FIELD[problem.code] ? sentence(problem) : null;

  return (
    <div className="hs-page">
      <header className="hs-head">
        <div>
          <p className="hs-eyebrow">{t('health.eyebrow')}</p>
          <h1 className="hs-title">
            <HeartPulse size={22} aria-hidden="true" /> {t('health.record.title')}
          </h1>
          <p className="hs-sub">
            {name(member.firstNameAr, member.lastNameAr, member.firstNameEn, member.lastNameEn)} · {member.scoutCode} ·{' '}
            {member.stageNameAr} · {member.unitNameAr}
          </p>
        </div>
        <Link className="hs-link" to="/admin/health">
          <ArrowRight size={15} aria-hidden="true" /> {t('health.backToIncidents')}
        </Link>
      </header>

      {notice ? <p className="hs-notice" role="status">{notice}</p> : null}
      {general ? <p className="hs-problem" role="alert">{general}</p> : null}
      {!record.recorded ? <p className="hs-hint">{t('health.record.empty')}</p> : null}

      <section className="hs-card" aria-label={t('health.record.title')}>
        <div className="hs-card__head">
          <h2 className="hs-card__title">{t('health.record.formTitle')}</h2>
          <span className="hs-card__count">
            {record.updatedAt ? t('health.record.updatedAt', { date: formatDate(record.updatedAt, arabic ? 'ar' : 'en') }) : ''}
          </span>
        </div>

        <div className="hs-toolbar">
          <label className="hs-field">
            <span>{t('health.record.bloodType')}</span>
            <select
              className="hs-field__input"
              // A blood type is a code, not a sentence: in an RTL field `O+` would be drawn as `+O`.
              dir="ltr"
              value={values?.blood_type ?? ''}
              disabled={!caps.write}
              onChange={(event) => set('blood_type', event.target.value)}
            >
              <option value="">{t('health.record.notRecorded')}</option>
              {BLOOD_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="hs-field hs-field--wide">
            <span>{t('health.record.emergencyContactName')}</span>
            <input
              className="hs-field__input"
              value={values?.emergency_contact_name ?? ''}
              disabled={!caps.write}
              onChange={(event) => set('emergency_contact_name', event.target.value)}
              autoComplete="off"
            />
          </label>
          <label className="hs-field">
            <span>{t('health.record.emergencyContactPhone')}</span>
            <input
              className="hs-field__input"
              // A phone number is digits, read left to right: inside an RTL field its groups are drawn in reverse.
              dir="ltr"
              inputMode="tel"
              value={values?.emergency_contact_phone ?? ''}
              disabled={!caps.write}
              onChange={(event) => set('emergency_contact_phone', event.target.value)}
              placeholder={t('health.record.emergencyContactHint')}
              autoComplete="off"
            />
          </label>
        </div>
        <p className="hs-field__problem" role={fieldProblem('blood_type') || fieldProblem('emergency_contact_phone') ? 'alert' : undefined}>
          {fieldProblem('blood_type') ?? fieldProblem('emergency_contact_phone') ?? '\u00a0'}
        </p>

        <label className="hs-field">
          <span>{t('health.record.allergies')}</span>
          <textarea
            className="hs-textarea"
            value={values?.allergies ?? ''}
            disabled={!caps.write}
            onChange={(event) => set('allergies', event.target.value)}
          />
        </label>
        <label className="hs-field">
          <span>{t('health.record.conditions')}</span>
          <textarea
            className="hs-textarea"
            value={values?.conditions ?? ''}
            disabled={!caps.write}
            onChange={(event) => set('conditions', event.target.value)}
          />
        </label>
        <label className="hs-field">
          <span>{t('health.record.medication')}</span>
          <textarea
            className="hs-textarea"
            value={values?.medication ?? ''}
            disabled={!caps.write}
            onChange={(event) => set('medication', event.target.value)}
          />
        </label>

        {caps.write ? (
          <div className="hs-toolbar">
            <button type="button" className="hs-button" onClick={() => void submit()} disabled={busy || !dirty}>
              <Save size={15} aria-hidden="true" /> {t('health.record.save')}
            </button>
            {!dirty ? <span className="hs-hint">{t('health.record.noChanges')}</span> : null}
          </div>
        ) : (
          <p className="hs-hint">{t('health.record.readOnly')}</p>
        )}

        <p className="hs-hint">
          <Lock size={12} aria-hidden="true" /> {t('health.record.encryptionHint')}
        </p>
      </section>

      <section className="hs-card">
        <div className="hs-card__head">
          <h2 className="hs-card__title">{t('health.record.incidents')}</h2>
          <span className="hs-card__count">{formatNumber(incidents.length)}</span>
        </div>
        {incidents.length === 0 ? (
          <p className="hs-empty">{t('health.record.incidentsEmpty')}</p>
        ) : (
          <ul className="hs-list">
            {incidents.map((incident) => (
              <li key={incident.id} className="hs-item">
                <div className="hs-item__top">
                  <span className={`hs-chip hs-chip--${incident.kindCode}`}>
                    {arabic ? incident.kindNameAr : incident.kindNameEn}
                  </span>
                  <span className="hs-item__meta">{formatDate(incident.occurredOn, arabic ? 'ar' : 'en')}</span>
                </div>
                <p className="hs-item__body">{incident.description}</p>
                {incident.actionTaken ? (
                  <p className="hs-item__body">
                    <span className="hs-item__label">{t('health.list.action')}</span> {incident.actionTaken}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

    </div>
  );
}
