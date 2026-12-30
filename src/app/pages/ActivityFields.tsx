import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, Check, Plus, Send, Trash2 } from 'lucide-react';
import {
  FIELD_TYPES,
  getFieldsRepository,
  problems,
  type FieldDefinition,
  type FieldType,
  type FieldVersion,
} from '../../core/fields';
import { formatNumber } from '../../core/format';
import { VersionRow, versionState } from '../components/VersionRow';
import './activity-fields.css';

/**
 * The field list an activity carries.
 *
 * Two things are shown side by side on purpose: what is published now, and what is being edited. A screen that only
 * showed the editor would let an administrator believe the change is live the moment it is typed — here the draft is
 * a separate, named version, and publishing it is its own button with its own permission.
 *
 * The published list is read from the configuration store, not from a constant in this file: the form the members see
 * and the list on this screen are the same rows.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; published: FieldDefinition[]; versions: FieldVersion[]; canPublish: boolean }
  | { kind: 'failed'; messageKey: string; reason: string };

let nextLocalKey = 1;

export function ActivityFields() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getFieldsRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [draft, setDraft] = useState<FieldDefinition[]>([]);
  const [dirty, setDirty] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'fields.states.notConfigured', reason: 'not_configured' });
      return;
    }
    const answers = await guard(() => Promise.all([repo.read(null), repo.versions()]), () => setLoad({ kind: 'failed', messageKey: 'fields.states.error', reason: 'error' }));
    if (!answers) return;
    const [published, versions] = answers;
    if (!published.ok) {
      setLoad({ kind: 'failed', messageKey: published.messageKey, reason: published.reason });
      return;
    }
    if (!versions.ok) {
      setLoad({ kind: 'failed', messageKey: versions.messageKey, reason: versions.reason });
      return;
    }
    setLoad({ kind: 'ready', published: published.fields, versions: versions.versions, canPublish: versions.canPublish });
    setDraft(published.fields.map((field) => ({ ...field })));
    setDirty(false);
  }, [repo]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const issues = useMemo(() => problems(draft), [draft]);
  const issueFor = useCallback((index: number) => issues.find((issue) => issue.index === index) ?? null, [issues]);

  const update = (index: number, patch: Partial<FieldDefinition>) => {
    setDraft((current) => current.map((field, i) => (i === index ? { ...field, ...patch } : field)));
    setDirty(true);
  };

  const move = (index: number, delta: number) => {
    setDraft((current) => {
      const next = [...current];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next.map((field, i) => ({ ...field, sort: (i + 1) * 10 }));
    });
    setDirty(true);
  };

  const add = () => {
    setDraft((current) => [
      ...current,
      {
        code: `field_${nextLocalKey++}`,
        labelAr: '',
        labelEn: null,
        type: 'text',
        required: false,
        enabled: true,
        options: [],
        sort: (current.length + 1) * 10,
      },
    ]);
    setDirty(true);
  };

  const remove = (index: number) => {
    setDraft((current) => current.filter((_, i) => i !== index).map((field, i) => ({ ...field, sort: (i + 1) * 10 })));
    setDirty(true);
  };

  const propose = async () => {
    if (!reason.trim()) {
      setProblem(t('fields.errors.reason'));
      return;
    }
    setBusy(true);
    const result = await repo.propose(draft, reason.trim());
    setBusy(false);
    if (!result.ok) {
      setProblem(t(result.message ?? 'fields.errors.error'));
      return;
    }
    setProblem(null);
    setNotice(t('fields.notices.proposed'));
    setReason('');
    await reload();
  };

  // Going back is a new version, not a second publication of an old one: the old row keeps its place in the history.
  const revertTo = async (version: FieldVersion) => {
    if (!version.fields) return;
    setBusy(true);
    const result = await repo.propose(version.fields, t('fields.revertReason', { revision: formatNumber(version.revision) }));
    setBusy(false);
    if (!result.ok) {
      setProblem(t(result.message ?? 'fields.errors.error'));
      return;
    }
    setProblem(null);
    setNotice(t('fields.notices.reverted'));
    await reload();
  };

  const publish = async (versionId: string) => {
    setBusy(true);
    const result = await repo.publish(versionId);
    setBusy(false);
    if (!result.ok) {
      setProblem(t(result.message ?? 'fields.errors.error'));
      return;
    }
    setProblem(null);
    setNotice(t('fields.notices.published'));
    await reload();
  };

  if (load.kind === 'loading') return <p className="af-state">{t('fields.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="af-state af-state--card">
        <h1>{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('fields.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  const latest = load.versions[0] ?? null;
  const live = load.versions.find((version) => version.isActive) ?? null;

  return (
    <div className="af-page">
      <header className="af-head">
        <p className="af-eyebrow">{t('fields.eyebrow')}</p>
        <h1 className="af-title">
          <span className="af-title__main">{t('fields.title')}</span>
          <span className="af-title__sub">{t('fields.subtitle')}</span>
        </h1>
      </header>

      {problem && <p className="af-problem">{problem}</p>}
      {notice && <p className="af-notice">{notice}</p>}

      <div className="af-body">
        {/* what is live */}
        <section className="af-card" aria-label={t('fields.publishedLabel')}>
          <div className="af-card__head">
            <h2 className="af-card__title">{t('fields.publishedLabel')}</h2>
            <span className="af-card__meta" dir="auto">
              {live
                ? t('versions.revision', { revision: formatNumber(live.revision) })
                : t('fields.noPublished')}
            </span>
          </div>
          {load.published.length === 0 ? (
            <p className="af-empty">{t('fields.emptyPublished')}</p>
          ) : (
            <ul className="af-list">
              {load.published.map((field) => (
                <li key={field.code} className="af-row">
                  <span className="af-row__label">{arabic ? field.labelAr : (field.labelEn ?? field.labelAr)}</span>
                  <code className="af-row__code" dir="ltr">
                    {field.code}
                  </code>
                  <span className="af-chip">{t(`fields.types.${field.type}`)}</span>
                  {field.required && <span className="af-chip af-chip--req">{t('fields.required')}</span>}
                  {!field.enabled && <span className="af-chip af-chip--off">{t('fields.disabled')}</span>}
                  {field.type === 'select' && (
                    <span className="af-row__options">{field.options.join(' · ')}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* what is being edited */}
        <section className="af-card" aria-label={t('fields.editorLabel')}>
          <div className="af-card__head">
            <h2 className="af-card__title">{t('fields.editorLabel')}</h2>
            <button type="button" className="as-btn as-btn--sm" onClick={add}>
              <Plus size={14} /> {t('fields.add')}
            </button>
          </div>

          {draft.length === 0 ? (
            <p className="af-empty">{t('fields.emptyEditor')}</p>
          ) : (
            <ol className="af-editor">
              {draft.map((field, index) => {
                const issue = issueFor(index);
                return (
                  <li key={`${field.code}-${index}`} className={`af-field${issue ? ' has-issue' : ''}`}>
                    <div className="af-field__grid">
                      <label className="af-input">
                        <span>{t('fields.columns.labelAr')}</span>
                        <input value={field.labelAr} onChange={(e) => update(index, { labelAr: e.target.value })} />
                      </label>
                      <label className="af-input">
                        <span>{t('fields.columns.labelEn')}</span>
                        <input dir="ltr" value={field.labelEn ?? ''} onChange={(e) => update(index, { labelEn: e.target.value || null })} />
                      </label>
                      <label className="af-input">
                        <span>{t('fields.columns.code')}</span>
                        <input dir="ltr" value={field.code} onChange={(e) => update(index, { code: e.target.value.toLowerCase() })} />
                      </label>
                      <label className="af-input">
                        <span>{t('fields.columns.type')}</span>
                        <select value={field.type} onChange={(e) => update(index, { type: e.target.value as FieldType })}>
                          {FIELD_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {t(`fields.types.${type}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {field.type === 'select' && (
                      <label className="af-input af-input--wide">
                        <span>{t('fields.columns.options')}</span>
                        <input
                          value={field.options.join(', ')}
                          placeholder={t('fields.optionsPlaceholder')}
                          onChange={(e) =>
                            update(index, {
                              options: e.target.value
                                .split(',')
                                .map((option) => option.trim())
                                .filter(Boolean),
                            })
                          }
                        />
                      </label>
                    )}

                    <div className="af-field__foot">
                      <label className="af-check">
                        <input
                          type="checkbox"
                          checked={field.required}
                          onChange={(e) => update(index, { required: e.target.checked })}
                        />
                        {t('fields.columns.required')}
                      </label>
                      <label className="af-check">
                        <input
                          type="checkbox"
                          checked={field.enabled}
                          onChange={(e) => update(index, { enabled: e.target.checked })}
                        />
                        {t('fields.columns.enabled')}
                      </label>
                      {issue && (
                        <span className="af-field__issue">
                          <AlertTriangle size={13} /> {t(issue.key)}
                        </span>
                      )}
                      <div className="af-field__moves">
                        <button type="button" className="as-btn as-btn--sm" onClick={() => move(index, -1)} disabled={index === 0} aria-label={t('fields.moveUp')}>
                          <ArrowUp size={14} />
                        </button>
                        <button type="button" className="as-btn as-btn--sm" onClick={() => move(index, 1)} disabled={index === draft.length - 1} aria-label={t('fields.moveDown')}>
                          <ArrowDown size={14} />
                        </button>
                        <button type="button" className="as-btn as-btn--sm af-field__remove" onClick={() => remove(index)} aria-label={t('fields.remove')}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="af-propose">
            <label className="af-input af-input--wide">
              <span>{t('fields.changeReason')}</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('fields.changeReasonPlaceholder')} />
            </label>
            <button
              type="button"
              className="as-btn as-btn--primary"
              disabled={busy || !dirty || issues.length > 0}
              onClick={() => void propose()}
            >
              <Send size={14} /> {busy ? t('fields.proposing') : t('fields.propose')}
            </button>
          </div>
          {issues.length > 0 && <p className="af-hint">{t('fields.fixFirst')}</p>}
        </section>
      </div>

      {/* the versions */}
      <section className="af-card" aria-label={t('fields.versionsLabel')}>
        <div className="af-card__head">
          <h2 className="af-card__title">{t('fields.versionsLabel')}</h2>
          <span className="af-card__meta" dir="auto">{t('fields.versionCount', { count: load.versions.length })}</span>
        </div>
        {load.versions.length === 0 ? (
          <p className="af-empty">{t('fields.emptyVersions')}</p>
        ) : (
          <ul className="af-versions">
            {load.versions.map((version) => (
              <VersionRow
                key={version.id}
                revision={version.revision}
                status={version.status}
                isActive={version.isActive}
                anyLive={load.versions.some((row) => row.isActive)}
                reason={version.changeReason}
                meta={t('fields.fieldCount', { count: version.fields.length })}
              >
                {versionState(version, load.versions.some((row) => row.isActive)) === 'draft' && load.canPublish && (
                  <button type="button" className="as-btn as-btn--sm" disabled={busy} onClick={() => void publish(version.id)}>
                    {t('fields.publish')}
                  </button>
                )}
                {versionState(version, load.versions.some((row) => row.isActive)) === 'draft' && !load.canPublish && (
                  <span className="af-version__wait">{t('fields.needsPublisher')}</span>
                )}
                {versionState(version, load.versions.some((row) => row.isActive)) === 'superseded' && load.canPublish && (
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
        {latest && latest.isActive && dirty && <p className="af-hint">{t('fields.draftNotSaved')}</p>}
      </section>
    </div>
  );
}
