import { Outlet } from 'react-router-dom';
import { MeetingsTabs } from './MeetingsTabs';
import './area-tabs.css';

/** The meetings area: one menu entry, three screens behind a tab bar — the meetings, the patrols, the leader's plan. */
export function MeetingsArea() {
  return (
    <div className="aa-area">
      <MeetingsTabs />
      <Outlet />
    </div>
  );
}
