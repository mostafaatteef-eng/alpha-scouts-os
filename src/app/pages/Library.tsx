import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Archive, BookOpen, Check, HandHelping, RotateCcw, TriangleAlert } from 'lucide-react';
import {
  LIBRARY_KINDS,
  getLibraryRepository,
  type Capabilities,
  type ItemState,
  type LibraryItem,
  type LibraryKind,
} from '../../core/library';
import './library.css';

/**
 * The shelf: one row per physical copy, and the one thing a librarian asks of it — is it here, and if not, who has it.
 *
 * Two rules the screen keeps:
 *  * `state` and `daysOverdue` are the server's answers, computed from the open loan and `due_on`. The screen never
 *    compares a date with today: that would be a second definition of "late", and the two disagree at midnight;
 *  * a refusal is shown in the words of the person reading it. The server answers with a code and its parameters, and
 *    `library.problem.<code>` is the sentence, numbers included.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; items: LibraryItem[]; capabilities: Capabilities };

interface Draft {
  code: string;
  nameAr: string;
  nameEn: string;
  kind: LibraryKind;
  note: string;
}

const EMPTY: Draft = { code: '', nameAr: '', nameEn: '', kind: 'book', note: '' };

const STATE_CLASS: Record<ItemState, string> = {
  available: 'lb-badge lb-badge--ok',
  on_loan: 'lb-badge lb-badge--out',
  overdue: 'lb-badge lb-badge--late',
};

export function Library() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getLibraryRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [includeArchived, setIncludeArchived] = useState(false);
  const [kindFilter, setKindFilter] = useState<'' | LibraryKind>('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'library.states.not_configured', reason: 'not_configured' });
      return;
    }
    const capabilities = await repo.capabilities();
    if (!capabilities.ok) {
      setLoad({ kind: 'failed', messageKey: capabilities.messageKey, reason: capabilities.reason });
      return;
    }
    if (!capabilities.data.view) {
      setLoad({ kind: 'failed', messageKey: 'library.states.forbidden', reason: 'forbidden' });
      return;
    }
    const items = await repo.items({
      includeArchived,
      kind: kindFilter === '' ? null : kindFilter,
      query: query.trim() === '' ? null : query,
    });
    if (!items.ok) {
      setLoad({ kind: 'failed', messageKey: items.messageKey, reason: items.reason });
      return;
    }
    setLoad({ kind: 'ready', items: items.data, capabilities: capabilities.data });
  }, [repo, includeArchived, kindFilter, query]);

  useEffect(() => {
    void read();
  }, [read]);

  const startNew = () => {
    setDraft(EMPTY);
    setEditing(null);
    setFormOpen(true);
    setProblem(null);
    setNotice(null);
  };

  const startEdit = (item: LibraryItem) => {
    setDraft({
      code: item.code,
      nameAr: item.nameAr,
      nameEn: item.nameEn ?? '',
      kind: item.kind,
      note: '',
    });
    setEditing(item.itemId);
    setFormOpen(true);
    setProblem(null);
    setNotice(null);
  };

  const save = async () => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.saveItem(
      {
        code: draft.code.trim(),
        nameAr: draft.nameAr.trim(),
        nameEn: draft.nameEn.trim() === '' ? null : draft.nameEn.trim(),
        kind: draft.kind,
        note: draft.note.trim() === '' ? null : draft.note.trim(),
      },
      editing,
    );
    setBusy(false);
    if (!result.ok) {
      setProblem(
        result.refusal
          ? t(`library.problem.${result.refusal.code}`, result.refusal.params)
          : t(`library.states.${result.reason === 'forbidden' ? 'forbidden' : 'error'}`),
      );
      return;
    }
    setFormOpen(false);
    setEditing(null);
    setNotice(editing === null ? t('library.notices.created') : t('library.notices.updated'));
    await read();
  };

  const archive = async (item: LibraryItem) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.archiveItem(item.itemId, !item.archived);
    setBusy(false);
    if (!result.ok) {
      setProblem(
        result.refusal
          ? t(`library.problem.${result.refusal.code}`, result.refusal.params)
          : t('library.states.error'),
      );
      return;
    }
    setNotice(item.archived ? t('library.notices.restored') : t('library.notices.archived'));
    await read();
  };

  if (load.kind === 'loading') return <p className="lb-empty">{t('library.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="lb-page">
        <h1 className="lb-title">{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('library.states.goToSignIn')}
          </Link>
        )}
        {load.reason === 'not_configured' && <p className="lb-hint">{t('library.states.notConfiguredHint')}</p>}
      </div>
    );
  }

  const { items, capabilities } = load;
  const out = items.filter((item) => item.state !== 'available').length;
  const late = items.filter((item) => item.state === 'overdue').length;
  const canWrite = capabilities.create || capabilities.update;

  return (
    <div className="lb-page">
      <header>
        <p className="lb-eyebrow">{t('library.eyebrow')}</p>
        <h1 className="lb-title">{t('library.title')}</h1>
        <p className="lb-sub">{t('library.subtitle')}</p>
      </header>

      {problem && <p className="lb-problem">{problem}</p>}
      {notice && (
        <p className="lb-saved">
          <Check size={14} aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      <section className="lb-card">
        <div className="lb-bar">
          <span className="lb-count lb-count--strong">{t('library.count', { count: items.length })}</span>
          {out > 0 && (
            <span className="lb-count">
              <HandHelping size={13} aria-hidden="true" /> {t('library.outCount', { count: out })}
            </span>
          )}
          {late > 0 && (
            <span className="lb-count lb-count--late">
              <TriangleAlert size={13} aria-hidden="true" /> {t('library.lateCount', { count: late })}
            </span>
          )}
          <span className="lb-bar__spacer" />
          <label className="lb-field lb-field--inline">
            <span className="lb-label">{t('library.fields.kind')}</span>
            <select
              className="as-select lb-select"
              value={kindFilter}
              onChange={(event) => setKindFilter(event.target.value as '' | LibraryKind)}
              aria-label={t('library.filterKind')}
            >
              <option value="">{t('library.kind.all')}</option>
              {LIBRARY_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`library.kind.${kind}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="lb-field lb-field--inline">
            <span className="lb-label">{t('library.search')}</span>
            <input
              type="search"
              className="as-input lb-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('library.search')}
            />
          </label>
          <label className="as-check">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
            />
            {t('library.includeArchived')}
          </label>
          {capabilities.create && (
            <button type="button" className="as-btn as-btn--sm as-btn--primary" onClick={startNew}>
              <BookOpen size={14} aria-hidden="true" /> {t('library.newItem')}
            </button>
          )}
        </div>

        {formOpen && (
          <div className="lb-form" aria-label={editing ? t('library.editTitle') : t('library.newTitle')}>
            <div className="lb-field">
              <label className="lb-label" htmlFor="lb-code">
                {t('library.fields.code')}
              </label>
              <input
                id="lb-code"
                className="as-input"
                dir="ltr"
                value={draft.code}
                onChange={(event) => setDraft({ ...draft, code: event.target.value })}
                placeholder="BK-001"
              />
            </div>
            <div className="lb-field">
              <label className="lb-label" htmlFor="lb-name-ar">
                {t('library.fields.nameAr')}
              </label>
              <input
                id="lb-name-ar"
                className="as-input"
                value={draft.nameAr}
                onChange={(event) => setDraft({ ...draft, nameAr: event.target.value })}
              />
            </div>
            <div className="lb-field">
              <label className="lb-label" htmlFor="lb-name-en">
                {t('library.fields.nameEn')}
              </label>
              <input
                id="lb-name-en"
                className="as-input"
                dir="ltr"
                value={draft.nameEn}
                onChange={(event) => setDraft({ ...draft, nameEn: event.target.value })}
              />
            </div>
            <div className="lb-field">
              <label className="lb-label" htmlFor="lb-kind">
                {t('library.fields.kind')}
              </label>
              <select
                id="lb-kind"
                className="as-select"
                value={draft.kind}
                onChange={(event) => setDraft({ ...draft, kind: event.target.value as LibraryKind })}
              >
                {LIBRARY_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`library.kind.${kind}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="lb-field lb-field--wide">
              <label className="lb-label" htmlFor="lb-note">
                {t('library.fields.note')}
              </label>
              <input
                id="lb-note"
                className="as-input"
                value={draft.note}
                onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              />
            </div>
            <div className="lb-actions">
              <button type="button" className="as-btn as-btn--primary" onClick={() => void save()} disabled={busy}>
                {busy ? t('library.saving') : t('library.save')}
              </button>
              <button
                type="button"
                className="as-btn"
                onClick={() => {
                  setFormOpen(false);
                  setEditing(null);
                }}
                disabled={busy}
              >
                {t('library.cancel')}
              </button>
            </div>
          </div>
        )}

        {items.length === 0 ? (
          <p className="lb-empty">{includeArchived ? t('library.emptyAll') : t('library.empty')}</p>
        ) : (
          <table className="lb-table">
            <thead>
              <tr>
                <th scope="col">{t('library.columns.code')}</th>
                <th scope="col">{t('library.columns.name')}</th>
                <th scope="col">{t('library.columns.kind')}</th>
                <th scope="col">{t('library.columns.state')}</th>
                <th scope="col">{t('library.columns.holder')}</th>
                <th scope="col">{t('library.columns.dueOn')}</th>
                <th scope="col">{t('library.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.itemId} data-state={item.state}>
                  <td data-label={t('library.columns.code')}>
                    <span className="lb-code" dir="ltr">
                      {item.code}
                    </span>
                  </td>
                  <td data-label={t('library.columns.name')}>
                    <span className="lb-name">{arabic ? item.nameAr : (item.nameEn ?? item.nameAr)}</span>
                    {item.archived && <span className="as-badge as-badge--plain"> {t('library.archived')}</span>}
                  </td>
                  <td data-label={t('library.columns.kind')}>{t(`library.kind.${item.kind}`)}</td>
                  <td data-label={t('library.columns.state')}>
                    <span className={STATE_CLASS[item.state]}>{t(`library.state.${item.state}`)}</span>
                    {item.daysOverdue != null && (
                      <span className="lb-late"> {t('library.daysLate', { count: item.daysOverdue })}</span>
                    )}
                  </td>
                  <td data-label={t('library.columns.holder')}>{item.memberName ?? t('library.nobody')}</td>
                  <td data-label={t('library.columns.dueOn')} className="lb-num">
                    {item.dueOn ?? t('library.noDue')}
                  </td>
                  <td data-label={t('library.columns.actions')}>
                    <div className="lb-row-actions">
                      {capabilities.lend && item.state === 'available' && !item.archived && (
                        <Link className="as-btn as-btn--sm" to={`/admin/library/lend?item=${item.itemId}`}>
                          <HandHelping size={13} aria-hidden="true" /> {t('library.lend')}
                        </Link>
                      )}
                      {capabilities.update && (
                        <button type="button" className="as-btn as-btn--sm" onClick={() => startEdit(item)} disabled={busy}>
                          {t('library.edit')}
                        </button>
                      )}
                      {capabilities.archive && (
                        <button
                          type="button"
                          className="as-btn as-btn--sm"
                          onClick={() => void archive(item)}
                          disabled={busy}
                        >
                          {item.archived ? (
                            <>
                              <RotateCcw size={13} aria-hidden="true" /> {t('library.restore')}
                            </>
                          ) : (
                            <>
                              <Archive size={13} aria-hidden="true" /> {t('library.archive')}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!canWrite && <p className="lb-hint">{t('library.readOnly')}</p>}
      </section>

      <p className="lb-hint">
        <Link className="lb-link" to="/admin/library/overdue">
          <TriangleAlert size={13} aria-hidden="true" /> {t('library.overdueLink')}
        </Link>
      </p>
    </div>
  );
}
