import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { formatNumber } from '../../src/core/format';
import { CampDetail } from '../../src/app/pages/CampDetail';
import {
  setCampsRepository,
  type CampBudgetLine,
  type CampEvaluation,
  type CampHeader,
  type CampParticipant,
  type CampRisk,
  type CampsRepository,
} from '../../src/core/camps';

/**
 * The camp screen.
 *
 * What is checked is what the screen would otherwise get wrong quietly: an answer nobody recorded must read «لسه»
 * and not «رافض»; an answer recorded by the administration must say so beside it; a budget line with no actual is
 * unknown, not zero; and an evaluation is only shown as missing after the camp has ended.
 */

const header = (overrides: Partial<CampHeader> = {}): CampHeader => ({
  activityId: 'act-1',
  titleAr: 'معسكر القادة',
  status: 'approved',
  startsAt: '2026-12-20T09:00:00Z',
  endsAt: '2026-12-22T17:00:00Z',
  location: 'مركز التدريب',
  capacity: 24,
  registered: 2,
  responsibleName: 'أ. كريم',
  costMinor: 0,
  unitNameAr: 'فرقة ب',
  ...overrides,
});

const person = (overrides: Partial<CampParticipant> = {}): CampParticipant => ({
  memberId: 'm-1',
  scoutCode: 'AS-2026-0142',
  name: 'أحمد علي',
  registrationState: 'registered',
  consentStatus: 'none',
  recordedChannel: null,
  answeredAt: null,
  recordedByName: null,
  ...overrides,
});

function fake(overrides: {
  header?: CampHeader;
  risks?: CampRisk[];
  lines?: CampBudgetLine[];
  totals?: { plannedEgp: number; actualEgp: number; remainingEgp: number; lines: number; linesWithoutActual: number };
  participants?: CampParticipant[];
  evaluation?: CampEvaluation | null;
  canWrite?: boolean;
} = {}) {
  const canWrite = overrides.canWrite ?? true;
  const repo: CampsRepository = {
    isConfigured: true,
    detail: vi.fn(async () => ({ ok: true as const, data: overrides.header ?? header() })),
    risks: vi.fn(async () => ({ ok: true as const, data: overrides.risks ?? [] })),
    budget: vi.fn(async () => ({
      ok: true as const,
      data: {
        lines: overrides.lines ?? [],
        totals: overrides.totals ?? { plannedEgp: 0, actualEgp: 0, remainingEgp: 0, lines: 0, linesWithoutActual: 0 },
      },
    })),
    participants: vi.fn(async () => ({ ok: true as const, data: overrides.participants ?? [] })),
    evaluation: vi.fn(async () => ({ ok: true as const, data: overrides.evaluation ?? null })),
    recordConsent: vi.fn(async () => ({ ok: true as const, data: 'granted' as const })),
    canWrite: vi.fn(async () => ({ ok: true as const, data: canWrite })),
    workflow: vi.fn(async () => ({
      ok: true as const,
      data: { published: true, from: 'draft', moves: [{ to: 'approved', permission: 'activities.update', labelAr: 'اعتماد' }], selfApprovalAllowed: false },
    })),
    transition: vi.fn(async () => ({ ok: true as const, data: 'approved' })),
    saveRisks: vi.fn(async () => ({ ok: true as const, data: 1 })),
    saveBudget: vi.fn(async () => ({ ok: true as const, data: 1 })),
    saveEvaluation: vi.fn(async () => ({ ok: true as const, data: 'eval-1' })),
  };
  setCampsRepository(repo);
  return repo;
}

const renderCamp = () =>
  render(
    <MemoryRouter initialEntries={['/admin/camps/act-1']}>
      <Routes>
        <Route path="/admin/camps/:activityId" element={<CampDetail />} />
      </Routes>
    </MemoryRouter>,
  );

beforeAll(async () => {
  await initI18n();
});

afterEach(() => {
  setCampsRepository(null);
});

describe('the camp screen', () => {
  it('shows the camp header with its dates, place and registered count', async () => {
    fake();
    renderCamp();
    await waitFor(() => expect(screen.getByText('معسكر القادة')).toBeTruthy());
    expect(screen.getByText('مركز التدريب')).toBeTruthy();
    expect(screen.getByText(`2 / ${formatNumber(24)}`)).toBeTruthy();
  });

  it('reads an answer nobody recorded as not yet, never as a refusal', async () => {
    fake({ participants: [person()] });
    renderCamp();
    await waitFor(() => expect(screen.getByText('أحمد علي')).toBeTruthy());
    expect(screen.getByText('لسه')).toBeTruthy();
    expect(screen.queryByText('رافض')).toBeNull();
  });

  it('names the administration as the source of an answer it recorded', async () => {
    fake({
      participants: [person({ consentStatus: 'refused', recordedChannel: 'staff', answeredAt: '2026-12-10T10:00:00Z', recordedByName: 'أ. كريم' })],
    });
    renderCamp();
    await waitFor(() => expect(screen.getByText('رافض')).toBeTruthy());
    expect(screen.getAllByText(/إداري/).length).toBeGreaterThan(0);
  });

  it('shows an unknown actual as unknown and says how many lines are unknown', async () => {
    fake({
      lines: [{ id: 'l-1', category: 'food', labelAr: 'أكل المعسكر', plannedEgp: 1200, actualEgp: null, note: null }],
      totals: { plannedEgp: 1200, actualEgp: 0, remainingEgp: 1200, lines: 1, linesWithoutActual: 1 },
    });
    renderCamp();
    await waitFor(() => expect(screen.getByText('أكل المعسكر')).toBeTruthy());
    expect(screen.getByText('مش معروف')).toBeTruthy();
    expect(screen.getByText(/من غير مبلغ فعلي/)).toBeTruthy();
  });

  it('says the evaluation is written after the camp while it is still running', async () => {
    fake({ header: header({ startsAt: '2026-12-20T09:00:00Z', endsAt: '2099-12-22T17:00:00Z' }) });
    renderCamp();
    await waitFor(() => expect(screen.getByText('التقييم بيتكتب بعد ما المعسكر يخلص.')).toBeTruthy());
  });

  it('draws no write form for a level that only reads the camp', async () => {
    fake({ canWrite: false });
    renderCamp();
    await waitFor(() => expect(screen.getByText('المخاطر')).toBeTruthy());
    expect(screen.queryByText('أضف الخطر')).toBeNull();
    expect(screen.queryByText('أضف البند')).toBeNull();
    expect(screen.queryByText('احفظ التقييم')).toBeNull();
  });

  it('offers the approval step the published workflow allows, and calls the transition when pressed', async () => {
    const repo = fake();
    renderCamp();
    await waitFor(() => expect(screen.getByText('اعتماد')).toBeTruthy());
    fireEvent.click(screen.getByText('اعتماد'));
    await waitFor(() => expect(repo.transition).toHaveBeenCalledWith('act-1', 'approved'));
  });

  it('adds a risk to the register through the save function, keeping the ones already there', async () => {
    const repo = fake({ risks: [{ id: 'r-1', hazardAr: 'انزلاق', likelihood: 2, severity: 3, mitigationAr: 'حبل', ownerName: null, reviewedOn: null }] });
    renderCamp();
    await waitFor(() => expect(screen.getByText('انزلاق')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('الخطر'), { target: { value: 'حرارة' } });
    fireEvent.change(screen.getByLabelText('اللي بيتعمل حياله'), { target: { value: 'مياه' } });
    fireEvent.click(screen.getByText('أضف الخطر'));
    await waitFor(() => expect(repo.saveRisks).toHaveBeenCalled());
    const [, rows] = (repo.saveRisks as unknown as { mock: { calls: [string, { hazardAr: string }[]][] } }).mock.calls[0];
    expect(rows.map((row) => row.hazardAr)).toEqual(['انزلاق', 'حرارة']);
  });

  it('says the evaluation is missing once the camp has ended and none exists', async () => {
    fake({ header: header({ startsAt: '2020-01-01T09:00:00Z', endsAt: '2020-01-03T17:00:00Z' }) });
    renderCamp();
    await waitFor(() => expect(screen.getByText('المعسكر خلص ومفيش تقييم مكتوب لسه.')).toBeTruthy());
  });
});
