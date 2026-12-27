import { Outlet } from 'react-router-dom';
import { ActivitiesTabs } from './ActivitiesTabs';
import './area-tabs.css';

/** The activities area route: the tab bar, then the screen. The paths under it are unchanged. */
export function ActivitiesArea() {
  return (
    <div className="aa-area">
      <ActivitiesTabs />
      <Outlet />
    </div>
  );
}
