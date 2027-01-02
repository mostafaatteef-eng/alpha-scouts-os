/** Development harness for the leader centre: the real component over a fixed repository. */
import { setAttendanceRepository, type AttendanceRepository } from '../../core/attendance';
import { LeaderCentre } from './LeaderCentre';

const now = Date.now();
const iso = (days: number) => new Date(now + days * 86400000).toISOString();

const fixture: AttendanceRepository = {
  isConfigured: true,
  async units() {
    return { ok: true as const, data: [{ id: 'u-1', nameAr: 'وحدة الكشافة' }] };
  },
  async subunits() {
    return { ok: true as const, data: [] };
  },
  async meetings() {
    return {
      ok: true as const,
      data: [
        { meetingId: 'm-3', unitId: 'u-1', unitNameAr: 'وحدة الكشافة', titleAr: 'اجتماع الأسبوع', startsAt: iso(3), endsAt: null, place: 'مقر المجموعة', memberCount: 24, recordedCount: 0, canRecord: false, isRecorded: false, cancelledAt: null, cancelReason: null, subunitNameAr: null },
        { meetingId: 'm-2', unitId: 'u-1', unitNameAr: 'وحدة الكشافة', titleAr: 'اجتماع التحضير للمعسكر', startsAt: iso(-2), endsAt: null, place: 'مقر المجموعة', memberCount: 24, recordedCount: 22, canRecord: true, isRecorded: true, cancelledAt: null, cancelReason: null, subunitNameAr: null },
        { meetingId: 'm-1', unitId: 'u-1', unitNameAr: 'وحدة الكشافة', titleAr: 'اجتماع افتتاح العام', startsAt: iso(-9), endsAt: null, place: 'قاعة النشاط', memberCount: 24, recordedCount: 0, canRecord: true, isRecorded: false, cancelledAt: null, cancelReason: null, subunitNameAr: null },
      ],
    };
  },
  async register() {
    return { ok: true as const, data: [] };
  },
  async recordBatch(){return{ok:false as const,problem:{code:'not_configured',params:{}}}}, async createMeeting() {
    return { ok: true as const, id: 'm-4' };
  },
  async record() {
    return { ok: true as const, written: 1 };
  },
};

export function LeaderCentrePreview() {
  setAttendanceRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <LeaderCentre />
    </div>
  );
}
