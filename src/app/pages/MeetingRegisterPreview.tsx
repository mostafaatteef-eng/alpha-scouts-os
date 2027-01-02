/** Development harness for the register: the real component over a fixed repository that remembers what it was told. */
import { setAttendanceRepository, type AttendanceRepository, type AttendanceState, type RegisterRow } from '../../core/attendance';
import { MeetingRegister } from './MeetingRegister';

const now = Date.now();
const iso = (days: number) => new Date(now + days * 86400000).toISOString();

const MEMBERS: { id: string; code: string; name: string }[] = [
  { id: 'mb-01', code: 'AS-0001', name: 'أحمد علي' },
  { id: 'mb-02', code: 'AS-0002', name: 'محمود سيد' },
  { id: 'mb-03', code: 'AS-0003', name: 'يوسف حسن' },
  { id: 'mb-04', code: 'AS-0004', name: 'عمر خالد' },
  { id: 'mb-05', code: 'AS-0005', name: 'مصطفى إبراهيم' },
  { id: 'mb-06', code: 'AS-0006', name: 'كريم فؤاد' },
  { id: 'mb-07', code: 'AS-0007', name: 'زياد طارق' },
  { id: 'mb-08', code: 'AS-0008', name: 'حسين عادل' },
  { id: 'mb-09', code: 'AS-0009', name: 'مروان صبري' },
  { id: 'mb-10', code: 'AS-0010', name: 'طه رمضان' },
  { id: 'mb-11', code: 'AS-0011', name: 'علي شعبان' },
  { id: 'mb-12', code: 'AS-0012', name: 'سيف الدين' },
];

type Saved = { state: AttendanceState; reason: string | null; corrected: boolean };

/** What the server already holds, per meeting. The harness writes into it, so saving twice behaves like the real one. */
const saved: Record<string, Record<string, Saved>> = {
  'm-2': {
    'mb-01': { state: 'present', reason: null, corrected: false },
    'mb-02': { state: 'absent', reason: 'مرض', corrected: true },
    'mb-03': { state: 'present', reason: null, corrected: false },
    'mb-04': { state: 'present', reason: null, corrected: false },
    'mb-05': { state: 'late', reason: null, corrected: false },
    'mb-06': { state: 'present', reason: null, corrected: false },
    'mb-07': { state: 'present', reason: null, corrected: false },
    'mb-08': { state: 'present', reason: null, corrected: false },
    'mb-09': { state: 'present', reason: null, corrected: false },
    'mb-10': { state: 'excused', reason: 'عذر من ولي الأمر', corrected: false },
  },
  'm-1': {},
  'm-3': {},
};

const rows = (meetingId: string): RegisterRow[] =>
  MEMBERS.map((member) => {
    const row = saved[meetingId]?.[member.id];
    return {
      memberId: member.id,
      scoutCode: member.code,
      name: member.name,
      state: row?.state ?? null,
      reason: row?.reason ?? null,
      corrected: row?.corrected ?? false,
      recordedBy: row?.state ? 'أ. سامي' : null,
      correctedBy: row?.corrected ? 'أ. هالة' : null,
      correctedAt: row?.corrected ? '2026-12-20T18:30:00Z' : null,
      // Each member has their own numbers: a screen that read one figure for everybody would look the same in the
      // harness, which is the kind of defect a fixture is supposed to expose rather than hide.
      ratePercent: [100, 80, 60, 40, 20, 0, 80, 60, 40, 100][Number(member.id.replace(/\D/g, '')) % 10] ?? 80,
      meetingsCount: 5,
    };
  });

const fixture: AttendanceRepository = {
  isConfigured: true,
  async units() {
    return { ok: true as const, data: [{ id: 'u-1', nameAr: 'وحدة الكشافة' }] };
  },
  async subunits() {
    return { ok: true as const, data: [] };
  },
  async meetings() {
    const count = (meetingId: string) => Object.keys(saved[meetingId] ?? {}).length;
    return {
      ok: true as const,
      data: [
        { meetingId: 'm-3', unitId: 'u-1', unitNameAr: 'وحدة الكشافة', titleAr: 'اجتماع الأسبوع الجاي', startsAt: iso(3), endsAt: null, place: 'مقر المجموعة', memberCount: MEMBERS.length, recordedCount: count('m-3'), canRecord: false, isRecorded: false, cancelledAt: null, cancelReason: null, subunitNameAr: null },
        { meetingId: 'm-2', unitId: 'u-1', unitNameAr: 'وحدة الكشافة', titleAr: 'اجتماع التحضير للمعسكر', startsAt: iso(-2), endsAt: null, place: 'مقر المجموعة', memberCount: MEMBERS.length, recordedCount: count('m-2'), canRecord: true, isRecorded: count('m-2') > 0, cancelledAt: null, cancelReason: null, subunitNameAr: null },
        { meetingId: 'm-1', unitId: 'u-1', unitNameAr: 'وحدة الكشافة', titleAr: 'اجتماع افتتاح العام', startsAt: iso(-9), endsAt: null, place: 'قاعة النشاط', memberCount: MEMBERS.length, recordedCount: count('m-1'), canRecord: true, isRecorded: count('m-1') > 0, cancelledAt: null, cancelReason: null, subunitNameAr: null },
      ],
    };
  },
  async register(meetingId: string) {
    return { ok: true as const, data: rows(meetingId) };
  },
  async recordBatch(){return{ok:false as const,problem:{code:'not_configured',params:{}}}}, async createMeeting() {
    return { ok: true as const, id: 'm-4' };
  },
  async record(meetingId: string, entries) {
    const meeting = (saved[meetingId] ??= {});
    let written = 0;
    let corrected = 0;
    for (const entry of entries) {
      const existing = meeting[entry.memberId];
      if (existing && existing.state === entry.state) continue;
      if (existing) corrected += 1;
      else written += 1;
      meeting[entry.memberId] = { state: entry.state, reason: entry.reason, corrected: Boolean(existing) };
    }
    return { ok: true as const, written, corrected };
  },
};

export function MeetingRegisterPreview() {
  setAttendanceRepository(fixture);
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <MeetingRegister />
    </div>
  );
}
