import { Outlet } from 'react-router-dom';
import { FinanceTabs } from './FinanceTabs';
import './area-tabs.css';

/** The money area's route: the tab bar, then the screen. The paths under it are the menu's paths. */
export function FinanceArea() {
  return (
    <div className="aa-area">
      <FinanceTabs />
      <Outlet />
    </div>
  );
}
