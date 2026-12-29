import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * M19: four states of one list. The bar stands on the `members` key — the registry the papers belong to — because the
 * module answers its own door (`app.member_files_capabilities`, 0282) and the shell's key list is not rebuilt for it.
 */
const TABS: AreaTab[] = [
  { key: 'all', to: '/admin/documents', labelKey: 'documents.tabs.all', capability: 'members' },
  { key: 'expiring', to: '/admin/documents/expiring', labelKey: 'documents.tabs.expiring', capability: 'members' },
  { key: 'expired', to: '/admin/documents/expired', labelKey: 'documents.tabs.expired', capability: 'members' },
  { key: 'archived', to: '/admin/documents/archived', labelKey: 'documents.tabs.archived', capability: 'members' },
];

export function DocumentsTabs() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/admin/documents/expiring') ? 'expiring'
    : pathname.startsWith('/admin/documents/expired') ? 'expired'
      : pathname.startsWith('/admin/documents/archived') ? 'archived' : 'all';
  return <AreaTabs labelKey="documents.tabs.label" tabs={TABS} active={active} />;
}
