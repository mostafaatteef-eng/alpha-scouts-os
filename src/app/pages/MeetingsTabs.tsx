import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';
import { areaBase } from '../portalBase';

/**
 * One entry in the menu, three screens behind it: the meetings, the patrols, and the leader's plan.
 *
 * The three are one subject — the unit's programme and who runs it — and the menu listed none of them. Each tab stands
 * on an area the account already holds (`attendance` for the meetings, `members` for the patrols, `activities` for the
 * plan), because a key added for one module is a key every later rebuild of the shell's answer has to carry.
 */
const tabsFor = (base: string): AreaTab[] => [
  { key: 'meetings', to: `${base}/meetings`, labelKey: 'meetings.tabs.meetings', capability: 'attendance' },
  // The register, in the administrative portal (2027-01-02). It was reachable only from a meeting's dossier — which
  // opens it in the leader portal — or by typing the address; an administrator takes registers too, so it is a tab
  // where the meetings are. The leader portal keeps it as its own menu entry, which is where a leader starts their day.
  ...(base === '/admin'
    ? [{ key: 'register', to: '/admin/attendance', labelKey: 'meetings.tabs.register', capability: 'attendance' } as AreaTab]
    : []),
  { key: 'patrols', to: `${base}/patrols`, labelKey: 'meetings.tabs.patrols', capability: 'members' },
  { key: 'plans', to: `${base}/plans`, labelKey: 'meetings.tabs.plans', capability: 'activities' },
  { key: 'challenges', to: `${base}/meetings/challenges`, labelKey: 'meetings.tabs.challenges', capability: 'attendance' },
  { key: 'competition', to: `${base}/meetings/competition`, labelKey: 'meetings.tabs.competition', capability: 'attendance' },
];

export function MeetingsTabs({ at }: { at?: string } = {}) {
  const { pathname: current } = useLocation();
  // `at` is for the development harness, exactly as on the members bar: it draws the bar at an address the harness
  // cannot navigate to, so the screenshot lights the tab the real route would light.
  const pathname = at ?? current;
  const base = areaBase(pathname);
  const active = pathname.startsWith(`${base}/attendance`)
    ? 'register'
    : pathname.startsWith(`${base}/patrols`)
    ? 'patrols'
    : pathname.startsWith(`${base}/plans`)
      ? 'plans'
      : pathname.startsWith(`${base}/meetings/challenges`)
        ? 'challenges'
        : pathname.startsWith(`${base}/meetings/competition`)
          ? 'competition'
          : 'meetings';

  return <AreaTabs labelKey="meetings.tabs.label" tabs={tabsFor(base)} active={active} />;
}
