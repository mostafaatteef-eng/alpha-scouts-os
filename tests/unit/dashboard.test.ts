import { describe, expect, it } from 'vitest';
import { parseDashboardSummary } from '../../src/core/dashboard';

const empty = {
  memberTotal: 0, activeTotal: 0, stages: [], upcomingTotal: 0, upcoming: [], draftTotal: 0,
  activityTotals: { registered: 0, registeredWithCapacity: 0, capacity: 0, capacityActivities: 0 },
  attendance: {
    periodWeeks: 12, meetingsCount: 0, membersTracked: 0, eligibleCount: 0, attendedCount: 0,
    presentCount: 0, lateCount: 0, absentCount: 0, excusedCount: 0, unrecordedCount: 0,
    ratePercent: null, weekly: [],
  },
  tasks: { open: 0, overdue: 0, totalVisible: 0 },
};

const row = {
  weekStart: '2026-12-21', stageId: 's1', stageNameAr: 'الأشبال', stageNameEn: 'Cubs',
  unitId: 'u1', unitNameAr: 'فرقة أ', unitNameEn: 'Unit A',
  eligibleCount: 10, attendedCount: 8, presentCount: 7, lateCount: 1, absentCount: 1,
  excusedCount: 0, unrecordedCount: 1, ratePercent: 80,
};

describe('dashboard aggregate contract', () => {
  it('accepts an empty organisation without inventing attendance', () => {
    expect(parseDashboardSummary(empty).success).toBe(true);
  });
  it('accepts the pre-0100 RPC payload while the migration is pending', () => {
    const legacy = {
      ...Object.fromEntries(Object.entries(empty).filter(([key]) => !['activityTotals', 'attendance', 'tasks'].includes(key))),
      upcomingTotal: 1,
      upcoming: [{ activityId: 'a1', titleAr: 'نشاط', titleEn: 'Activity', status: 'open', startsAt: '2026-12-30T10:00:00Z', capacity: 10, registered: 2 }],
    };
    const result = parseDashboardSummary(legacy);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.analyticsAvailable).toBe(false);
      expect(result.data.attendance.weekly).toEqual([]);
      expect(result.data.activityTotals.registered).toBe(0);
      expect(result.data.tasks.open).toBe(0);
    }
  });

  it('accepts totals beyond the registry page limit', () => {
    expect(parseDashboardSummary({
      ...empty, memberTotal: 5000, activeTotal: 4500,
      stages: [{ id: 's1', nameAr: 'أشبال', nameEn: 'Cubs', count: 4500 }],
    }).success).toBe(true);
  });
  it('rejects inconsistent stage totals', () => {
    expect(parseDashboardSummary({
      ...empty, memberTotal: 5000, activeTotal: 4500,
    }).success).toBe(false);
  });
  it('rejects missing upcoming rows', () => {
    expect(parseDashboardSummary({ ...empty, upcomingTotal: 5 }).success).toBe(false);
  });
  it('accepts aggregate-only attendance with the established denominator', () => {
    expect(parseDashboardSummary({
      ...empty,
      attendance: {
        ...empty.attendance, meetingsCount: 1, membersTracked: 10, eligibleCount: 10,
        attendedCount: 8, presentCount: 7, lateCount: 1, absentCount: 1, unrecordedCount: 1,
        ratePercent: 80, weekly: [row],
      },
    }).success).toBe(true);
  });
  it('rejects attendance rates that do not match present and late counts', () => {
    expect(parseDashboardSummary({
      ...empty,
      attendance: {
        ...empty.attendance, eligibleCount: 10, attendedCount: 8,
        presentCount: 7, lateCount: 1, absentCount: 1, unrecordedCount: 1,
        ratePercent: 90, weekly: [row],
      },
    }).success).toBe(false);
  });
  it('strips unexpected member identifiers from the aggregate response', () => {
    const result = parseDashboardSummary({
      ...empty,
      attendance: { ...empty.attendance, weekly: [{ ...row, memberId: 'must-not-appear' }] },
    });
    expect(result.success).toBe(true);
    if (result.success) expect('memberId' in result.data.attendance.weekly[0]).toBe(false);
  });
  it('rejects overdue task counts greater than open tasks', () => {
    expect(parseDashboardSummary({
      ...empty, tasks: { open: 1, overdue: 2, totalVisible: 3 },
    }).success).toBe(false);
  });
});
