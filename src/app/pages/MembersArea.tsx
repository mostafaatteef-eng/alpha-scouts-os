import { Outlet } from 'react-router-dom';
import { MembersTabs } from './MembersTabs';

/**
 * The members screens under one tab bar.
 *
 * A pathless layout route: the five screens keep their own paths and their own components, and the tab bar is drawn once
 * above whichever one is open. Nothing is re-routed, so every old link still lands exactly where it did.
 */
export function MembersArea() {
  return (
    <div className="aa-area">
      <MembersTabs />
      <Outlet />
    </div>
  );
}
