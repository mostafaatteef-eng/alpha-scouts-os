import { describe, expect, it } from 'vitest';
import { parseDashboardSummary } from '../../src/core/dashboard';

const empty = { memberTotal: 0, activeTotal: 0, stages: [], upcomingTotal: 0, upcoming: [], draftTotal: 0, applicationTotal: 0 };

describe('dashboard aggregate contract', () => {
  it('accepts an empty organization', () => {
    expect(parseDashboardSummary(empty).success).toBe(true);
  });
  it('accepts totals beyond the registry page limit', () => {
    expect(parseDashboardSummary({ ...empty, memberTotal: 5000, activeTotal: 4500,
      stages: [{ id: 's1', nameAr: 'أشبال', nameEn: 'Cubs', count: 4500 }] }).success).toBe(true);
  });
  it('rejects inconsistent stage totals', () => {
    expect(parseDashboardSummary({ ...empty, memberTotal: 5000, activeTotal: 4500 }).success).toBe(false);
  });
  it('rejects missing upcoming rows', () => {
    expect(parseDashboardSummary({ ...empty, upcomingTotal: 5 }).success).toBe(false);
  });
});
