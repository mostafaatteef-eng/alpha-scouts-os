import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ClipboardList, TriangleAlert } from 'lucide-react';
import { formatCode } from '../../core/format';
import { getOrgRepository } from '../../core/org';
import { DateField } from '../components/DateField';
import './applications.css';
import {
  getEnrollmentRepository,
  type ApplicationInput,
  type ApplicationRow,
  type ApplicationStatus,
  type FailureReason,
} from '../../core/enrollment';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: FailureReason }
  | { kind: 'ready'; rows: ApplicationRow[] };

const EMPTY: ApplicationInput = {
  firstNameAr: '',
  lastNameAr: '',
  gender: 'male',
  birthDate: '',
  stageId: '',
  unitId: '',
  guardianName: '',
  guardianPhone: '',
  guardianRelation: 'father',
};

/**
 * Applications, counter entry and decisions.
 *
 * There is no public form and no anonymous endpoint: an application is recorded by a
 * signed-in user with the permission, and a decision calls the server function that writes
 * the decision record and issues the membership number. Nothing here writes a table.
 */
export function Applications() {
  const { t } = useTranslation();
  const repo = getEnrollmentRepository();
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [status, setStatus] = useState<ApplicationStatus | null>('submitted');
  const [reload, setReload] = useState(0);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [form, setForm] = useState<ApplicationInput>(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [options, setOptions] = useState<{ stages: { id: string; name: string }[]; units: { id: string; stageId: string; name: string }[] }>({
    stages: [],
    units: [],
  });

  // The stage and unit lists come from the organisation the user can see, so the form can
  // only offer units that exist. Empty lists mean the structure is not imported yet.
  useEffect(() => {
    let alive = true;
    void getOrgRepository().load().then((result) => {
      if (!alive || !result.ok) return;
      const stages = new Map<string, string>();
      const units: { id: string; stageId: string; name: string }[] = [];
      for (const row of result.snapshot.rows) {
        stages.set(row.stageId, row.stageNameAr);
        units.push({ id: row.unitId, stageId: row.stageId, name: row.unitNameAr });
      }
      setOptions({ stages: [...stages.entries()].map(([id, name]) => ({ id, name })), units });
    });
    return () => {
      alive = false;
    };
  }, []);

  const unitsForStage = options.units.filter((unit) => unit.stageId === form.stageId);

  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void repo.list(status).then((result) => {
      if (!alive) return;
      setState(result.ok ? { kind: 'ready', rows: result.rows } : { kind: 'failed', reason: result.reason });
    });
    return () => {
      alive = false;
    };
  }, [repo, status, reload]);

  async function decide(application: ApplicationRow, decision: 'approved' | 'rejected') {
    const result = await repo.decide(application.applicationId, decision, reasons[application.applicationId] ?? '');
    if (!result.ok) {
      setNotice({ tone: 'bad', text: t(result.messageKey) });
      return;
    }
    setNotice({
      tone: 'ok',
      text:
        result.membershipNumber
          ? t('applications.notice.approved', { number: result.membershipNumber })
          : t('applications.notice.rejected'),
    });
    setReload((n) => n + 1);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    const result = await repo.submit(form);
    setSubmitting(false);
    if (!result.ok) {
      setNotice({ tone: 'bad', text: t(result.messageKey) });
      return;
    }
    setNotice({ tone: 'ok', text: t('applications.notice.recorded', { reference: result.reference }) });
    setForm(EMPTY);
    setReload((n) => n + 1);
  }

  const header = (
    <div className="ap-head">
      <p className="ap-eyebrow">{t('applications.eyebrow')}</p>
      <h1 className="ap-title">
        <span className="ap-title__gold">{t('applications.title')}</span>
        <span className="ap-title__sub">{t('applications.subtitle')}</span>
      </h1>
      <svg className="ap-squiggle" viewBox="0 0 260 12" preserveAspectRatio="none" aria-hidden="true">
        <path
          d="M2 8C20 2 32 12 52 6s30-4 48 2 34 3 52-3 32 2 50 5 34 1 56-4"
          fill="none"
          stroke="var(--as-gold)"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.8"
        />
      </svg>
    </div>
  );

  if (state.kind === 'failed') {
    const key =
      state.reason === 'not_configured'
        ? 'applications.states.notConfigured'
        : state.reason === 'no_session'
          ? 'applications.states.noSession'
          : 'applications.states.error';
    return (
      <>
        {header}
        <div className={`as-state${state.reason === 'error' ? ' as-state--error' : ''}`}>
          <TriangleAlert aria-hidden="true" className="as-state__icon" />
          <div className="as-state__title">{t(key)}</div>
          <p className="as-state__body">{t(`${key}Body`)}</p>
          {state.reason === 'no_session' ? (
            <Link className="as-btn as-btn--primary" to="/login">
              {t('applications.states.goToSignIn')}
            </Link>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <>
      {header}

      {notice ? (
        <p className={notice.tone === 'ok' ? 'as-badge as-badge--success' : 'as-error-text'} data-testid="applications-notice">
          {notice.text}
        </p>
      ) : null}

      <div className="ap-chips" role="group" aria-label={t('applications.filterLabel')}>
        {[
          { key: 'submitted', label: 'applications.filters.pending' },
          { key: 'approved', label: 'applications.filters.approved' },
          { key: 'rejected', label: 'applications.filters.rejected' },
        ].map((filter) => (
          <button
            key={filter.key}
            type="button"
            className={`ap-chip${status === filter.key ? ' is-active' : ''}`}
            aria-pressed={status === filter.key}
            onClick={() => setStatus(filter.key as ApplicationStatus)}
          >
            {t(filter.label)}
          </button>
        ))}
        <button type="button" className={`ap-chip${status === null ? ' is-active' : ''}`} aria-pressed={status === null} onClick={() => setStatus(null)}>
          {t('applications.filters.all')}
        </button>
      </div>

      {state.kind === 'loading' ? (
        <p className="as-sm as-muted">{t('applications.states.loading')}</p>
      ) : state.rows.length === 0 ? (
        <div className="as-state">
          <ClipboardList aria-hidden="true" className="as-state__icon" />
          <div className="as-state__title">{t('applications.states.empty')}</div>
          <p className="as-state__body">{t('applications.states.emptyBody')}</p>
        </div>
      ) : (
        <div className="ap-list">
          {state.rows.map((application) => (
            <section className="ap-card" key={application.applicationId}>
              <div className="ap-card__head">
                <span className="ap-arch" aria-hidden="true">
                  {application.nameAr.trim().slice(0, 1)}
                </span>
                <div className="ap-card__id">
                  <h2 className="ap-card__name">{application.nameAr}</h2>
                  <bdi dir="ltr" className="ap-card__ref">{formatCode(application.reference)}</bdi>
                </div>
                <span className={`ap-status ap-status--${application.status}`}>
                  {t(`applications.status.${application.status}`)}
                </span>
              </div>
              <div className="ap-card__body">
                <p className="as-sm as-muted">
                  {t('applications.requested', {
                    stage: application.stageNameAr ?? t('applications.none'),
                    unit: application.unitNameAr ?? t('applications.none'),
                  })}
                </p>
                <p className="as-sm as-muted">
                  {application.guardianName} · <bdi dir="ltr">{application.guardianPhone}</bdi>
                </p>

                {application.decision ? (
                  <p className="as-sm">
                    {t('applications.decidedBy', {
                      who: application.decidedByName ?? t('applications.none'),
                      reason: application.decisionReason ?? '',
                    })}
                  </p>
                ) : (
                  <>
                    <label className="as-label" htmlFor={`reason-${application.applicationId}`}>
                      {t('applications.reasonLabel')}
                    </label>
                    <input
                      id={`reason-${application.applicationId}`}
                      className="as-input"
                      value={reasons[application.applicationId] ?? ''}
                      onChange={(event) =>
                        setReasons((current) => ({ ...current, [application.applicationId]: event.target.value }))
                      }
                    />
                    <div className="as-toolbar">
                      <button className="as-btn as-btn--primary" type="button" onClick={() => void decide(application, 'approved')}>
                        {t('applications.approve')}
                      </button>
                      <button className="as-btn as-btn--danger" type="button" onClick={() => void decide(application, 'rejected')}>
                        {t('applications.reject')}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      <section className="as-card">
        <div className="as-card__head">
          <h2 className="as-h2">{t('applications.form.title')}</h2>
          <span className="as-badge as-badge--plain">{t('applications.form.counterOnly')}</span>
        </div>
        <div className="as-card__body">
          <p className="as-sm as-muted">{t('applications.form.body')}</p>
          <form className="as-stack ap-form" onSubmit={(event) => void submit(event)}>
            <label className="as-label" htmlFor="first_name_ar">{t('applications.form.firstName')}</label>
            <input id="first_name_ar" className="as-input" required value={form.firstNameAr}
              onChange={(e) => setForm({ ...form, firstNameAr: e.target.value })} />
            <label className="as-label" htmlFor="last_name_ar">{t('applications.form.lastName')}</label>
            <input id="last_name_ar" className="as-input" required value={form.lastNameAr}
              onChange={(e) => setForm({ ...form, lastNameAr: e.target.value })} />
            <DateField
              mode="date"
              required
              id="birth_date"
              label={t('applications.form.birthDate')}
              value={form.birthDate}
              onChange={(next) => setForm({ ...form, birthDate: next })}
            />
            <label className="as-label" htmlFor="gender">{t('applications.form.gender')}</label>
            <select id="gender" className="as-input" value={form.gender}
              onChange={(e) => setForm({ ...form, gender: e.target.value as 'male' | 'female' })}>
              <option value="male">{t('applications.form.male')}</option>
              <option value="female">{t('applications.form.female')}</option>
            </select>
            <label className="as-label" htmlFor="stage">{t('applications.form.stage')}</label>
            <select id="stage" className="as-input" required value={form.stageId}
              onChange={(e) => setForm({ ...form, stageId: e.target.value, unitId: '' })}>
              <option value="">{t('applications.form.choose')}</option>
              {options.stages.map((stage) => (
                <option key={stage.id} value={stage.id}>{stage.name}</option>
              ))}
            </select>
            <label className="as-label" htmlFor="unit">{t('applications.form.unit')}</label>
            <select id="unit" className="as-input" required value={form.unitId}
              onChange={(e) => setForm({ ...form, unitId: e.target.value })}>
              <option value="">{t('applications.form.choose')}</option>
              {unitsForStage.map((unit) => (
                <option key={unit.id} value={unit.id}>{unit.name}</option>
              ))}
            </select>
            {options.stages.length === 0 ? (
              <p className="as-xs as-faint">{t('applications.form.noStructure')}</p>
            ) : null}
            <label className="as-label" htmlFor="guardian_name">{t('applications.form.guardianName')}</label>
            <input id="guardian_name" className="as-input" required value={form.guardianName}
              onChange={(e) => setForm({ ...form, guardianName: e.target.value })} />
            <label className="as-label" htmlFor="guardian_phone">{t('applications.form.guardianPhone')}</label>
            <input id="guardian_phone" className="as-input" required dir="ltr" value={form.guardianPhone}
              onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })} />
            <label className="as-label" htmlFor="guardian_relation">{t('applications.form.guardianRelation')}</label>
            <select id="guardian_relation" className="as-input" required value={form.guardianRelation}
              onChange={(e) => setForm({ ...form, guardianRelation: e.target.value })}>
              <option value="father">{t('applications.form.relations.father')}</option>
              <option value="mother">{t('applications.form.relations.mother')}</option>
              <option value="guardian">{t('applications.form.relations.guardian')}</option>
            </select>
            <button className="as-btn as-btn--primary" type="submit" disabled={submitting}>
              {submitting ? t('applications.form.saving') : t('applications.form.save')}
            </button>
          </form>
        </div>
      </section>
    </>
  );
}
