import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AlertTriangle, Archive, Check, Copy, Save, ShieldCheck, Users, X } from 'lucide-react';
import {
  getRolesRepository,
  type Explanation,
  type PermissionRow,
  type RoleImpact,
  type RoleRow,
} from '../../core/roles';
import { formatNumber } from '../../core/format';
import { permissionLabelAr, permissionModuleAr } from '../../core/permissions/labels';
import './roles.css';

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; roles: RoleRow[]; permissions: PermissionRow[] };

interface Draft {
  code: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  sortOrder: number;
  sectionId: string | null;
  permissionCodes: Set<string>;
  isNew: boolean;
  isSystem: boolean;
}

/**
 * Roles and permissions.
 *
 * The list is what the organisation has; the editor is one role at a time, and the impact of saving it sits beside
 * the save button rather than in a report somewhere else. Two things on this screen are deliberately not controls:
 * the code (permissions and assignments point at it) and whether a refusal happened — that comes from the database,
 * and the message here only repeats what the server said.
 *
 * The permission matrix is a set, not a stream of toggles: the whole set is saved in one call, so a matrix cannot be
 * half-saved. Copying one role's set onto another is a local operation until the same save.
 */
export function Roles() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getRolesRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [impact, setImpact] = useState<RoleImpact | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [copyFrom, setCopyFrom] = useState('');
  const [explainFor, setExplainFor] = useState<string | null>(null);
  const [explainPermission, setExplainPermission] = useState('');
  const [explanation, setExplanation] = useState<Explanation | null>(null);

  const reload = useCallback(() => {
    let alive = true;
    setLoad({ kind: 'loading' });
    void Promise.all([repo.list(), repo.permissions()]).then(([roles, permissions]) => {
      if (!alive) return;
      if (!roles.ok) {
        setLoad({ kind: 'failed', messageKey: roles.messageKey, reason: roles.reason });
        return;
      }
      if (!permissions.ok) {
        setLoad({ kind: 'failed', messageKey: permissions.messageKey, reason: permissions.reason });
        return;
      }
      setLoad({ kind: 'ready', roles: roles.roles, permissions: permissions.permissions });
    });
    return () => {
      alive = false;
    };
  }, [repo]);

  useEffect(() => reload(), [reload]);

  const say = (key: string) => {
    const translated = t(key);
    return translated === key ? key : translated;
  };

  const roles = load.kind === 'ready' ? load.roles : [];
  const permissions = load.kind === 'ready' ? load.permissions : [];

  const modules = useMemo(() => ['all', ...Array.from(new Set(permissions.map((p) => p.module))).sort()], [permissions]);

  const openRole = (role: RoleRow) => {
    setSelected(role.code);
    setProblem(null);
    setNotice(null);
    setExplanation(null);
    setConfirmArchive(false);
    setDraft({
      code: role.code,
      nameAr: role.nameAr,
      nameEn: role.nameEn,
      descriptionAr: role.descriptionAr ?? '',
      descriptionEn: role.descriptionEn ?? '',
      sortOrder: role.sortOrder,
      sectionId: role.sectionId,
      permissionCodes: new Set(),
      isNew: false,
      isSystem: role.isSystem,
    });
    void repo.impact(role.code).then((result) => {
      if (!result.ok) {
        setProblem(say(result.messageKey));
        return;
      }
      setImpact(result.impact);
      setDraft((current) =>
        current && current.code === role.code
          ? { ...current, permissionCodes: new Set(result.impact.permissionCodes) }
          : current,
      );
    });
  };

  const startNew = () => {
    setSelected(null);
    setImpact(null);
    setProblem(null);
    setNotice(null);
    setExplanation(null);
    setConfirmArchive(false);
    setDraft({
      code: '',
      nameAr: '',
      nameEn: '',
      descriptionAr: '',
      descriptionEn: '',
      sortOrder: (roles.at(-1)?.sortOrder ?? 0) + 10,
      sectionId: null,
      permissionCodes: new Set(),
      isNew: true,
      isSystem: false,
    });
  };

  const toggle = (code: string) => {
    setDraft((current) => {
      if (!current) return current;
      const next = new Set(current.permissionCodes);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return { ...current, permissionCodes: next };
    });
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.nameAr.trim() || !draft.nameEn.trim() || (!draft.isNew && !draft.code)) {
      setProblem(t('roles.errors.names'));
      return;
    }
    setBusy(true);
    const result = await repo.save({
      code: draft.code,
      nameAr: draft.nameAr.trim(),
      nameEn: draft.nameEn.trim(),
      descriptionAr: draft.descriptionAr.trim() || null,
      descriptionEn: draft.descriptionEn.trim() || null,
      sortOrder: draft.sortOrder,
      sectionId: draft.sectionId,
      permissionCodes: [...draft.permissionCodes],
    });
    setBusy(false);
    if (!result.ok) {
      setProblem(say(result.message));
      return;
    }
    setProblem(null);
    setNotice(t('roles.notices.saved'));
    setImpact(result.impact ?? null);
    setDraft((current) => (current ? { ...current, isNew: false } : current));
    reload();
  };

  // A role people hold is not archived by one click. The database refuses it without the flag; this is where the
  // person says they meant it, with the number in front of them.
  const askArchive = () => {
    if (!draft || draft.isNew) return;
    if ((impact?.activeAssignments ?? 0) > 0) {
      setConfirmArchive(true);
      return;
    }
    void archive(false);
  };

  const archive = async (force: boolean) => {
    if (!draft || draft.isNew) return;
    setConfirmArchive(false);
    setBusy(true);
    const result = await repo.archive(draft.code, force);
    setBusy(false);
    if (!result.ok) {
      setProblem(say(result.message));
      return;
    }
    setProblem(null);
    setNotice(t('roles.notices.archived'));
    setDraft(null);
    setImpact(null);
    setSelected(null);
    reload();
  };

  const explain = async () => {
    if (!explainFor || !explainPermission) return;
    const result = await repo.explain(explainFor, explainPermission);
    setExplanation(result.ok ? result.explanation : null);
    if (!result.ok) setProblem(say(result.messageKey));
  };

  if (load.kind === 'loading') return <p className="rl-state">{t('roles.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="rl-state rl-state--card">
        <h1>{say(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('roles.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  const active = roles.filter((r) => !r.archived);
  const visible = draft
    ? permissions.filter(
        (p) =>
          (moduleFilter === 'all' || p.module === moduleFilter) &&
          (filter.trim() === '' ||
            p.code.toLowerCase().includes(filter.trim().toLowerCase()) ||
            (permissionLabelAr(p.code) ?? '').includes(filter.trim()) ||
            (p.description ?? '').toLowerCase().includes(filter.trim().toLowerCase())),
      )
    : [];

  return (
    <div className="rl-page">
      <header className="rl-head">
        <p className="rl-eyebrow">{t('roles.eyebrow')}</p>
        <h1 className="rl-title">
          <span className="rl-title__main">{t('roles.title')}</span>
          <span className="rl-title__sub">{t('roles.subtitle')}</span>
        </h1>
      </header>

      {problem && <p className="rl-problem">{problem}</p>}
      {notice && <p className="rl-notice">{notice}</p>}

      <div className="rl-body">
        {/* ---------------------------------------------------------------- the list */}
        <aside className="rl-list" aria-label={t('roles.listLabel')}>
          <div className="rl-list__head">
            <span className="rl-count" dir="auto">
              {t('roles.count', { count: active.length, archived: formatNumber(roles.length - active.length) })}
            </span>
            <button type="button" className="as-btn as-btn--small" onClick={startNew}>
              + {t('roles.new')}
            </button>
          </div>
          <ul className="rl-list__items">
            {roles.map((role) => (
              <li key={role.code}>
                <button
                  type="button"
                  className={`rl-item${selected === role.code ? ' is-active' : ''}${role.archived ? ' is-archived' : ''}`}
                  onClick={() => openRole(role)}
                >
                  <span className="rl-item__name">{arabic ? role.nameAr : role.nameEn}</span>
                  <span className="rl-item__code" dir="ltr">
                    {role.code}
                  </span>
                  <span className="rl-item__meta">
                    <span>
                      <ShieldCheck size={12} /> {formatNumber(role.permissionCount)}
                    </span>
                    <span>
                      <Users size={12} /> {formatNumber(role.holderCount)}
                    </span>
                    {role.archived && <span className="rl-item__archived">{t('roles.archived')}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {/* ---------------------------------------------------------------- the editor */}
        {draft ? (
          <section className="rl-editor" aria-label={t('roles.editorLabel')}>
            <div className="rl-editor__fields">
              <label className="rl-field">
                <span>{t('roles.fields.nameAr')}</span>
                <input className="rl-field__input" value={draft.nameAr} onChange={(e) => setDraft({ ...draft, nameAr: e.target.value })} />
              </label>
              <label className="rl-field">
                <span>{t('roles.fields.nameEn')}</span>
                <input className="rl-field__input" dir="ltr" value={draft.nameEn} onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })} />
              </label>
              <label className="rl-field">
                <span>{t('roles.fields.code')}</span>
                <input
                  dir="ltr"
                  value={draft.code}
                  readOnly={!draft.isNew}
                  className={draft.isNew ? '' : 'is-locked'}
                  onChange={(e) => setDraft({ ...draft, code: e.target.value.toLowerCase() })}
                />
                <span className="rl-field__hint">{t('roles.fields.codeHint')}</span>
              </label>
              <label className="rl-field">
                <span>{t('roles.fields.order')}</span>
                <input
                  type="number"
                  dir="ltr"
                  value={draft.sortOrder}
                  onChange={(e) => setDraft({ ...draft, sortOrder: Number(e.target.value) || 100 })}
                />
              </label>
              <label className="rl-field rl-field--wide">
                <span>{t('roles.fields.descriptionAr')}</span>
                <input
                  value={draft.descriptionAr}
                  onChange={(e) => setDraft({ ...draft, descriptionAr: e.target.value })}
                />
              </label>
              <label className="rl-field rl-field--wide">
                <span>{t('roles.fields.descriptionEn')}</span>
                <input
                  dir="ltr"
                  value={draft.descriptionEn}
                  onChange={(e) => setDraft({ ...draft, descriptionEn: e.target.value })}
                />
              </label>
            </div>

            {/* what changes if this is saved: beside the save button, not in another report */}
            {impact && (
              <div className="rl-impact" aria-label={t('roles.impact.title')}>
                <div className="rl-impact__main">
                  <p className="rl-impact__title">{t('roles.impact.title')}</p>
                  <div className="rl-impact__grid">
                    <div className="rl-impact__metric">
                      <span className="rl-impact__value">{formatNumber(draft.permissionCodes.size)}</span>
                      <span className="rl-impact__label">{t('roles.impact.permissions')}</span>
                    </div>
                    <div className="rl-impact__metric">
                      <span className="rl-impact__value">{formatNumber(impact.activeAssignments)}</span>
                      <span className="rl-impact__label">{t('roles.impact.holders')}</span>
                    </div>
                    <div className="rl-impact__metric">
                      <span className="rl-impact__value">{formatNumber(impact.raciTasks)}</span>
                      <span className="rl-impact__label">{t('roles.impact.raci')}</span>
                    </div>
                  </div>
                </div>

                <div className="rl-impact__side">
                  {impact.holders.length > 0 ? (
                    <p className="rl-impact__holders">
                      <Users size={13} /> {impact.holders.map((h) => h.name ?? '—').join(' · ')}
                      {impact.activeAssignments > impact.holders.length && (
                        <span className="rl-impact__more">
                          {' '}
                          {t('roles.impact.moreHolders', {
                            count: impact.activeAssignments - impact.holders.length,
                          })}
                        </span>
                      )}
                    </p>
                  ) : (
                    <p className="rl-impact__holders rl-impact__holders--none">{t('roles.impact.noHolders')}</p>
                  )}
                  {impact.coveringRoles.length > 0 && (
                    <p className="rl-impact__cover">
                      {t('roles.impact.coveredBy', { roles: impact.coveringRoles.join('، ') })}
                    </p>
                  )}
                </div>

                {impact.canManageRoles && (
                  <p className="rl-impact__warn">
                    <AlertTriangle size={13} /> {t('roles.impact.carriesAuthority')}
                  </p>
                )}
              </div>
            )}

            {/* the matrix */}
            <div className="rl-matrix">
              <div className="rl-matrix__head">
                <input
                  className="rl-matrix__search"
                  placeholder={t('roles.matrix.search')}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <select className="rl-field__input" value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} aria-label={t('roles.matrix.module')}>
                  {modules.map((m) => (
                    <option key={m} value={m}>
                      {m === 'all' ? t('roles.matrix.allModules') : m}
                    </option>
                  ))}
                </select>
                <select
                  value={copyFrom}
                  aria-label={t('roles.matrix.copyFrom')}
                  onChange={(e) => {
                    const source = roles.find((r) => r.code === e.target.value);
                    setCopyFrom(e.target.value);
                    if (!source) return;
                    void repo.impact(source.code).then((result) => {
                      if (result.ok) setDraft((current) => (current ? { ...current, permissionCodes: new Set(result.impact.permissionCodes) } : current));
                    });
                  }}
                >
                  <option value="">{t('roles.matrix.copyFrom')}</option>
                  {roles.filter((r) => !r.archived).map((r) => (
                    <option key={r.code} value={r.code}>
                      {arabic ? r.nameAr : r.nameEn}
                    </option>
                  ))}
                </select>
                <span className="rl-matrix__count" dir="auto">
                  {t('roles.matrix.selected', { count: draft.permissionCodes.size })}
                </span>
              </div>

              <ul className="rl-matrix__list">
                {visible.map((permission) => {
                  const on = draft.permissionCodes.has(permission.code);
                  return (
                    <li key={permission.code}>
                      <label className={`rl-perm${on ? ' is-on' : ''}`}>
                        <input className="rl-field__input" type="checkbox" checked={on} onChange={() => toggle(permission.code)} />
                        <span className="rl-perm__code" dir="ltr">
                          {permission.code}
                        </span>
                        <span className="rl-perm__module">{permissionModuleAr(permission.module) ?? permission.module}</span>
                        {/* The catalogue reads in Arabic (owner's decision 2026-12-28) and the code stays as the database
                            holds it: it is what the server checks, and the English description in 0012 stays beside it
                            for the English screen. */}
                        <span className="rl-perm__desc">
                          {arabic ? (permissionLabelAr(permission.code) ?? permission.description ?? '') : (permission.description ?? '')}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>

            {confirmArchive && (
              <div className="rl-confirm" role="alertdialog" aria-label={t('roles.confirm.title')}>
                <div>
                  <p className="rl-confirm__title">{t('roles.confirm.title')}</p>
                  <p className="rl-confirm__body">
                    {t('roles.confirm.body', { count: impact?.activeAssignments ?? 0, name: draft.nameAr })}
                  </p>
                </div>
                <div className="rl-confirm__actions">
                  <button type="button" className="as-btn" onClick={() => setConfirmArchive(false)}>
                    {t('roles.confirm.no')}
                  </button>
                  <button type="button" className="as-btn rl-confirm__danger" disabled={busy} onClick={() => void archive(true)}>
                    {t('roles.confirm.yes')}
                  </button>
                </div>
              </div>
            )}

            <div className="rl-actions">
              {!draft.isNew && !draft.isSystem && !confirmArchive && (
                // Not offered until the impact is read: archiving a role people hold needs the number in front of
                // the person, and a click that lands before it arrives would skip the question.
                <button type="button" className="as-btn rl-archive" disabled={busy || !impact} onClick={askArchive}>
                  <Archive size={14} /> {t('roles.actions.archive')}
                </button>
              )}
              <button type="button" className="as-btn" onClick={() => { setDraft(null); setImpact(null); setSelected(null); }}>
                {t('roles.actions.cancel')}
              </button>
              <button type="button" className="as-btn as-btn--primary" disabled={busy} onClick={() => void save()}>
                <Save size={14} /> {busy ? t('roles.actions.saving') : t('roles.actions.save')}
              </button>
            </div>
          </section>
        ) : (
          <section className="rl-editor rl-editor--empty">
            <p>{t('roles.pick')}</p>
          </section>
        )}
      </div>

      {/* ---------------------------------------------------------------- the simulator */}
      {selected && impact && (
        <section className="rl-sim" aria-label={t('roles.sim.title')}>
          <p className="rl-sim__title">{t('roles.sim.title')}</p>
          <p className="rl-sim__hint">{t('roles.sim.hint')}</p>
          <div className="rl-sim__controls">
            <select className="rl-field__input" value={explainFor ?? ''} onChange={(e) => setExplainFor(e.target.value || null)} aria-label={t('roles.sim.person')}>
              <option value="">{t('roles.sim.person')}</option>
              {impact.holders.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name ?? h.id}
                </option>
              ))}
            </select>
            <select className="rl-field__input" value={explainPermission} onChange={(e) => setExplainPermission(e.target.value)} aria-label={t('roles.sim.permission')}>
              <option value="">{t('roles.sim.permission')}</option>
              {permissions.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code}
                </option>
              ))}
            </select>
            <button type="button" className="as-btn as-btn--small" onClick={() => void explain()} disabled={!explainFor || !explainPermission}>
              <Copy size={13} /> {t('roles.sim.run')}
            </button>
          </div>
          {impact.holders.length === 0 && <p className="rl-sim__none">{t('roles.sim.noHolders')}</p>}
          {explanation && (
            <div className={`rl-verdict rl-verdict--${explanation.allowed ? 'yes' : 'no'}`}>
              <span className="rl-verdict__mark">{explanation.allowed ? <Check size={14} /> : <X size={14} />}</span>
              <span className="rl-verdict__text">
                {explanation.allowed ? t('roles.sim.allowed') : t('roles.sim.refused')} — {explanation.decidedBy}
              </span>
              {explanation.roleGrants.length > 0 && (
                <span className="rl-verdict__why" dir="ltr">
                  {explanation.roleGrants.map((g) => `${g.role} (${g.scopeType})`).join(' · ')}
                </span>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
