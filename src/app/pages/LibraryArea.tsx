import { Outlet } from 'react-router-dom';
import { LibraryTabs } from './LibraryTabs';
import './area-tabs.css';

/** The library's area route: the tab bar, then the screen. The paths under it are unchanged. */
export function LibraryArea() {
  return (
    <div className="aa-area">
      <LibraryTabs />
      <Outlet />
    </div>
  );
}
