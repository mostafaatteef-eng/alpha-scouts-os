/**
 * Fixed report payloads for the development preview and the screen tests.
 *
 * The fixtures carry the cases that break a report: a member with no meeting (rate unknown), a year with no invoice
 * (amount unknown), an activity with no capacity (fill unknown), a loan that is late. A fixture of three tidy rows
 * would make the screen look right and prove nothing.
 */
import type {
  ReportFilters, ReportKind, ReportPayload, ReportQuery, ReportsRepository,
} from '../../core/reports';

const today = '2026-12-27';

/** Days late, the one definition: today in Cairo minus the oldest unpaid due day, never below zero. */
const daysLateFrom = (oldestDue: string): number => {
  const due = Date.parse(`${oldestDue}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  return Math.max(Math.round((now - due) / 86_400_000), 0);
};

export const FIXTURE_FILTERS: ReportFilters = {
  can: { attendance: true, fees: true, progression: true, activities: true, library: true },
  today,
  stages: [
    { id: 'stage-ashbal', nameAr: 'الأشبال', nameEn: 'Cubs' },
    { id: 'stage-kashafa', nameAr: 'الكشافة', nameEn: 'Scouts' },
  ],
  units: [
    { id: 'unit-a', code: 'A-1', nameAr: 'فرقة النور', nameEn: 'Light unit', stageId: 'stage-ashbal' },
    { id: 'unit-b', code: 'B-1', nameAr: 'فرقة الفجر', nameEn: 'Dawn unit', stageId: 'stage-kashafa' },
  ],
  years: [
    { id: 'year-2026', code: '2026/2027', isCurrent: true, startsOn: '2026-09-01', endsOn: '2027-08-31' },
    { id: 'year-2025', code: '2025/2026', isCurrent: false, startsOn: '2025-09-01', endsOn: '2026-08-31' },
  ],
};

const base = { period: { from: '2026-09-01', to: today }, filters: { stageId: null, unitId: null, yearId: null }, generatedAt: `${today}T10:00:00Z` };

export const FIXTURE_PAYLOADS: Record<ReportKind, ReportPayload> = {
  attendance: {
    ...base,
    kind: 'attendance',
    totals: {
      members: 4, meetings: 10, eligible: 10, present: 6, late: 1, absent: 2, excused: 0, unrecorded: 1, ratePercent: 70,
    },
    groups: [
      { id: 'unit-a', unitId: 'unit-a', unitCode: 'A-1', unitNameAr: 'فرقة النور', stageNameAr: 'الأشبال', members: 2, meetings: 6, present: 4, late: 1, absent: 1, excused: 0, unrecorded: 0, ratePercent: 83 },
      { id: 'unit-b', unitId: 'unit-b', unitCode: 'B-1', unitNameAr: 'فرقة الفجر', stageNameAr: 'الكشافة', members: 2, meetings: 4, present: 2, late: 0, absent: 1, excused: 0, unrecorded: 1, ratePercent: 50 },
    ],
    rows: [
      { id: 'm1', code: 'AS-2026-0142', name: 'سالم أحمد', unitNameAr: 'فرقة النور', stageNameAr: 'الأشبال', meetings: 4, present: 3, late: 1, absent: 0, excused: 0, unrecorded: 0, ratePercent: 100 },
      { id: 'm2', code: 'AS-2026-0143', name: 'نور محمود', unitNameAr: 'فرقة النور', stageNameAr: 'الأشبال', meetings: 4, present: 2, late: 0, absent: 2, excused: 0, unrecorded: 0, ratePercent: 50 },
      { id: 'm3', code: 'AS-2026-0144', name: 'يوسف إبراهيم', unitNameAr: 'فرقة الفجر', stageNameAr: 'الكشافة', meetings: 2, present: 1, late: 0, absent: 0, excused: 0, unrecorded: 1, ratePercent: 50 },
      { id: 'm4', code: 'AS-2026-0145', name: 'مريم عادل', unitNameAr: 'فرقة الفجر', stageNameAr: 'الكشافة', meetings: 0, present: 0, late: 0, absent: 0, excused: 0, unrecorded: 0, ratePercent: null },
    ],
  },
  fees: {
    ...base,
    kind: 'fees',
    yearCode: '2026/2027',
    totals: {
      invoicedMinor: 240000, collectedMinor: 150000, outstandingMinor: 90000, membersOwing: 2, overdueMembers: 2,
      invoices: 4, payments: 3, ratePercent: 63,
    },
    groups: [
      { stageNameAr: 'الأشبال', members: 1, dueMinor: 120000, paidMinor: 90000, balanceMinor: 30000, overdueMembers: 1 },
      { stageNameAr: 'الكشافة', members: 1, dueMinor: 120000, paidMinor: 60000, balanceMinor: 60000, overdueMembers: 1 },
    ],
    rows: [
      // `daysLate` is computed the way the database computes it (`app.fees_arrears`: today minus the oldest unpaid due
      // day), so a fixture cannot show two members with the same due day and different delays — a contradiction the
      // owner found on a phone.
      { id: 'm2', code: 'AS-2026-0143', name: 'نور محمود', stageNameAr: 'الأشبال', unitNameAr: 'فرقة النور', dueMinor: 120000, paidMinor: 90000, balanceMinor: 30000, oldestDue: '2026-12-20', daysLate: daysLateFrom('2026-12-20') },
      { id: 'm3', code: 'AS-2026-0144', name: 'يوسف إبراهيم', stageNameAr: 'الكشافة', unitNameAr: 'فرقة الفجر', dueMinor: 120000, paidMinor: 60000, balanceMinor: 60000, oldestDue: '2026-10-01', daysLate: daysLateFrom('2026-10-01') },
    ],
  },
  progression: {
    ...base,
    kind: 'progression',
    totals: { promotions: 2, badges: 3, members: 2 },
    groups: [
      { stageNameAr: 'الأشبال', promotions: 1, badges: 2, members: 1 },
      { stageNameAr: 'الكشافة', promotions: 1, badges: 1, members: 1 },
    ],
    rows: [
      { id: 'm1', kind: 'promotion', code: 'AS-2026-0142', name: 'سالم أحمد', stageNameAr: 'الأشبال', unitNameAr: 'فرقة النور', detailAr: 'شبل متقدم', on: '2026-12-10' },
      { id: 'm3', kind: 'promotion', code: 'AS-2026-0144', name: 'يوسف إبراهيم', stageNameAr: 'الكشافة', unitNameAr: 'فرقة الفجر', detailAr: 'كشاف', on: '2026-11-02' },
      { id: 'm1', kind: 'badge', code: 'AS-2026-0142', name: 'سالم أحمد', stageNameAr: 'الأشبال', unitNameAr: 'فرقة النور', detailAr: 'شارة الهواية: النجارة', on: '2026-12-05' },
    ],
  },
  activities: {
    ...base,
    kind: 'activities',
    totals: {
      activities: 3, registered: 34, attended: 28, waitlisted: 4, noShow: 2, capacity: 30, capacityActivities: 2,
      fillPercent: 113, attendancePercent: 82,
    },
    groups: [
      { unitNameAr: 'فرقة النور', stageNameAr: 'الأشبال', activities: 2, registered: 22, attended: 18, capacity: 20, capacityActivities: 1 },
      { unitNameAr: 'فرقة الفجر', stageNameAr: 'الكشافة', activities: 1, registered: 12, attended: 10, capacity: 10, capacityActivities: 1 },
    ],
    rows: [
      { id: 'a1', titleAr: 'معسكر النور', status: 'closed', startsAt: '2026-11-14T08:00:00Z', unitNameAr: 'فرقة النور', stageNameAr: 'الأشبال', capacity: 20, registered: 22, attended: 18, waitlisted: 4, noShow: 2, cancelled: 0, fillPercent: 110 },
      { id: 'a2', titleAr: 'رحلة الفجر', status: 'closed', startsAt: '2026-10-20T07:00:00Z', unitNameAr: 'فرقة الفجر', stageNameAr: 'الكشافة', capacity: 10, registered: 12, attended: 10, waitlisted: 0, noShow: 0, cancelled: 0, fillPercent: 120 },
      { id: 'a3', titleAr: 'يوم الخدمة', status: 'open', startsAt: '2026-12-05T09:00:00Z', unitNameAr: 'فرقة النور', stageNameAr: 'الأشبال', capacity: null, registered: 0, attended: 0, waitlisted: 0, noShow: 0, cancelled: 0, fillPercent: null },
    ],
  },
  library: {
    ...base,
    kind: 'library',
    totals: { items: 12, onLoan: 3, overdueNow: 1, loansInPeriod: 5, returnsInPeriod: 2, lateReturnsInPeriod: 1, onTimePercent: 50 },
    groups: [
      { kind: 'book', items: 8, onLoan: 2, overdue: 1, loansInPeriod: 4 },
      { kind: 'tool', items: 3, onLoan: 1, overdue: 0, loansInPeriod: 1 },
      { kind: 'device', items: 1, onLoan: 0, overdue: 0, loansInPeriod: 0 },
    ],
    rows: [
      { id: 'l1', code: 'BK-001', itemNameAr: 'دليل الكشاف', kind: 'book', memberName: 'سالم أحمد', scoutCode: 'AS-2026-0142', unitNameAr: 'فرقة النور', stageNameAr: 'الأشبال', lentOn: '2026-12-01', dueOn: '2026-12-15', returnedOn: null, daysOverdue: 12, state: 'out' },
      { id: 'l2', code: 'TL-011', itemNameAr: 'حبل تسلق', kind: 'tool', memberName: 'يوسف إبراهيم', scoutCode: 'AS-2026-0144', unitNameAr: 'فرقة الفجر', stageNameAr: 'الكشافة', lentOn: '2026-11-10', dueOn: '2026-11-20', returnedOn: '2026-11-25', daysOverdue: 5, state: 'late_return' },
      { id: 'l3', code: 'BK-014', itemNameAr: 'أطلس مصر', kind: 'book', memberName: 'نور محمود', scoutCode: 'AS-2026-0143', unitNameAr: 'فرقة النور', stageNameAr: 'الأشبال', lentOn: '2026-11-02', dueOn: '2026-11-16', returnedOn: '2026-11-15', daysOverdue: null, state: 'on_time' },
    ],
  },
};

/** A repository over the fixtures: no backend, no session, and a write is visible in the harness. */
export function makeReportsRepository(overrides: Partial<ReportFilters> = {}): ReportsRepository {
  return {
    isConfigured: true,
    async filters() { return { ok: true, data: { ...FIXTURE_FILTERS, ...overrides } }; },
    async run(kind: ReportKind, query: ReportQuery) {
      const payload = FIXTURE_PAYLOADS[kind];
      const rows = payload.rows.filter((row) => {
        if (query.unitId && String(row.unitId ?? '') !== '' && row.unitId !== query.unitId) return false;
        return true;
      });
      return { ok: true, data: { ...payload, rows } };
    },
    async logExport() { /* the harness has nothing to audit */ },
  };
}
