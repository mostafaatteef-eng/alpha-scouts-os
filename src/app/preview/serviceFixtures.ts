/**
 * One set of service-hours fixtures, shared by both previews.
 *
 * The list and the totals are two views of the same rows, so the fixtures *are* the rows: every total in the preview is
 * computed from them, with the same arithmetic `service_member_totals` and `service_unit_totals` use. Hand-written
 * totals beside a list are the one defect a preview cannot catch — the two screens would disagree and neither would be
 * wrong on its own.
 */
import type {
  MemberTotal,
  ServiceActivity,
  ServiceEntry,
  ServiceKind,
  ServiceMember,
  ServiceState,
  UnitTotal,
} from '../../core/service';

export interface FixtureUnit {
  id: string;
  nameAr: string;
}

export interface FixtureMember extends ServiceMember {
  unitId: string;
}

export interface FixtureEntry {
  id: string;
  unitId: string;
  memberId: string;
  servedOn: string;
  hours: number;
  kind: ServiceKind;
  state: ServiceState;
  reason: string | null;
  description: string | null;
  activityId: string | null;
  corrected: boolean;
}

export const SERVICE_UNITS: FixtureUnit[] = [
  { id: 'u-1', nameAr: 'وحدة الكشافة' },
  { id: 'u-2', nameAr: 'وحدة الزهرات' },
];

export const SERVICE_MEMBERS: FixtureMember[] = [
  { id: 'mb-01', unitId: 'u-1', scoutCode: 'AS-0001', name: 'أحمد علي' },
  { id: 'mb-02', unitId: 'u-1', scoutCode: 'AS-0002', name: 'محمود سيد' },
  { id: 'mb-03', unitId: 'u-1', scoutCode: 'AS-0003', name: 'يوسف حسن' },
  { id: 'mb-04', unitId: 'u-1', scoutCode: 'AS-0004', name: 'عمر خالد' },
  { id: 'mb-05', unitId: 'u-1', scoutCode: 'AS-0005', name: 'مصطفى إبراهيم' },
  { id: 'mb-06', unitId: 'u-1', scoutCode: 'AS-0006', name: 'كريم فؤاد' },
  { id: 'mb-07', unitId: 'u-2', scoutCode: 'AS-0007', name: 'سارة محمد' },
  { id: 'mb-08', unitId: 'u-2', scoutCode: 'AS-0008', name: 'مريم حسن' },
];

export const SERVICE_ACTIVITIES: ServiceActivity[] = [
  { id: 'ac-1', titleAr: 'حملة رمضان' },
  { id: 'ac-2', titleAr: 'معسكر الأشبال' },
];

/**
 * The rows. Every member's approved, waiting and rejected hours add up from these and nowhere else:
 * `memberTotalsFor` is the only place the preview adds anything.
 */
export const SERVICE_ENTRIES: FixtureEntry[] = [
  { id: 'e-01', unitId: 'u-1', memberId: 'mb-01', servedOn: '2026-12-18', hours: 6, kind: 'community', state: 'approved', reason: null, description: 'توزيع كراتين رمضان على الأسر', activityId: 'ac-1', corrected: false },
  { id: 'e-02', unitId: 'u-1', memberId: 'mb-01', servedOn: '2026-12-05', hours: 4, kind: 'environment', state: 'approved', reason: null, description: 'تنظيف كورنيش النيل', activityId: null, corrected: false },
  { id: 'e-03', unitId: 'u-1', memberId: 'mb-01', servedOn: '2026-11-28', hours: 8.5, kind: 'health', state: 'approved', reason: null, description: 'زيارة دار مسنين', activityId: null, corrected: false },
  { id: 'e-04', unitId: 'u-1', memberId: 'mb-01', servedOn: '2026-12-20', hours: 4, kind: 'event_support', state: 'recorded', reason: null, description: 'مساعدة في معسكر الأشبال', activityId: 'ac-2', corrected: false },
  { id: 'e-05', unitId: 'u-1', memberId: 'mb-02', servedOn: '2026-12-12', hours: 12, kind: 'event_support', state: 'approved', reason: null, description: 'تنظيم يوم رياضي', activityId: null, corrected: false },
  { id: 'e-06', unitId: 'u-1', memberId: 'mb-02', servedOn: '2026-12-10', hours: 5, kind: 'health', state: 'rejected', reason: 'الساعات مش من النشاط المعتمد', description: 'زيارة دار مسنين', activityId: null, corrected: false },
  { id: 'e-07', unitId: 'u-1', memberId: 'mb-03', servedOn: '2026-12-14', hours: 9.5, kind: 'education', state: 'approved', reason: null, description: 'مساعدة أصغر في الواجبات', activityId: null, corrected: true },
  { id: 'e-08', unitId: 'u-1', memberId: 'mb-03', servedOn: '2026-12-21', hours: 3, kind: 'community', state: 'recorded', reason: null, description: 'تجهيز شنط رمضان', activityId: 'ac-1', corrected: false },
  { id: 'e-09', unitId: 'u-1', memberId: 'mb-04', servedOn: '2026-12-08', hours: 6, kind: 'community', state: 'approved', reason: null, description: 'توزيع وجبات', activityId: null, corrected: false },
  { id: 'e-10', unitId: 'u-1', memberId: 'mb-05', servedOn: '2026-12-09', hours: 2.5, kind: 'education', state: 'recorded', reason: null, description: 'مساعدة أصغر في الواجبات', activityId: null, corrected: false },
  { id: 'e-11', unitId: 'u-2', memberId: 'mb-07', servedOn: '2026-12-16', hours: 20, kind: 'community', state: 'approved', reason: null, description: 'حملة تبرع بالدم', activityId: null, corrected: false },
  { id: 'e-12', unitId: 'u-2', memberId: 'mb-07', servedOn: '2026-12-22', hours: 3, kind: 'health', state: 'recorded', reason: null, description: 'توعية صحية', activityId: null, corrected: false },
  { id: 'e-13', unitId: 'u-2', memberId: 'mb-08', servedOn: '2026-12-11', hours: 11.5, kind: 'environment', state: 'approved', reason: null, description: 'تشجير المدرسة', activityId: null, corrected: false },
];

const memberOf = (id: string): FixtureMember | undefined => SERVICE_MEMBERS.find((member) => member.id === id);

/** One row as the screen reads it: the member's name and code, and the activity's title. */
export const toEntry = (row: FixtureEntry): ServiceEntry => {
  const member = memberOf(row.memberId);
  const activity = SERVICE_ACTIVITIES.find((candidate) => candidate.id === row.activityId);
  return {
    id: row.id,
    memberId: row.memberId,
    memberCode: member?.scoutCode ?? '',
    memberName: member?.name ?? '',
    servedOn: row.servedOn,
    hours: row.hours,
    kind: row.kind,
    state: row.state,
    reason: row.reason,
    description: row.description,
    activityId: row.activityId,
    activityTitle: activity?.titleAr ?? null,
    corrected: row.corrected,
    canApprove: true,
  };
};

export const entriesFor = (unitId: string, state: ServiceState | null, rows: FixtureEntry[] = SERVICE_ENTRIES): ServiceEntry[] =>
  rows
    .filter((row) => row.unitId === unitId && (state === null || row.state === state))
    .slice()
    .sort((a, b) => (a.servedOn === b.servedOn ? 0 : a.servedOn < b.servedOn ? 1 : -1))
    .map(toEntry);

/** `service_member_totals`, over the fixtures: every member of the unit, including the ones with nothing. */
export const memberTotalsFor = (unitId: string, rows: FixtureEntry[] = SERVICE_ENTRIES): MemberTotal[] =>
  SERVICE_MEMBERS.filter((member) => member.unitId === unitId)
    .map((member) => {
      const mine = rows.filter((row) => row.memberId === member.id);
      const sum = (state: ServiceState) =>
        mine.filter((row) => row.state === state).reduce((total, row) => total + row.hours, 0);
      return {
        memberId: member.id,
        code: member.scoutCode,
        name: member.name,
        approvedHours: sum('approved'),
        pendingHours: sum('recorded'),
        rejectedCount: mine.filter((row) => row.state === 'rejected').length,
      };
    })
    .sort((a, b) => b.approvedHours - a.approvedHours);

/** `service_unit_totals`, over the same rows. */
export const unitTotalsFor = (rows: FixtureEntry[] = SERVICE_ENTRIES): UnitTotal[] =>
  SERVICE_UNITS.map((unit) => {
    const mine = rows.filter((row) => row.unitId === unit.id);
    const sum = (state: ServiceState) =>
      mine.filter((row) => row.state === state).reduce((total, row) => total + row.hours, 0);
    return {
      unitId: unit.id,
      code: unit.id === 'u-1' ? 'A' : 'B',
      nameAr: unit.nameAr,
      approvedHours: sum('approved'),
      pendingHours: sum('recorded'),
      membersWithHours: new Set(mine.filter((row) => row.state === 'approved').map((row) => row.memberId)).size,
    };
  });
