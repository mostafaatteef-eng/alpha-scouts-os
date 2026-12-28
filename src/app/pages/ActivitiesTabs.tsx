import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';
import { areaBase } from '../portalBase';

/**
 * One entry in the menu, three screens behind it: the activities, the fields an activity carries, and the path an
 * activity walks.
 *
 * The three are one subject seen at three depths — what happened, what it records, and what has to happen before it is
 * approved — and the menu listed them as three peers. The paths are unchanged, so a bookmark and a link in a message
 * still land where they did.
 */
const tabsFor = (base: string): AreaTab[] => [
  { key: 'activities', to: `${base}/activities`, labelKey: 'activities.tabs.activities', capability: null },
  { key: 'fields', to: `${base}/activity-fields`, labelKey: 'activities.tabs.fields', capability: 'activityFields' },
  { key: 'workflow', to: `${base}/workflow`, labelKey: 'activities.tabs.workflow', capability: 'workflow' },
];

export function ActivitiesTabs() {
  const { pathname } = useLocation();
  const base = areaBase(pathname);
  const active = pathname.startsWith(`${base}/activity-fields`)
    ? 'fields'
    : pathname.startsWith(`${base}/workflow`)
      ? 'workflow'
      : 'activities';

  return <AreaTabs labelKey="activities.tabs.label" tabs={tabsFor(base)} active={active} />;
}
