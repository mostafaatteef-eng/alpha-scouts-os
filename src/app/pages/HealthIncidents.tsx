import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarPlus, HeartPulse, Search, TriangleAlert } from 'lucide-react';
import { DateField } from '../components/DateField';
import {
  INCIDENT_PROBLEM_FIELD,
  getHealthRepository,
  type Coverage,
  type HealthCapabilities,
  type HealthProblem,
  type IncidentInput,
  type IncidentKind,
  type IncidentRow,
  type MemberChoice,
} from '../../core/health';
import { formatDate, formatNumber } from '../../core/format';
import './health.css';

/**
 * The incident register (M17).
 *
 * The register is the module's working screen: what happened, to whom, what was done and who reported it. It is also
 * the only way an incident is written, so the form is on this screen rather than on a page of its own — a leader who
 * has just dealt with an injury records it while they still remember it.
 *
 * Two things this screen will not do:
 *  * it will not count anything itself. The incidents are the server's list; the coverage number above it is the
 *    server's own count, and when that call fails the screen says «مش معروف» rather than showing a zero;
 *  * it will not offer a control the account cannot use. `app.health_capabilities()` decides whether the form exists
 *    at all, and the write function asks the same question again when the button is pressed.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | {
      kind: 'ready';
      caps: HealthCapabilities;
      kinds: IncidentKind[];
      incidents: IncidentRow[];
      coverage: Coverage | null;
    };

const EMPTY_FORM = { kind_code: '', occurred_on: '', description: '', action_taken: '' };

export function HealthIncidents() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getHealthRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [kindFilter, setKindFilter] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [chosen, setChosen] = useState<MemberChoice | null>(null);
  const [query, setQuery] = useState('');
  const [choices, setChoices] = useState<MemberChoice[]>([]);
  const [problem, setProblem] = useState<HealthProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const read = useCallback(async () => {
    const answers = await guard(() => Promise.all([
      repo.capabilities(),
      repo.kinds(),
      repo.incidents(null, kindFilter),
      repo.coverage(),
    ]), () => setLoad({ kind: 'failed', messageKey: 'health.states.error', reason: 'error' }));
    if (!answers) return;
    const [caps, kinds, incidents, coverage] = answers;
    if (!caps.ok) {
      setLoad({ kind: 'failed', messageKey: caps.messageKey, reason: caps.reason });
      return;
    }
    if (!incidents.ok) {
      setLoad({ kind: 'failed', messageKey: incidents.messageKey, reason: incidents.reason });
      return;
    }
    setLoad({
      kind: 'ready',
      caps: caps.data,
      kinds: kinds.ok ? kinds.data : [],
      incidents: incidents.data,
      coverage: coverage.ok ? coverage.data : null,
    });
  }, [repo, kindFilter]);

  useEffect(() => {
    void read();
  }, [read]);

  const search = useCallback(async () => {
    const result = await repo.members(query);
    setChoices(result.ok ? result.data : []);
  }, [repo, query]);

  useEffect(() => {
    if (!formOpen) return;
    void search();
    // The first list is the first fifty members; the field narrows it. Re-run only when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formOpen]);

  const sentence = (given: HealthProblem) => {
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(given.params ?? {})) params[key] = value;
    const text = t(`health.problem.${given.code}`, params);
    return text === `health.problem.${given.code}` ? given.code : text;
  };

  const name = (first: string, last: string, firstEn: string | null, lastEn: string | null) =>
    arabic ? `${last} ${first}`.trim() : `${firstEn ?? first} ${lastEn ?? last}`.trim();

  const kinds = useMemo(() => (load.kind === 'ready' ? load.kinds : []), [load]);

  const submit = async () => {
    if (!chosen) {
      setProblem({ code: 'incident_member_required', params: {} });
      return;
    }
    setBusy(true);
    setProblem(null);
    const input: IncidentInput = {
      member_id: chosen.memberId,
      kind_code: form.kind_code,
      occurred_on: form.occurred_on,
      description: form.description,
      action_taken: form.action_taken,
    };
    const result = await repo.recordIncident(input);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setNotice(t('health.form.saved', { name: name(chosen.firstNameAr, chosen.lastNameAr, chosen.firstNameEn, chosen.lastNameEn) }));
    setForm(EMPTY_FORM);
    setChosen(null);
    setQuery('');
    setFormOpen(false);
    await read();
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

  const { caps, incidents, coverage } = load;
  const fieldProblem = (key: keyof typeof EMPTY_FORM | 'member_id') =>
    problem && INCIDENT_PROBLEM_FIELD[problem.code] === key ? sentence(problem) : null;
  const general = problem && !INCIDENT_PROBLEM_FIELD[problem.code] ? sentence(problem) : null;

  return (
    <div className="hs-page">
      <header className="hs-head">
        <div>
          <p className="hs-eyebrow">{t('health.eyebrow')}</p>
          <h1 className="hs-title">
            <HeartPulse size={22} aria-hidden="true" /> {t('health.title')}
          </h1>
          <p className="hs-sub">{t('health.subtitle')}</p>
        </div>
        {caps.report ? (
          <button
            type="button"
            className="hs-button"
            onClick={() => {
              setFormOpen(!formOpen);
              setProblem(null);
              setNotice(null);
            }}
            aria-expanded={formOpen}
          >
            <CalendarPlus size={16} aria-hidden="true" /> {t('health.form.title')}
          </button>
        ) : null}
      </header>

      {notice ? <p className="hs-notice" role="status">{notice}</p> : null}
      {general ? <p className="hs-problem" role="alert">{general}</p> : null}

      <dl className="hs-summary">
        <div className="hs-summary__cell">
          <dt>{t('health.summary.incidents')}</dt>
          <dd>{formatNumber(incidents.length)}</dd>
        </div>
        <div className={`hs-summary__cell${coverage && coverage.missing > 0 ? ' is-attention' : ''}${coverage ? '' : ' is-unknown'}`}>
          <dt>{t('health.summary.missing')}</dt>
          <dd>{coverage ? formatNumber(coverage.missing) : t('health.summary.unknown')}</dd>
        </div>
        <div className={`hs-summary__cell${coverage ? '' : ' is-unknown'}`}>
          <dt>{t('health.summary.withRecord')}</dt>
          <dd>{coverage ? formatNumber(coverage.withRecord) : t('health.summary.unknown')}</dd>
        </div>
      </dl>

      {coverage && coverage.missing > 0 ? (
        <p className="hs-hint">
          <TriangleAlert size={13} aria-hidden="true" />{' '}
          <Link className="hs-link" to="/admin/health/coverage">
            {t('health.summary.missingLink')}
          </Link>
        </p>
      ) : null}

      {formOpen && caps.report ? (
        <section className="hs-card" aria-label={t('health.form.title')}>
          <div className="hs-card__head">
            <h2 className="hs-card__title">{t('health.form.title')}</h2>
            <span className="hs-card__count">{t('health.form.subtitle')}</span>
          </div>

          <div className="hs-toolbar">
            <label className="hs-field hs-field--wide">
              <span>{t('health.form.member')}</span>
              <input
                className="hs-field__input"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('health.form.searchMember')}
                autoComplete="off"
              />
            </label>
            <button type="button" className="hs-button hs-button--quiet" onClick={() => void search()}>
              <Search size={15} aria-hidden="true" /> {t('health.form.search')}
            </button>
          </div>
          <p className="hs-field__problem" role={fieldProblem('member_id') ? 'alert' : undefined}>
            {fieldProblem('member_id') ?? '\u00a0'}
          </p>

          {chosen ? (
            <p className="hs-notice">
              {t('health.form.chosen', { name: name(chosen.firstNameAr, chosen.lastNameAr, chosen.firstNameEn, chosen.lastNameEn) })}
              <button
                type="button"
                className="hs-button hs-button--quiet hs-button--inline"
                onClick={() => setChosen(null)}
              >
                {t('health.form.change')}
              </button>
            </p>
          ) : choices.length === 0 ? (
            <p className="hs-empty">{t('health.form.noResults')}</p>
          ) : (
            <ul className="hs-choices">
              {choices.map((choice) => (
                <li key={choice.memberId}>
                  <button
                    type="button"
                    className="hs-choice"
                    onClick={() => {
                      setChosen(choice);
                      setProblem(null);
                    }}
                  >
                    <span className="hs-choice__name">
                      {name(choice.firstNameAr, choice.lastNameAr, choice.firstNameEn, choice.lastNameEn)}
                      <span className="hs-choice__meta">
                        {choice.scoutCode} · {choice.stageNameAr} · {choice.unitNameAr}
                      </span>
                    </span>
                    <span className={`hs-chip${choice.hasRecord ? ' hs-chip--ok' : ''}`}>
                      {choice.hasRecord ? t('health.form.hasRecord') : t('health.form.noRecord')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="hs-toolbar">
            <label className="hs-field">
              <span>{t('health.form.kind')}</span>
              <select
                className="hs-field__input"
                value={form.kind_code}
                onChange={(event) => setForm({ ...form, kind_code: event.target.value })}
              >
                <option value="">{t('health.form.choose')}</option>
                {kinds.map((kind) => (
                  <option key={kind.code} value={kind.code}>
                    {arabic ? kind.nameAr : kind.nameEn}
                  </option>
                ))}
              </select>
            </label>
            <div className="hs-field">
              <DateField
                mode="date"
                label={t('health.form.date')}
                value={form.occurred_on}
                onChange={(next) => setForm({ ...form, occurred_on: next })}
              />
            </div>
          </div>
          <p className="hs-field__problem" role={fieldProblem('kind_code') || fieldProblem('occurred_on') ? 'alert' : undefined}>
            {fieldProblem('kind_code') ?? fieldProblem('occurred_on') ?? '\u00a0'}
          </p>

          <label className="hs-field">
            <span>{t('health.form.description')}</span>
            <textarea
              className="hs-textarea"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </label>
          <p className="hs-field__problem" role={fieldProblem('description') ? 'alert' : undefined}>
            {fieldProblem('description') ?? '\u00a0'}
          </p>

          <label className="hs-field">
            <span>{t('health.form.actionTaken')}</span>
            <textarea
              className="hs-textarea"
              value={form.action_taken}
              onChange={(event) => setForm({ ...form, action_taken: event.target.value })}
            />
          </label>

          <div className="hs-toolbar">
            <button type="button" className="hs-button" onClick={() => void submit()} disabled={busy}>
              {t('health.form.save')}
            </button>
            <button
              type="button"
              className="hs-button hs-button--quiet"
              onClick={() => {
                setFormOpen(false);
                setForm(EMPTY_FORM);
                setChosen(null);
                setProblem(null);
              }}
              disabled={busy}
            >
              {t('health.form.cancel')}
            </button>
          </div>
          <p className="hs-hint">{t('health.form.hint')}</p>
        </section>
      ) : null}

      <section className="hs-card">
        <div className="hs-card__head">
          <h2 className="hs-card__title">{t('health.list.title')}</h2>
          <span className="hs-card__count">{formatNumber(incidents.length)}</span>
        </div>
        <div className="hs-filters" role="group" aria-label={t('health.filters.label')}>
          <button
            type="button"
            className={`hs-filter${kindFilter === null ? ' is-on' : ''}`}
            aria-pressed={kindFilter === null}
            onClick={() => setKindFilter(null)}
          >
            {t('health.filters.all')}
          </button>
          {kinds.map((kind) => (
            <button
              key={kind.code}
              type="button"
              className={`hs-filter${kindFilter === kind.code ? ' is-on' : ''}`}
              aria-pressed={kindFilter === kind.code}
              onClick={() => setKindFilter(kind.code)}
            >
              {arabic ? kind.nameAr : kind.nameEn}
            </button>
          ))}
        </div>

        {incidents.length === 0 ? (
          <p className="hs-empty">{t('health.list.empty')}</p>
        ) : (
          <ul className="hs-list">
            {incidents.map((incident) => (
              <li key={incident.id} className="hs-item">
                <div className="hs-item__top">
                  <span className="hs-item__member">
                    {name(incident.firstNameAr, incident.lastNameAr, incident.firstNameEn, incident.lastNameEn)}
                  </span>
                  <span className="hs-item__meta">
                    {incident.scoutCode} · {incident.stageNameAr} · {incident.unitNameAr}
                  </span>
                  <span className={`hs-chip hs-chip--${incident.kindCode}`}>
                    {arabic ? incident.kindNameAr : incident.kindNameEn}
                  </span>
                  <span className="hs-item__meta">{formatDate(incident.occurredOn, arabic ? 'ar' : 'en')}</span>
                </div>
                <p className="hs-item__body">
                  <span className="hs-item__label">{t('health.list.description')}</span> {incident.description}
                </p>
                {incident.actionTaken ? (
                  <p className="hs-item__body">
                    <span className="hs-item__label">{t('health.list.action')}</span> {incident.actionTaken}
                  </p>
                ) : null}
                <p className="hs-item__meta">
                  {t('health.list.reportedBy')}: {incident.reportedByName ?? t('health.list.reporterUnknown')} ·{' '}
                  {formatDate(incident.reportedAt, arabic ? 'ar' : 'en')}
                </p>
                {caps.view ? (
                  <Link className="hs-link" to={`/admin/health/member/${incident.memberId}`}>
                    <AlertTriangle size={13} aria-hidden="true" /> {t('health.list.openRecord')}
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
