import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * One entry in the menu, five screens behind it.
 *
 * The registry, the form, the import, the appointments and the activation codes are all about the same subject, and the
 * menu listed them as five peers — which reads as five different things to learn. They are tabs here, and **every old
 * path still works**: the tab bar is a way of moving between screens, not a new router. A link someone bookmarked, a
 * message someone sent, and the back button all keep landing where they did.
 */
const TABS: AreaTab[] = [
  { key: 'list', to: '/admin/members', labelKey: 'members.tabs.list', capability: null },
  { key: 'distribution', to: '/admin/members/distribution', labelKey: 'members.tabs.distribution', capability: 'members' },
  { key: 'new', to: '/admin/members/new', labelKey: 'members.tabs.new', capability: 'membersCreate' },
  { key: 'import', to: '/admin/members/import', labelKey: 'members.tabs.import', capability: 'membersCreate' },
  { key: 'bulk', to: '/admin/members/bulk', labelKey: 'members.tabs.bulk', capability: 'membersCreate' },
  { key: 'appointments', to: '/admin/appointments', labelKey: 'members.tabs.appointments', capability: 'appointments' },
  { key: 'activation', to: '/admin/activation', labelKey: 'members.tabs.activation', capability: 'activation' },
  { key: 'guardians', to: '/admin/guardians', labelKey: 'members.tabs.guardians', capability: 'guardians' },
];

export function MembersTabs() {
  const { pathname } = useLocation();

  // The edit screen belongs to the registry tab: it is the same list, one row opened.
  const active = pathname.startsWith('/admin/members/distribution')
    ? 'distribution'
    : pathname.startsWith('/admin/members/new')
    ? 'new'
    : pathname.startsWith('/admin/members/bulk')
      ? 'bulk'
      : pathname.startsWith('/admin/members/import')
        ? 'import'
      : pathname.startsWith('/admin/appointments')
        ? 'appointments'
        : pathname.startsWith('/admin/activation')
          ? 'activation'
          : pathname.startsWith('/admin/guardians')
            ? 'guardians'
            : 'list';

  return <AreaTabs labelKey="members.tabs.label" tabs={TABS} active={active} />;
}
