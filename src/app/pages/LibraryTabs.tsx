import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * One menu entry, four screens behind it: the shelf, lending, the returns desk and what is late.
 *
 * The tab bar carries the three destinations, so the menu does not grow a second time for a screen that belongs to the
 * same work. A tab whose area the account does not hold is not drawn — the rule the shell follows for the menu.
 */
const TABS: AreaTab[] = [
  { key: 'items', to: '/admin/library', labelKey: 'library.tabs.items', capability: 'inventory' },
  { key: 'lend', to: '/admin/library/lend', labelKey: 'library.tabs.lend', capability: 'inventory' },
  { key: 'returns', to: '/admin/library/returns', labelKey: 'library.tabs.returns', capability: 'inventory' },
  { key: 'overdue', to: '/admin/library/overdue', labelKey: 'library.tabs.overdue', capability: 'inventory' },
];

export function LibraryTabs() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/admin/library/lend')
    ? 'lend'
    : pathname.startsWith('/admin/library/returns')
      ? 'returns'
      : pathname.startsWith('/admin/library/overdue')
        ? 'overdue'
        : 'items';

  return <AreaTabs labelKey="library.tabs.label" tabs={TABS} active={active} />;
}
