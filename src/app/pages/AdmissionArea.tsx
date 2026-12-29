import { Outlet } from 'react-router-dom';
import { AdmissionTabs } from './AdmissionTabs';
import './area-tabs.css';

/** M03: the tab bar, then the screen. Every screen below is a sibling route, never nested. */
export function AdmissionArea() {
  return (
    <div className="aa-area">
      <AdmissionTabs />
      <Outlet />
    </div>
  );
}
