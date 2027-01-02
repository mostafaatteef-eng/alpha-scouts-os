/**
 * Development harness for the register with a save the network never answered.
 *
 * The waiting bar only exists after a failed save, and a state that only exists after a failure is a state nobody
 * reviews. This harness makes it the first thing on the screen: the repository refuses with `unknown`, so pressing save
 * puts the register in the device's queue exactly as it would at a camp with no signal.
 */
import { setAttendanceRepository, type AttendanceRepository, type AttendanceState, type RegisterRow } from '../../core/attendance';
import { MeetingRegister } from './MeetingRegister';

const MEMBERS: { id: string; code: string; name: string }[] = [
  { id: 'mb-01', code: 'AS-2026-0142', name: 'أحمد علي محمود' },
  { id: 'mb-02', code: 'AS-2026-0143', name: 'محمود سيد إبراهيم' },
  { id: 'mb-03', code: 'AS-2026-0144', name: 'يوسف حسن طارق' },
  { id: 'mb-04', code: 'AS-2026-0145', name: 'عمر خالد فؤاد' },
  { id: 'mb-05', code: 'AS-2026-0146', name: 'مصطفى إبراهيم سعد' },
  { id: 'mb-06', code: 'AS-2026-0147', name: 'كريم فؤاد علي' },
];

const saved: Record<string, AttendanceState> = {};

const rows = (): RegisterRow[] =>
  MEMBERS.map((member) => ({
    memberId: member.id,
    scoutCode: member.code,
    name: member.name,
    state: saved[member.id] ?? null,
    reason: null,
    corrected: false,
    recordedBy: null,
    correctedBy: null,
    correctedAt: null,
    ratePercent: 80,
    meetingsCount: 5,
  }));

const fixture: AttendanceRepository = {
  isConfigured: true,
  async units() {
    return { ok: true as const, data: [{ id: 'u-1', nameAr: 'فرقة الفهود' }] };
  },
  async subunits() {
    return { ok: true as const, data: [] };
  },
  async meetings() {
    return {
      ok: true as const,
      data: [
        {
          meetingId: 'm-1',
          unitId: 'u-1',
          unitNameAr: 'فرقة الفهود',
          titleAr: 'اجتماع الوحدة في المعسكر',
          startsAt: new Date(Date.now() - 3600000).toISOString(),
          endsAt: null,
          place: 'معسكر وادي دجلة',
          memberCount: MEMBERS.length,
          recordedCount: 0,
          canRecord: true,
          isRecorded: false, cancelledAt: null, cancelReason: null, subunitNameAr: null,
        },
      ],
    };
  },
  async register() {
    return { ok: true as const, data: rows() };
  },
  async createMeeting() {
    return { ok: true as const, id: 'm-2' };
  },
  // The network drops: no answer at all. The screen must queue the register and say it is waiting.
  async record() {
    return { ok: false as const, reason: 'unknown' as const, message: 'network dropped' };
  },
  async recordBatch() {
    return { ok: false as const, reason: 'unknown' as const, message: 'network dropped' };
  },
};

export function MeetingRegisterOfflinePreview() {
  setAttendanceRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MeetingRegister />
    </div>
  );
}
