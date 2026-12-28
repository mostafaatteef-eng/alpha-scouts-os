import { Outlet } from 'react-router-dom';
import { AccessTabs } from './AccessTabs';
import './area-tabs.css';

/** The access area route: the tab bar, then the screen — the roles editor or the access administration. */
export function AccessArea() {
  return (
    <div className="aa-area">
      <AccessTabs />
      <Outlet />
    </div>
  );
}
