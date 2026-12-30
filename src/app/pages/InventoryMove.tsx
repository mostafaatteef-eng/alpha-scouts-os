import { useCallback, useEffect, useMemo, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, PackageSearch, TriangleAlert } from 'lucide-react';
import {
  DESTINATION_KINDS,
  MOVEMENT_REASONS,
  getInventoryRepository,
  type Capabilities,
  type DestinationKind,
  type DestinationRow,
  type ItemDetail,
  type ItemRow,
} from '../../core/inventory';
import { formatDateTime, formatNumber } from '../../core/format';
import './inventory.css';

/**
 * One movement of one item: a supply in, an issue out, or a stocktake.
 *
 * The quantity means one thing per kind and the screen says which: for a stocktake the person types what is on the
 * shelf, not a difference — the server subtracts and returns the count it now holds. What the screen shows after a
 * save is the server's `balance_after`, not its own arithmetic.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; items: ItemRow[]; capabilities: Capabilities };

type DetailLoad = { kind: 'idle' } | { kind: 'loading' } | { kind: 'failed'; messageKey: string } | { kind: 'ready'; detail: ItemDetail };

type MoveKind = 'supply' | 'issue' | 'adjustment';

export function InventoryMove() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getInventoryRepository();
  const [params] = useSearchParams();
  const itemId = params.get('item');

  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [detail, setDetail] = useState<DetailLoad>({ kind: 'idle' });
  const [kind, setKind] = useState<MoveKind>('issue');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('issue');
  const [destinationKind, setDestinationKind] = useState<DestinationKind>('member');
  const [destinationQuery, setDestinationQuery] = useState('');
  const [destinations, setDestinations] = useState<DestinationRow[]>([]);
  const [destinationId, setDestinationId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ delta: number; balanceAfter: number } | null>(null);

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
    const items = await guard(() => repo.items({}), () => setLoad({ kind: 'failed', messageKey: 'inventory.states.error', reason: 'error' }));
    if (!items) return;;
    if (!items.ok) {
      setLoad({ kind: 'failed', messageKey: items.messageKey, reason: items.reason });
      return;
    }
    setLoad({ kind: 'ready', items: items.data, capabilities: capabilities.data });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

  const readDetail = useCallback(
    async (id: string) => {
      setDetail({ kind: 'loading' });
      const result = await guard(() => repo.detail(id), () => setDetail({ kind: 'failed', messageKey: 'inventory.states.error' }));
      if (!result) return;
      if (!result.ok) {
        setDetail({ kind: 'failed', messageKey: result.messageKey });
        return;
      }
      setDetail({ kind: 'ready', detail: result.data });
    },
    [repo],
  );

  useEffect(() => {
    if (itemId) void readDetail(itemId);
  }, [itemId, readDetail]);

  // The destinations the chosen kind offers, read from the server: the screen never types an id.
  useEffect(() => {
    if (kind !== 'issue' || !repo.isConfigured) {
      setDestinations([]);
      return;
    }
    let alive = true;
    void repo.destinations(destinationKind, destinationQuery).then((result) => {
      if (alive && result.ok) setDestinations(result.data);
    });
    return () => {
      alive = false;
    };
  }, [repo, kind, destinationKind, destinationQuery]);

  const item = detail.kind === 'ready' ? detail.detail.item : null;

  // The reason follows the kind: a supply cannot be "issued", and a stocktake is not a purchase.
  const chooseKind = (next: MoveKind) => {
    setKind(next);
    setReason(MOVEMENT_REASONS[next][0]);
    setProblem(null);
    setSaved(null);
  };

  const projected = useMemo(() => {
    if (!item) return null;
    const value = Number(quantity);
    if (!Number.isFinite(value) || quantity.trim() === '') return null;
    if (kind === 'supply') return item.balance + value;
    if (kind === 'issue') return item.balance - value;
    return value;
  }, [item, kind, quantity]);

  const submit = async () => {
    if (!itemId) return;
    setBusy(true);
    setProblem(null);
    setSaved(null);
    const result = await repo.move(itemId, {
      kind,
      quantity: Number(quantity),
      reason,
      destinationKind: kind === 'issue' ? destinationKind : null,
      destinationId: kind === 'issue' ? destinationId : null,
      note: note.trim() === '' ? null : note.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      setProblem(
        result.refusal
          ? t(`inventory.problem.${result.refusal.code}`, result.refusal.params)
          : t(`inventory.states.${result.reason === 'forbidden' ? 'forbidden' : 'error'}`),
      );
      return;
    }
    setSaved({
      delta: kind === 'adjustment' ? (result.balanceAfter ?? 0) - (item?.balance ?? 0) : kind === 'supply' ? Number(quantity) : -Number(quantity),
      balanceAfter: result.balanceAfter ?? 0,
    });
    setQuantity('');
    setNote('');
    setDestinationId(null);
    await readDetail(itemId);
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

  if (!itemId || !item) {
    return (
      <div className="iv-page">
        <header>
          <p className="iv-eyebrow">{t('inventory.eyebrow')}</p>
          <h1 className="iv-title">{t('inventory.movePickTitle')}</h1>
          <p className="iv-sub">{t('inventory.movePickHint')}</p>
        </header>
        <section className="iv-card">
          {detail.kind === 'loading' && <p className="iv-empty">{t('inventory.states.loading')}</p>}
          {detail.kind === 'failed' && (
            <p className="iv-empty">
              {t(detail.messageKey)}
              {/* A link to an item that is not in the store is not a permission problem, and it must not read as one:
                  the way back to the picker is right here. */}
              <button type="button" className="as-btn" style={{ marginInlineStart: 8 }} onClick={() => setDetail({ kind: 'idle' })}>
                {t('inventory.movePickAnother')}
              </button>
            </p>
          )}
          {items.length === 0 ? (
            <p className="iv-empty">{t('inventory.empty')}</p>
          ) : (
            <table className="iv-table">
              <thead>
                <tr>
                  <th scope="col">{t('inventory.columns.code')}</th>
                  <th scope="col">{t('inventory.columns.name')}</th>
                  <th scope="col">{t('inventory.columns.balance')}</th>
                  <th scope="col">{t('inventory.columns.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.itemId} data-low={row.isLow ? 'true' : 'false'}>
                    <td data-label={t('inventory.columns.code')}>
                      <span className="iv-code" dir="ltr">
                        {row.code}
                      </span>
                    </td>
                    <td data-label={t('inventory.columns.name')}>
                      <span className="iv-name">{arabic ? row.nameAr : (row.nameEn ?? row.nameAr)}</span>
                    </td>
                    <td data-label={t('inventory.columns.balance')} className="iv-num">
                      {formatNumber(row.balance)} {t(`inventory.unit.${row.unit}`)}
                    </td>
                    <td data-label={t('inventory.columns.actions')}>
                      <Link className="as-btn as-btn--sm" to={`/admin/inventory/move?item=${row.itemId}`}>
                        <PackageSearch size={13} aria-hidden="true" /> {t('inventory.openItem')}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    );
  }

  const canMove = capabilities.move && !item.archived;

  return (
    <div className="iv-page">
      <header>
        <p className="iv-eyebrow">{t('inventory.moveEyebrow')}</p>
        <h1 className="iv-title">{arabic ? item.nameAr : (item.nameEn ?? item.nameAr)}</h1>
        <p className="iv-sub">
          <span className="iv-code" dir="ltr">
            {item.code}
          </span>
          {' · '}
          {t('inventory.balanceNow', { quantity: formatNumber(item.balance), unit: t(`inventory.unit.${item.unit}`) })}
          {' · '}
          {t('inventory.minimumIs', { quantity: formatNumber(item.reorderLevel) })}
        </p>
      </header>

      {problem && <p className="iv-problem">{problem}</p>}
      {saved && (
        <p className="iv-saved">
          <Check size={14} aria-hidden="true" />
          <span>
            {t('inventory.notices.moved', {
              delta: `${saved.delta > 0 ? '+' : ''}${formatNumber(saved.delta)}`,
              balance: formatNumber(saved.balanceAfter),
            })}
          </span>
        </p>
      )}

      {!canMove && <p className="iv-problem">{item.archived ? t('inventory.archivedNoMove') : t('inventory.states.cannotMove')}</p>}

      {canMove && (
        <section className="iv-card">
          <div className="iv-bar">
            <div className="iv-seg" role="group" aria-label={t('inventory.moveKindLabel')}>
              {(['supply', 'issue', 'adjustment'] as MoveKind[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  className="iv-seg__btn"
                  aria-pressed={kind === value}
                  onClick={() => chooseKind(value)}
                  disabled={busy}
                >
                  {t(`inventory.moveKind.${value}`)}
                </button>
              ))}
            </div>
            <span className="iv-bar__spacer" />
            <span className="iv-hint">
              {kind === 'adjustment' ? t('inventory.quantityCounted') : t('inventory.quantityMoved')}
            </span>
          </div>

          <div className="iv-form">
            <div className="iv-field">
              <label className="iv-label" htmlFor="iv-qty">
                {kind === 'adjustment' ? t('inventory.fields.counted') : t('inventory.fields.quantity')}
              </label>
              <input
                id="iv-qty"
                className="as-input"
                inputMode="decimal"
                value={quantity}
                onChange={(event) => {
                  setQuantity(event.target.value);
                  setSaved(null);
                }}
              />
              {projected !== null && (
                <span className="iv-hint">{t('inventory.balanceAfterHint', { quantity: formatNumber(projected) })}</span>
              )}
            </div>
            <div className="iv-field">
              <label className="iv-label" htmlFor="iv-reason">
                {t('inventory.fields.reason')}
              </label>
              <select
                id="iv-reason"
                className="as-select"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              >
                {MOVEMENT_REASONS[kind].map((value) => (
                  <option key={value} value={value}>
                    {t(`inventory.reason.${value}`)}
                  </option>
                ))}
              </select>
            </div>
            {kind === 'issue' && (
              <>
                <div className="iv-field">
                  <label className="iv-label" htmlFor="iv-dest-kind">
                    {t('inventory.fields.destinationKind')}
                  </label>
                  <select
                    id="iv-dest-kind"
                    className="as-select"
                    value={destinationKind}
                    onChange={(event) => {
                      setDestinationKind(event.target.value as DestinationKind);
                      setDestinationId(null);
                    }}
                  >
                    {DESTINATION_KINDS.map((value) => (
                      <option key={value} value={value}>
                        {t(`inventory.destination.${value}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="iv-field iv-dest iv-form__wide">
                  <label className="iv-label" htmlFor="iv-dest-search">
                    {t('inventory.fields.destination')}
                  </label>
                  <input
                    id="iv-dest-search"
                    className="as-input"
                    value={destinationQuery}
                    onChange={(event) => setDestinationQuery(event.target.value)}
                    placeholder={t(`inventory.destinationPlaceholder.${destinationKind}`)}
                  />
                  <ul className="iv-dest__list" role="listbox" aria-label={t('inventory.fields.destination')}>
                    {destinations.length === 0 && <li className="iv-empty">{t('inventory.noDestinations')}</li>}
                    {destinations.map((row) => (
                      <li key={row.id}>
                        <button
                          type="button"
                          className="iv-dest__row"
                          role="option"
                          aria-selected={destinationId === row.id}
                          onClick={() => setDestinationId(row.id)}
                        >
                          <span>{row.label}</span>
                          {row.detail && (
                            <span className="iv-hint" dir="ltr">
                              {row.detail}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
            <div className="iv-field iv-form__wide">
              <label className="iv-label" htmlFor="iv-note">
                {t('inventory.fields.note')}
              </label>
              <input
                id="iv-note"
                className="as-input"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={t('inventory.fields.notePlaceholder')}
              />
            </div>
            <div className="iv-actions">
              <button type="button" className="as-btn as-btn--primary" onClick={() => void submit()} disabled={busy}>
                {busy ? t('inventory.saving') : t('inventory.saveMove')}
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="iv-card" aria-label={t('inventory.ledgerLabel')}>
        <div className="iv-bar">
          <span className="iv-count iv-count--strong">{t('inventory.ledgerTitle')}</span>
          <span className="iv-count">{t('inventory.ledgerCount', { count: detail.kind === 'ready' ? detail.detail.movements.length : 0 })}</span>
        </div>
        {detail.kind === 'ready' && detail.detail.movements.length === 0 && (
          <p className="iv-empty">{t('inventory.ledgerEmpty')}</p>
        )}
        <ul className="iv-ledger">
          {detail.kind === 'ready' &&
            detail.detail.movements.map((movement) => (
              <li key={movement.movementId} className="iv-move">
                <span className="iv-move__delta" data-dir={movement.delta >= 0 ? 'in' : 'out'} dir="ltr">
                  {movement.delta > 0 ? '+' : ''}
                  {formatNumber(movement.delta)}
                </span>
                <span className="iv-move__body">
                  <span>
                    {t(`inventory.reason.${movement.reason}`)}
                    {movement.destinationLabel ? ` — ${movement.destinationLabel}` : ''}
                  </span>
                  <span className="iv-move__meta">
                    {movement.actorName ?? t('inventory.unknownActor')} · {formatDateTime(movement.at, arabic ? 'ar' : 'en')}
                    {movement.note ? ` · ${movement.note}` : ''}
                  </span>
                </span>
                {movement.delta < 0 && movement.destinationLabel === null && <TriangleAlert size={13} aria-hidden="true" />}
              </li>
            ))}
        </ul>
      </section>

      <p className="iv-hint">
        <Link className="iv-link" to="/admin/inventory">
          <ArrowRight size={13} aria-hidden="true" /> {t('inventory.backToItems')}
        </Link>
      </p>
    </div>
  );
}
