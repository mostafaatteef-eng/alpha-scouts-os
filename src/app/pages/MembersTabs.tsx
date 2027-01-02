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
  // The distribution and the posts answer one question about one roster, so they are one tab in the administration
  // portal (2027-01-02). The leader portal keeps them apart: it draws the distribution, and the posts are the
  // commissioner's screen, reached from the menu.
  ...(base === '/admin'
    ? [{ key: 'planning', to: '/admin/members/distribution', labelKey: 'members.tabs.planning', capability: 'members' } as AreaTab]
    : [{ key: 'distribution', to: `${base}/members/distribution`, labelKey: 'members.tabs.distribution', capability: 'members' } as AreaTab]),
  // One tab, three methods: by hand, by file, or by pasted rows (2027-01-02). The three old addresses still open the
  // method each one named, and the tab stays lit on all of them.
  //
  // The address is not the same in both portals: the administration portal opens the three methods, and the leader
  // portal opens the form. Building the leader's tab from the administrator's template pointed it at a page the leader
  // portal does not have, so the tab was drawn and the screen behind it was the not-found page. The route check missed
  // it because the address was assembled from a template rather than written out; these two addresses are written out
  // here so it can see them.
  ...(base === '/admin'
    ? [{ key: 'add', to: '/admin/members/add', labelKey: 'members.tabs.add', capability: 'membersCreate' } as AreaTab]
    : [{ key: 'add', to: '/leader/members/new', labelKey: 'members.tabs.add', capability: 'membersCreate' } as AreaTab]),
  ...(base === '/admin'
    ? []
    : [{ key: 'appointments', to: `${base}/appointments`, labelKey: 'members.tabs.appointments', capability: 'appointments' } as AreaTab]),
  { key: 'activation', to: `${base}/activation`, labelKey: 'members.tabs.activation', capability: 'activation' },
  { key: 'guardians', to: `${base}/guardians`, labelKey: 'members.tabs.guardians', capability: 'guardians' },
];

export function MembersTabs({ at }: { at?: string } = {}) {
  const { pathname: current } = useLocation();
  // `at` exists for the development harness: it draws the bar at an address the harness cannot navigate to, so the
  // screenshot lights the tab the real route would light. Every screen in the app renders it with no argument.
  const here = at ?? current;
  // The same five screens inside the leader portal, at the leader portal's own addresses (0254).
  const base = areaBase(here);

  // The edit screen belongs to the registry tab: it is the same list, one row opened.
  const adding =
    here.startsWith(`${base}/members/add`) ||
    here.startsWith(`${base}/members/import`) ||
    here.startsWith(`${base}/members/bulk`) ||
    here.startsWith(`${base}/members/new`) ||
    here.startsWith('/admin/admissions/new');

  const active = adding
    ? 'add'
    : here.startsWith('/admin/people')
    ? 'list'
    : here.startsWith(`${base}/members/distribution`) || here.startsWith('/admin/appointments')
    ? (base === '/admin' ? 'planning' : 'distribution')
    : here.startsWith(`${base}/members/new`)
    ? 'new'
    : here.startsWith(`${base}/members/bulk`)
      ? 'bulk'
      : here.startsWith(`${base}/members/import`)
        ? 'import'
      : here.startsWith(`${base}/appointments`)
        ? 'appointments'
        : here.startsWith(`${base}/activation`)
          ? 'activation'
          : here.startsWith(`${base}/guardians`)
            ? 'guardians'
            : 'list';

  return <AreaTabs labelKey="members.tabs.label" tabs={tabsFor(base)} active={active} />;
}
