import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * One menu entry, two screens: the queue and the counter form. An application's own record is not a tab — it belongs
 * to one applicant, and it is opened from the queue.
 *
 * The bar is gated on the module's own key (`applications`, 0281), which the door answers, so an account without
 * intake sees neither the entry nor the bar.
 */
const TABS: AreaTab[] = [
  { key: 'queue', to: '/admin/admissions', labelKey: 'admission.tabs.queue', capability: 'applications' },
  { key: 'new', to: '/admin/admissions/new', labelKey: 'admission.tabs.new', capability: 'applications' },
];

export function AdmissionTabs() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/admin/admissions/new') ? 'new' : 'queue';
  return <AreaTabs labelKey="admission.tabs.label" tabs={TABS} active={active} />;
}
