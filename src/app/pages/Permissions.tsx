import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, KeyRound, Monitor, ShieldCheck, ShieldOff, Smartphone } from 'lucide-react';
import {
  getAccessRepository,
  type AccessPerson,
  type AccessScopeType,
  type AuditRecord,
  type EffectivePermission,
  type MfaEnrolment,
  type MfaStatus,
  type PermissionCatalogueRow,
  type PersonAccess,
  type PersonOverride,
  type PersonRole,
  type RoleOption,
  type ScopeOption,
  type SessionRecord,
} from '../../core/access';
import { accessCopy, type AccessCopy } from '../../core/access/copy';
import { formatNumber } from '../../core/format';
import { permissionLabelAr, permissionModuleAr } from '../../core/permissions/labels';
import { DateField } from '../components/DateField';
import './permissions.css';
import { guard } from '../guard';

type Tab = 'people' | 'sessions' | 'security';

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; reason: 'not_configured' | 'no_session' | 'forbidden' | 'error' }
  | { kind: 'ready'; people: AccessPerson[]; permissions: PermissionCatalogueRow[]; scopes: ScopeOption[]; roles: RoleOption[] };

/** The write that is waiting for its reason. One at a time, because a reason belongs to one decision. */
type Pending =
  | { kind: 'clear'; override: PersonOverride }
  | { kind: 'removeRole'; role: PersonRole }
  | { kind: 'revokeSession'; session: SessionRecord }
  | null;

/**
 * Access administration.
 *
 * Three panels over one idea: authority is a fact in the database, and this screen is a way to read it and change it —
 * not a second copy of it. So the screen never computes a permission from a role: the effective list is what
 * `app.effective_permissions` answered, and the sentence under it says so.
 *
 * Three behaviours are deliberate and easy to mistake for omissions:
 *
 *  * **Every write carries a reason.** The reason is not a note in the interface; it is a column in the audit row that
 *    the database writes. A decision without one is refused by the server, not only by the form.
 *  * **Your own account is read-only here.** The database refuses a self-grant, so the screen does not offer one: an
 *    action that will be refused is worse than an action that is absent.
 *  * **Nothing is optimistic.** A write returns the person's whole access as the server now sees it, and that answer
 *    replaces what is on screen. A screen that guessed would show a withdrawal that had not happened.
 */
export function Permissions({ initialSelection }: { initialSelection?: string } = {}) {
  const { i18n } = useTranslation();
  const c: AccessCopy = accessCopy(i18n.language);
  // The catalogue reads in Arabic (owner's decision 2026-12-28). The code itself is never translated: it is what the
  // server checks, and it stays visible on every row.
  const arabic = i18n.language !== 'en';
  const permissionText = (code: string) => (arabic ? (permissionLabelAr(code) ?? code) : code);
  const repo = getAccessRepository();

  const [tab, setTab] = useState<Tab>('people');
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [person, setPerson] = useState<PersonAccess | null>(null);
  const [audit, setAudit] = useState<AuditRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // the decision form
  const [permission, setPermission] = useState('');
  const [effect, setEffect] = useState<'allow' | 'deny'>('allow');
  // No default scope. A grant that carries "the whole organisation" because nobody touched the field is how a decision
  // lands wider than the person making it meant (the owner's decision of 2026-12-29). The field starts empty and the
  // form refuses to apply until a scope is chosen.
  const [scope, setScope] = useState('');
  const [reason, setReason] = useState('');
  const [expiry, setExpiry] = useState('');

  // the role form
  const [roleCode, setRoleCode] = useState('');
  const [roleReason, setRoleReason] = useState('');
  const [roleExpiry, setRoleExpiry] = useState('');

  // a write waiting for its reason
  const [pending, setPending] = useState<Pending>(null);
  const [pendingReason, setPendingReason] = useState('');

  // sessions and the second factor
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [liveOnly, setLiveOnly] = useState(true);
  const [mfa, setMfa] = useState<MfaStatus | null>(null);
  const [enrolment, setEnrolment] = useState<MfaEnrolment | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [disableCode, setDisableCode] = useState('');

  const failureText = useCallback(
    (reason: string) => {
      if (reason === 'not_configured') return c.states.notConfigured;
      if (reason === 'no_session') return c.states.noSession;
      if (reason === 'forbidden') return c.errors.forbidden;
      if (reason === 'refused') return c.errors.refused;
      return c.errors.generic;
    },
    [c],
  );

  const reloadDirectory = useCallback(async () => {
    const answered = await guard(() => Promise.all([
      repo.directory(),
      repo.permissions(),
      repo.scopes(),
      repo.roles(),
    ]), () => setLoad({ kind: 'failed', reason: 'error' }));
    if (!answered) return;
    const [directory, permissions, scopes, roles] = answered;
    if (!directory.ok) {
      setLoad({ kind: 'failed', reason: directory.reason === 'refused' ? 'error' : directory.reason });
      return;
    }
    if (!permissions.ok || !scopes.ok || !roles.ok) {
      setLoad({ kind: 'failed', reason: 'error' });
      return;
    }
    setLoad({
      kind: 'ready',
      people: directory.value,
      permissions: permissions.value,
      scopes: scopes.value,
      roles: roles.value.filter((role) => !role.archived),
    });
  }, [repo]);

  useEffect(() => {
    void reloadDirectory();
  }, [reloadDirectory]);


  const openPerson = useCallback(
    async (userId: string) => {
      setSelected(userId);
      setProblem(null);
      setNotice(null);
      setPending(null);
      setPerson(null);
      const [access, trail] = await Promise.all([repo.person(userId), repo.audit(userId, 40)]);
      if (!access.ok) {
        setProblem(failureText(access.reason));
        return;
      }
      setPerson(access.value);
      setAudit(trail.ok ? trail.value : []);
    },
    [repo, failureText],
  );

  // The development harness opens one person so a screenshot shows the screen rather than its empty state. The real
  // route passes nothing and starts where a person starts: with the list.
  useEffect(() => {
    if (initialSelection && load.kind === 'ready' && !selected) void openPerson(initialSelection);
  }, [initialSelection, load.kind, selected, openPerson]);

  const reloadSessions = useCallback(async () => {
    const result = await guard(() => repo.sessions(null, liveOnly), () => setProblem(failureText('error')));
    if (!result) return;
    if (!result.ok) {
      setProblem(failureText(result.reason));
      return;
    }
    setSessions(result.value);
  }, [repo, liveOnly, failureText]);

  const reloadMfa = useCallback(async () => {
    const result = await guard(() => repo.mfaStatus(), () => setProblem(failureText('error')));
    if (!result) return;
    if (!result.ok) {
      setProblem(failureText(result.reason));
      return;
    }
    setMfa(result.value);
  }, [repo, failureText]);

  useEffect(() => {
    if (tab === 'sessions') void reloadSessions();
    if (tab === 'security') void reloadMfa();
  }, [tab, reloadSessions, reloadMfa]);

  const scopeValue = (type: AccessScopeType, id: string | null) => `${type}:${id ?? ''}`;
  const parseScope = (value: string): { type: AccessScopeType; id: string | null } => {
    const [type, id] = value.split(':');
    return { type: type as AccessScopeType, id: id ? id : null };
  };

  const scopes = load.kind === 'ready' ? load.scopes : [];
  const permissions = load.kind === 'ready' ? load.permissions : [];
  const people = load.kind === 'ready' ? load.people : [];
  const roles = load.kind === 'ready' ? load.roles : [];

  const visiblePeople = useMemo(() => {
    const needle = search.trim();
    if (!needle) return people;
    return people.filter((row) => row.name.includes(needle) || row.name.toLowerCase().includes(needle.toLowerCase()));
  }, [people, search]);

  const modules = useMemo(() => {
    const grouped = new Map<string, PermissionCatalogueRow[]>();
    for (const row of permissions) {
      const list = grouped.get(row.module) ?? [];
      list.push(row);
      grouped.set(row.module, list);
    }
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [permissions]);

  const effectiveByModule = useMemo(() => {
    const grouped = new Map<string, EffectivePermission[]>();
    for (const row of person?.effective ?? []) {
      const list = grouped.get(row.module) ?? [];
      list.push(row);
      grouped.set(row.module, list);
    }
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [person]);

  const applyDecision = async () => {
    if (!person) return;
    if (!permission) {
      setProblem(c.errors.permission);
      return;
    }
    if (!scope) {
      setProblem(c.errors.scope);
      return;
    }
    if (!reason.trim()) {
      setProblem(c.errors.reason);
      return;
    }
    const target = parseScope(scope);
    setBusy(true);
    setProblem(null);
    const result = await repo.setOverride({
      userId: person.user.id,
      permission,
      effect,
      scopeType: target.type,
      scopeId: target.id,
      reason: reason.trim(),
      // The end of the chosen day in Cairo, so "expires on the 30th" means the whole 30th.
      expiresAt: expiry ? `${expiry}T23:59:59+02:00` : null,
    });
    setBusy(false);
    if (!result.ok) {
      setProblem(failureText(result.reason));
      return;
    }
    setPerson(result.value);
    setReason('');
    setExpiry('');
    setNotice(effect === 'allow' ? c.notices.granted : c.notices.withdrawn);
    void refreshAfterWrite();
  };

  const assignRole = async () => {
    if (!person) return;
    if (!roleCode) {
      setProblem(c.errors.role);
      return;
    }
    if (!roleReason.trim()) {
      setProblem(c.errors.reason);
      return;
    }
    const target = parseScope(scope);
    setBusy(true);
    setProblem(null);
    const result = await repo.assignRole({
      userId: person.user.id,
      roleCode,
      scopeType: target.type,
      scopeId: target.id,
      expiresOn: roleExpiry || null,
      reason: roleReason.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      setProblem(failureText(result.reason));
      return;
    }
    setPerson(result.value);
    setRoleReason('');
    setRoleExpiry('');
    setNotice(c.notices.roleAssigned);
    void refreshAfterWrite();
  };

  const refreshAfterWrite = async () => {
    const trail = await guard(() => repo.audit(selected, 40), () => {});
    if (trail && trail.ok) setAudit(trail.value);
    await guard(() => reloadDirectory(), () => {});
  };

  const confirmPending = async () => {
    if (!pending || !person) return;
    if (!pendingReason.trim()) {
      setProblem(c.errors.reason);
      return;
    }
    setBusy(true);
    setProblem(null);
    const written = pendingReason.trim();

    if (pending.kind === 'revokeSession') {
      const answer = await repo.revokeSession(pending.session.id, written);
      setBusy(false);
      if (!answer.ok) {
        setProblem(failureText(answer.reason));
        return;
      }
      setPending(null);
      setPendingReason('');
      setNotice(c.notices.sessionRevoked);
      void reloadSessions();
      return;
    }

    const result =
      pending.kind === 'clear'
        ? await repo.clearOverride({
            userId: person.user.id,
            permission: pending.override.permissionCode,
            scopeType: pending.override.scopeType,
            scopeId: pending.override.scopeId,
            reason: written,
          })
        : await repo.removeRole({
            userId: person.user.id,
            roleCode: pending.role.roleCode,
            scopeType: pending.role.scopeType,
            scopeId: pending.role.scopeId,
            reason: written,
          });
    setBusy(false);
    if (!result.ok) {
      setProblem(failureText(result.reason));
      return;
    }
    setPerson(result.value);
    setPending(null);
    setPendingReason('');
    setNotice(pending.kind === 'clear' ? c.notices.cleared : c.notices.roleRemoved);
    void refreshAfterWrite();
  };

  const startEnrolment = async () => {
    setBusy(true);
    setProblem(null);
    const result = await repo.mfaBegin();
    setBusy(false);
    if (!result.ok) {
      setProblem(failureText(result.reason));
      return;
    }
    setEnrolment(result.value);
  };

  const confirmEnrolment = async () => {
    setBusy(true);
    setProblem(null);
    const result = await repo.mfaConfirm(mfaCode.trim());
    setBusy(false);
    if (!result.ok) {
      setProblem(failureText(result.reason));
      return;
    }
    setMfa(result.value);
    setEnrolment(null);
    setMfaCode('');
    setNotice(c.notices.mfaEnrolled);
  };

  const removeFactor = async () => {
    setBusy(true);
    setProblem(null);
    const result = await repo.mfaDisable(disableCode.trim());
    setBusy(false);
    if (!result.ok) {
      setProblem(failureText(result.reason));
      return;
    }
    setMfa(result.value);
    setDisableCode('');
    setNotice(c.notices.mfaDisabled);
  };

  if (load.kind === 'loading') {
    return <p className="pm-state">{c.states.loading}</p>;
  }
  if (load.kind === 'failed') {
    return (
      <div className="pm-state pm-state--card">
        <h1 className="as-h2">{load.reason === 'forbidden' ? c.states.forbidden : load.reason === 'no_session' ? c.states.noSession : load.reason === 'not_configured' ? c.states.notConfigured : c.states.error}</h1>
        {load.reason === 'no_session' ? (
          <Link className="as-btn as-btn--primary" to="/login">
            {c.states.goToSignIn}
          </Link>
        ) : null}
        {load.reason === 'error' ? (
          <button type="button" className="as-btn" onClick={() => void reloadDirectory()}>
            {c.states.retry}
          </button>
        ) : null}
      </div>
    );
  }

  const self = person?.isSelf === true;
  const canManage = person?.canManage === true && !self;

  return (
    <div className="pm-page">
      <header className="pm-head">
        <p className="pm-eyebrow">{c.eyebrow}</p>
        <h1 className="pm-title">
          <span className="pm-title__main">{c.title}</span>
          <span className="pm-title__sub">{c.subtitle}</span>
        </h1>
      </header>

      <div className="pm-tabs" role="tablist" aria-label={c.title}>
        {(['people', 'sessions', 'security'] as Tab[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`pm-tab${tab === key ? ' is-active' : ''}`}
            onClick={() => setTab(key)}
          >
            {c.tabs[key]}
          </button>
        ))}
      </div>

      {problem ? (
        <p className="pm-problem" role="alert">
          <AlertTriangle size={14} /> {problem}
        </p>
      ) : null}
      {notice ? (
        <p className="pm-notice" role="status">
          <Check size={14} /> {notice}
        </p>
      ) : null}

      {tab === 'people' ? (
        <div className="pm-body">
          <aside className="pm-card pm-list" aria-label={c.tabs.people}>
            <div className="pm-list__head">
              <input
                className="pm-input"
                placeholder={c.people.search}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label={c.people.search}
              />
              <span className="pm-count">{c.people.count(visiblePeople.length)}</span>
            </div>
            <ul className="pm-list__items">
              {visiblePeople.map((row) => (
                <li key={row.userId}>
                  <button
                    type="button"
                    className={`pm-person${selected === row.userId ? ' is-active' : ''}`}
                    onClick={() => void openPerson(row.userId)}
                  >
                    <span className="pm-person__name">{row.name}</span>
                    <span className="pm-person__meta">
                      <span>{formatNumber(row.roleCount)}</span>
                      <span className="pm-dot" aria-hidden="true">·</span>
                      <span>{formatNumber(row.overrideCount)}</span>
                      {row.liveSessions > 0 ? (
                        <>
                          <span className="pm-dot" aria-hidden="true">·</span>
                          <span className="pm-person__live">{formatNumber(row.liveSessions)}</span>
                        </>
                      ) : null}
                    </span>
                    {!row.isActive ? <span className="pm-badge pm-badge--warn">{c.people.inactive}</span> : null}
                    {!row.hasAccount ? <span className="pm-badge">{c.people.noSignIn}</span> : null}
                  </button>
                </li>
              ))}
              {visiblePeople.length === 0 ? <li className="pm-empty">{c.people.empty}</li> : null}
            </ul>
          </aside>

          <section className="pm-detail" aria-label={c.tabs.people}>
            {!person ? (
              <div className="pm-card pm-empty-card">{c.people.pick}</div>
            ) : (
              <>
                <div className="pm-card pm-summary">
                  <div className="pm-summary__head">
                    <div>
                      <p className="pm-summary__name">{person.user.name}</p>
                      <p className="pm-summary__meta">
                        {c.people.liveSessions(person.liveSessions)}
                        {person.user.lastSeenAt ? ` · ${new Date(person.user.lastSeenAt).toLocaleDateString('ar-EG')}` : ''}
                      </p>
                    </div>
                    <div className="pm-summary__metrics">
                      <div className="pm-metric">
                        <span className="pm-metric__value">{formatNumber(person.roles.length)}</span>
                        <span className="pm-metric__label">{c.person.roles}</span>
                      </div>
                      <div className="pm-metric">
                        <span className="pm-metric__value">{formatNumber(person.overrides.length)}</span>
                        <span className="pm-metric__label">{c.person.overrides}</span>
                      </div>
                      <div className="pm-metric">
                        <span className="pm-metric__value">{formatNumber(person.effective.length)}</span>
                        <span className="pm-metric__label">{c.person.effective}</span>
                      </div>
                    </div>
                  </div>
                  {self ? <p className="pm-note">{c.person.selfNote}</p> : null}
                </div>

                <div className="pm-card">
                  <p className="pm-section-title">{c.person.roles}</p>
                  {person.roles.length === 0 ? <p className="pm-muted">{c.people.noRoles}</p> : null}
                  <ul className="pm-rows">
                    {person.roles.map((role) => (
                      <li key={role.id} className="pm-row">
                        <span className="pm-row__main">
                          <span className="pm-row__title">{role.roleName}</span>
                          <span className="pm-row__code" dir="ltr">{role.roleCode}</span>
                        </span>
                        <span className="pm-row__scope">{role.scopeLabel}</span>
                        <span className="pm-row__date">
                          {role.expiresOn ? `${c.person.expires} ${role.expiresOn}` : '—'}
                          {role.expired ? <span className="pm-badge pm-badge--warn">{c.person.expired}</span> : null}
                        </span>
                        {canManage && !role.expired ? (
                          <button
                            type="button"
                            className="as-btn as-btn--sm pm-danger"
                            onClick={() => {
                              setPending({ kind: 'removeRole', role });
                              setPendingReason('');
                            }}
                          >
                            {c.person.removeRole}
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pm-card">
                  <p className="pm-section-title">{c.person.overrides}</p>
                  {person.overrides.length === 0 ? <p className="pm-muted">{c.people.noOverrides}</p> : null}
                  <ul className="pm-rows">
                    {person.overrides.map((override) => (
                      <li key={override.id} className="pm-row">
                        <span className="pm-row__main">
                          <span className="pm-row__title" dir={arabic ? 'rtl' : 'ltr'} title={override.permissionCode}>
                            {permissionText(override.permissionCode)}
                          </span>
                          <span className="pm-row__reason">{override.reason}</span>
                        </span>
                        <span className={`pm-badge ${override.effect === 'allow' ? 'pm-badge--allow' : 'pm-badge--deny'}`}>
                          {override.effect === 'allow' ? c.person.granted : c.person.withdrawn}
                        </span>
                        <span className="pm-row__scope">{override.scopeLabel}</span>
                        <span className="pm-row__date">
                          {override.expiresAt ? `${c.person.expires} ${override.expiresAt.slice(0, 10)}` : '—'}
                          {override.expired ? <span className="pm-badge pm-badge--warn">{c.person.expired}</span> : null}
                        </span>
                        {canManage ? (
                          <button
                            type="button"
                            className="as-btn as-btn--sm"
                            onClick={() => {
                              setPending({ kind: 'clear', override });
                              setPendingReason('');
                            }}
                          >
                            {c.person.remove}
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>

                {pending ? (
                  <div className="pm-card pm-pending" role="alertdialog" aria-label={c.person.reason}>
                    <p className="pm-section-title">
                      {pending.kind === 'clear' ? c.person.remove : c.person.removeRole}
                      {pending.kind === 'clear'
                        ? ` — ${pending.override.permissionCode}`
                        : pending.kind === 'removeRole'
                          ? ` — ${pending.role.roleName}`
                          : ''}
                    </p>
                    <label className="pm-field">
                      <span>{c.person.reason}</span>
                      <input
                        className="pm-input"
                        value={pendingReason}
                        onChange={(event) => setPendingReason(event.target.value)}
                        autoFocus
                      />
                    </label>
                    <div className="pm-actions">
                      <button type="button" className="as-btn" onClick={() => setPending(null)}>
                        {c.form.cancel}
                      </button>
                      <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void confirmPending()}>
                        {c.person.remove}
                      </button>
                    </div>
                  </div>
                ) : null}

                {canManage ? (
                  <div className="pm-card pm-forms">
                    <div className="pm-form">
                      <p className="pm-section-title">{c.form.title}</p>
                      <label className="pm-field">
                        <span>{c.form.permission}</span>
                        <select className="pm-input" value={permission} onChange={(event) => setPermission(event.target.value)}>
                          <option value="">{c.form.permissionPlaceholder}</option>
                          {modules.map(([module, rows]) => (
                            <optgroup key={module} label={permissionModuleAr(module) ?? module}>
                              {rows.map((row) => (
                                <option key={row.code} value={row.code} title={row.code}>
                                  {permissionText(row.code)}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </label>
                      <label className="pm-field">
                        <span>{c.form.scope}</span>
                        <select className="pm-input" value={scope} onChange={(event) => setScope(event.target.value)}>
                          <option value="">{c.form.scopePlaceholder}</option>
                          {scopes.map((option) => (
                            <option key={scopeValue(option.type, option.id)} value={scopeValue(option.type, option.id)}>
                              {option.parentLabel ? `${option.label} — ${option.parentLabel}` : option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="pm-field">
                        <span>{c.form.effect}</span>
                        <div className="pm-segment" role="group" aria-label={c.form.effect}>
                          <button
                            type="button"
                            className={`pm-segment__item${effect === 'allow' ? ' is-active' : ''}`}
                            aria-pressed={effect === 'allow'}
                            onClick={() => setEffect('allow')}
                          >
                            {c.form.allow}
                          </button>
                          <button
                            type="button"
                            className={`pm-segment__item${effect === 'deny' ? ' is-active is-deny' : ''}`}
                            aria-pressed={effect === 'deny'}
                            onClick={() => setEffect('deny')}
                          >
                            {c.form.deny}
                          </button>
                        </div>
                      </div>
                      <label className="pm-field">
                        <span>{c.form.reason}</span>
                        <input className="pm-input" value={reason} onChange={(event) => setReason(event.target.value)} placeholder={c.form.reasonHint} />
                      </label>
                      <div className="pm-field">
                        <DateField value={expiry} onChange={setExpiry} label={c.form.expiry} hint={c.form.expiryHint} mode="date" />
                      </div>
                      <div className="pm-actions">
                        <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void applyDecision()}>
                          {busy ? c.form.applying : c.form.apply}
                        </button>
                      </div>
                    </div>

                    <div className="pm-form">
                      <p className="pm-section-title">{c.person.roles}</p>
                      <label className="pm-field">
                        <span>{c.form.role}</span>
                        <select className="pm-input" value={roleCode} onChange={(event) => setRoleCode(event.target.value)}>
                          <option value="">{c.form.rolePlaceholder}</option>
                          {roles.map((role) => (
                            <option key={role.code} value={role.code}>
                              {role.nameAr}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="pm-field">
                        <span>{c.form.reason}</span>
                        <input className="pm-input" value={roleReason} onChange={(event) => setRoleReason(event.target.value)} placeholder={c.form.reasonHint} />
                      </label>
                      <div className="pm-field">
                        <DateField value={roleExpiry} onChange={setRoleExpiry} label={c.form.expiry} hint={c.form.expiryHint} mode="date" />
                      </div>
                      <div className="pm-actions">
                        <button type="button" className="as-btn" disabled={busy} onClick={() => void assignRole()}>
                          {busy ? c.form.assigning : c.form.assignRole}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="pm-note">{self ? c.person.cannotEditSelf : c.person.selfNote}</p>
                )}

                <div className="pm-card">
                  <p className="pm-section-title">{c.person.effective}</p>
                  <p className="pm-muted pm-hint">{c.person.effectiveNote}</p>
                  {person.effective.length === 0 ? <p className="pm-muted">{c.people.noEffective}</p> : null}
                  {effectiveByModule.map(([module, rows]) => (
                    <div key={module} className="pm-module">
                      <p className="pm-module__name" dir={arabic ? 'rtl' : 'ltr'}>{permissionModuleAr(module) ?? module}</p>
                      <ul className="pm-perms">
                        {rows.map((row) => (
                          <li key={`${row.permissionCode}-${row.scopeType}-${row.scopeId ?? 'all'}`} className="pm-perm">
                            <span className="pm-perm__code" dir={arabic ? 'rtl' : 'ltr'} title={row.permissionCode}>
                              {permissionText(row.permissionCode)}
                            </span>
                            <span className="pm-perm__scope">{row.scopeLabel}</span>
                            <span className="pm-perm__source" dir="ltr">{row.source}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>

                <div className="pm-card">
                  <p className="pm-section-title">{c.audit.title}</p>
                  <p className="pm-muted pm-hint">{c.audit.hint}</p>
                  {audit.length === 0 ? <p className="pm-muted">{c.audit.empty}</p> : null}
                  <ul className="pm-audit">
                    {audit.map((row) => (
                      <li key={row.id} className="pm-audit__row">
                        <span className="pm-audit__event" dir="ltr">{row.eventType}</span>
                        <span className="pm-audit__time">{new Date(row.occurredAt).toLocaleString('ar-EG')}</span>
                        <span className="pm-audit__actor">
                          {c.audit.by} {row.actorName ?? '—'}
                        </span>
                        {typeof row.summary?.reason === 'string' && row.summary.reason ? (
                          <span className="pm-audit__reason">{String(row.summary.reason)}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </section>
        </div>
      ) : null}

      {tab === 'sessions' ? (
        <div className="pm-card pm-sessions">
          <div className="pm-sessions__head">
            <div>
              <p className="pm-section-title">{c.sessions.title}</p>
              <p className="pm-muted pm-hint">{c.sessions.hint}</p>
            </div>
            <label className="pm-check">
              <input
                className="pm-check__box"
                type="checkbox"
                checked={liveOnly}
                onChange={(event) => setLiveOnly(event.target.checked)}
              />
              <span>{c.sessions.liveOnly}</span>
            </label>
          </div>
          {sessions.length === 0 ? <p className="pm-muted">{c.sessions.empty}</p> : null}
          <ul className="pm-rows">
            {sessions.map((session) => (
              <li key={session.id} className="pm-row pm-row--session">
                <span className="pm-row__main">
                  <span className="pm-row__title">{session.userName}</span>
                  <span className="pm-row__device">
                    {session.userAgent ? <Monitor size={12} /> : <Smartphone size={12} />}
                    <span className="pm-row__agent">{session.userAgent ?? c.sessions.unknownDevice}</span>
                  </span>
                </span>
                <span className="pm-row__scope" dir="ltr">{session.ip ?? '—'}</span>
                <span className="pm-row__date">{new Date(session.createdAt).toLocaleString('ar-EG')}</span>
                <span className={`pm-badge ${session.live ? 'pm-badge--allow' : 'pm-badge--deny'}`}>
                  {session.live ? c.sessions.live : c.sessions.revoked}
                </span>
                {session.isCurrent ? <span className="pm-badge pm-badge--current">{c.sessions.current}</span> : null}
                {session.live && !session.isCurrent ? (
                  <button
                    type="button"
                    className="as-btn as-btn--sm pm-danger"
                    onClick={() => {
                      setPending({ kind: 'revokeSession', session });
                      setPendingReason('');
                    }}
                  >
                    {c.sessions.end}
                  </button>
                ) : null}
                {session.revokedReason ? (
                  <span className="pm-row__reason">
                    {c.sessions.endedBy} {session.revokedByName ?? '—'} — {session.revokedReason}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          {pending?.kind === 'revokeSession' ? (
            <div className="pm-pending" role="alertdialog" aria-label={c.sessions.reasonPrompt}>
              <p className="pm-section-title">
                {c.sessions.end} — {pending.session.userName}
              </p>
              <label className="pm-field">
                <span>{c.sessions.reasonPrompt}</span>
                <input className="pm-input" value={pendingReason} onChange={(event) => setPendingReason(event.target.value)} autoFocus />
              </label>
              <div className="pm-actions">
                <button type="button" className="as-btn" onClick={() => setPending(null)}>
                  {c.form.cancel}
                </button>
                <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void confirmPending()}>
                  {c.sessions.end}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'security' ? (
        <div className="pm-card pm-security">
          <p className="pm-section-title">
            <KeyRound size={15} /> {c.mfa.title}
          </p>
          <p className="pm-muted pm-hint">{c.mfa.hint}</p>

          {mfa ? (
            <p className={`pm-badge ${mfa.confirmed ? 'pm-badge--allow' : 'pm-badge--warn'}`}>
              {mfa.confirmed ? <ShieldCheck size={12} /> : <ShieldOff size={12} />}
              {mfa.confirmed ? c.mfa.on : mfa.enrolled ? c.mfa.pending : c.mfa.off}
            </p>
          ) : (
            <p className="pm-muted">{c.states.loading}</p>
          )}

          {mfa && !mfa.confirmed ? (
            <div className="pm-mfa">
              {!enrolment ? (
                <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void startEnrolment()}>
                  {c.mfa.start}
                </button>
              ) : (
                <>
                  <p className="pm-field">
                    <span>{c.mfa.secret}</span>
                    <code className="pm-secret" dir="ltr">{enrolment.secret}</code>
                    <span className="pm-muted pm-hint">{c.mfa.secretHint}</span>
                  </p>
                  <p className="pm-field">
                    <span>{c.mfa.uri}</span>
                    <code className="pm-secret pm-secret--uri" dir="ltr">{enrolment.otpauthUri}</code>
                  </p>
                  <label className="pm-field">
                    <span>{c.mfa.code}</span>
                    <input
                      className="pm-input pm-input--code"
                      dir="ltr"
                      inputMode="numeric"
                      value={mfaCode}
                      onChange={(event) => setMfaCode(event.target.value)}
                      placeholder="000000"
                    />
                    <span className="pm-muted pm-hint">{c.mfa.codeHint}</span>
                  </label>
                  <div className="pm-actions">
                    <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void confirmEnrolment()}>
                      {c.mfa.confirm}
                    </button>
                  </div>
                  <p className="pm-muted pm-hint">{c.mfa.storedNote}</p>
                </>
              )}
            </div>
          ) : null}

          {mfa?.confirmed ? (
            <div className="pm-mfa">
              <p className="pm-muted">{c.mfa.required}</p>
              <label className="pm-field">
                <span>{c.mfa.code}</span>
                <input
                  className="pm-input pm-input--code"
                  dir="ltr"
                  inputMode="numeric"
                  value={disableCode}
                  onChange={(event) => setDisableCode(event.target.value)}
                  placeholder="000000"
                />
                <span className="pm-muted pm-hint">{c.mfa.disableHint}</span>
              </label>
              <div className="pm-actions">
                <button type="button" className="as-btn pm-danger" disabled={busy} onClick={() => void removeFactor()}>
                  {c.mfa.disable}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
