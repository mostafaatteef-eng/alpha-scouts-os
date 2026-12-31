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
  { key: 'patrols', to: `${base}/patrols`, labelKey: 'meetings.tabs.patrols', capability: 'members' },
  { key: 'plans', to: `${base}/plans`, labelKey: 'meetings.tabs.plans', capability: 'activities' },
  { key: 'challenges', to: `${base}/meetings/challenges`, labelKey: 'meetings.tabs.challenges', capability: 'attendance' },
  { key: 'competition', to: `${base}/meetings/competition`, labelKey: 'meetings.tabs.competition', capability: 'attendance' },
];

export function MeetingsTabs() {
  const { pathname } = useLocation();
  const base = areaBase(pathname);
  const active = pathname.startsWith(`${base}/patrols`)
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
