import { useEffect, useState } from 'react';
import { Dashboard } from './Dashboard';
import { NO_ORG_WRITES } from '../../core/org/stub';
import { setOrgRepository, type OrgRepository } from '../../core/org';
import { setDashboardSummarySource } from '../../core/dashboard';
import { setMembersRepository, type MembersRepository } from '../../core/members';
import { setActivitiesRepository, type ActivitiesRepository } from '../../core/activities';
import { setPresenceRepository, type PresenceRepository } from '../../core/presence';

/**
 * Development harness for the dashboard.
 *
 * The dashboard reads three real repositories, so a build with no backend shows its sign-in state
 * instead of the screen. This page swaps in labelled fixtures so the layout can be inspected and
 * captured. It is a fixture, not a second copy of the screen: the component rendered below is the
 * one that runs at /admin, and the route exists only in a development build.
 */
const makeSummary = (empty: boolean) => ({
  ok: true as const,
  data: empty
    ? {
        analyticsAvailable: true,
        memberTotal: 0, activeTotal: 0, membersReadable: true, stages: [], upcomingTotal: 0, upcoming: [], draftTotal: 0,
        activityTotals: { registered: 0, registeredWithCapacity: 0, capacity: 0, capacityActivities: 0 },
        attendance: {
          periodWeeks: 12 as const, meetingsCount: 0, membersTracked: 0, eligibleCount: 0, attendedCount: 0,
          presentCount: 0, lateCount: 0, absentCount: 0, excusedCount: 0, unrecordedCount: 0,
          ratePercent: null, weekly: [],
        },
        tasks: { open: 0, overdue: 0, totalVisible: 0 },
      }
    : {
        analyticsAvailable: true,
        memberTotal: 92, activeTotal: 86, membersReadable: true, draftTotal: 2, upcomingTotal: 3,
        stages: [
          { id: 's1', nameAr: 'الأشبال', nameEn: 'Cubs', count: 34 },
          { id: 's2', nameAr: 'الزهرات', nameEn: 'Flowers', count: 18 },
          { id: 's3', nameAr: 'الكشافة', nameEn: 'Scouts', count: 26 },
          { id: 's4', nameAr: 'الجوالة', nameEn: 'Rovers', count: 8 },
        ],
        upcoming: [
          { activityId: 'a1', titleAr: 'رحلة نصف الموسم', titleEn: 'Mid-season trip', status: 'open' as const, startsAt: '2027-01-09T07:30:00Z', capacity: 40, registered: 34 },
          { activityId: 'a2', titleAr: 'معسكر القادة', titleEn: 'Leaders camp', status: 'approved' as const, startsAt: '2027-01-23T09:00:00Z', capacity: 24, registered: 0 },
          { activityId: 'a3', titleAr: 'يوم الخدمة المجتمعية', titleEn: 'Community service day', status: 'open' as const, startsAt: '2027-02-06T08:00:00Z', capacity: 60, registered: 12 },
        ],
        activityTotals: { registered: 46, registeredWithCapacity: 46, capacity: 124, capacityActivities: 3 },
        attendance: {
          periodWeeks: 12 as const, meetingsCount: 8, membersTracked: 64, eligibleCount: 200, attendedCount: 164,
          presentCount: 150, lateCount: 14, absentCount: 20, excusedCount: 8, unrecordedCount: 8, ratePercent: 82,
          weekly: [
            { weekStart: '2026-12-01', stageId: 's1', stageNameAr: 'الأشبال', stageNameEn: 'Cubs', unitId: 'u0', unitNameAr: 'فرقة 1', unitNameEn: 'Unit 1', eligibleCount: 25, attendedCount: 20, presentCount: 18, lateCount: 2, absentCount: 3, excusedCount: 1, unrecordedCount: 1, ratePercent: 80 },
            { weekStart: '2026-12-01', stageId: 's2', stageNameAr: 'الزهرات', stageNameEn: 'Flowers', unitId: 'u1', unitNameAr: 'فرقة 2', unitNameEn: 'Unit 2', eligibleCount: 25, attendedCount: 20, presentCount: 18, lateCount: 2, absentCount: 3, excusedCount: 1, unrecordedCount: 1, ratePercent: 80 },
            { weekStart: '2026-12-08', stageId: 's1', stageNameAr: 'الأشبال', stageNameEn: 'Cubs', unitId: 'u0', unitNameAr: 'فرقة 1', unitNameEn: 'Unit 1', eligibleCount: 25, attendedCount: 20, presentCount: 18, lateCount: 2, absentCount: 3, excusedCount: 1, unrecordedCount: 1, ratePercent: 80 },
            { weekStart: '2026-12-08', stageId: 's2', stageNameAr: 'الزهرات', stageNameEn: 'Flowers', unitId: 'u1', unitNameAr: 'فرقة 2', unitNameEn: 'Unit 2', eligibleCount: 25, attendedCount: 20, presentCount: 18, lateCount: 2, absentCount: 3, excusedCount: 1, unrecordedCount: 1, ratePercent: 80 },
            { weekStart: '2026-12-15', stageId: 's1', stageNameAr: 'الأشبال', stageNameEn: 'Cubs', unitId: 'u0', unitNameAr: 'فرقة 1', unitNameEn: 'Unit 1', eligibleCount: 25, attendedCount: 21, presentCount: 19, lateCount: 2, absentCount: 2, excusedCount: 1, unrecordedCount: 1, ratePercent: 84 },
            { weekStart: '2026-12-15', stageId: 's2', stageNameAr: 'الزهرات', stageNameEn: 'Flowers', unitId: 'u1', unitNameAr: 'فرقة 2', unitNameEn: 'Unit 2', eligibleCount: 25, attendedCount: 21, presentCount: 19, lateCount: 2, absentCount: 2, excusedCount: 1, unrecordedCount: 1, ratePercent: 84 },
            { weekStart: '2026-12-22', stageId: 's1', stageNameAr: 'الأشبال', stageNameEn: 'Cubs', unitId: 'u0', unitNameAr: 'فرقة 1', unitNameEn: 'Unit 1', eligibleCount: 25, attendedCount: 21, presentCount: 20, lateCount: 1, absentCount: 2, excusedCount: 1, unrecordedCount: 1, ratePercent: 84 },
            { weekStart: '2026-12-22', stageId: 's2', stageNameAr: 'الزهرات', stageNameEn: 'Flowers', unitId: 'u1', unitNameAr: 'فرقة 2', unitNameEn: 'Unit 2', eligibleCount: 25, attendedCount: 21, presentCount: 20, lateCount: 1, absentCount: 2, excusedCount: 1, unrecordedCount: 1, ratePercent: 84 },
          ],
        },
        tasks: { open: 7, overdue: 2, totalVisible: 18 },
      },
});

const makeOrg = (empty: boolean): OrgRepository => ({
  isConfigured: true,
  ...NO_ORG_WRITES,
  async load() {
    return {
      ok: true,
      snapshot: {
        organization: {
          id: 'o1',
          code: 'alpha-scouts',
          nameAr: 'مجموعات ألفا الكشفية والإرشادية',
          nameEn: 'Alpha Scouts and Guides Groups',
        },
        rows: empty ? [] : Array.from({ length: 12 }, (_, i) => ({
          sectionId: 's1', sectionCode: 's1', sectionNameAr: 'قطاع', sectionNameEn: 'Sector', sectionSynthetic: false,
          stageId: ['s1', 's2', 's3', 's4'][i % 4], stageCode: 'kashafa', stageNameAr: 'الكشافة', stageNameEn: 'Scouts', stageGender: 'male' as const,
          unitId: `u${i}`, unitCode: `U-${i}`, unitNameAr: `فرقة ${i}`, unitNameEn: `Unit ${i}`,
          unitGender: 'male' as const, capacity: 40, active: true, synthetic: false, parentUnitId: null,
          activeMembers: 30, subunits: 0, capacityLeft: 10,
        })),
        positions: [],
      },
    };
  },
});

const member = (id: number, stageCode: string, stageNameAr: string, status: 'active' | 'applicant') => ({
  memberId: `m${id}`, scoutCode: `AS-${id}`, nameAr: `عضو ${id}`, nameEn: null,
  gender: 'male' as const, birthDate: '2012-04-01', status,
  stageCode, stageNameAr, stageNameEn: stageNameAr, unitCode: 'U-1', unitNameAr: 'فرقة أ', unitNameEn: 'Unit A', synthetic: false,
});

const makeMembers = (empty: boolean): MembersRepository => ({
  isConfigured: true,
  async search() {
    const rows = empty ? [] : [
      ...Array.from({ length: 128 }, (_, i) => member(i, 'ashbal', 'الأشبال', 'active')),
      ...Array.from({ length: 142 }, (_, i) => member(200 + i, 'kashafa', 'الكشافة', 'active')),
      ...Array.from({ length: 84 }, (_, i) => member(400 + i, 'kashaf-motaqadem', 'الكشاف المتقدم', 'active')),
      ...Array.from({ length: 51 }, (_, i) => member(600 + i, 'jawala', 'الجوالة', 'active')),
      ...Array.from({ length: 23 }, (_, i) => member(800 + i, 'baraem', 'البراعم', 'active')),
      ...Array.from({ length: 17 }, (_, i) => member(900 + i, 'kashafa', 'الكشافة', 'applicant')),
    ];
    return { ok: true, page: { rows, total: empty ? 0 : 445 }, canCreate: true };
  },
});

const makeActivities = (empty: boolean): ActivitiesRepository => ({
  isConfigured: true,
  async list() {
    const rows = empty ? [] : [
      { activityId: 'a1', titleAr: 'رحلة نصف الموسم', kind: 'trip', status: 'open' as const, startsAt: '2027-01-09T07:30:00Z', endsAt: null, location: 'وادي دجلة', capacity: 40, registered: 34, remaining: 6, unitNameAr: 'فرقة أ', responsibleName: 'أ. منى سعيد', costMinor: 45000 },
      { activityId: 'a2', titleAr: 'معسكر القادة', kind: 'camp', status: 'approved' as const, startsAt: '2027-01-23T09:00:00Z', endsAt: null, location: 'مركز التدريب', capacity: 24, registered: 0, remaining: 24, unitNameAr: 'فرقة ب', responsibleName: 'أ. كريم فؤاد', costMinor: 0 },
      { activityId: 'a3', titleAr: 'يوم الخدمة المجتمعية', kind: 'service', status: 'open' as const, startsAt: '2027-02-06T08:00:00Z', endsAt: null, location: 'حي المعادي', capacity: 60, registered: 12, remaining: 48, unitNameAr: null, responsibleName: 'أ. هدى مصطفى', costMinor: 0 },
      { activityId: 'a4', titleAr: 'اجتماع القادة الشهري', kind: 'meeting', status: 'draft' as const, startsAt: '2027-01-04T17:00:00Z', endsAt: null, location: 'قاعة المجموعة', capacity: 20, registered: 0, remaining: 20, unitNameAr: null, responsibleName: null, costMinor: 0 },
      { activityId: 'a5', titleAr: 'ورشة الإسعافات الأولية', kind: 'training', status: 'draft' as const, startsAt: '2027-02-20T10:00:00Z', endsAt: null, location: 'مركز التدريب', capacity: 30, registered: 0, remaining: 30, unitNameAr: 'فرقة ج', responsibleName: 'أ. سارة علي', costMinor: 15000 },
    ];
    return { ok: true, page: { rows, total: rows.length }, canCreate: true };
  },
});

/** `#/dev/dashboard?empty=1` renders the same screen against empty fixtures. */
const isEmpty = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('empty') === '1';

const presence: PresenceRepository = {
  isConfigured: true,
  async touch() { return true; },
  async online() {
    return { ok: true as const, data: [
      { userId: 'u-1', fullName: 'مصطفى عاطف', roles: ['config_admin'], lastSeenAt: '2027-01-02T05:00:00Z', sessionStartedAt: '2027-01-02T04:20:00Z', minutesAgo: 1 },
      { userId: 'u-2', fullName: 'كريم فتحي', roles: ['unit_leader'], lastSeenAt: '2027-01-02T04:58:00Z', sessionStartedAt: '2027-01-02T04:05:00Z', minutesAgo: 3 },
      { userId: 'u-3', fullName: 'منى سيد', roles: ['admin'], lastSeenAt: '2027-01-02T04:56:00Z', sessionStartedAt: null, minutesAgo: 5 },
    ] };
  },
};
setPresenceRepository(presence);

export function DashboardPreview() {
  const [ready, setReady] = useState(false);
  const empty = isEmpty();
  useEffect(() => {
    setOrgRepository(makeOrg(empty));
    setDashboardSummarySource(async () => makeSummary(empty));
    setMembersRepository(makeMembers(empty));
    setActivitiesRepository(makeActivities(empty));
    setReady(true);
    return () => {
      setOrgRepository(null);
      setDashboardSummarySource(null);
      setMembersRepository(null);
      setActivitiesRepository(null);
    };
  }, []);
  return ready ? <Dashboard /> : null;
}
