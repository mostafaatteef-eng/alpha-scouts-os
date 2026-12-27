import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Dashboard } from '../../src/app/pages/Dashboard';
import { setOrgRepository, type OrgRepository, type OrgUnitRow } from '../../src/core/org';
import { setDashboardSummarySource } from '../../src/core/dashboard';

/**
 * The unit KPI counts units a member can be placed in.
 *
 * The defect this guards: the tree carries one «غير موزَّعين — …» bucket per stage, marked `synthetic`, and the KPI
 * counted them as units and their standing capacity as free seats. The dashboard therefore reported eight units
 * nobody runs and 1,562 seats nobody can sit in. The buckets stay in the filter; they leave the count, and the
 * members inside them are reported as members without a unit.
 */

const summary = {
  memberTotal: 40, activeTotal: 38, stages: [], upcomingTotal: 0, upcoming: [], draftTotal: 0,
  activityTotals: { registered: 0, registeredWithCapacity: 0, capacity: 0, capacityActivities: 0 },
  attendance: {
    periodWeeks: 12, meetingsCount: 0, membersTracked: 0, eligibleCount: 0, attendedCount: 0,
    presentCount: 0, lateCount: 0, absentCount: 0, excusedCount: 0, unrecordedCount: 0,
    ratePercent: null, weekly: [],
  },
  tasks: { open: 0, overdue: 0, totalVisible: 0 },
};

const unit = (id: string, nameAr: string, stage: string, synthetic: boolean, capacityLeft: number, activeMembers: number): OrgUnitRow => ({
  sectionId: 'sec-1', sectionCode: 'A', sectionNameAr: 'قطاع أ', sectionNameEn: 'Section A', sectionSynthetic: false,
  stageId: 'st-' + stage, stageCode: stage, stageNameAr: stage, stageNameEn: stage, stageGender: 'male',
  unitId: id, unitCode: id.toUpperCase(), unitNameAr: nameAr, unitNameEn: nameAr, unitGender: 'male',
  capacity: capacityLeft + activeMembers, active: true, synthetic, parentUnitId: null,
  activeMembers, subunits: 0, capacityLeft,
});

const PLACED = [
  unit('u-1', 'فرقة الفتيان', 'الكشافة', false, 10, 12),
  unit('u-2', 'فرقة الأشبال', 'الأشبال', false, 5, 14),
];
// Eight buckets, 195 seats each, holding the twelve members who have no unit yet.
const BUCKETS = Array.from({ length: 8 }, (_, i) => unit('b-' + i, 'غير موزعين — ' + i, 'الأشبال', true, 195, i < 4 ? 2 : 1));

beforeAll(async () => {
  await initI18n('ar');
});

describe('the dashboard unit KPI', () => {
  it('counts placed units and names the members without one, instead of reporting bucket seats', async () => {
    setOrgRepository({
      isConfigured: true,
      load: async () => ({
        ok: true as const,
        snapshot: {
          organization: { id: 'org-1', code: 'AS', nameAr: 'الكشافة', nameEn: 'Scouts' },
          rows: [...PLACED, ...BUCKETS],
          positions: [],
        },
      }),
    } as unknown as OrgRepository);
    setDashboardSummarySource(async () => ({ ok: true as const, data: summary as never }));

    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/بلا وحدة/)).toBeTruthy());

    // Two units a member can be placed in — not ten.
    const kpis = Array.from(document.querySelectorAll('.dsh-kpi'));
    const unitsCard = kpis.find((card) => card.textContent?.includes('الوحدات')) as HTMLElement;
    expect(unitsCard).toBeTruthy();
    expect(unitsCard.querySelector('.dsh-kpi__value')?.textContent).toBe('2');
    // The twelve members in the buckets are named, and their buckets' 1,560 seats are not offered as free.
    expect(unitsCard.textContent).toMatch(/12/);
    expect(unitsCard.textContent).not.toMatch(/1,56/);
    expect(unitsCard.textContent).not.toMatch(/1٬56/);

    setOrgRepository(null);
    setDashboardSummarySource(null);
  });
});
