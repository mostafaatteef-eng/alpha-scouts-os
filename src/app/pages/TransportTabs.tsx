import { useLocation } from 'react-router-dom';
import { AreaTabs, type AreaTab } from './AreaTabs';
import { areaBase } from '../portalBase';

/**
 * One entry in the menu, three screens behind it: the trips, the vehicles and drivers, and the routes.
 *
 * The tabs carry no capability of their own: the menu entry that opens the area is gated on the programme key the
 * module reads (`activities`), and the screen behind each tab asks the module's own door
 * (`app.transport_capabilities`, 0118). A tab that re-decided the gate would be a third opinion about it.
 */
const tabsFor = (base: string): AreaTab[] => [
  { key: 'trips', to: `${base}/transport`, labelKey: 'transport.tabs.trips', capability: null },
  { key: 'vehicles', to: `${base}/transport/vehicles`, labelKey: 'transport.tabs.vehicles', capability: null },
  { key: 'routes', to: `${base}/transport/routes`, labelKey: 'transport.tabs.routes', capability: null },
];

export function TransportTabs() {
  const { pathname } = useLocation();
  const base = areaBase(pathname);
  const active = pathname.startsWith(`${base}/transport/vehicles`)
    ? 'vehicles'
    : pathname.startsWith(`${base}/transport/routes`)
      ? 'routes'
      : 'trips';

  return <AreaTabs labelKey="transport.tabs.label" tabs={tabsFor(base)} active={active} />;
}
