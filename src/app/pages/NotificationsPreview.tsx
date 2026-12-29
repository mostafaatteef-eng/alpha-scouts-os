/**
 * Development harness for the notifications screen: the real component over fixed fixtures, no backend and no session.
 * Clearing a row in the harness changes the fixture, so a clear that does nothing is visible here rather than in
 * production.
 */
import { setNotificationsRepository } from '../../core/notifications';
import { makeNotificationsRepository } from '../preview/notificationFixtures';
import { Notifications } from './Notifications';

export function NotificationsPreview() {
  setNotificationsRepository(makeNotificationsRepository());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Notifications />
    </div>
  );
}
