import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Archive, ArrowDownToLine, Check, PackagePlus, RotateCcw, TriangleAlert } from 'lucide-react';
import {
  INVENTORY_KINDS,
  UNITS_OF_MEASURE,
  getInventoryRepository,
  type Capabilities,
  type InventoryKind,
  type ItemRow,
  type UnitOfMeasure,
} from '../../core/inventory';
import { formatNumber } from '../../core/format';
import './inventory.css';

/**
 * The items of the store.
 *
 * Two rules the screen keeps:
 *  * the balance is whatever the server computed from the movements. The form never sends a balance, and the table
 *    never adds one up: a count edited in two places disagrees with itself in one of them;
 *  * a refusal is shown in the words of the person reading it. The server answers with a code and its parameters, and
 *    `inventory.problem.<code>` is the sentence — including the numbers, so «المتاح 5» is the store's own count.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; items: ItemRow[]; capabilities: Capabilities };

interface Draft {
  code: string;
  nameAr: string;
  nameEn: string;
  kind: InventoryKind;
  unit: UnitOfMeasure;
  reorderLevel: string;
  openingBalance: string;
}

const EMPTY: Draft = {
  code: '',
  nameAr: '',
  nameEn: '',
  kind: 'supplies',
  unit: 'piece',
  reorderLevel: '0',
  openingBalance: '0',
};

export function Inventory() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getInventoryRepository();

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [includeArchived, setIncludeArchived] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'inventory.states.not_configured', reason: 'not_configured' });
      return;
    }
    const capabilities = await guard(() => repo.capabilities(), () => setLoad({ kind: 'failed', messageKey: 'inventory.states.error', reason: 'error' }));
    if (!capabilities) return;;
    if (!capabilities.ok) {
      setLoad({ kind: 'failed', messageKey: capabilities.messageKey, reason: capabilities.reason });
      return;
    }
    if (!capabilities.data.view) {
      setLoad({ kind: 'failed', messageKey: 'inventory.states.forbidden', reason: 'forbidden' });
      return;
    }
    const items = await guard(() => repo.items({ includeArchived }), () => setLoad({ kind: 'failed', messageKey: 'inventory.states.error', reason: 'error' }));
    if (!items) return;;
    if (!items.ok) {
      setLoad({ kind: 'failed', messageKey: items.messageKey, reason: items.reason });
      return;
    }
    setLoad({ kind: 'ready', items: items.data, capabilities: capabilities.data });
  }, [repo, includeArchived]);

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

  const startEdit = (item: ItemRow) => {
    setDraft({
      code: item.code,
      nameAr: item.nameAr,
      nameEn: item.nameEn ?? '',
      kind: item.kind,
      unit: item.unit,
      reorderLevel: String(item.reorderLevel),
      openingBalance: '',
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
        unit: draft.unit,
        reorderLevel: Number(draft.reorderLevel || 0),
        openingBalance: editing === null ? Number(draft.openingBalance || 0) : undefined,
      },
      editing,
    );
    setBusy(false);
    if (!result.ok) {
      // A refusal names a code and its parameters; anything else is a failure to reach the server, said plainly.
      setProblem(
        result.refusal
          ? t(`inventory.problem.${result.refusal.code}`, result.refusal.params)
          : t(`inventory.states.${result.reason === 'forbidden' ? 'forbidden' : 'error'}`),
      );
      return;
    }
    setFormOpen(false);
    setEditing(null);
    setNotice(editing === null ? t('inventory.notices.created') : t('inventory.notices.updated'));
    await read();
  };

  const archive = async (item: ItemRow) => {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    const result = await repo.archiveItem(item.itemId, !item.archived);
    setBusy(false);
    if (!result.ok) {
      setProblem(
        result.refusal
          ? t(`inventory.problem.${result.refusal.code}`, result.refusal.params)
          : t('inventory.states.error'),
      );
      return;
    }
    setNotice(item.archived ? t('inventory.notices.restored') : t('inventory.notices.archived'));
    await read();
  };

  if (load.kind === 'loading') return <p className="iv-empty">{t('inventory.states.loading')}</p>;
  if (load.kind === 'failed') {
    return (
      <div className="iv-page">
        <h1 className="iv-title">{t(load.messageKey)}</h1>
        {load.reason === 'no_session' && (
          <Link className="as-btn as-btn--primary" to="/login">
            {t('inventory.states.goToSignIn')}
          </Link>
        )}
      </div>
    );
  }

  const { items, capabilities } = load;
  const low = items.filter((item) => item.isLow).length;
  const canWrite = capabilities.create || capabilities.update;

  return (
    <div className="iv-page">
      <header>
        <p className="iv-eyebrow">{t('inventory.eyebrow')}</p>
        <h1 className="iv-title">{t('inventory.title')}</h1>
        <p className="iv-sub">{t('inventory.subtitle')}</p>
      </header>

      {problem && <p className="iv-problem">{problem}</p>}
      {notice && (
        <p className="iv-saved">
          <Check size={14} aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      <section className="iv-card">
        <div className="iv-bar">
          <span className="iv-count iv-count--strong">{t('inventory.count', { count: items.length })}</span>
          {low > 0 && (
            <span className="iv-count">
              <TriangleAlert size={13} aria-hidden="true" /> {t('inventory.lowCount', { count: low })}
            </span>
          )}
          <span className="iv-bar__spacer" />
          <label className="as-check">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
            />
            {t('inventory.includeArchived')}
          </label>
          {capabilities.create && (
            <button type="button" className="as-btn as-btn--sm as-btn--primary" onClick={startNew}>
              <PackagePlus size={14} aria-hidden="true" /> {t('inventory.newItem')}
            </button>
          )}
        </div>

        {formOpen && (
          <div className="iv-form" aria-label={editing ? t('inventory.editTitle') : t('inventory.newTitle')}>
            <div className="iv-field">
              <label className="iv-label" htmlFor="iv-code">
                {t('inventory.fields.code')}
              </label>
              <input
                id="iv-code"
                className="as-input"
                dir="ltr"
                value={draft.code}
                onChange={(event) => setDraft({ ...draft, code: event.target.value })}
                placeholder="UNI-001"
              />
            </div>
            <div className="iv-field">
              <label className="iv-label" htmlFor="iv-name-ar">
                {t('inventory.fields.nameAr')}
              </label>
              <input
                id="iv-name-ar"
                className="as-input"
                value={draft.nameAr}
                onChange={(event) => setDraft({ ...draft, nameAr: event.target.value })}
              />
            </div>
            <div className="iv-field">
              <label className="iv-label" htmlFor="iv-name-en">
                {t('inventory.fields.nameEn')}
              </label>
              <input
                id="iv-name-en"
                className="as-input"
                dir="ltr"
                value={draft.nameEn}
                onChange={(event) => setDraft({ ...draft, nameEn: event.target.value })}
              />
            </div>
            <div className="iv-field">
              <label className="iv-label" htmlFor="iv-kind">
                {t('inventory.fields.kind')}
              </label>
              <select
                id="iv-kind"
                className="as-select"
                value={draft.kind}
                onChange={(event) => setDraft({ ...draft, kind: event.target.value as InventoryKind })}
              >
                {INVENTORY_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`inventory.kind.${kind}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="iv-field">
              <label className="iv-label" htmlFor="iv-unit">
                {t('inventory.fields.unit')}
              </label>
              <select
                id="iv-unit"
                className="as-select"
                value={draft.unit}
                onChange={(event) => setDraft({ ...draft, unit: event.target.value as UnitOfMeasure })}
              >
                {UNITS_OF_MEASURE.map((unit) => (
                  <option key={unit} value={unit}>
                    {t(`inventory.unit.${unit}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="iv-field">
              <label className="iv-label" htmlFor="iv-reorder">
                {t('inventory.fields.reorderLevel')}
              </label>
              <input
                id="iv-reorder"
                className="as-input"
                inputMode="decimal"
                value={draft.reorderLevel}
                onChange={(event) => setDraft({ ...draft, reorderLevel: event.target.value })}
              />
            </div>
            {editing === null && (
              <div className="iv-field">
                <label className="iv-label" htmlFor="iv-opening">
                  {t('inventory.fields.openingBalance')}
                </label>
                <input
                  id="iv-opening"
                  className="as-input"
                  inputMode="decimal"
                  value={draft.openingBalance}
                  onChange={(event) => setDraft({ ...draft, openingBalance: event.target.value })}
                />
                <span className="iv-hint">{t('inventory.fields.openingHint')}</span>
              </div>
            )}
            {editing !== null && (
              <p className="iv-hint iv-form__wide">{t('inventory.fields.openingLocked')}</p>
            )}
            <div className="iv-actions">
              <button type="button" className="as-btn as-btn--primary" onClick={() => void save()} disabled={busy}>
                {busy ? t('inventory.saving') : t('inventory.save')}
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
                {t('inventory.cancel')}
              </button>
            </div>
          </div>
        )}

        {items.length === 0 ? (
          <p className="iv-empty">{includeArchived ? t('inventory.emptyAll') : t('inventory.empty')}</p>
        ) : (
          <table className="iv-table">
            <thead>
              <tr>
                <th scope="col">{t('inventory.columns.code')}</th>
                <th scope="col">{t('inventory.columns.name')}</th>
                <th scope="col">{t('inventory.columns.kind')}</th>
                <th scope="col">{t('inventory.columns.unit')}</th>
                <th scope="col">{t('inventory.columns.balance')}</th>
                <th scope="col">{t('inventory.columns.reorderLevel')}</th>
                <th scope="col">{t('inventory.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.itemId} data-low={item.isLow ? 'true' : 'false'}>
                  <td data-label={t('inventory.columns.code')}>
                    <span className="iv-code" dir="ltr">
                      {item.code}
                    </span>
                  </td>
                  <td data-label={t('inventory.columns.name')}>
                    <span className="iv-name">{arabic ? item.nameAr : (item.nameEn ?? item.nameAr)}</span>
                    {item.archived && <span className="as-badge as-badge--plain"> {t('inventory.archived')}</span>}
                  </td>
                  <td data-label={t('inventory.columns.kind')}>{t(`inventory.kind.${item.kind}`)}</td>
                  <td data-label={t('inventory.columns.unit')}>{t(`inventory.unit.${item.unit}`)}</td>
                  <td data-label={t('inventory.columns.balance')} className="iv-num">
                    {formatNumber(item.balance)}
                    {item.isLow && (
                      <span title={t('inventory.low')}> <TriangleAlert size={12} aria-hidden="true" /></span>
                    )}
                  </td>
                  <td data-label={t('inventory.columns.reorderLevel')} className="iv-num">
                    {formatNumber(item.reorderLevel)}
                  </td>
                  <td data-label={t('inventory.columns.actions')}>
                    <div className="iv-row-actions">
                      {capabilities.move && !item.archived && (
                        <Link className="as-btn as-btn--sm" to={`/admin/inventory/move?item=${item.itemId}`}>
                          <ArrowDownToLine size={13} aria-hidden="true" /> {t('inventory.move')}
                        </Link>
                      )}
                      {capabilities.update && (
                        <button type="button" className="as-btn as-btn--sm" onClick={() => startEdit(item)} disabled={busy}>
                          {t('inventory.edit')}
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
                              <RotateCcw size={13} aria-hidden="true" /> {t('inventory.restore')}
                            </>
                          ) : (
                            <>
                              <Archive size={13} aria-hidden="true" /> {t('inventory.archive')}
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
        {!canWrite && <p className="iv-hint">{t('inventory.readOnly')}</p>}
      </section>

      <p className="iv-hint">
        <Link className="iv-link" to="/admin/inventory/low">
          <TriangleAlert size={13} aria-hidden="true" /> {t('inventory.lowStockLink')}
        </Link>
      </p>
    </div>
  );
}
