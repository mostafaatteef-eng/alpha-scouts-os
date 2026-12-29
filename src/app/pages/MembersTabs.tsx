import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';
import { areaBase } from '../portalBase';

/**
 * One entry in the menu, five screens behind it.
 *
 * The registry, the form, the import, the appointments and the activation codes are all about the same subject, and the
 * menu listed them as five peers — which reads as five different things to learn. They are tabs here, and **every old
 * path still works**: the tab bar is a way of moving between screens, not a new router. A link someone bookmarked, a
 * message someone sent, and the back button all keep landing where they did.
 */
const tabsFor = (base: string): AreaTab[] => [
  { key: 'list', to: `${base}/members`, labelKey: 'members.tabs.list', capability: null },
  { key: 'distribution', to: `${base}/members/distribution`, labelKey: 'members.tabs.distribution', capability: 'members' },
  { key: 'new', to: '/admin/admissions/new', labelKey: 'members.tabs.new', capability: 'membersCreate' },
  { key: 'import', to: `${base}/members/import`, labelKey: 'members.tabs.import', capability: 'membersCreate' },
  { key: 'bulk', to: `${base}/members/bulk`, labelKey: 'members.tabs.bulk', capability: 'membersCreate' },
  { key: 'appointments', to: `${base}/appointments`, labelKey: 'members.tabs.appointments', capability: 'appointments' },
  { key: 'activation', to: `${base}/activation`, labelKey: 'members.tabs.activation', capability: 'activation' },
  { key: 'guardians', to: `${base}/guardians`, labelKey: 'members.tabs.guardians', capability: 'guardians' },
];

export function MembersTabs() {
  const { pathname } = useLocation();
  // The same five screens inside the leader portal, at the leader portal's own addresses (0254).
  const base = areaBase(pathname);

  // The edit screen belongs to the registry tab: it is the same list, one row opened.
  const active = pathname.startsWith(`${base}/members/distribution`)
    ? 'distribution'
    : pathname.startsWith(`${base}/members/new`)
    ? 'new'
    : pathname.startsWith(`${base}/members/bulk`)
      ? 'bulk'
      : pathname.startsWith(`${base}/members/import`)
        ? 'import'
      : pathname.startsWith(`${base}/appointments`)
        ? 'appointments'
        : pathname.startsWith(`${base}/activation`)
          ? 'activation'
          : pathname.startsWith(`${base}/guardians`)
            ? 'guardians'
            : 'list';

  return <AreaTabs labelKey="members.tabs.label" tabs={tabsFor(base)} active={active} />;
}
