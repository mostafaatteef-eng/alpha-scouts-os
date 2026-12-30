import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ServiceHours } from '../../src/app/pages/ServiceHours';
import { ServiceTotals } from '../../src/app/pages/ServiceTotals';
import {
  setServiceRepository,
  todayInCairo,
  yearStartInCairo,
  type MemberTotal,
  type ServiceEntry,
  type ServiceRepository,
  type ServiceState,
  type ServiceWrite,
  type UnitTotal,
} from '../../src/core/service';

/**
 * The service-hours screens, and the three things they must not do: claim a number the server has not accepted, decide
 * an entry the server has not said this person may decide, or build a refusal sentence of their own instead of
 * translating the code the server returned.
 */

const at = (ui: React.ReactElement) => render(<MemoryRouter initialEntries={['/leader/service']}>{ui}</MemoryRouter>);

const entry = (over: Partial<ServiceEntry> = {}): ServiceEntry => ({
  id: 'e-1',
  memberId: 'mb-1',
  memberCode: 'AS-0001',
  memberName: 'أحمد علي',
  servedOn: '2026-12-10',
  hours: 3,
  kind: 'community',
  state: 'recorded',
  reason: null,
  description: 'تنظيف المقر',
  activityId: null,
  activityTitle: null,
  corrected: false,
  canApprove: false,
  ...over,
});

interface Fake {
  repo: ServiceRepository;
  record: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  decide: ReturnType<typeof vi.fn>;
}

function fake(options: {
  entries?: ServiceEntry[];
  write?: ServiceWrite;
  memberTotals?: MemberTotal[];
  unitTotals?: UnitTotal[] | 'forbidden';
  units?: { id: string; nameAr: string }[];
} = {}): Fake {
  let rows = options.entries ?? [entry()];
  const record = vi.fn(async () => options.write ?? ({ ok: true } as ServiceWrite));
  const update = vi.fn(async () => options.write ?? ({ ok: true } as ServiceWrite));
  const decide = vi.fn(async () => options.write ?? ({ ok: true } as ServiceWrite));
  const repo: ServiceRepository = {
    isConfigured: true,
    units: async () => ({ ok: true as const, data: options.units ?? [{ id: 'u-1', nameAr: 'وحدة الكشافة' }] }),
    members: async () => ({ ok: true as const, data: [{ id: 'mb-1', scoutCode: 'AS-0001', name: 'أحمد علي' }] }),
    activities: async () => ({ ok: true as const, data: [] }),
    entries: async (_unitId, _range, state) => ({
      ok: true as const,
      data: rows.filter((row) => (state === null ? true : row.state === state)),
    }),
    memberTotals: async () => ({ ok: true as const, data: options.memberTotals ?? [] }),
    unitTotals: async () =>
      options.unitTotals === 'forbidden'
        ? { ok: false as const, reason: 'forbidden' as const, messageKey: 'service.states.forbidden' }
        : { ok: true as const, data: options.unitTotals ?? [] },
    record,
    update,
    decide,
  };
  rows = rows.slice();
  setServiceRepository(repo);
  return { repo, record, update, decide };
}

describe('service hours', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('draws the unit\'s entries with their state and their hours', async () => {
    fake({
      entries: [
        entry({ id: 'e-1', memberName: 'أحمد علي', state: 'approved', hours: 6 }),
        entry({ id: 'e-2', memberName: 'محمود سيد', state: 'rejected', hours: 8, reason: 'الساعات مش من النشاط' }),
      ],
    });
    at(<ServiceHours />);
    expect(await screen.findByText('ساعات التطوع والخدمة')).toBeInTheDocument();
    const list = await screen.findByRole('list');
    expect(within(list).getByText('أحمد علي')).toBeInTheDocument();
    expect(within(list).getByText('معتمدة')).toBeInTheDocument();
    expect(within(list).getByText('مرفوضة')).toBeInTheDocument();
    expect(within(list).getByText(/سبب الرفض: الساعات مش من النشاط/)).toBeInTheDocument();
  });

  it('records what the person typed, and says so only after the server accepted it', async () => {
    const { record } = fake();
    at(<ServiceHours />);
    const hours = await screen.findByPlaceholderText('مثال: 3 أو 2.5');
    await userEvent.type(hours, '2.5');
    await userEvent.click(screen.getByRole('button', { name: 'سجّل الساعات' }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    expect(record).toHaveBeenCalledWith('mb-1', {
      servedOn: todayInCairo(),
      hours: '2.5',
      kind: 'community',
      description: '',
      activityId: '',
    });
    expect(await screen.findByText('الساعات اتسجلت. مستنية اعتماد.')).toBeInTheDocument();
  });

  it('keeps the typed hours when the server refuses them, and writes the refusal from the code', async () => {
    fake({
      write: {
        ok: false,
        problem: { code: 'hours_over_day_limit', params: { date: '2026-12-10', limit: '24', recorded: '20', requested: '5' } },
      },
    });
    at(<ServiceHours />);
    const hours = await screen.findByPlaceholderText('مثال: 3 أو 2.5');
    await userEvent.type(hours, '5');
    await userEvent.click(screen.getByRole('button', { name: 'سجّل الساعات' }));
    const problem = await screen.findByRole('alert');
    expect(problem.textContent).toContain('يوم 2026-12-10 عليه 20 ساعة');
    expect(problem.textContent).toContain('الحد 24 ساعة');
    expect((hours as HTMLInputElement).value).toBe('5');
    expect(screen.queryByText('الساعات اتسجلت. مستنية اعتماد.')).toBeNull();
  });

  it('translates the state inside a refusal sentence instead of printing the database\'s word', async () => {
    fake({
      write: { ok: false, problem: { code: 'entry_decided', params: { state: 'approved' } } },
      entries: [entry({ canApprove: true })],
    });
    at(<ServiceHours />);
    await screen.findByText('أحمد علي');
    await userEvent.click(screen.getByRole('button', { name: /اعتماد/ }));
    const problem = await screen.findByRole('alert');
    expect(problem.textContent).toContain('معتمدة');
    expect(problem.textContent).not.toContain('approved');
  });

  it('offers no decision to somebody the server did not say may decide', async () => {
    fake({ entries: [entry({ canApprove: false })] });
    at(<ServiceHours />);
    await screen.findByText('أحمد علي');
    expect(screen.queryByRole('button', { name: /اعتماد/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^رفض/ })).toBeNull();
    expect(screen.getByText(/الاعتماد أو الرفض محتاج صلاحية أعلى/)).toBeInTheDocument();
  });

  it('approves with the higher permission, and asks for a reason before rejecting', async () => {
    const { decide } = fake({ entries: [entry({ canApprove: true })] });
    at(<ServiceHours />);
    await screen.findByText('أحمد علي');

    await userEvent.click(screen.getByRole('button', { name: /^رفض/ }));
    const confirm = screen.getByRole('button', { name: 'تأكيد الرفض' });
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByPlaceholderText('سبب الرفض'), 'الساعات مش من النشاط');
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await waitFor(() => expect(decide).toHaveBeenCalledWith('e-1', 'rejected', 'الساعات مش من النشاط'));
  });

  it('corrects a recorded entry instead of recording a second one', async () => {
    const { record, update } = fake({ entries: [entry({ hours: 3 })] });
    at(<ServiceHours />);
    await screen.findByText('أحمد علي');
    await userEvent.click(screen.getByRole('button', { name: /تعديل/ }));
    expect(screen.getByText('تعديل تسجيل')).toBeInTheDocument();
    const hours = screen.getByPlaceholderText('مثال: 3 أو 2.5');
    await userEvent.clear(hours);
    await userEvent.type(hours, '4');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ التعديل' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(record).not.toHaveBeenCalled();
    expect(update.mock.calls[0][0]).toBe('e-1');
  });

  it('filters the list by state through the server, not by hiding rows', async () => {
    const repo = fake({ entries: [entry({ id: 'e-1', state: 'recorded' }), entry({ id: 'e-2', memberName: 'محمود سيد', state: 'approved' })] });
    const spy = vi.spyOn(repo.repo, 'entries');
    at(<ServiceHours />);
    await screen.findByText('أحمد علي');
    await userEvent.click(screen.getByRole('button', { name: 'معتمدة' }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('u-1', { from: null, to: null }, 'approved'));
  });
});

describe('service totals', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  const memberTotals: MemberTotal[] = [
    { memberId: 'mb-1', code: 'AS-0001', name: 'أحمد علي', approvedHours: 18.5, pendingHours: 4, rejectedCount: 0 },
    { memberId: 'mb-2', code: 'AS-0002', name: 'محمود سيد', approvedHours: 0, pendingHours: 2.5, rejectedCount: 1 },
  ];
  const unitTotals: UnitTotal[] = [
    { unitId: 'u-1', code: 'A', nameAr: 'وحدة الكشافة', approvedHours: 46, pendingHours: 9.5, membersWithHours: 4 },
  ];

  it('reads the member totals the database computed, and the period it asked for', async () => {
    const repo = fake({ memberTotals, unitTotals });
    const spy = vi.spyOn(repo.repo, 'memberTotals');
    at(<ServiceTotals />);
    const table = await screen.findByRole('region', { name: 'إجمالي كل عضو' });
    // `findByText`, not `getByText`: the region exists before the totals arrive, so a synchronous query races the
    // fetch. The same race made this test fail once in the merged tree and pass in the module's own tree.
    expect(await within(table).findByText('أحمد علي')).toBeInTheDocument();
    expect(within(table).getByText('18.5')).toBeInTheDocument();
    expect(within(table).getByText('2.5')).toBeInTheDocument();
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith('u-1', { from: yearStartInCairo(), to: todayInCairo() }),
    );
  });

  it('shows one member\'s total on its own, starting with the first member and following the choice', async () => {
    fake({ memberTotals, unitTotals });
    at(<ServiceTotals />);
    const card = await screen.findByRole('region', { name: 'إجمالي العضو' });
    expect(within(card).getByText('18.5')).toBeInTheDocument();
    expect(within(card).getByText('4')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'إجمالي العضو: محمود سيد' }));
    const next = screen.getByRole('region', { name: 'إجمالي العضو' });
    expect(within(next).getByText('محمود سيد')).toBeInTheDocument();
    expect(within(next).getByText('2.5')).toBeInTheDocument();
  });

  it('says who the group-wide totals are for when this person may not read them', async () => {
    fake({ memberTotals, unitTotals: 'forbidden' });
    at(<ServiceTotals />);
    expect(await screen.findByText(/إجمالي الفرق لكل المجموعة محتاج صلاحية/)).toBeInTheDocument();
    // The rest of the screen still works: a refused section is not a broken screen.
    const table = await screen.findByRole('region', { name: 'إجمالي كل عضو' });
    // The region is drawn before its rows are filled, so the row is waited for. Asserting it the instant the region
    // appears made this fail on a slow runner and pass on a fast one.
    expect(await within(table).findByText('أحمد علي')).toBeInTheDocument();
  });
});

describe('the day a service is recorded against', () => {
  it('is Cairo\'s day, and the year starts on Cairo\'s first of January', () => {
    // 23:30 UTC on 31 December is already 1 January in Cairo.
    const newYear = new Date('2026-12-31T23:30:00Z');
    expect(todayInCairo(newYear)).toBe('2027-01-01');
    expect(yearStartInCairo(newYear)).toBe('2027-01-01');
    expect(todayInCairo(new Date('2026-12-27T09:00:00Z'))).toBe('2026-12-27');
  });
});

describe('the state a row can be in', () => {
  it('is the three the database stores, in the order the screen offers them', async () => {
    const { SERVICE_STATES } = await import('../../src/core/service');
    expect(SERVICE_STATES).toEqual<ServiceState[]>(['recorded', 'approved', 'rejected']);
  });
});

describe('hours are a count, so they are written the way Arabic counts', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('says «ساعات» from three to ten, and «ساعة» everywhere else', async () => {
    const { default: i18n } = await import('../../src/app/i18n');
    const say = (count: number) => i18n.t('service.hoursCount', { count });
    expect(say(0)).toBe('0 ساعة');
    expect(say(1)).toBe('ساعة واحدة');
    expect(say(2)).toBe('ساعتان');
    expect(say(3)).toBe('3 ساعات');
    expect(say(6)).toBe('6 ساعات');
    expect(say(8)).toBe('8 ساعات');
    expect(say(11)).toBe('11 ساعة');
    expect(say(100)).toBe('100 ساعة');
    // A fraction is neither one nor two nor a handful: it takes the singular, which is what a person writes.
    expect(say(2.5)).toBe('2.5 ساعة');
  });

  it('draws the hours in a row through that table, not by gluing a word to a number', async () => {
    fake({
      entries: [
        entry({ id: 'e-1', memberName: 'أحمد علي', hours: 6 }),
        entry({ id: 'e-2', memberName: 'محمود سيد', hours: 3 }),
        entry({ id: 'e-3', memberName: 'يوسف حسن', hours: 2.5 }),
      ],
    });
    at(<ServiceHours />);
    const list = await screen.findByRole('list');
    expect(within(list).getByText('6 ساعات')).toBeInTheDocument();
    expect(within(list).getByText('3 ساعات')).toBeInTheDocument();
    expect(within(list).getByText('2.5 ساعة')).toBeInTheDocument();
    expect(within(list).queryByText('6 ساعة')).toBeNull();
  });
});

describe('the preview fixtures', () => {
  it('build their totals from the same rows the list shows', async () => {
    const { SERVICE_ENTRIES, entriesFor, memberTotalsFor, unitTotalsFor } = await import('../../src/app/preview/serviceFixtures');
    const rows = entriesFor('u-1', null);
    const approved = rows.filter((row) => row.state === 'approved').reduce((total, row) => total + row.hours, 0);
    const pending = rows.filter((row) => row.state === 'recorded').reduce((total, row) => total + row.hours, 0);
    const totals = memberTotalsFor('u-1');
    expect(totals.reduce((total, row) => total + row.approvedHours, 0)).toBe(approved);
    expect(totals.reduce((total, row) => total + row.pendingHours, 0)).toBe(pending);

    // And the unit totals add up the same rows, across both units.
    const units = unitTotalsFor();
    expect(units.reduce((total, unit) => total + unit.approvedHours, 0)).toBe(
      SERVICE_ENTRIES.filter((row) => row.state === 'approved').reduce((total, row) => total + row.hours, 0),
    );
  });
});
