/**
 * Development harness for the parent's attendance screen: the real component over a fixed repository.
 *
 * The three children are the three cases the screen has to survive: a child with a clean record, a child with absences
 * this month, and a child whose unit has held no meeting yet (an unknown rate, which must not render as a zero). A
 * fourth state — a meeting nobody recorded — is on the second child's list, because it is the state most likely to be
 * mistaken for an absence.
 */
import { setGuardianAttendanceRepository, type GuardianAttendanceRepository } from '../../core/attendance/guardian';
import { ParentAttendance } from './ParentAttendance';

const now = Date.now();
const iso = (days: number) => new Date(now - days * 86400000).toISOString();

const repository: GuardianAttendanceRepository = {
  isConfigured: true,
  async summary() {
    return {
      ok: true,
      data: [
        {
          memberId: 'mb-01',
          scoutCode: 'AS-2026-0142',
          name: 'أحمد علي محمود',
          unitNameAr: 'فرقة الفهود',
          relation: 'father',
          isPrimary: true,
          status: 'active',
          meetings: 12,
          attended: 12,
          absent: 0,
          excused: 0,
          late: 0,
          ratePercent: 100,
          monthMeetings: 4,
          monthAbsent: 0,
          lastMeetings: [],
        },
        {
          memberId: 'mb-02',
          scoutCode: 'AS-2026-0143',
          name: 'سارة محمد إبراهيم',
          unitNameAr: 'فرقة الزهور',
          relation: 'mother',
          isPrimary: false,
          status: 'active',
          meetings: 12,
          attended: 8,
          absent: 2,
          excused: 1,
          late: 1,
          ratePercent: 67,
          monthMeetings: 4,
          monthAbsent: 2,
          lastMeetings: [
            { meetingId: 'mt-9', titleAr: 'اجتماع الوحدة الأسبوعي', startsAt: iso(3), state: 'absent', reason: 'مرض' },
            { meetingId: 'mt-8', titleAr: 'تدريب المهارات الكشفية', startsAt: iso(10), state: 'excused', reason: 'ظرف عائلي' },
            { meetingId: 'mt-7', titleAr: 'اجتماع الوحدة الأسبوعي', startsAt: iso(17), state: 'not_recorded', reason: null },
            { meetingId: 'mt-6', titleAr: 'يوم الخدمة العامة', startsAt: iso(24), state: 'late', reason: null },
          ],
        },
        {
          memberId: 'mb-03',
          scoutCode: 'AS-2026-0150',
          name: 'يوسف حسن طارق',
          unitNameAr: 'فرقة النجوم',
          relation: 'father',
          isPrimary: true,
          status: 'active',
          meetings: 0,
          attended: 0,
          absent: 0,
          excused: 0,
          late: 0,
          ratePercent: null,
          monthMeetings: 0,
          monthAbsent: 0,
          lastMeetings: [],
        },
      ],
    };
  },
  async child(memberId) {
    return {
      ok: true,
      data: {
        memberId,
        name: 'سارة محمد إبراهيم',
        scoutCode: 'AS-2026-0143',
        unitNameAr: 'فرقة الزهور',
        meetings: [
          { meetingId: 'mt-12', titleAr: 'اجتماع الوحدة الأسبوعي', startsAt: iso(1), state: 'present', reason: null },
          { meetingId: 'mt-11', titleAr: 'حفل تكريم الفريق', startsAt: iso(2), state: 'present', reason: null },
          { meetingId: 'mt-9', titleAr: 'اجتماع الوحدة الأسبوعي', startsAt: iso(3), state: 'absent', reason: 'مرض' },
          { meetingId: 'mt-8', titleAr: 'تدريب المهارات الكشفية', startsAt: iso(10), state: 'excused', reason: 'ظرف عائلي' },
          { meetingId: 'mt-7', titleAr: 'اجتماع الوحدة الأسبوعي', startsAt: iso(17), state: 'not_recorded', reason: null },
        ],
      },
    };
  },
};

setGuardianAttendanceRepository(repository);

export function ParentAttendancePreview() {
  return <ParentAttendance />;
}
