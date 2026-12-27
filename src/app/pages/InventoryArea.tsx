import { Outlet } from 'react-router-dom';
import { InventoryTabs } from './InventoryTabs';
import './area-tabs.css';

/** The store's area route: the tab bar, then the screen. The paths under it are unchanged. */
export function InventoryArea() {
  return (
    <div className="aa-area">
      <InventoryTabs />
      <Outlet />
    </div>
  );
}
