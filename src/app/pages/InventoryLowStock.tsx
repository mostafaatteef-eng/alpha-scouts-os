import { useCallback, useEffect, useState } from 'react';
import { guard } from '../guard';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowDownToLine, TriangleAlert } from 'lucide-react';
import { getInventoryRepository, type ItemRow } from '../../core/inventory';
import { formatNumber } from '../../core/format';
import './inventory.css';

/**
 * What is below its minimum.
 *
 * The list is the same rows the item screen shows, filtered by the server on the same comparison that marks them: an
 * item is low when its balance is under its minimum and it is still in use. The shortfall is computed here from those
 * two numbers because it is a subtraction of two values the server sent — not a second definition of "low".
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; messageKey: string; reason: string }
  | { kind: 'ready'; items: ItemRow[] };

export function InventoryLowStock() {
  const { t, i18n } = useTranslation();
  const arabic = i18n.language !== 'en';
  const repo = getInventoryRepository();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const read = useCallback(async () => {
    if (!repo.isConfigured) {
      setLoad({ kind: 'failed', messageKey: 'inventory.states.not_configured', reason: 'not_configured' });
      return;
    }
    const result = await guard(() => repo.items({ onlyLow: true }), () => setLoad({ kind: 'failed', messageKey: 'inventory.states.error', reason: 'error' }));
    if (!result) return;
    if (!result.ok) {
      setLoad({ kind: 'failed', messageKey: result.messageKey, reason: result.reason });
      return;
    }
    setLoad({ kind: 'ready', items: result.data });
  }, [repo]);

  useEffect(() => {
    void read();
  }, [read]);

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

  const { items } = load;

  return (
    <div className="iv-page">
      <header>
        <p className="iv-eyebrow">{t('inventory.eyebrow')}</p>
        <h1 className="iv-title">{t('inventory.lowTitle')}</h1>
        <p className="iv-sub">{t('inventory.lowSubtitle')}</p>
      </header>

      <section className="iv-card">
        <div className="iv-bar">
          <span className="iv-count iv-count--strong">
            {items.length === 0 ? t('inventory.lowNone') : t('inventory.lowCount', { count: items.length })}
          </span>
        </div>
        {items.length === 0 ? (
          <p className="iv-empty">{t('inventory.lowEmpty')}</p>
        ) : (
          <table className="iv-table">
            <thead>
              <tr>
                <th scope="col">{t('inventory.columns.code')}</th>
                <th scope="col">{t('inventory.columns.name')}</th>
                <th scope="col">{t('inventory.columns.balance')}</th>
                <th scope="col">{t('inventory.columns.reorderLevel')}</th>
                <th scope="col">{t('inventory.columns.shortfall')}</th>
                <th scope="col">{t('inventory.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.itemId} data-low="true">
                  <td data-label={t('inventory.columns.code')}>
                    <span className="iv-code" dir="ltr">
                      {item.code}
                    </span>
                  </td>
                  <td data-label={t('inventory.columns.name')}>
                    <span className="iv-name">{arabic ? item.nameAr : (item.nameEn ?? item.nameAr)}</span>
                  </td>
                  <td data-label={t('inventory.columns.balance')} className="iv-num">
                    {formatNumber(item.balance)} {t(`inventory.unit.${item.unit}`)}
                  </td>
                  <td data-label={t('inventory.columns.reorderLevel')} className="iv-num">
                    {formatNumber(item.reorderLevel)}
                  </td>
                  <td data-label={t('inventory.columns.shortfall')} className="iv-num">
                    <span className="iv-short">
                      <TriangleAlert size={12} aria-hidden="true" /> {formatNumber(item.reorderLevel - item.balance)}
                    </span>
                  </td>
                  <td data-label={t('inventory.columns.actions')}>
                    <div className="iv-row-actions">
                      <Link className="as-btn as-btn--sm" to={`/admin/inventory/move?item=${item.itemId}`}>
                        <ArrowDownToLine size={13} aria-hidden="true" /> {t('inventory.move')}
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <p className="iv-hint">
        <Link className="iv-link" to="/admin/inventory">
          <ArrowRight size={13} aria-hidden="true" /> {t('inventory.backToItems')}
        </Link>
      </p>
    </div>
  );
}
