import { Outlet } from 'react-router-dom';
import { HealthTabs } from './HealthTabs';
import './area-tabs.css';

/** The health area's route: the tab bar, then the screen. The paths under it are the screens' own. */
export function HealthArea() {
  return (
    <div className="aa-area">
      <HealthTabs />
      <Outlet />
    </div>
  );
}
