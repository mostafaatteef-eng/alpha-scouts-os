import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * One menu entry, two screens: the incident register and the members with no medical record.
 *
 * The tab bar is gated on an area the account already holds — `members`, the registry the record belongs to — because
 * this module adds no key of its own to the shell's answer. What a person may actually do inside is decided by the
 * module's own door (`app.health_capabilities`, 0105), which the screens read; the bar is only about getting there.
 *
 * The member's own record is not a tab: it belongs to the member, and it is opened from their file and from the
 * coverage list, never from a bar that would invite browsing one child's medical history after another.
 */
const TABS: AreaTab[] = [
  { key: 'incidents', to: '/admin/health', labelKey: 'health.tabs.incidents', capability: null },
  { key: 'coverage', to: '/admin/health/coverage', labelKey: 'health.tabs.coverage', capability: 'members' },
];

export function HealthTabs() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/admin/health/coverage') ? 'coverage' : 'incidents';

  return <AreaTabs labelKey="health.tabs.label" tabs={TABS} active={active} />;
}
