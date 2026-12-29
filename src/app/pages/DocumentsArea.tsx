import { Outlet } from 'react-router-dom';
import { DocumentsTabs } from './DocumentsTabs';
import './area-tabs.css';

/** M19: the tab bar, then the list. Every tab is a sibling route under the same area. */
export function DocumentsArea() {
  return (
    <div className="aa-area">
      <DocumentsTabs />
      <Outlet />
    </div>
  );
}
