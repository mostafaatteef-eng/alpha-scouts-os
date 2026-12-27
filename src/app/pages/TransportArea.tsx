import { Outlet } from 'react-router-dom';
import { TransportTabs } from './TransportTabs';
import './area-tabs.css';

/** The transport area route: the tab bar, then the screen. The trip's manifest is a screen under the first tab. */
export function TransportArea() {
  return (
    <div className="aa-area">
      <TransportTabs />
      <Outlet />
    </div>
  );
}
