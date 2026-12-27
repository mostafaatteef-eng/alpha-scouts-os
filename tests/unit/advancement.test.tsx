import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { initI18n } from '../../src/app/i18n';
import { StageAdvance } from '../../src/app/pages/StageAdvance';
import {
  problemFrom,
  setAdvancementRepository,
  toAdvancement,
  type AdvancementRepository,
  type MemberAdvancement,
  type PromoteInput,
} from '../../src/core/advancement';

/**
 * The promotion panel, and the three claims it makes:
 *
 *  * **the target is the server's.** The panel prints the stage the age ladder names and offers the units inside it —
 *    it never derives a stage, and a scout whose placement already agrees with the birthday is offered nothing;
 *  * **the reason is not optional.** The button stays disabled until one is typed, and a refusal from the server is
 *    shown with the server's own numbers;
 *  * **a double press is not the panel's job to prevent.** The button is disabled while a write is in flight, but the
 *    refusal that arrives from the server is what the person sees, and it is shown.
 */
const due: MemberAdvancement = {
  memberId: 'm-1',
  placedLevel: 1,
  placedStageAr: 'الأشبال',
  ageLevel: 2,
  due: true,
  canPromote: true,
  target: {
    level: 2,
    stageCode: 'kashafa',
    stageNameAr: 'الفتيان (الكشافة)',
    stageNameEn: null,
    unitNameAr: 'فرقة الفتيان',
    journeyKind: 'progress_card',
    minAge: 11,
    maxAge: 14,
  },
  units: [
    { id: 'u-1', code: 'K1', nameAr: 'فرقة الفتيان الأولى', capacity: 40, taken: 12, fits: true },
    { id: 'u-2', code: 'K2', nameAr: 'فرقة الفتيان الثانية', capacity: 40, taken: 40, fits: false },
  ],
  history: [
    {
      id: 'h-1',
      fromStageAr: 'البراعم',
      toStageAr: 'الأشبال',
      fromUnitAr: 'فرقة البراعم',
      toUnitAr: 'فرقة الأشبال الأولى',
      effectiveOn: '2024-10-01',
      reason: 'إتمام السابعة مع بداية العام',
      recordedByName: 'مصطفى عاطف',
      recordedAt: '2024-10-02',
      reversedOn: null,
      reversedReason: null,
      live: true,
    },
  ],
};

function fixture(overrides: Partial<MemberAdvancement> = {}): AdvancementRepository {
  const data = { ...due, ...overrides };
  return {
    isConfigured: true,
    read: async () => ({ ok: true, data }),
    promote: async () => ({ ok: true, data: {} as never }),
    reverse: async () => ({ ok: true, data: {} as never }),
  };
}

describe('a refusal arrives as a code and its parameters', () => {
  it('reads the code from the message and the parameters from the detail', () => {
    const refusal = problemFrom({ message: 'unit_full', details: '{"unit":"فرقة أ","taken":"40","capacity":"40"}' });
    expect(refusal.code).toBe('unit_full');
    expect(refusal.params.unit).toBe('فرقة أ');
  });

  it('keeps the code when the detail is not JSON, and invents no parameters', () => {
    expect(problemFrom({ message: 'stage_not_due', details: 'not json' })).toEqual({ code: 'stage_not_due', params: {} });
  });

  it('falls back to a generic code rather than printing a database sentence', () => {
    expect(problemFrom({ message: 'duplicate key value violates unique constraint' }).code).toBe('failed');
  });
});

describe('the advancement answer', () => {
  it('reads the numbers as numbers and the nulls as nulls', () => {
    const parsed = toAdvancement({
      member_id: 'm-1',
      placed_level: 1,
      age_level: 2,
      due: true,
      can_promote: false,
      target: { level: 2, stage_code: 'kashafa', stage_name_ar: 'الكشافة', min_age: 11, max_age: 14 },
      units: [{ id: 'u-1', code: 'K1', name_ar: 'فرقة', capacity: 40, taken: 12, fits: true }],
      history: [],
    });
    expect(parsed.placedLevel).toBe(1);
    expect(parsed.canPromote).toBe(false);
    expect(parsed.target?.maxAge).toBe(14);
    expect(parsed.units[0].fits).toBe(true);
    expect(parsed.target?.nameEn ?? null).toBeNull();
  });
});

describe('the panel', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('names the stage the age puts the scout in, and the one they are placed in', async () => {
    setAdvancementRepository(fixture());
    render(<StageAdvance memberId="m-1" />);
    expect(await screen.findByText('الأشبال')).toBeInTheDocument();
    // The stage is named twice on purpose: in the facts and on the button that performs the move. The button is the
    // one that matters, because it is the sentence a person acts on.
    expect(screen.getByRole('button', { name: /انقل إلى الفتيان/ })).toBeInTheDocument();
    expect(screen.getByText('مستحق النقل')).toBeInTheDocument();
  });

  it('offers the units of the target stage, and marks the full one as unchoosable', async () => {
    setAdvancementRepository(fixture());
    render(<StageAdvance memberId="m-1" />);
    const select = await screen.findByLabelText('الفرقة الجديدة');
    const options = Array.from(select.querySelectorAll('option'));
    expect(options.map((option) => option.textContent)).toEqual([
      'فرقة الفتيان الأولى — 12 من 40',
      'فرقة الفتيان الثانية — 40 من 40',
    ]);
    expect(options[1]).toBeDisabled();
  });

  it('will not send a move without a reason', async () => {
    const promote = vi.fn(async () => ({ ok: true as const, data: {} as never }));
    setAdvancementRepository({ ...fixture(), promote });
    render(<StageAdvance memberId="m-1" />);
    const button = await screen.findByRole('button', { name: /انقل إلى/ });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText('سبب النقل'), 'إتمام السن');
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await waitFor(() => expect(promote).toHaveBeenCalledTimes(1));
    const [memberId, input] = promote.mock.calls[0] as unknown as [string, PromoteInput];
    expect(memberId).toBe('m-1');
    expect(input.reason).toBe('إتمام السن');
    expect(input.toUnit).toBe('u-1');
  });

  it('shows the server\'s refusal with the numbers the server sent', async () => {
    setAdvancementRepository({
      ...fixture(),
      promote: async () => ({
        ok: false as const,
        problem: { code: 'unit_full', params: { unit: 'فرقة الفتيان الأولى', taken: '40', capacity: '40' } },
      }),
    });
    render(<StageAdvance memberId="m-1" />);
    await userEvent.type(await screen.findByLabelText('سبب النقل'), 'إتمام السن');
    await userEvent.click(screen.getByRole('button', { name: /انقل إلى/ }));
    expect(await screen.findByText('الفرقة فرقة الفتيان الأولى كاملة (40 من 40)')).toBeInTheDocument();
  });

  it('offers nothing to move when the placement already agrees with the age', async () => {
    setAdvancementRepository(fixture({ due: false, placedLevel: 2 }));
    render(<StageAdvance memberId="m-1" />);
    expect(await screen.findByText('المكان مطابق للسن، مفيش انتقال مستحق.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /انقل إلى/ })).toBeNull();
  });

  it('says so instead of showing a form when this person may not move the scout', async () => {
    setAdvancementRepository(fixture({ canPromote: false }));
    render(<StageAdvance memberId="m-1" />);
    expect(await screen.findByText(/مش مسموح لك تنقل العضو/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /انقل إلى/ })).toBeNull();
  });

  it('keeps the record of every move, with its day, its reason and who wrote it', async () => {
    setAdvancementRepository(fixture());
    render(<StageAdvance memberId="m-1" />);
    expect(await screen.findByText('البراعم ← الأشبال')).toBeInTheDocument();
    expect(screen.getByText(/سارية من 2024-10-01/)).toBeInTheDocument();
    expect(screen.getByText('إتمام السابعة مع بداية العام')).toBeInTheDocument();
    expect(screen.getByText(/سجّلها مصطفى عاطف/)).toBeInTheDocument();
  });

  it('asks for a reason before it reverses a move, and sends it', async () => {
    const reverse = vi.fn(async () => ({ ok: true as const, data: {} as never }));
    setAdvancementRepository({ ...fixture(), reverse });
    render(<StageAdvance memberId="m-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'تراجع' }));
    const confirm = screen.getByRole('button', { name: 'تأكيد التراجع' });
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByLabelText('سبب التراجع'), 'الحركة كانت بالخطأ');
    await userEvent.click(confirm);
    await waitFor(() => expect(reverse).toHaveBeenCalledWith('m-1', 'الحركة كانت بالخطأ'));
  });

  it('reports a configuration it does not have instead of an empty panel', async () => {
    setAdvancementRepository({
      isConfigured: false,
      read: async () => ({ ok: false, reason: 'not_configured', messageKey: 'advancement.states.notConfigured' }),
      promote: async () => ({ ok: false, problem: { code: 'not_configured', params: {} } }),
      reverse: async () => ({ ok: false, problem: { code: 'not_configured', params: {} } }),
    });
    render(<StageAdvance memberId="m-1" />);
    expect(await screen.findByText('النسخة دي مش متصلة بقاعدة البيانات')).toBeInTheDocument();
  });
});
