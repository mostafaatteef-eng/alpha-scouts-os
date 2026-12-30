import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { permissionLabelAr } from '../../core/permissions/labels';
import { AlertTriangle, Check, Plus, Send, Trash2 } from 'lucide-react';
import {
  STATUSES,
  getWorkflowRepository,
  problems,
  toPayload,
  type ActivityStatusName,
  type Workflow,
  type WorkflowEdge,
  type WorkflowVersion,
} from '../../core/workflow';
import { formatNumber } from '../../core/format';
import { VersionRow, versionState } from '../components/VersionRow';
import './workflow-settings.css';

/**
 * The activity workflow, seen whole.
 *
 * The edges are a table, not a set of forms: "from → to, and the permission that makes the move" is the whole of the
 * rule, and it can be read in one look. The two switches sit beside the table because they belong to it — and the
 * automatic close carries a plain sentence saying it is recorded but not running, because a switch that looks live
 * and does nothing is worse than no switch.
 */
const EMPTY: Workflow = {
  edges: [],
  selfApprovalAllowed: true,
  autoClose: { enabled: false, daysAfterEnd: null },
};

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; published: Workflow | null; versions: WorkflowVersion[]; canPublish: boolean }
  | { kind: 'failed'; messageKey: string; reason: string };

export function WorkflowSettings() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getWorkflowRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [draft, setDraft] = useState<Workflow>(EMPTY);
  const [dirty, setDirty] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'workflow.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const answers = await guard(() => Promise.all([repo.read(null), repo.versions()]), () => setLoad({ kind: 'failed', messageKey: 'workflow.states.error', reason: 'error' }));
    if (!answers) return;
    const [read, versions] = answers;
    if (!read.ok) {
      setLoad({ kind: 'failed', messageKey: read.messageKey, reason: read.reason });
      return;
    }
    if (!versions.ok) {
      setLoad({ kind: 'failed', messageKey: versions.messageKey, reason: versions.reason });
      return;
    }
    const canPublish = versions.versions.length > 0 || read.published;
    setLoad({ kind: 'ready', published: read.workflow, versions: versions.versions, canPublish });
    setDraft(read.workflow ? structuredClone(read.workflow) : structuredClone(EMPTY));
    setDirty(false);
  }, [repo]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const issues = useMemo(() => problems(draft), [draft]);

  const setEdge = (index: number, patch: Partial<WorkflowEdge>) => {
    setDraft((current) => ({ ...current, edges: current.edges.map((edge, i) => (i === index ? { ...edge, ...patch } : edge)) }));
    setDirty(true);
  };

  const addEdge = () => {
    setDraft((current) => ({
      ...current,
      edges: [...current.edges, { from: 'draft', to: 'approved', permission: '', labelAr: null }],
    }));
    setDirty(true);
  };

  const removeEdge = (index: number) => {
    setDraft((current) => ({ ...current, edges: current.edges.filter((_, i) => i !== index) }));
    setDirty(true);
  };

  const propose = async () => {
    if (!reason.trim()) {
      setProblem(t('workflow.errors.reason'));
      return;
    }
    setBusy(true);
    const result = await repo.propose(draft, reason.trim());
    setBusy(false);
    if (!result.ok) {
      setProblem(t(result.message ?? 'workflow.errors.error'));
      return;
    }
    setProblem(null);
    setNotice(t('workflow.notices.proposed'));
    setReason('');
    await reload();
  };

  // Going back is a new version, not a second publication of an old one: the old row keeps its place in the history.
  const revertTo = async (version: WorkflowVersion) => {
    if (!version.workflow) return;
    setBusy(true);
    const result = await repo.propose(version.workflow, t('workflow.revertReason', { revision: formatNumber(version.revision) }));
    setBusy(false);
    if (!result.ok) {
      setProblem(t(result.message ?? 'workflow.errors.error'));
      return;
    }
    setProblem(null);
    setNotice(t('workflow.notices.reverted'));
    await reload();
  };

  const publish = async (versionId: string) => {
    setBusy(true);
    const result = await repo.publish(versionId);
    setBusy(false);
    if (!result.ok) {
      setProblem(t(result.message ?? 'workflow.errors.error'));
      return;
    }
    setProblem(null);
    setNotice(t('workflow.notices.published'));
    await reload();
  };

  if (load.kind === 'loading') return <p className="wf-state">{t('workflow.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="wf-state wf-state--card">
        <h1>{t(load.messageKey)}</h1>
      </div>
    );
  }

  const live = load.versions.find((version) => version.isActive) ?? null;
  const statusLabel = (status: ActivityStatusName) => t(`workflow.status.${status}`);

  return (
    <div className="wf-page">
      <header className="wf-head">
        <p className="wf-eyebrow">{t('workflow.eyebrow')}</p>
        <h1 className="wf-title">
          <span className="wf-title__main">{t('workflow.title')}</span>
          <span className="wf-title__sub">{t('workflow.subtitle')}</span>
        </h1>
      </header>

      {problem && <p className="wf-problem">{problem}</p>}
      {notice && <p className="wf-notice">{notice}</p>}
      {!load.published && <p className="wf-warn">{t('workflow.nothingPublished')}</p>}

      <section className="wf-card" aria-label={t('workflow.edgesLabel')}>
        <div className="wf-card__head">
          <h2 className="wf-card__title">{t('workflow.edgesLabel')}</h2>
          <span className="wf-card__meta" dir="auto">
            {live ? t('workflow.edgesVersion', { revision: formatNumber(live.revision) }) : t('workflow.noPublished')}
          </span>
          <button type="button" className="as-btn as-btn--sm" onClick={addEdge}>
            <Plus size={14} /> {t('workflow.addEdge')}
          </button>
        </div>

        {draft.edges.length === 0 ? (
          <p className="wf-empty">{t('workflow.emptyEdges')}</p>
        ) : (
          // The scroll belongs to a wrapper, never to the table itself: `display: block` on a <table> stops it
          // measuring its content, so the columns get squeezed into the container instead of overflowing it — and the
          // cell text is cut mid-word rather than scrolled to.
          // Below 700px the table becomes cards: a table scrolled sideways on a phone shows two columns at a time, and
          // the permission — the column that matters — is the one off-screen. The cards show all four at once.
          <>
          <ul className="wf-cards">
            {draft.edges.map((edge, index) => (
              <li className="wf-edge-card" key={`card-${edge.from}-${edge.to}-${index}`}>
                <label className="wf-input">
                  <span>{t('workflow.columns.from')}</span>
                  <select value={edge.from} onChange={(e) => setEdge(index, { from: e.target.value as ActivityStatusName })}>
                    {STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {statusLabel(status)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="wf-input">
                  <span>{t('workflow.columns.to')}</span>
                  <select value={edge.to} onChange={(e) => setEdge(index, { to: e.target.value as ActivityStatusName })}>
                    {STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {statusLabel(status)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="wf-input">
                  <span>{t('workflow.columns.permission')}</span>
                  <input
                    dir="ltr"
                    value={edge.permission}
                    placeholder="activities.create"
                    title={permissionLabelAr(edge.permission) ?? t('workflow.permissionUnknown')}
                    onChange={(e) => setEdge(index, { permission: e.target.value })}
                  />
                  <span className={`wf-perm${permissionLabelAr(edge.permission) ? '' : ' wf-perm--unknown'}`}>
                    {permissionLabelAr(edge.permission) ?? t('workflow.permissionUnknown')}
                  </span>
                </label>
                <label className="wf-input">
                  <span>{t('workflow.columns.label')}</span>
                  <input value={edge.labelAr ?? ''} onChange={(e) => setEdge(index, { labelAr: e.target.value || null })} />
                </label>
                <button type="button" className="as-btn as-btn--sm wf-remove" onClick={() => removeEdge(index)} aria-label={t('workflow.removeEdge')}>
                  <Trash2 size={14} /> {t('workflow.removeEdge')}
                </button>
              </li>
            ))}
          </ul>

          <div className="wf-table-wrap">
          <table className="wf-table">
            <thead>
              <tr>
                <th>{t('workflow.columns.from')}</th>
                <th aria-hidden="true" />
                <th>{t('workflow.columns.to')}</th>
                <th>{t('workflow.columns.permission')}</th>
                <th>{t('workflow.columns.label')}</th>
                <th aria-hidden="true" />
              </tr>
            </thead>
            <tbody>
              {draft.edges.map((edge, index) => (
                <tr key={`${edge.from}-${edge.to}-${index}`}>
                  <td>
                    <select value={edge.from} onChange={(e) => setEdge(index, { from: e.target.value as ActivityStatusName })}>
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {statusLabel(status)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="wf-arrow" aria-hidden="true">
                    ←
                  </td>
                  <td>
                    <select value={edge.to} onChange={(e) => setEdge(index, { to: e.target.value as ActivityStatusName })}>
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {statusLabel(status)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      dir="ltr"
                      value={edge.permission}
                      placeholder="activities.create"
                      title={permissionLabelAr(edge.permission) ?? t('workflow.permissionUnknown')}
                      onChange={(e) => setEdge(index, { permission: e.target.value })}
                    />
                    <span className={`wf-perm${permissionLabelAr(edge.permission) ? '' : ' wf-perm--unknown'}`}>
                      {permissionLabelAr(edge.permission) ?? t('workflow.permissionUnknown')}
                    </span>
                  </td>
                  <td>
                    <input value={edge.labelAr ?? ''} onChange={(e) => setEdge(index, { labelAr: e.target.value || null })} />
                  </td>
                  <td>
                    <button type="button" className="as-btn as-btn--sm wf-remove" onClick={() => removeEdge(index)} aria-label={t('workflow.removeEdge')}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          </>
        )}

        {issues.length > 0 && (
          <p className="wf-issues">
            <AlertTriangle size={13} /> {issues.map((key) => t(key)).join(' · ')}
          </p>
        )}
      </section>

      {/* the two switches */}
      <section className="wf-card" aria-label={t('workflow.switchesLabel')}>
        <h2 className="wf-card__title">{t('workflow.switchesLabel')}</h2>

        <label className="wf-switch">
          <input
            type="checkbox"
            checked={draft.selfApprovalAllowed}
            onChange={(e) => {
              setDraft((current) => ({ ...current, selfApprovalAllowed: e.target.checked }));
              setDirty(true);
            }}
          />
          <span>
            <b>{t('workflow.selfApproval')}</b>
            <em>{t('workflow.selfApprovalHint')}</em>
          </span>
        </label>

        <label className="wf-switch">
          <input
            type="checkbox"
            checked={draft.autoClose.enabled}
            onChange={(e) => {
              setDraft((current) => ({ ...current, autoClose: { ...current.autoClose, enabled: e.target.checked } }));
              setDirty(true);
            }}
          />
          <span>
            <b>{t('workflow.autoClose')}</b>
            <em>{t('workflow.autoCloseHint')}</em>
          </span>
        </label>

        <div className="wf-days">
          <label className="wf-input">
            <span>{t('workflow.daysAfterEnd')}</span>
            <input
              type="number"
              min={0}
              dir="ltr"
              value={draft.autoClose.daysAfterEnd ?? ''}
              onChange={(e) => {
                const value = e.target.value === '' ? null : Number(e.target.value);
                setDraft((current) => ({ ...current, autoClose: { ...current.autoClose, daysAfterEnd: value } }));
                setDirty(true);
              }}
            />
          </label>
          {/* The honest sentence: recorded, not running. */}
          <p className="wf-not-running">
            <AlertTriangle size={14} /> {t('workflow.autoCloseNotRunning')}
          </p>
        </div>
      </section>

      <div className="wf-propose">
        <label className="wf-input wf-input--grow">
          <span>{t('workflow.changeReason')}</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('workflow.changeReasonPlaceholder')} />
        </label>
        <button
          type="button"
          className="as-btn as-btn--primary"
          disabled={busy || !dirty || issues.length > 0}
          onClick={() => void propose()}
        >
          <Send size={14} /> {busy ? t('workflow.proposing') : t('workflow.propose')}
        </button>
      </div>

      <section className="wf-card" aria-label={t('workflow.versionsLabel')}>
        <div className="wf-card__head">
          <h2 className="wf-card__title">{t('workflow.versionsLabel')}</h2>
          <span className="wf-card__meta" dir="auto">{t('workflow.versionCount', { count: load.versions.length })}</span>
        </div>
        {load.versions.length === 0 ? (
          <p className="wf-empty">{t('workflow.emptyVersions')}</p>
        ) : (
          <ul className="wf-versions">
            {load.versions.map((version) => (
              <VersionRow
                key={version.id}
                revision={version.revision}
                status={version.status}
                isActive={version.isActive}
                anyLive={load.versions.some((row) => row.isActive)}
                reason={version.changeReason}
                meta={t('workflow.edgeCount', { count: version.workflow?.edges.length ?? 0 })}
              >
                {/* Publishing is for a draft. An older published version is not republished — it is superseded, and
                    the server refuses to publish it. Going back means a new version that copies its content. */}
                {versionState(version, load.versions.some((row) => row.isActive)) === 'draft' && (
                  <button type="button" className="as-btn as-btn--sm" disabled={busy} onClick={() => void publish(version.id)}>
                    {t('workflow.publish')}
                  </button>
                )}
                {versionState(version, load.versions.some((row) => row.isActive)) === 'superseded' && version.workflow && (
                  <button
                    type="button"
                    className="as-btn as-btn--sm"
                    disabled={busy}
                    onClick={() => void revertTo(version)}
                    title={t('versions.revertHint')}
                  >
                    {t('versions.revert')}
                  </button>
                )}
              </VersionRow>
            ))}
          </ul>
        )}
      </section>

      {load.published && (
        <p className="wf-hint">
          {arabic ? t('workflow.payloadNote') : t('workflow.payloadNote')}
        </p>
      )}
    </div>
  );
}

export { toPayload };
