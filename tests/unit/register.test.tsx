import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MeetingRegister } from '../../src/app/pages/MeetingRegister';
import {
  setAttendanceRepository,
  type AttendanceRepository,
  type AttendanceState,
  type MeetingRow,
  type RegisterRow,
} from '../../src/core/attendance';

/**
 * The register screen, and the thing that matters most about it: it only says the register was saved when the server
 * said so, with the numbers the server returned. A failed save keeps the work on the screen; a save with no answer
 * says the outcome is unknown instead of guessing.
 */

const started = (overrides: Partial<MeetingRow> = {}): MeetingRow => ({
  meetingId: 'm-1',
  unitId: 'u-1',
  unitNameAr: 'وحدة الكشافة',
  titleAr: 'اجتماع الوحدة',
  startsAt: '2027-03-05T16:37:00.000Z',
  endsAt: null,
  place: 'مقر المجموعة',
  memberCount: 12,
  recordedCount: 0,
  canRecord: true,
  isRecorded: false,
  ...overrides,
});

const NAMES = ['أحمد علي', 'محمود سيد', 'يوسف حسن'];

const registerRows = (saved: Record<string, AttendanceState>, corrected: Set<string>): RegisterRow[] =>
  NAMES.map((name, index) => {
    const memberId = `mb-${index + 1}`;
    return {
      memberId,
      scoutCode: `AS-000${index + 1}`,
      name,
      state: saved[memberId] ?? null,
      reason: null,
      corrected: corrected.has(memberId),
    };
  });

interface Fake {
  repo: AttendanceRepository;
  record: ReturnType<typeof vi.fn>;
  register: ReturnType<typeof vi.fn>;
}

function fake(options: {
  meeting?: Partial<MeetingRow>;
  saved?: Record<string, AttendanceState>;
  write?: Awaited<ReturnType<AttendanceRepository['record']>>;
  afterWrite?: Record<string, AttendanceState>;
  correctedAfterWrite?: string[];
} = {}): Fake {
  const meeting = started(options.meeting);
  const write = options.write ?? { ok: true as const, written: 1, corrected: 0 };
  let saved = options.saved ?? {};
  const corrected = new Set<string>();
  const register = vi.fn(async () => ({ ok: true as const, data: registerRows(saved, corrected) }));
  const record = vi.fn(async () => {
    if (write.ok && options.afterWrite) {
      saved = { ...saved, ...options.afterWrite };
      for (const id of options.correctedAfterWrite ?? []) corrected.add(id);
    }
    return write;
  });
  const repo: AttendanceRepository = {
    isConfigured: true,
    units: async () => ({ ok: true as const, data: [{ id: 'u-1', nameAr: 'وحدة الكشافة' }] }),
    meetings: async () => ({ ok: true as const, data: [meeting] }),
    register,
    createMeeting: async () => ({ ok: true as const, id: 'm-2' }),
    record,
    recordBatch: async () => ({ ok: true as const, written: 0, outcome: 'applied' as const }),
  };
  return { repo, record, register };
}

const open = () =>
  render(
    <MemoryRouter initialEntries={['/leader/attendance?meeting=m-1']}>
      <MeetingRegister />
    </MemoryRouter>,
  );

const rowGroup = async (name: string) => within(await screen.findByRole('group', { name: `حالة ${name}` }));

afterEach(() => setAttendanceRepository(null));

describe('the attendance register', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('sends only the rows whose state changed, and reports what the server wrote', async () => {
    const { repo, record, register } = fake();
    setAttendanceRepository(repo);
    open();
    const group = await rowGroup('أحمد علي');
    await userEvent.click(group.getByRole('button', { name: 'غايب' }));
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الكشف' }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1));
    expect(record).toHaveBeenCalledWith('m-1', [{ memberId: 'mb-1', state: 'absent', reason: null }]);
    // The numbers on the screen are the server's answer, not the screen's own arithmetic.
    expect(await screen.findByText('صف واحد اتكتب')).toBeInTheDocument();
    expect(screen.getByText('مفيش تصحيح')).toBeInTheDocument();
    expect(screen.queryByText('السيرفر ردّ إنه حفظ:')).toBeNull();
    // The rows come back from the server after a save, so the screen shows what is stored.
    await waitFor(() => expect(register).toHaveBeenCalledTimes(2));
  });

  it('keeps the work on the screen and says nothing was saved when the server refuses', async () => {
    const { repo } = fake({ write: { ok: false, reason: 'forbidden' } });
    setAttendanceRepository(repo);
    open();
    const group = await rowGroup('أحمد علي');
    await userEvent.click(group.getByRole('button', { name: 'غايب' }));
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الكشف' }));
    expect(await screen.findByText('مش مسموح تسجّل حضور الوحدة دي.')).toBeInTheDocument();
    expect(screen.queryByText('السيرفر ردّ إنه حفظ:')).toBeNull();
    // The choice is still there: a refused save must not look like a lost edit.
    expect(group.getByRole('button', { name: 'غايب' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps a register the network did not answer for, and says it is waiting rather than saved', async () => {
    const { repo } = fake({ write: { ok: false, reason: 'unknown' } });
    setAttendanceRepository(repo);
    open();
    const group = await rowGroup('أحمد علي');
    await userEvent.click(group.getByRole('button', { name: 'حاضر' }));
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الكشف' }));
    // The register is not thrown away and it is not called saved: it goes to the device's queue (B-11, 0130) and the
    // screen says it is waiting for the server.
    expect(await screen.findByText('الكشف محفوظ على الجهاز')).toBeInTheDocument();
    expect(screen.queryByText('السيرفر ردّ إنه حفظ:')).toBeNull();
  });

  it('refuses to open the register before the meeting starts, and says why', async () => {
    const { repo } = fake({ meeting: { canRecord: false, startsAt: '2027-12-05T16:37:00.000Z' } });
    setAttendanceRepository(repo);
    open();
    const group = await rowGroup('أحمد علي');
    expect(group.getByRole('button', { name: 'حاضر' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'احفظ الكشف' })).toBeDisabled();
    expect(screen.getByText('التسجيل بيفتح مع بداية الاجتماع. الكشف بيتقرا بس دلوقتي.')).toBeInTheDocument();
  });

  it('counts what is recorded, what is left, and what is unsaved, in the counters Arabic uses', async () => {
    const { repo } = fake({ saved: { 'mb-1': 'present', 'mb-2': 'present' } });
    setAttendanceRepository(repo);
    open();
    expect(await screen.findByText('3 أعضاء')).toBeInTheDocument();
    expect(screen.getByText('اتنين مسجّلين')).toBeInTheDocument();
    expect(screen.getByText('باقي واحد')).toBeInTheDocument();
    const group = await rowGroup('يوسف حسن');
    await userEvent.click(group.getByRole('button', { name: 'متأخر' }));
    expect(screen.getByText('تغيير واحد لسه متحفظش')).toBeInTheDocument();
  });

  it('asks for a reason only when the member was not there', async () => {
    const { repo } = fake({ saved: { 'mb-1': 'present', 'mb-2': 'late' } });
    setAttendanceRepository(repo);
    open();
    const present = await rowGroup('أحمد علي');
    // «حاضر» is pressed, and there is no reason box under it: a finished row must not look unfinished.
    expect(present.getByRole('button', { name: 'حاضر' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText('سبب أحمد علي')).toBeNull();
    // «متأخر» carries one, because it is a member who was not there on time.
    expect(screen.getByLabelText('سبب محمود سيد')).toBeInTheDocument();
    // Choosing «غايب» brings the box, and choosing «حاضر» takes it away again.
    await userEvent.click(present.getByRole('button', { name: 'غايب' }));
    expect(screen.getByLabelText('سبب أحمد علي')).toBeInTheDocument();
    await userEvent.click(present.getByRole('button', { name: 'حاضر' }));
    expect(screen.queryByLabelText('سبب أحمد علي')).toBeNull();
  });

  it('keeps the save button in the bar, and the explaining sentence outside it', async () => {
    const { repo } = fake();
    setAttendanceRepository(repo);
    open();
    const bar = await waitFor(() => {
      const element = document.querySelector('.rg-savebar');
      expect(element).not.toBeNull();
      return element as HTMLElement;
    });
    // The bar holds the two actions and nothing else. A sentence in it is what pushed the save button off a phone.
    expect(bar.children).toHaveLength(2);
    const save = within(bar).getByRole('button', { name: 'احفظ الكشف' });
    expect(save).toHaveClass('rg-savebar__save');
    expect(within(bar).getByRole('button', { name: 'الكل حاضر' })).toBeInTheDocument();
    // With nothing pending the screen says nothing about pending changes: the count above already carries the register,
    // and the sentence that used to sit here told the reader to press a state to begin.
    expect(screen.queryByText('مفيش تغيير لسه — اضغط حالة عشان تبدأ')).not.toBeInTheDocument();
    expect(bar.textContent).not.toContain('مفيش تغيير');
  });

  it('shows the corrected mark a row carries once it is read back', async () => {
    const { repo } = fake({
      saved: { 'mb-1': 'present' },
      write: { ok: true, written: 0, corrected: 1 },
      afterWrite: { 'mb-1': 'absent' },
      correctedAfterWrite: ['mb-1'],
    });
    setAttendanceRepository(repo);
    open();
    const group = await rowGroup('أحمد علي');
    await userEvent.click(group.getByRole('button', { name: 'غايب' }));
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الكشف' }));
    expect(await screen.findByText('تصحيح واحد')).toBeInTheDocument();
    expect(await screen.findByText('متصحّح')).toBeInTheDocument();
  });
});

/**
 * The bar's layout, which jsdom cannot measure: it does no layout, so every element reports the same size and a button
 * pushed off the screen looks fine. What can be checked here are the rules that keep it on screen — the stylesheet is
 * the evidence, and the rendered measurement is taken in the browser and recorded in TEST_REPORT.md.
 */
describe('the save bar stylesheet', () => {
  const css = readFileSync('src/app/pages/meeting-register.css', 'utf8');

  it('keeps the bar in the flow, so it never floats over a card', () => {
    // It used to be sticky to the bottom of the screen, with a phone offset so the shell's own bar could not hide it.
    // The owner asked for the register as cards and the preparation sheet's bar was moved into the flow for the same
    // complaint; two save bars that behave differently read as two products. Measured in the browser at 390 and 1280:
    // in the flow, no card covered at the bottom of the list.
    expect(css).not.toMatch(/\.rg-savebar\s*\{[^}]*position:\s*sticky/);
    expect(css).not.toMatch(/\.rg-savebar\s*\{[^}]*position:\s*fixed/);
  });

  it('gives the save button the width that is left, and a size a thumb can hit', () => {
    expect(css).toMatch(/\.rg-savebar__save\s*\{[^}]*flex:\s*1 1 160px/);
    expect(css).toMatch(/\.rg-savebar \.as-btn\s*\{[^}]*min-height:\s*40px/);
  });

  it('carries no phone offset any more, because there is nothing to offset from', () => {
    expect(css).not.toMatch(/\.rg-savebar\s*\{[^}]*bottom:\s*calc\(64px/);
  });

  it('keeps the bar on one line on a phone, so nothing wraps out of view', () => {
    expect(css).toMatch(/@media \(max-width: 700px\)\s*\{[\s\S]*?\.rg-savebar\s*\{\s*flex-wrap:\s*nowrap/);
    expect(css).toMatch(/@media \(max-width: 700px\)\s*\{[\s\S]*?\.rg-savebar__save\s*\{\s*flex:\s*1 1 auto/);
  });
});
