import type { MemberPortal, MemberPortalRepository, MemberPortalRead, PortalAccess } from '../../core/member/portal';

/**
 * Fixed data for the member portal harness: one scout, five meetings, 105 approved hours, three activities, two
 * badges earned and two still to earn. Not a live read — a build with no backend cannot sign anyone in, and a screen
 * that cannot be looked at cannot be judged.
 */
const PORTAL: MemberPortal = {
  member: {
    id: 'm-1',
    scoutCode: 'AS-1042',
    firstNameAr: 'يوسف',
    fatherNameAr: 'طارق',
    grandfatherNameAr: 'عبد الله',
    lastNameAr: 'إبراهيم',
    firstNameEn: 'Youssef',
    fatherNameEn: 'Tarek',
    grandfatherNameEn: 'Abdullah',
    lastNameEn: 'Ibrahim',
    gender: 'male',
    birthDate: '2013-04-17',
    joinedOn: '2025-09-01',
    status: 'active',
    stageCode: 'kashafa',
    stageNameAr: 'الكشافة',
    stageNameEn: 'Scouts',
    unitId: 'u-1',
    unitCode: 'U-2',
    unitNameAr: 'فرقة الفجر',
    unitNameEn: 'Dawn unit',
    sectionNameAr: 'قطاع الجيزة',
    organizationId: 'org-1',
    school: 'مدرسة الجيزة الابتدائية',
    guardians: [{ name: 'طارق عبد الله', relation: 'father', primary: true }],
  },
  attendance: {
    meetings: 5,
    present: 4,
    late: 1,
    absent: 0,
    excused: 0,
    ratePercent: 100,
    recent: [
      { id: 'mt-5', titleAr: 'اجتماع الفرقة الأسبوعي', titleEn: 'Weekly unit meeting', startsAt: '2026-12-24T16:00:00Z', place: 'مقر الفرقة', state: 'present', reason: null },
      { id: 'mt-4', titleAr: 'اجتماع الفرقة الأسبوعي', titleEn: 'Weekly unit meeting', startsAt: '2026-12-17T16:00:00Z', place: 'مقر الفرقة', state: 'late', reason: null },
      { id: 'mt-3', titleAr: 'اجتماع الفرقة الأسبوعي', titleEn: 'Weekly unit meeting', startsAt: '2026-12-10T16:00:00Z', place: 'مقر الفرقة', state: 'present', reason: null },
      { id: 'mt-2', titleAr: 'اجتماع الفرقة الأسبوعي', titleEn: 'Weekly unit meeting', startsAt: '2026-12-03T16:00:00Z', place: 'مقر الفرقة', state: 'present', reason: null },
      { id: 'mt-1', titleAr: 'اجتماع الفرقة الأسبوعي', titleEn: 'Weekly unit meeting', startsAt: '2026-11-26T16:00:00Z', place: 'مقر الفرقة', state: 'present', reason: null },
    ],
  },
  service: {
    approvedHours: 105,
    pendingHours: 10,
    rejectedCount: 1,
    recent: [
      { id: 'cs-3', servedOn: '2026-12-12', hours: 8, kind: 'environment', state: 'recorded', description: 'تنظيف الشارع', supervisor: 'أ. منى سعيد' },
      { id: 'cs-2', servedOn: '2026-11-08', hours: 45, kind: 'community', state: 'approved', description: 'قافلة طبية', supervisor: 'أ. منى سعيد' },
      { id: 'cs-1', servedOn: '2026-11-01', hours: 60, kind: 'community', state: 'approved', description: 'توزيع كراتين', supervisor: 'أ. منى سعيد' },
    ],
  },
  announcements: [
    { id: 'an-1', titleAr: 'معسكر نصف العام', titleEn: 'Mid-year camp', bodyAr: 'المعسكر يوم 22 يناير في مركز التدريب — التسجيل مفتوح لحد 10 يناير.', bodyEn: null, publishOn: '2026-12-20', expiresOn: '2027-01-10' },
    { id: 'an-2', titleAr: 'موعد الاجتماع الأسبوعي', titleEn: 'Weekly meeting time', bodyAr: 'الاجتماع اتنقل للساعة 4 العصر بدل 3.', bodyEn: null, publishOn: '2026-12-18', expiresOn: null },
  ],
  activities: [
    { id: 'a-4', titleAr: 'معسكر نصف العام', titleEn: null, kind: 'camp', startsAt: '2027-01-22T08:00:00Z', endsAt: '2027-01-24T16:00:00Z', location: 'مركز التدريب', status: 'open', registrationState: 'registered' },
    { id: 'a-3', titleAr: 'يوم النظافة', titleEn: null, kind: 'service', startsAt: '2026-12-12T09:00:00Z', endsAt: null, location: 'حي العجوزة', status: 'closed', registrationState: 'attended' },
    { id: 'a-2', titleAr: 'رحلة المتاحف', titleEn: null, kind: 'trip', startsAt: '2026-12-05T09:00:00Z', endsAt: null, location: 'المتحف المصري', status: 'closed', registrationState: 'attended' },
    { id: 'a-1', titleAr: 'مسابقة الطهي', titleEn: null, kind: 'competition', startsAt: '2026-11-21T10:00:00Z', endsAt: null, location: 'مقر القطاع', status: 'closed', registrationState: 'registered' },
  ],
  badges: [
    { code: 'regular_attendance', earned: true, measures: [{ unit: 'meetings', have: 5, need: 5 }, { unit: 'percent', have: 100, need: 90 }] },
    { code: 'hours_100', earned: true, measures: [{ unit: 'hours', have: 105, need: 100 }] },
    { code: 'hours_50', earned: true, measures: [{ unit: 'hours', have: 105, need: 50 }] },
    { code: 'active_member', earned: false, measures: [{ unit: 'activities', have: 2, need: 3 }] },
  ],
};

export const memberPortalFixture: MemberPortalRepository = {
  isConfigured: true,
  async load(): Promise<MemberPortalRead<MemberPortal>> {
    return { ok: true, data: PORTAL };
  },
  async portal(): Promise<MemberPortalRead<'member' | 'admin'>> {
    return { ok: true, data: 'member' };
  },
  // The preview has no server to ask, so it answers the way a scout's account would: the member portal, and only it.
  async portalAccess(): Promise<MemberPortalRead<PortalAccess>> {
    return { ok: true, data: { home: 'member', areas: ['member'] } };
  },
};
