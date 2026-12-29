import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Clock, Pencil, X } from 'lucide-react';
import {
  EMPTY_INPUT,
  SERVICE_KINDS,
  SERVICE_STATES,
  getServiceRepository,
  todayInCairo,
  type ServiceActivity,
  type ServiceEntry,
  type ServiceInput,
  type ServiceKind,
  type ServiceMember,
  type ServiceProblem,
  type ServiceState,
  type ServiceUnit,
} from '../../core/service';
import { formatDate } from '../../core/format';
import { DateField } from '../components/DateField';
import './service-hours.css';

/**
 * The leader's screen for service hours: record what a member did, and decide what has been recorded.
 *
 * Three things this screen refuses to do, and why:
 *
 *  * it never decides a number the server has not accepted. The form keeps what was typed when the write is refused,
 *    because a refusal that clears the form loses the work of the person who filled it.
 *  * it never writes the refusal itself. The database answers with a code and its numbers, and the sentence comes from
 *    the locale — so a rule and its wording each live in one place.
 *  * it does not enforce the day's limit in the browser. A second copy of the rule is a second rule, and the one the
 *    person sees would be the copy that is wrong.
 */
type UnitsLoad =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; units: ServiceUnit[] };

type EntriesLoad = { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; rows: ServiceEntry[] };

export function ServiceHours() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getServiceRepository();

  const [units, setUnits] = useState<UnitsLoad>({ kind: 'loading' });
  const [unitId, setUnitId] = useState('');
  const [members, setMembers] = useState<ServiceMember[]>([]);
  const [activities, setActivities] = useState<ServiceActivity[]>([]);
  const [entries, setEntries] = useState<EntriesLoad>({ kind: 'loading' });
  const [filter, setFilter] = useState<ServiceState | null>(null);

  const [memberId, setMemberId] = useState('');
  const [input, setInput] = useState<ServiceInput>(() => ({ ...EMPTY_INPUT, servedOn: todayInCairo() }));
  const [editing, setEditing] = useState<string | null>(null);
  const [problem, setProblem] = useState<ServiceProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const readUnits = useCallback(async () => {
    if (!repo.isConfigured) {
      setUnits({ kind: 'failed', messageKey: 'service.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.units(), () => setUnits({ kind: 'failed', messageKey: 'service.states.unknown', reason: 'error' }));
    if (!result) return;
    if (!result.ok) {
      setUnits({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setUnits({ kind: 'ready', units: result.data });
    setUnitId((current) => (current === '' ? result.data[0]?.id ?? '' : current));
  }, [repo]);

  useEffect(() => {
    void readUnits();
  }, [readUnits]);

  const readEntries = useCallback(
    async (unit: string, state: ServiceState | null) => {
      if (!unit) return;
      setEntries({ kind: 'loading' });
      const result = await guard(() => repo.entries(unit, { from: null, to: null }, state), () => setEntries({ kind: 'failed', messageKey: 'service.states.unknown' }));
      if (!result) return;
      if (!result.ok) {
        setEntries({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setEntries({ kind: 'ready', rows: result.data });
    },
    [repo],
  );

  useEffect(() => {
    if (!unitId) return;
    void (async () => {
      const [people, acts] = await Promise.all([repo.members(unitId), repo.activities()]);
      if (people.ok) {
        setMembers(people.data);
        // The member list belongs to the unit, so the selection follows the unit: keeping a member id from the previous
        // unit would leave the form pointing at somebody who is not on this screen.
        setMemberId(people.data[0]?.id ?? '');
      }
      if (acts.ok) setActivities(acts.data);
    })();
  }, [repo, unitId]);

  useEffect(() => {
    void readEntries(unitId, filter);
  }, [readEntries, unitId, filter]);

  const rows = entries.kind === 'ready' ? entries.rows : [];
  const canApprove = useMemo(() => rows.some((row) => row.canApprove), [rows]);
  const selectedMember = members.find((member) => member.id === memberId) ?? null;

  /**
   * The refusal's sentence, with its values.
   *
   * Two of the values the database sends are codes rather than words — the state a record is in, and the kind of
   * service — so they are translated from the same tables the rest of the screen uses. A sentence that shows `approved`
   * in the middle of Arabic is a template leaking, not a term of art.
   */
  const problemSentence = (given: ServiceProblem) => {
    const params: Record<string, string> = { ...given.params };
    if (params.state && (SERVICE_STATES as string[]).includes(params.state)) {
      params.state = t(`service.state.${params.state}`);
    }
    if (params.kind && (SERVICE_KINDS as string[]).includes(params.kind)) {
      params.kind = t(`service.kinds.${params.kind}`);
    }
    return t(`service.problem.${given.code}`, params);
  };

  const resetForm = () => {
    setEditing(null);
    setInput({ ...EMPTY_INPUT, servedOn: todayInCairo() });
    setProblem(null);
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = editing
      ? await repo.update(editing, input)
      : memberId === ''
        ? { ok: false as const, problem: { code: 'member_required', params: {} } }
        : await repo.record(memberId, input);
    setBusy(false);
    if (!result.ok) {
      // Nothing is cleared: what the person typed stays until the server has it.
      setProblem(result.problem);
      return;
    }
    setNotice(t(editing ? 'service.notices.updated' : 'service.notices.recorded'));
    resetForm();
    await readEntries(unitId, filter);
  };

  const startEdit = (entry: ServiceEntry) => {
    setEditing(entry.id);
    setMemberId(entry.memberId);
    setInput({
      servedOn: entry.servedOn,
      hours: String(entry.hours),
      kind: entry.kind,
      description: entry.description ?? '',
      activityId: entry.activityId ?? '',
    });
    setProblem(null);
    setNotice(null);
  };

  const decide = async (entry: ServiceEntry, state: 'approved' | 'rejected') => {
    if (busy) return;
    const reason = state === 'rejected' ? rejectReason.trim() : null;
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.decide(entry.id, state, reason);
    setBusy(false);
    if (!result.ok) {
      setProblem(result.problem);
      return;
    }
    setRejecting(null);
    setRejectReason('');
    setNotice(t(state === 'approved' ? 'service.notices.approved' : 'service.notices.rejected'));
    await readEntries(unitId, filter);
  };

  if (units.kind === 'loading') {
    return (
      <div className="sv-page">
        <header className="sv-head">
          <p className="sv-eyebrow">{t('service.eyebrow')}</p>
          <h1 className="sv-title">{t('service.title')}</h1>
        </header>
        <p className="sv-state">{t('service.states.loading')}</p>
      </div>
    );
  }

  if (units.kind === 'failed') {
    return (
      <div className="sv-page">
        <header className="sv-head">
          <p className="sv-eyebrow">{t('service.eyebrow')}</p>
          <h1 className="sv-title">{t('service.title')}</h1>
        </header>
        <div className="sv-state sv-state--card">
          <h2>{t(units.messageKey)}</h2>
          {units.reason === 'no_session' && (
            <Link className="as-btn as-btn--primary" to="/login">
              {t('service.states.goToSignIn')}
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (units.units.length === 0) {
    return (
      <div className="sv-page">
        <header className="sv-head">
          <p className="sv-eyebrow">{t('service.eyebrow')}</p>
          <h1 className="sv-title">{t('service.title')}</h1>
        </header>
        <div className="sv-state sv-state--card">
          <h2>{t('service.noUnit')}</h2>
          <p className="sv-hint">{t('service.noUnitHint')}</p>
          <Link className="as-btn" to="/leader">
            {t('service.backToCentre')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="sv-page">
      <header className="sv-head">
        <p className="sv-eyebrow">{t('service.eyebrow')}</p>
        <h1 className="sv-title">{t('service.title')}</h1>
        <p className="sv-sub">
          <span>{t('service.sub')}</span>
          <Link className="sv-link" to="/leader/service/totals">
            {t('service.totalsLink')}
          </Link>
        </p>
      </header>

      {units.units.length > 1 && (
        <label className="sv-field sv-field--inline">
          <span>{t('service.unit')}</span>
          <select className="sv-field__input" value={unitId} onChange={(event) => setUnitId(event.target.value)}>
            {units.units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.nameAr}
              </option>
            ))}
          </select>
        </label>
      )}

      <section className="sv-card" aria-label={t('service.form.label')}>
        <div className="sv-card__head">
          <h2 className="sv-card__title">{editing ? t('service.form.editTitle') : t('service.form.title')}</h2>
          {editing && (
            <button type="button" className="as-btn as-btn--sm" onClick={resetForm} disabled={busy}>
              {t('service.form.cancelEdit')}
            </button>
          )}
        </div>

        <div className="sv-form">
          <label className="sv-field">
            <span>{t('service.form.member')}</span>
            <select className="sv-field__input" value={memberId} onChange={(event) => setMemberId(event.target.value)} disabled={editing !== null || busy}>
              {members.length === 0 && <option value="">{t('service.form.noMembers')}</option>}
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name} — {member.scoutCode}
                </option>
              ))}
            </select>
          </label>

          <div className="sv-field">
            <DateField
              mode="date"
              label={t('service.form.date')}
              value={input.servedOn}
              onChange={(servedOn) => setInput((current) => ({ ...current, servedOn }))}
            />
          </div>

          <label className="sv-field">
            <span>{t('service.form.hours')}</span>
            <input
              inputMode="decimal"
              value={input.hours}
              onChange={(event) => setInput((current) => ({ ...current, hours: event.target.value }))}
              placeholder={t('service.form.hoursPlaceholder')}
              disabled={busy}
            />
          </label>

          <label className="sv-field">
            <span>{t('service.form.kind')}</span>
            <select
              value={input.kind}
              onChange={(event) => setInput((current) => ({ ...current, kind: event.target.value as ServiceKind }))}
              disabled={busy}
            >
              {SERVICE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`service.kinds.${kind}`)}
                </option>
              ))}
            </select>
          </label>

          <label className="sv-field">
            <span>{t('service.form.activity')}</span>
            <select
              value={input.activityId}
              onChange={(event) => setInput((current) => ({ ...current, activityId: event.target.value }))}
              disabled={busy}
            >
              <option value="">{t('service.form.noActivity')}</option>
              {activities.map((activity) => (
                <option key={activity.id} value={activity.id}>
                  {activity.titleAr}
                </option>
              ))}
            </select>
          </label>

          <label className="sv-field sv-field--wide">
            <span>{t('service.form.description')}</span>
            <textarea
              value={input.description}
              onChange={(event) => setInput((current) => ({ ...current, description: event.target.value }))}
              placeholder={t('service.form.descriptionPlaceholder')}
              disabled={busy}
            />
          </label>
        </div>

        <p className="sv-hint">{t('service.form.dayLimit')}</p>

        <div className="sv-actions">
          <button
            type="button"
            className="as-btn as-btn--primary"
            onClick={() => void submit()}
            disabled={busy || (!editing && (memberId === '' || input.hours.trim() === '' || input.servedOn === ''))}
          >
            {busy ? t('service.form.saving') : editing ? t('service.form.saveEdit') : t('service.form.save')}
          </button>
          {selectedMember && !editing && (
            <span className="sv-stamp">{t('service.form.forMember', { name: selectedMember.name })}</span>
          )}
        </div>

        {problem && (
          <p className="sv-problem" role="alert">
            {problemSentence(problem)}
          </p>
        )}
        {notice && (
          <p className="sv-notice">
            <Check size={14} aria-hidden="true" /> {notice}
          </p>
        )}
      </section>

      <section className="sv-card" aria-label={t('service.list.label')}>
        <div className="sv-card__head">
          <h2 className="sv-card__title">{t('service.list.title')}</h2>
          <div className="sv-filters" role="group" aria-label={t('service.list.filterLabel')}>
            <button
              type="button"
              className="sv-chip"
              aria-pressed={filter === null}
              onClick={() => setFilter(null)}
            >
              {t('service.list.all')}
            </button>
            {SERVICE_STATES.map((state) => (
              <button
                key={state}
                type="button"
                className="sv-chip"
                aria-pressed={filter === state}
                onClick={() => setFilter(state)}
              >
                {t(`service.state.${state}`)}
              </button>
            ))}
          </div>
        </div>

        {entries.kind === 'loading' && <p className="sv-state">{t('service.states.loading')}</p>}
        {entries.kind === 'failed' && <p className="sv-state">{t(entries.messageKey)}</p>}
        {entries.kind === 'ready' && rows.length === 0 && <p className="sv-state">{t('service.list.empty')}</p>}

        {entries.kind === 'ready' && rows.length > 0 && (
          <ul className="sv-list">
            {rows.map((entry) => (
              <li key={entry.id} className="sv-row" data-state={entry.state}>
                <div className="sv-row__when" dir="ltr">
                  {formatDate(entry.servedOn, arabic ? 'ar' : 'en')}
                </div>
                <div className="sv-row__who">
                  <span className="sv-row__name">{entry.memberName}</span>
                  <span className="sv-row__code" dir="ltr">
                    {entry.memberCode}
                  </span>
                  {entry.corrected && <span className="sv-tag">{t('service.list.corrected')}</span>}
                </div>
                <div className="sv-row__hours">
                  <Clock size={13} aria-hidden="true" />
                  {/* Hours are a count, so they go through the plural table like every other counter in the product:
                      «6 ساعة» is what a counter built by hand says, and «6 ساعات» is what Arabic says. */}
                  <span>{t('service.hoursCount', { count: entry.hours })}</span>
                </div>
                <div className="sv-row__kind">{t(`service.kinds.${entry.kind}`)}</div>
                <div className="sv-row__state">
                  <span className={`sv-tag sv-tag--${entry.state}`}>{t(`service.state.${entry.state}`)}</span>
                  {entry.activityTitle && <span className="sv-row__activity">{entry.activityTitle}</span>}
                </div>
                {entry.state === 'rejected' && entry.reason && (
                  <p className="sv-row__reason">{t('service.list.reasonLabel', { reason: entry.reason })}</p>
                )}
                {entry.description && <p className="sv-row__description">{entry.description}</p>}

                <div className="sv-row__actions">
                  {(entry.state === 'recorded' || entry.canApprove) && (
                    <button
                      type="button"
                      className="as-btn as-btn--sm"
                      onClick={() => startEdit(entry)}
                      disabled={busy}
                    >
                      <Pencil size={12} aria-hidden="true" /> {t('service.list.edit')}
                    </button>
                  )}
                  {entry.canApprove && entry.state !== 'approved' && (
                    <button
                      type="button"
                      className="as-btn as-btn--sm as-btn--primary"
                      onClick={() => void decide(entry, 'approved')}
                      disabled={busy}
                    >
                      <Check size={12} aria-hidden="true" /> {t('service.list.approve')}
                    </button>
                  )}
                  {entry.canApprove && entry.state !== 'rejected' && rejecting !== entry.id && (
                    <button
                      type="button"
                      className="as-btn as-btn--sm"
                      onClick={() => {
                        setRejecting(entry.id);
                        setRejectReason('');
                      }}
                      disabled={busy}
                    >
                      <X size={12} aria-hidden="true" /> {t('service.list.reject')}
                    </button>
                  )}
                  {entry.canApprove && rejecting === entry.id && (
                    <div className="sv-reject">
                      <input
                        value={rejectReason}
                        onChange={(event) => setRejectReason(event.target.value)}
                        placeholder={t('service.list.rejectReasonPlaceholder')}
                        aria-label={t('service.list.rejectReasonFor', { name: entry.memberName })}
                        disabled={busy}
                      />
                      <button
                        type="button"
                        className="as-btn as-btn--sm as-btn--primary"
                        onClick={() => void decide(entry, 'rejected')}
                        disabled={busy || rejectReason.trim() === ''}
                      >
                        {t('service.list.confirmReject')}
                      </button>
                      <button
                        type="button"
                        className="as-btn as-btn--sm"
                        onClick={() => setRejecting(null)}
                        disabled={busy}
                      >
                        {t('service.list.cancel')}
                      </button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {!canApprove && entries.kind === 'ready' && rows.length > 0 && (
          <p className="sv-hint">{t('service.list.noApprovePermission')}</p>
        )}
      </section>

      <p className="sv-hint">
        <Link className="sv-link" to="/leader">
          <ArrowRight size={13} aria-hidden="true" /> {t('service.backToCentre')}
        </Link>
      </p>
    </div>
  );
}
