import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Calendar } from '../../src/app/pages/Calendar';
import {
  setCalendarRepository,
  type CalendarConflict,
  type CalendarEntry,
  type CalendarRead,
  type CalendarRepository,
  type CalendarWrite,
  type CalendarKindOption,
} from '../../src/core/calendar';
import { addDays, cairoDay, cairoWallToUtc } from '../../src/core/calendar/week';

/**
 * The calendar screen, and the one behaviour that matters most: a clash is shown before anything is written.
 *
 * The repository here is a stand-in for the server, so the test can say what the conflict answer is and then assert
 * that `save` was never called — which is the difference between "the calendar warns you" and "the calendar stops you".
 */
const at = (ui: React.ReactElement) =>
  render(<MemoryRouter initialEntries={['/admin/calendar']}>{ui}</MemoryRouter>);

const today = cairoDay(new Date().toISOString());

const entry = (over: Partial<CalendarEntry> = {}): CalendarEntry => ({
  id: 'c-1',
  kind: 'meeting',
  source: 'meeting',
  unitId: 'u-1',
  unitName: 'وحدة الكشافة',
  titleAr: 'اجتماع الوحدة',
  titleEn: null,
  startsAt: cairoWallToUtc(`${today}T17:00`),
  endsAt: cairoWallToUtc(`${today}T18:30`),
  place: 'مقر المجموعة',
  leaderId: null,
  leaderName: null,
  notes: null,
  cancelled: false,
  cancelReason: null,
  canManage: false,
  ...over,
});

/** The kinds as the database holds them. The screen must take them from here and never from a constant in the code. */
const KINDS: CalendarKindOption[] = [
  { code: 'meeting', nameAr: 'اجتماع', nameEn: 'Meeting', isActive: true },
  { code: 'activity', nameAr: 'نشاط', nameEn: 'Activity', isActive: true },
  { code: 'event', nameAr: 'مناسبة', nameEn: 'Occasion', isActive: true },
  { code: 'training', nameAr: 'تدريب', nameEn: 'Training', isActive: true },
];

interface Fake {
  repo: CalendarRepository;
  save: ReturnType<typeof vi.fn>;
  conflicts: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
}

function fake(
  options: { entries?: CalendarEntry[]; conflicts?: CalendarConflict[]; write?: CalendarWrite; kinds?: CalendarKindOption[] } = {},
): Fake {
  const save = vi.fn(async () => options.write ?? ({ ok: true as const, entryId: 'c-new' } as CalendarWrite));
  const cancel = vi.fn(async () => ({ ok: true as const }) as CalendarWrite);
  const conflicts = vi.fn(async () => ({ ok: true as const, data: options.conflicts ?? [] }) as CalendarRead<CalendarConflict[]>);
  const repo: CalendarRepository = {
    isConfigured: true,
    settings: async () => ({ ok: true as const, data: { weekStart: 6, dayStartHour: 8, dayEndHour: 21 } }),
    units: async () => ({ ok: true as const, data: [{ id: 'u-1', nameAr: 'وحدة الكشافة', scope: 'unit' }] }),
    people: async () => ({ ok: true as const, data: [{ id: 'p-1', nameAr: 'أحمد علي' }] }),
    kinds: async () => ({ ok: true as const, data: options.kinds ?? KINDS }),
    range: async () => ({ ok: true as const, data: options.entries ?? [entry()] }),
    conflicts,
    save,
    cancel,
  };
  setCalendarRepository(repo);
  return { repo, save, conflicts, cancel };
}

describe('the calendar', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('draws the month with the week starting on Saturday, and puts an entry on its Cairo day', async () => {
    fake({ entries: [entry({ titleAr: 'اجتماع الوحدة' })] });
    at(<Calendar />);
    expect(await screen.findByText('التقويم')).toBeInTheDocument();
    // The header row starts with Saturday, not Sunday: the first weekday cell is السبت.
    const grid = await screen.findByRole('grid');
    const headers = within(grid).getAllByRole('columnheader');
    expect(headers[0]).toHaveTextContent('السبت');
    // The entry is drawn in the cell of the Cairo day it belongs to.
    expect(within(grid).getByText('اجتماع الوحدة')).toBeInTheDocument();
  });

  it('asks for the window the view needs, in UTC, from Cairo\'s boundaries', async () => {
    const fakeRepo = fake();
    const spy = vi.spyOn(fakeRepo.repo, 'range');
    at(<Calendar />);
    await screen.findByText('التقويم');
    await waitFor(() => expect(spy).toHaveBeenCalled());
    const [from, to] = spy.mock.calls[0] as unknown as [string, string];
    expect(new Date(from).getTime()).toBeLessThan(new Date(to).getTime());
    expect(from.endsWith('Z')).toBe(true);
  });

  it('shows the clash and does not save when the server says the moment is taken', async () => {
    const clash: CalendarConflict = {
      kind: 'place',
      entryId: 'c-1',
      titleAr: 'اجتماع الوحدة',
      startsAt: entry().startsAt,
      endsAt: entry().endsAt,
      place: 'مقر المجموعة',
    };
    const { save } = fake({ conflicts: [clash] });
    at(<Calendar />);
    await screen.findByText('التقويم');

    await userEvent.click(screen.getByRole('button', { name: /موعد جديد/ }));
    await userEvent.type(screen.getByLabelText('العنوان'), 'تدريب');
    await userEvent.type(screen.getByLabelText('المكان'), 'مقر المجموعة');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الموعد' }));

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('تعارض مع');
    expect(banner).toHaveTextContent('نفس المكان');
    expect(banner).toHaveTextContent('اجتماع الوحدة');
    // Nothing was written: the form is still open and the save never happened.
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'احفظ الموعد' })).toBeInTheDocument();
  });

  it('saves when the answer is no conflict, and says so', async () => {
    const { save } = fake({ conflicts: [] });
    at(<Calendar />);
    await screen.findByText('التقويم');
    await userEvent.click(screen.getByRole('button', { name: /موعد جديد/ }));
    await userEvent.type(screen.getByLabelText('العنوان'), 'مناسبة');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الموعد' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('الموعد اتحفظ.')).toBeInTheDocument();
  });

  it('switches between month, week and day without losing the anchor day', async () => {
    fake({ entries: [entry()] });
    at(<Calendar />);
    await screen.findByText('التقويم');
    await userEvent.click(screen.getByRole('button', { name: 'أسبوع' }));
    expect(screen.getByRole('button', { name: 'أسبوع' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'يوم' }));
    expect(await screen.findByText('اجتماع الوحدة')).toBeInTheDocument();
  });

  it('says «و1 كمان» rather than gluing a number to a word when a day is full', async () => {
    const many = [
      entry({ id: 'c-1', titleAr: 'الأول' }),
      entry({ id: 'c-2', titleAr: 'التاني', startsAt: cairoWallToUtc(`${today}T09:00`), endsAt: cairoWallToUtc(`${today}T10:00`) }),
      entry({ id: 'c-3', titleAr: 'التالت', startsAt: cairoWallToUtc(`${addDays(today, 0)}T11:00`), endsAt: cairoWallToUtc(`${today}T12:00`) }),
    ];
    fake({ entries: many });
    at(<Calendar />);
    const grid = await screen.findByRole('grid');
    expect(within(grid).getByText('وواحد كمان')).toBeInTheDocument();
  });

  it('offers the kinds the database holds, so a fifth kind is a row and not a release', async () => {
    const { save } = fake({
      conflicts: [],
      kinds: [...KINDS, { code: 'camp', nameAr: 'معسكر', nameEn: 'Camp', isActive: true }],
    });
    at(<Calendar />);
    await screen.findByText('التقويم');
    await userEvent.click(screen.getByRole('button', { name: /موعد جديد/ }));
    const kind = screen.getByLabelText('النوع');
    const options = within(kind).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['اجتماع', 'نشاط', 'مناسبة', 'تدريب', 'معسكر']);
    await userEvent.selectOptions(kind, 'معسكر');
    await userEvent.type(screen.getByLabelText('العنوان'), 'معسكر الصيف');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الموعد' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect((save.mock.calls[0] as unknown as [{ kind: string }])[0].kind).toBe('camp');
  });

  it('leaves out a kind that was switched off, and still names an entry recorded under it', async () => {
    fake({
      entries: [entry({ id: 'c-9', kind: 'training', titleAr: 'تدريب قديم', canManage: false })],
      kinds: KINDS.map((row) => (row.code === 'training' ? { ...row, isActive: false } : row)),
    });
    at(<Calendar />);
    await screen.findByText('التقويم');
    // The entry keeps its name in the day list even though the form no longer offers the kind.
    await userEvent.click(screen.getByRole('button', { name: 'يوم' }));
    expect(await screen.findByText('تدريب قديم')).toBeInTheDocument();
    expect(screen.getByText('تدريب')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /موعد جديد/ }));
    const options = within(screen.getByLabelText('النوع')).getAllByRole('option').map((option) => option.textContent);
    expect(options).not.toContain('تدريب');
  });

  it('says how many moments a save clashes with, in the right Arabic form', async () => {
    // The server refuses with a count when a clash arrives between the preview and the write; the sentence pluralises.
    const { save } = fake({
      conflicts: [],
      write: { ok: false, problem: { code: 'conflict', params: { count: '2', kinds: 'unit,place' } } },
    });
    at(<Calendar />);
    await screen.findByText('التقويم');
    await userEvent.click(screen.getByRole('button', { name: /موعد جديد/ }));
    await userEvent.type(screen.getByLabelText('العنوان'), 'تدريب');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الموعد' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const banner = await screen.findByRole('alert');
    // Two, so the dual form — not «2 موعد» and not the bare count.
    expect(banner).toHaveTextContent('موعدين');
    expect(banner).toHaveTextContent('نفس الفرقة');
  });

  it('asks for the cancellation in its own dialog, not a browser prompt', async () => {
    const { cancel } = fake({ entries: [entry({ id: 'c-2', titleAr: 'حفل التكريم', source: 'manual', canManage: true })] });
    const prompt = vi.spyOn(window, 'prompt');
    at(<Calendar />);
    await screen.findByText('التقويم');
    await userEvent.click(screen.getByRole('button', { name: 'يوم' }));
    await userEvent.click(await screen.findByRole('button', { name: 'إلغاء الموعد' }));

    // A dialog inside the page: titled, and saying which moment it is about.
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('إلغاء الموعد');
    expect(dialog).toHaveTextContent('حفل التكريم');
    // Nothing has been sent yet: the dialog is a question, not an action.
    expect(cancel).not.toHaveBeenCalled();
    expect(prompt).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText('سبب الإلغاء (اختياري)'), 'اتأجل');
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الإلغاء' }));
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('c-2', 'اتأجل'));
    expect(await screen.findByText(/الموعد اتلغى/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(prompt).not.toHaveBeenCalled();
    prompt.mockRestore();
  });

  it('goes back without cancelling anything', async () => {
    const { cancel } = fake({ entries: [entry({ id: 'c-3', titleAr: 'معسكر الأشبال', source: 'manual', canManage: true })] });
    at(<Calendar />);
    await screen.findByText('التقويم');
    await userEvent.click(screen.getByRole('button', { name: 'يوم' }));
    await userEvent.click(await screen.findByRole('button', { name: 'إلغاء الموعد' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'رجوع' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(cancel).not.toHaveBeenCalled();
  });
});
