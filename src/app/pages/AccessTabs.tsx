import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * One menu entry, two screens: the roles the organisation defines, and who holds which permission and where.
 *
 * The owner's decision of 2026-12-28 was to merge the two screens, not to drop one: every function of both stays
 * behind this bar, and the permissions screen keeps its own path so a link that named it still lands on it.
 */
const TABS: AreaTab[] = [
  { key: 'roles', to: '/admin/roles', labelKey: 'roles.tabs.roles', capability: null },
  { key: 'permissions', to: '/admin/permissions', labelKey: 'roles.tabs.permissions', capability: null },
];

export function AccessTabs() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/admin/permissions') ? 'permissions' : 'roles';
  return <AreaTabs labelKey="roles.tabs.label" tabs={TABS} active={active} />;
}
