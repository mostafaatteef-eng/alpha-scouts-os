import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * One entry in the menu, three screens behind it: the items, a movement on one item, and what is below its minimum.
 *
 * Same shape as the members area, and every old path still works — `/admin/inventory/move?item=…` and
 * `/admin/inventory/low` are the paths they always were. A movement is gated on the area the store itself reports
 * (`app.inventory_capabilities.move`, 0067), so a reader sees the items and the shortages and not the movement.
 */
const TABS: AreaTab[] = [
  { key: 'items', to: '/admin/inventory', labelKey: 'inventory.tabs.items', capability: null },
  { key: 'move', to: '/admin/inventory/move', labelKey: 'inventory.tabs.move', capability: 'inventoryMove' },
  { key: 'low', to: '/admin/inventory/low', labelKey: 'inventory.tabs.low', capability: 'inventory' },
];

export function InventoryTabs() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/admin/inventory/move')
    ? 'move'
    : pathname.startsWith('/admin/inventory/low')
      ? 'low'
      : 'items';

  return <AreaTabs labelKey="inventory.tabs.label" tabs={TABS} active={active} />;
}
