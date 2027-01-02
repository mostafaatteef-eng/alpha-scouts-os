import { useCallback, useEffect, useMemo, useState } from 'react';
import { SkeletonStack } from '../../ui/Skeleton';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { formatDate } from '../../core/format';
import {
  getAppointmentsRepository,
  type Appointment,
  type Person,
  type Position,
  type ScopeType,
} from '../../core/appointments';
import { getOrgRepository } from '../../core/org';
import './appointments.css';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string }
  | {
      kind: 'ready';
      appointments: Appointment[];
      people: Person[];
      positions: Position[];
      canAssign: boolean;
      canAssignAt(scope: { type: string; id: string | null }): boolean;
    };

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Appointments.
 *
 * A post is a person, a role and a place, for a period. The list is the record; the form is the act. What
 * the database refuses — an archived scope, a post that already has a holder, a post with no role — is
 * shown in the database's own words, because those sentences tell the operator what to change.
 */
/**
 * A post has three states, not two.
 *
 * `isActive` answers "does this grant anything right now", which is false both for a post that has ended and for one that
 * has not begun — so a post starting next week read «منتهي» on the screen (ASOS-04-029). The state is derived here from
 * the facts the read returns, in the Cairo day the rest of the module uses, so a post that starts tomorrow says «قادم»
 * and a post that ended this morning says «منتهي».
 */
type AppointmentState = 'upcoming' | 'active' | 'ended';

const cairoDay = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

function appointmentState(a: Appointment): AppointmentState {
  if (a.isActive) return 'active';
  if (a.endedReason !== null) return 'ended';
  return a.startsOn > cairoDay() ? 'upcoming' : 'ended';
}

export function Appointments() {
  const { t, i18n } = useTranslation();
  // A role code is a database enum and must never reach the screen raw: an Arabic table printing
  // `unit_leader` reads as a bug. Known roles get their glossary name from the locale files, and an
  // unknown code still loses its underscores, so no raw enum can leak through this column.
  const roleName = (code: string) => t(`roles.labels.${code}`, { defaultValue: code.replace(/_/g, ' ') });
  const arabic = i18n.language !== 'en';
  const repo = getAppointmentsRepository();
  const [params] = useSearchParams();

  const [state, setState] = useState<State>({ kind: 'loading' });
  const [includeEnded, setIncludeEnded] = useState(false);
  const [roleFilter, setRoleFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [ending, setEnding] = useState<Appointment | null>(null);
  const [endReason, setEndReason] = useState('');

  const [sections, setSections] = useState<{ id: string; nameAr: string; nameEn: string }[]>([]);
  const [units, setUnits] = useState<{ id: string; nameAr: string; nameEn: string; sectionId: string }[]>([]);

  const [draft, setDraft] = useState({
    profileId: '',
    positionCode: '',
    scopeType: 'unit' as ScopeType,
    scopeId: '',
    startsOn: today(),
    endsOn: '',
    reason: '',
  });

  const load = useCallback(() => {
    let alive = true;
    setState({ kind: 'loading' });
    void guard(() => repo.load(includeEnded), () => { if (alive) setState({ kind: 'failed', messageKey: 'appointments.states.error' }); }).then((result) => {
      if (!alive || !result) return;
      setState(
        result.ok
          ? {
              kind: 'ready',
              appointments: result.appointments,
              people: result.people,
              positions: result.positions,
              canAssign: result.canAssign,
              canAssignAt: result.canAssignAt,
            }
          : { kind: 'failed', messageKey: result.messageKey },
      );
    });
    return () => {
      alive = false;
    };
  }, [repo, includeEnded]);

  useEffect(() => load(), [load]);

  useEffect(() => {
    let alive = true;
    void getOrgRepository().chart().then((result) => {
      if (!alive || !result.ok) return;
      setSections(result.chart.sections.filter((s) => s.active).map((s) => ({ id: s.sectionId, nameAr: s.nameAr, nameEn: s.nameEn })));
      setUnits(
        result.chart.sections
          .filter((s) => s.active)
          .flatMap((s) => s.units.filter((u) => u.active).map((u) => ({ id: u.unitId, nameAr: u.nameAr, nameEn: u.nameEn, sectionId: s.sectionId }))),
      );
    });
    return () => {
      alive = false;
    };
  }, []);

  // arriving from the chart: ?scope=unit:<id> preselects the node the person clicked
  useEffect(() => {
    const scope = params.get('scope');
    if (!scope) return;
    const [type, id] = scope.split(':');
    if (type !== 'unit' && type !== 'section') return;
    setShowForm(true);
    setDraft((d) => ({ ...d, scopeType: type as ScopeType, scopeId: id ?? '' }));
  }, [params]);

  const name = (ar: string | null, en: string | null) => (arabic ? (ar ?? en ?? '') : (en ?? ar ?? ''));

  const rows = useMemo(() => {
    if (state.kind !== 'ready') return [];
    return roleFilter ? state.appointments.filter((a) => a.roleCode === roleFilter) : state.appointments;
  }, [state, roleFilter]);

  const run = async (fn: () => Promise<{ ok: boolean; message?: string }>) => {
    setBusy(true);
    // The busy flag sits on the success path in the old shape, so a write that threw left the button disabled for ever.
    const result = await guard(fn, () => { setProblem('appointments.writes.error'); setBusy(false); });
    if (!result) return;
    setBusy(false);
    if (!result.ok) {
      setProblem(result.message ?? 'appointments.writes.error');
      return;
    }
    setProblem(null);
    setShowForm(false);
    setEnding(null);
    setEndReason('');
    load();
  };

  if (state.kind === 'loading') return <SkeletonStack rows={6} label={t('appointments.states.loading')} />;
  if (state.kind === 'failed') {
    return (
      <div className="ap-state ap-state--card">
        <h1>{t(state.messageKey)}</h1>
        {state.messageKey === 'appointments.states.noSession' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('appointments.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  const { appointments, people, positions, canAssign, canAssignAt } = state;
  const roleCodes = [...new Set(appointments.map((a) => a.roleCode).filter(Boolean))] as string[];

  return (
    <div className="ap-page">
      <div className="ap-head">
        <p className="ap-eyebrow">{t('appointments.eyebrow')}</p>
        <h1 className="ap-title">
          <span className="ap-title__gold">{t('appointments.title')}</span>
        </h1>
      </div>

      <div className="ap-toolbar">
        <label className="ap-check">
          <input type="checkbox" checked={includeEnded} onChange={(e) => setIncludeEnded(e.target.checked)} />
          {t('appointments.includeEnded')}
        </label>
        {roleCodes.length > 0 && (
          <label className="ap-field ap-field--inline">
            <span>{t('appointments.filterRole')}</span>
            <select className="as-input" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="">{t('appointments.allRoles')}</option>
              {roleCodes.map((r) => (
                <option key={r} value={r}>
                  {roleName(r)}
                </option>
              ))}
            </select>
          </label>
        )}
        {/* No post catalogue means no appointment to make: the button would open a form whose only
            choice is empty. It comes back as soon as the posts exist. */}
        {canAssign && positions.length > 0 && (
          <button type="button" className="as-btn as-btn--primary ap-add" onClick={() => setShowForm((v) => !v)}>
            <UserPlus size={16} aria-hidden="true" />
            {t('appointments.actions.create')}
          </button>
        )}
      </div>

      {!canAssign && <p className="ap-readonly">{t('appointments.readOnly')}</p>}
      {problem && (
        <p className="ap-problem" role="alert" dir="auto">
          {problem.startsWith('appointments.') ? t(problem) : problem}
        </p>
      )}

      {showForm && canAssign && (
        <form
          className="ap-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() =>
              repo.create({
                profileId: draft.profileId,
                positionCode: draft.positionCode,
                scopeType: draft.scopeType,
                scopeId: draft.scopeType === 'organization' ? null : draft.scopeId,
                startsOn: draft.startsOn,
                endsOn: draft.endsOn || null,
                reason: draft.reason,
              }),
            );
          }}
        >
          <h2 className="ap-form__title">{t('appointments.actions.create')}</h2>
          <div className="ap-form__grid">
            <label className="ap-field">
              <span>{t('appointments.form.person')}</span>
              <select className="as-input" value={draft.profileId} onChange={(e) => setDraft({ ...draft, profileId: e.target.value })} required>
                <option value="">—</option>
                {people.map((p) => (
                  <option key={p.profileId} value={p.profileId}>
                    {name(p.nameAr, p.nameEn)}
                  </option>
                ))}
              </select>
            </label>
            <label className="ap-field">
              <span>{t('appointments.form.position')}</span>
              <select className="as-input" value={draft.positionCode} onChange={(e) => setDraft({ ...draft, positionCode: e.target.value })} required>
                <option value="">—</option>
                {positions.map((p) => (
                  <option key={p.code} value={p.code}>
                    {name(p.titleAr, p.titleEn)} — {roleName(p.roleCode)}
                  </option>
                ))}
              </select>
            </label>
            <label className="ap-field">
              <span>{t('appointments.form.scopeType')}</span>
              <select
                className="as-input"
                value={draft.scopeType}
                onChange={(e) => setDraft({ ...draft, scopeType: e.target.value as ScopeType, scopeId: '' })}
              >
                <option value="organization">{t('appointments.scope.organization')}</option>
                <option value="section">{t('appointments.scope.section')}</option>
                <option value="unit">{t('appointments.scope.unit')}</option>
              </select>
            </label>
            {draft.scopeType !== 'organization' && (
              <label className="ap-field">
                <span>{draft.scopeType === 'section' ? t('appointments.form.section') : t('appointments.form.unit')}</span>
                <select className="as-input" value={draft.scopeId} onChange={(e) => setDraft({ ...draft, scopeId: e.target.value })} required>
                  <option value="">—</option>
                  {(draft.scopeType === 'section' ? sections : units).map((s) => (
                    <option key={s.id} value={s.id}>
                      {name(s.nameAr, s.nameEn)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="ap-field">
              <span>{t('appointments.form.startsOn')}</span>
              <input
                className="as-input"
                type="text"
                dir="ltr"
                inputMode="numeric"
                placeholder="2026-09-26"
                pattern="\d{4}-\d{2}-\d{2}"
                value={draft.startsOn}
                onChange={(e) => setDraft({ ...draft, startsOn: e.target.value })}
                required
              />
              <span className="ap-hint">
                {t('appointments.form.dateFormat')} <bdi dir="ltr">2026-09-26</bdi>
              </span>
            </label>
            <label className="ap-field">
              <span>{t('appointments.form.endsOn')}</span>
              <input
                className="as-input"
                type="text"
                dir="ltr"
                inputMode="numeric"
                placeholder="2027-08-31"
                pattern="\d{4}-\d{2}-\d{2}"
                value={draft.endsOn}
                onChange={(e) => setDraft({ ...draft, endsOn: e.target.value })}
              />
            </label>
            <label className="ap-field ap-field--wide">
              <span>{t('appointments.form.reason')}</span>
              <input className="as-input" value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
            </label>
          </div>
          {Boolean(draft.scopeId) && !canAssignAt({ type: draft.scopeType, id: draft.scopeId }) && (
            <p className="ap-readonly">{t('appointments.form.outOfScope')}</p>
          )}
          <div className="ap-form__buttons">
            <button type="button" className="as-btn" onClick={() => setShowForm(false)}>
              {t('appointments.form.cancel')}
            </button>
            <button
              type="submit"
              className="as-btn as-btn--primary"
              disabled={busy || (Boolean(draft.scopeId) && !canAssignAt({ type: draft.scopeType, id: draft.scopeId }))}
            >
              {busy ? t('appointments.form.saving') : t('appointments.form.save')}
            </button>
          </div>
        </form>
      )}

      {appointments.length === 0 ? (
        // Two different problems, two different sentences. "Nobody holds a post" is a state of the
        // organisation; "no posts are defined at all" is a missing catalogue, and telling an operator to
        // appoint someone when there is nothing to appoint them to sends them looking for a button that
        // cannot work.
        <div className="ap-empty">
          {positions.length === 0 ? (
            <>
              <h2>{t('appointments.empty.noPositionsTitle')}</h2>
              <p>{t('appointments.empty.noPositionsBody')}</p>
            </>
          ) : (
            <>
              <h2>{t('appointments.empty.title')}</h2>
              <p>{t('appointments.empty.body')}</p>
            </>
          )}
        </div>
      ) : (
        <div className="ap-card">
          <table className="ap-table">
            <thead>
              <tr>
                <th>{t('appointments.table.person')}</th>
                <th>{t('appointments.table.position')}</th>
                <th>{t('appointments.table.scope')}</th>
                <th>{t('appointments.table.period')}</th>
                <th>{t('appointments.table.state')}</th>
                <th>{t('appointments.table.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.appointmentId} className={appointmentState(a) === 'ended' ? 'is-ended' : undefined}>
                  <td className="ap-table__name">{name(a.personNameAr, a.personNameEn)}</td>
                  <td>
                    {name(a.positionTitleAr, a.positionTitleEn) || a.positionCode}
                    {a.roleCode && <span className="ap-chip">{roleName(a.roleCode)}</span>}
                  </td>
                  <td>{a.scopeType === 'organization' ? t('appointments.scope.organization') : name(a.scopeNameAr, a.scopeNameEn)}</td>
                  <td className="ap-table__dates">
                    <bdi>{formatDate(a.startsOn, arabic ? 'ar' : 'en')}</bdi>
                    {' — '}
                    {a.endsOn ? <bdi>{formatDate(a.endsOn, arabic ? 'ar' : 'en')}</bdi> : t('appointments.openEnded')}
                  </td>
                  <td>
                    {appointmentState(a) === 'active' && <span className="ap-badge">{t('appointments.active')}</span>}
                    {appointmentState(a) === 'upcoming' && <span className="ap-badge">{t('appointments.upcoming')}</span>}
                    {appointmentState(a) === 'ended' && (
                      <span className="ap-badge ap-badge--off">{t('appointments.ended')}</span>
                    )}
                  </td>
                  <td className="ap-table__action">
                    {/* The row's own scope decides: a post held on one unit does not grant the same
                        action on another. */}
                    {canAssignAt({ type: a.scopeType, id: a.scopeId }) && a.isActive && (
                      <button type="button" className="ap-link" onClick={() => { setEnding(a); setEndReason(''); }}>
                        {t('appointments.actions.end')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {ending && (
        <div className="ap-dialog" role="dialog" aria-modal="true" aria-labelledby="ap-dialog-title">
          <div className="ap-dialog__box">
            <h2 id="ap-dialog-title" className="ap-dialog__title">
              {t('appointments.end.title')}
            </h2>
            <p className="ap-dialog__body">
              {name(ending.personNameAr, ending.personNameEn)} — {name(ending.positionTitleAr, ending.positionTitleEn) || ending.positionCode}
            </p>
            <label className="ap-field">
              <span>{t('appointments.end.reason')}</span>
              <input className="as-input" value={endReason} onChange={(e) => setEndReason(e.target.value)} />
            </label>
            <div className="ap-dialog__buttons">
              <button type="button" className="as-btn" onClick={() => setEnding(null)} disabled={busy}>
                {t('appointments.end.cancel')}
              </button>
              <button
                type="button"
                className="as-btn as-btn--primary"
                disabled={busy || endReason.trim().length === 0}
                onClick={() => void run(() => repo.end(ending.appointmentId, endReason))}
              >
                {busy ? t('appointments.end.working') : t('appointments.end.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
