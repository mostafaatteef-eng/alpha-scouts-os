import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, EyeOff, History, Plus, Send, Trash2, Undo2 } from 'lucide-react';
import {
  getConfigRepository,
  type ConfigAdminState,
  type ConfigItem,
  type ConfigVersion,
} from '../../core/config';
import { formatDateTime, formatNumber } from '../../core/format';
import './configuration.css';

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; state: ConfigAdminState };

/** A row in the editor. `key` is local identity: a new item has no code yet, and the code is editable while it is new. */
interface EditableItem {
  key: string;
  code: string;
  labelAr: string;
  labelEn: string;
  sort: number;
  enabled: boolean;
  isNew: boolean;
}

const CODE_PATTERN = /^[a-z][a-z0-9_]{1,40}$/;

let seq = 0;
const nextKey = () => `row-${(seq += 1)}`;

const toEditable = (items: ConfigItem[]): EditableItem[] =>
  items.map((item) => ({
    key: nextKey(),
    code: item.code,
    labelAr: item.labelAr,
    labelEn: item.labelEn ?? '',
    sort: item.sort,
    enabled: item.enabled,
    isNew: false,
  }));

const fromEditable = (rows: EditableItem[]): ConfigItem[] =>
  rows.map((row) => ({
    code: row.code.trim(),
    labelAr: row.labelAr.trim(),
    labelEn: row.labelEn.trim() === '' ? null : row.labelEn.trim(),
    sort: row.sort,
    enabled: row.enabled,
  }));

const DOMAIN = 'activity';
const KEY = 'activity_types';

/**
 * Configuration: the lists the product reads at runtime.
 *
 * This screen edits one configuration at a time, and it edits it the way the database stores it: a version
 * is a whole payload with a reason attached, never a field edited in place. What is live is one version; a
 * change is a new revision, and it becomes what people see only when it is published. Rolling back does not
 * delete anything either: it publishes a copy of an earlier revision as a new revision, so the history stays
 * a history.
 *
 * Two permissions split the work. Proposing needs `configuration.propose`; publishing needs
 * `configuration.publish`. A person with only the first can prepare a change and see the list, and has no
 * button that would do the second — the database refuses it anyway, and a button that always fails is worse
 * than no button.
 */
export function Configuration() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getConfigRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [rows, setRows] = useState<EditableItem[] | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rollbackTo, setRollbackTo] = useState<ConfigVersion | null>(null);
  const [rollbackReason, setRollbackReason] = useState('');

  const reload = useCallback(() => {
    let alive = true;
    setLoad({ kind: 'loading' });
    void repo.admin(DOMAIN, KEY).then((result) => {
      if (!alive) return;
      setLoad(
        result.ok
          ? { kind: 'ready', state: result.state }
          : { kind: 'failed', messageKey: result.messageKey, reason: result.reason },
      );
    });
    return () => {
      alive = false;
    };
  }, [repo]);

  useEffect(() => reload(), [reload]);

  const label = (ar: string, en: string | null) => (arabic ? ar : (en ?? ar));

  const say = (key: string, fallback?: string) => {
    const translated = t(key);
    return translated === key ? (fallback ?? key) : translated;
  };

  const activeVersion = load.kind === 'ready' ? (load.state.versions.find((v) => v.isActive) ?? null) : null;

  // What the editor should start from: the live list when there is one, otherwise the latest revision, so a
  // person never starts from an empty screen when the organisation already has a list in draft.
  const startingItems = useMemo<ConfigItem[]>(() => {
    if (load.kind !== 'ready') return [];
    const latest = load.state.versions[0] ?? null;
    const source = activeVersion ?? latest;
    return source?.payload.items ?? [];
  }, [load, activeVersion]);

  const startEditing = () => {
    setRows(toEditable(startingItems));
    setReason('');
    setProblem(null);
    setNotice(null);
  };

  const validation = (): string | null => {
    if (!rows || rows.length === 0) return t('config.editor.errors.empty');
    const codes = new Set<string>();
    for (const row of rows) {
      if (!row.labelAr.trim()) return t('config.editor.errors.labelAr');
      if (!CODE_PATTERN.test(row.code.trim())) return t('config.editor.errors.code');
      if (codes.has(row.code.trim())) return t('config.editor.errors.duplicate', { code: row.code.trim() });
      codes.add(row.code.trim());
      if (!Number.isFinite(row.sort)) return t('config.editor.errors.sort');
    }
    if (!reason.trim()) return t('config.editor.errors.reason');
    return null;
  };

  const submit = async () => {
    const invalid = validation();
    if (invalid) {
      setProblem(invalid);
      return;
    }
    if (!rows) return;
    setBusy(true);
    const result = await repo.propose(DOMAIN, KEY, fromEditable(rows), reason.trim());
    setBusy(false);
    if (!result.ok) {
      setProblem(say(result.message, result.message));
      return;
    }
    setProblem(null);
    setNotice(t('config.notices.proposed'));
    setRows(null);
    setReason('');
    reload();
  };

  const publish = async (version: ConfigVersion) => {
    setBusy(true);
    const result = await repo.publish(version.id);
    setBusy(false);
    if (!result.ok) {
      setProblem(say(result.message, result.message));
      return;
    }
    setProblem(null);
    setNotice(t('config.notices.published'));
    reload();
  };

  const rollback = async () => {
    if (load.kind !== 'ready' || !rollbackTo || !load.state.definitionId) return;
    setBusy(true);
    const result = await repo.rollback(load.state.definitionId, rollbackTo.id, rollbackReason.trim());
    setBusy(false);
    if (!result.ok) {
      setProblem(say(result.message, result.message));
      return;
    }
    setProblem(null);
    setNotice(t('config.notices.rolledBack'));
    setRollbackTo(null);
    setRollbackReason('');
    reload();
  };

  if (load.kind === 'loading') return <p className="cf-state">{t('config.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="cf-state cf-state--card">
        <h1>{say(load.messageKey, t('config.states.error'))}</h1>
        <p className="cf-state__body">{t(`config.states.why.${load.reason}`)}</p>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('config.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  const { state } = load;

  /**
   * A revision's reason as the person should read it.
   *
   * The origin of a restored revision is stored as a fact (`restored_from_version_id`), not as English prose
   * inside the reason, so the sentence is built here in the reader's language. Rows written before 0045 still
   * carry the old English prefix in their text; it is stripped on the way out and replaced by the same
   * localized sentence, because rewriting stored history to fix a label is the wrong direction.
   */
  const LEGACY_ROLLBACK = /^rollback to revision [0-9]+:\s*/;
  const reasonOf = (version: ConfigVersion): ReactNode => {
    // An unlinked row is shown exactly as it was stored. Stripping a prefix from a reason that was never
    // proved to be a restore would change what it says; an English prefix is only a matter of appearance.
    if (!version.restoredFromVersionId) return version.changeReason;
    const text = version.changeReason.replace(LEGACY_ROLLBACK, '');
    const source = state.versions.find((candidate) => candidate.id === version.restoredFromVersionId);
    return (
      <>
        {t('config.history.restoredFrom')}{' '}
        <bdi dir="ltr">{formatNumber(source ? source.revision : 0)}</bdi>
        {': '}
        {text}
      </>
    );
  };
  const activeCount = state.versions.filter((v) => v.isActive).length;
  const latest = state.versions[0] ?? null;

  /** What a revision changed against the one before it. Computed from the two payloads, not stored. */
  const describeChange = (version: ConfigVersion): string => {
    const previous = state.versions.find((v) => v.revision === version.revision - 1);
    if (!previous) return t('config.history.first');
    const before = new Map(previous.payload.items?.map((item) => [item.code, item]) ?? []);
    const after = new Map(version.payload.items?.map((item) => [item.code, item]) ?? []);
    const added = [...after.keys()].filter((code) => !before.has(code));
    const removed = [...before.keys()].filter((code) => !after.has(code));
    const renamed = [...after.entries()]
      .filter(([code, item]) => {
        const old = before.get(code);
        return old && (old.labelAr !== item.labelAr || old.labelEn !== item.labelEn);
      })
      .map(([code]) => code);
    const reordered = [...after.keys()].filter((code) => {
      const old = before.get(code);
      return old && old.sort !== after.get(code)?.sort;
    });
    const toggled = [...after.entries()]
      .filter(([code, item]) => {
        const old = before.get(code);
        return old && old.enabled !== item.enabled;
      })
      .map(([code, item]) => `${code} ${item.enabled ? t('config.history.on') : t('config.history.off')}`);

    const parts: string[] = [];
    if (added.length) parts.push(t('config.history.added', { list: added.join('، ') }));
    if (removed.length) parts.push(t('config.history.removed', { list: removed.join('، ') }));
    if (renamed.length) parts.push(t('config.history.renamed', { list: renamed.join('، ') }));
    if (toggled.length) parts.push(t('config.history.toggled', { list: toggled.join('، ') }));
    if (reordered.length && !added.length && !removed.length) parts.push(t('config.history.reordered'));
    return parts.length ? parts.join(' · ') : t('config.history.same');
  };

  return (
    <div className="cf-page">
      <header className="cf-head">
        <p className="cf-eyebrow">{t('config.eyebrow')}</p>
        <h1 className="cf-title">
          <span className="cf-title__main">{t('config.title')}</span>
          <span className="cf-title__sub">{t('config.subtitle')}</span>
        </h1>
      </header>

      {problem && <p className="cf-problem">{problem}</p>}
      {notice && <p className="cf-notice">{notice}</p>}

      {/* ---------------------------------------------------------------- what is live */}
      <section className="cf-live" aria-labelledby="cf-live-title">
        <div className="cf-live__head">
          <h2 className="cf-section-title" id="cf-live-title">
            {t('config.active.title')}
          </h2>
          {activeVersion ? (
            <span className="cf-chip cf-chip--published">
              <Check size={13} /> {t('config.active.badge')}
            </span>
          ) : (
            <span className="cf-chip cf-chip--none">{t('config.active.badgeNone')}</span>
          )}
        </div>

        {activeVersion ? (
          <>
            <dl className="cf-meta">
              <div className="cf-meta__cell">
                <dt>{t('config.active.revision')}</dt>
                <dd dir="ltr">{formatNumber(activeVersion.revision)}</dd>
              </div>
              <div className="cf-meta__cell">
                <dt>{t('config.active.publishedAt')}</dt>
                <dd>{activeVersion.publishedAt ? formatDateTime(activeVersion.publishedAt, arabic ? 'ar' : 'en') : '—'}</dd>
              </div>
              <div className="cf-meta__cell">
                <dt>{t('config.active.reason')}</dt>
                <dd>{reasonOf(activeVersion)}</dd>
              </div>
            </dl>
            <ul className="cf-live__items">
              {(activeVersion.payload.items ?? []).map((item, index) => (
                <li key={item.code} className={`cf-live__item${item.enabled ? '' : ' is-off'}`}>
                  <span className="cf-live__order" dir="ltr">
                    {formatNumber(index + 1)}
                  </span>
                  <span className="cf-live__label">
                    <span className="cf-live__ar">{label(item.labelAr, item.labelEn)}</span>
                    {item.labelEn && arabic && <span className="cf-live__en">{item.labelEn}</span>}
                  </span>
                  <span className="cf-live__code" dir="ltr">
                    {item.code}
                  </span>
                  {!item.enabled && (
                    <span className="cf-live__off">
                      <EyeOff size={13} /> {t('config.items.disabled')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="cf-none">
            <p className="cf-none__title">{t('config.active.none')}</p>
            <p className="cf-none__body">{t('config.active.noneBody')}</p>
          </div>
        )}

        <div className="cf-live__actions">
          {state.canPropose ? (
            <button type="button" className="as-btn as-btn--primary cf-act" onClick={startEditing}>
              <Plus size={16} /> {t('config.actions.propose')}
            </button>
          ) : (
            <p className="cf-readonly">{t('config.readOnly')}</p>
          )}
          {latest && !latest.isActive && state.canPublish && (
            <button type="button" className="as-btn cf-act" disabled={busy} onClick={() => void publish(latest)}>
              <Send size={15} /> {t('config.actions.publishLatest')}
            </button>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------------------- the editor */}
      {rows && (
        <section className="cf-editor" aria-labelledby="cf-editor-title">
          <div className="cf-editor__head">
            <h2 className="cf-section-title" id="cf-editor-title">
              {t('config.editor.title')}
            </h2>
            <p className="cf-editor__hint">{t('config.editor.hint')}</p>
          </div>

          <div className="cf-editor__table" role="group" aria-label={t('config.editor.title')}>
            <div className="cf-row cf-row--head" aria-hidden="true">
              <span>{t('config.items.order')}</span>
              <span>{t('config.items.labelAr')}</span>
              <span>{t('config.items.labelEn')}</span>
              <span>{t('config.items.code')}</span>
              <span>{t('config.items.enabled')}</span>
              <span />
            </div>
            {rows.map((row, index) => (
              <div className="cf-row" key={row.key}>
                <span className="cf-row__order">
                  <span dir="ltr">{formatNumber(index + 1)}</span>
                  <span className="cf-row__move">
                    <button
                      type="button"
                      className="cf-iconbtn"
                      aria-label={t('config.editor.up')}
                      disabled={index === 0}
                      onClick={() =>
                        setRows((current) => {
                          if (!current) return current;
                          const next = [...current];
                          [next[index - 1], next[index]] = [next[index], next[index - 1]];
                          return next.map((item, i) => ({ ...item, sort: (i + 1) * 10 }));
                        })
                      }
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="cf-iconbtn"
                      aria-label={t('config.editor.down')}
                      disabled={index === rows.length - 1}
                      onClick={() =>
                        setRows((current) => {
                          if (!current) return current;
                          const next = [...current];
                          [next[index + 1], next[index]] = [next[index], next[index + 1]];
                          return next.map((item, i) => ({ ...item, sort: (i + 1) * 10 }));
                        })
                      }
                    >
                      <ArrowDown size={13} />
                    </button>
                  </span>
                </span>
                <label className="cf-row__field">
                  <span className="cf-row__caption">{t('config.items.labelAr')}</span>
                  <input
                    value={row.labelAr}
                    onChange={(event) =>
                      setRows((current) => current?.map((item) => (item.key === row.key ? { ...item, labelAr: event.target.value } : item)) ?? current)
                    }
                  />
                </label>
                <label className="cf-row__field">
                  <span className="cf-row__caption">{t('config.items.labelEn')}</span>
                  <input
                    dir="ltr"
                    value={row.labelEn}
                    onChange={(event) =>
                      setRows((current) => current?.map((item) => (item.key === row.key ? { ...item, labelEn: event.target.value } : item)) ?? current)
                    }
                  />
                </label>
                <label className="cf-row__field">
                  <span className="cf-row__caption">{t('config.items.code')}</span>
                  <input
                    dir="ltr"
                    value={row.code}
                    readOnly={!row.isNew}
                    aria-readonly={!row.isNew}
                    className={row.isNew ? '' : 'is-locked'}
                    onChange={(event) =>
                      setRows((current) =>
                        current?.map((item) => (item.key === row.key ? { ...item, code: event.target.value.toLowerCase() } : item)) ?? current,
                      )
                    }
                  />
                </label>
                <label className="cf-row__toggle">
                  <input
                    type="checkbox"
                    checked={row.enabled}
                    onChange={(event) =>
                      setRows((current) => current?.map((item) => (item.key === row.key ? { ...item, enabled: event.target.checked } : item)) ?? current)
                    }
                  />
                  <span>{row.enabled ? t('config.items.on') : t('config.items.off')}</span>
                </label>
                <span className="cf-row__end">
                  <button
                    type="button"
                    className="cf-iconbtn cf-iconbtn--danger"
                    aria-label={t('config.editor.remove')}
                    onClick={() => setRows((current) => current?.filter((item) => item.key !== row.key) ?? current)}
                  >
                    <Trash2 size={14} />
                  </button>
                </span>
              </div>
            ))}
          </div>

          <button
            type="button"
            className="as-btn cf-add"
            onClick={() =>
              setRows((current) => [
                ...(current ?? []),
                {
                  key: nextKey(),
                  code: '',
                  labelAr: '',
                  labelEn: '',
                  sort: ((current?.length ?? 0) + 1) * 10,
                  enabled: true,
                  isNew: true,
                },
              ])
            }
          >
            <Plus size={15} /> {t('config.editor.add')}
          </button>

          <label className="cf-reason">
            <span>{t('config.editor.reason')}</span>
            <textarea value={reason} rows={2} onChange={(event) => setReason(event.target.value)} />
            <span className="cf-reason__hint">{t('config.editor.reasonHint')}</span>
          </label>

          <div className="cf-editor__buttons">
            <button type="button" className="as-btn" onClick={() => setRows(null)} disabled={busy}>
              {t('config.actions.cancel')}
            </button>
            <button type="button" className="as-btn as-btn--primary" onClick={() => void submit()} disabled={busy}>
              {busy ? t('config.actions.saving') : t('config.actions.save')}
            </button>
          </div>
          <p className="cf-editor__note">{t('config.editor.saveNote')}</p>
        </section>
      )}

      {/* ---------------------------------------------------------------- history */}
      <section className="cf-history" aria-labelledby="cf-history-title">
        <div className="cf-history__head">
          <h2 className="cf-section-title" id="cf-history-title">
            <History size={15} /> {t('config.history.title')}
          </h2>
          <p className="cf-history__count">
            {t('config.history.count', { count: state.versions.length, active: activeCount })}
          </p>
        </div>

        {state.versions.length === 0 ? (
          <p className="cf-empty">{t('config.history.none')}</p>
        ) : (
          <div className="cf-card">
            <table className="cf-table">
              <thead>
                <tr>
                  <th>{t('config.history.revision')}</th>
                  <th>{t('config.history.change')}</th>
                  <th>{t('config.history.reason')}</th>
                  <th>{t('config.history.status')}</th>
                  <th>{t('config.history.publishedAt')}</th>
                  <th className="cf-table__action">{t('config.history.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {state.versions.map((version) => (
                  <tr key={version.id} className={version.isActive ? 'is-active' : ''}>
                    <td className="cf-table__rev" data-label={t('config.history.revision')}>
                      <span dir="ltr">{formatNumber(version.revision)}</span>
                      {version.isActive && <span className="cf-table__live">{t('config.history.active')}</span>}
                    </td>
                    <td className="cf-table__change" data-label={t('config.history.change')}>{describeChange(version)}</td>
                    <td className="cf-table__reason" data-label={t('config.history.reason')}>
                      {reasonOf(version)}
                    </td>
                    <td data-label={t('config.history.status')}>
                      <span className={`cf-chip cf-chip--${version.status}`}>{t(`config.status.${version.status}`)}</span>
                    </td>
                    <td className="cf-table__date" dir="ltr" data-label={t('config.history.publishedAt')}>
                      {version.publishedAt ? formatDateTime(version.publishedAt, arabic ? 'ar' : 'en') : '—'}
                    </td>
                    <td
                      className="cf-table__action"
                      data-label={state.canPublish && !version.isActive ? t('config.history.actions') : undefined}
                    >
                      {state.canPublish && !version.isActive && version.status !== 'superseded' && (
                        <button type="button" className="as-btn as-btn--small" disabled={busy} onClick={() => void publish(version)}>
                          <Send size={13} /> {t('config.actions.publish')}
                        </button>
                      )}
                      {state.canPublish && !version.isActive && (
                        <button
                          type="button"
                          className="as-btn as-btn--small"
                          onClick={() => {
                            setRollbackTo(version);
                            setRollbackReason('');
                          }}
                        >
                          <Undo2 size={13} /> {t('config.actions.rollback')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!state.canPublish && <p className="cf-readonly cf-readonly--after">{t('config.readOnlyPublish')}</p>}
      </section>

      {rollbackTo && (
        <div className="cf-dialog" role="dialog" aria-modal="true" aria-labelledby="cf-dialog-title">
          <div className="cf-dialog__panel">
            <h2 className="cf-dialog__title" id="cf-dialog-title">
              {t('config.rollback.title')}
            </h2>
            <p className="cf-dialog__body">{t('config.rollback.body', { revision: rollbackTo.revision })}</p>
            <label className="cf-reason cf-reason--dialog">
              <span>{t('config.rollback.reason')}</span>
              <input value={rollbackReason} autoFocus onChange={(event) => setRollbackReason(event.target.value)} />
            </label>
            <div className="cf-editor__buttons">
              <button type="button" className="as-btn" onClick={() => setRollbackTo(null)}>
                {t('config.rollback.cancel')}
              </button>
              <button
                type="button"
                className="as-btn as-btn--primary"
                disabled={busy || !rollbackReason.trim()}
                onClick={() => void rollback()}
              >
                {t('config.rollback.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
