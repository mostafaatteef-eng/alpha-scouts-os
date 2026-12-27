import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';

/**
 * One entry in the menu, three screens behind it: the trips, the vehicles and drivers, and the routes.
 *
 * The tabs carry no capability of their own: the menu entry that opens the area is gated on the programme key the
 * module reads (`activities`), and the screen behind each tab asks the module's own door
 * (`app.transport_capabilities`, 0118). A tab that re-decided the gate would be a third opinion about it.
 */
const TABS: AreaTab[] = [
  { key: 'trips', to: '/admin/transport', labelKey: 'transport.tabs.trips', capability: null },
  { key: 'vehicles', to: '/admin/transport/vehicles', labelKey: 'transport.tabs.vehicles', capability: null },
  { key: 'routes', to: '/admin/transport/routes', labelKey: 'transport.tabs.routes', capability: null },
];

export function TransportTabs() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/admin/transport/vehicles')
    ? 'vehicles'
    : pathname.startsWith('/admin/transport/routes')
      ? 'routes'
      : 'trips';

  return <AreaTabs labelKey="transport.tabs.label" tabs={TABS} active={active} />;
}
