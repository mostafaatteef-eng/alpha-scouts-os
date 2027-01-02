/**
 * Development harness for the register inside the administrative shell: the meetings tab bar with «كشف الحضور» lit,
 * and the register screen under it with its own fixtures. Fixed rows, not a live read.
 */
import { MeetingsTabs } from './MeetingsTabs';
import { MeetingRegisterPreview } from './MeetingRegisterPreview';

export function AdminAttendancePreview() {
  return (
    <div className="aa-area">
      <MeetingsTabs at="/admin/attendance" />
      <MeetingRegisterPreview />
    </div>
  );
}
