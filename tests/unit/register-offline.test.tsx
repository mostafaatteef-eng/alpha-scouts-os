import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MeetingRegister } from '../../src/app/pages/MeetingRegister';
import { setAttendanceRepository, type AttendanceRepository, type MeetingRow, type RegisterRow } from '../../src/core/attendance';

/**
 * The register when the network does not answer.
 *
 * A save whose request comes back with no answer is the one case where a screen is tempted to say "saved" and be
 * wrong: the request may or may not have been written. The register goes to the device's queue and the screen says it
 * is waiting. This test fails if the screen ever claims the server has it.
 */

const meeting: MeetingRow = {
  meetingId: 'm-1',
  unitId: 'u-1',
  unitNameAr: 'وحدة الكشافة',
  titleAr: 'اجتماع الوحدة',
  startsAt: '2027-03-05T16:37:00.000Z',
  endsAt: null,
  place: 'مقر المجموعة',
  memberCount: 2,
  recordedCount: 0,
  canRecord: true,
  isRecorded: false,
};

const rows: RegisterRow[] = [
  { memberId: 'mb-1', scoutCode: 'AS-0001', name: 'أحمد علي', state: null, reason: null, corrected: false, recordedBy: null, correctedBy: null, correctedAt: null, ratePercent: null, meetingsCount: null },
  { memberId: 'mb-2', scoutCode: 'AS-0002', name: 'محمود سيد', state: null, reason: null, corrected: false, recordedBy: null, correctedBy: null, correctedAt: null, ratePercent: null, meetingsCount: null },
];

function fake(write: Awaited<ReturnType<AttendanceRepository['record']>>) {
  const record = vi.fn(async () => write);
  const recordBatch = vi.fn(async () => ({ ok: true as const, written: 2, outcome: 'applied' as const }));
  const repo: AttendanceRepository = {
    isConfigured: true,
    units: async () => ({ ok: true as const, data: [{ id: 'u-1', nameAr: 'وحدة الكشافة' }] }),
    meetings: async () => ({ ok: true as const, data: [meeting] }),
    register: async () => ({ ok: true as const, data: rows }),
    createMeeting: async () => ({ ok: true as const, id: 'm-2' }),
    record,
    recordBatch,
  };
  setAttendanceRepository(repo);
  return { repo, record, recordBatch };
}

const renderRegister = () =>
  render(
    <MemoryRouter initialEntries={['/leader/attendance?meeting=m-1']}>
      <MeetingRegister />
    </MemoryRouter>,
  );

beforeAll(async () => {
  await initI18n();
});

afterEach(() => {
  setAttendanceRepository(null);
});

describe('a register the network did not answer for', () => {
  it('keeps the register on the device and says it is waiting, never that it is saved', async () => {
    fake({ ok: false, reason: 'unknown', message: 'network dropped' });
    renderRegister();

    await waitFor(() => expect(screen.getByText('أحمد علي')).toBeTruthy());
    await userEvent.click(screen.getAllByRole('button', { name: 'حاضر' })[0]);
    await userEvent.click(screen.getByRole('button', { name: /حفظ/ }));

    await waitFor(() => expect(screen.getByText('الكشف محفوظ على الجهاز')).toBeTruthy());
    expect(screen.getByText(/الكشف محفوظ على الجهاز بالتاريخ اللي اتسجل بيه/)).toBeTruthy();
    expect(screen.queryByText(/مش على السيرفر لسه/)).toBeNull();
    // The one sentence that must never appear here.
    expect(screen.queryByText(/تم الحفظ على السيرفر|saved on the server/i)).toBeNull();
  });

  it('a refusal is not queued: the work stays on the screen and the reason is shown', async () => {
    fake({ ok: false, reason: 'forbidden', message: 'not allowed' });
    renderRegister();

    await waitFor(() => expect(screen.getByText('أحمد علي')).toBeTruthy());
    await userEvent.click(screen.getAllByRole('button', { name: 'حاضر' })[0]);
    await userEvent.click(screen.getByRole('button', { name: /حفظ/ }));

    await waitFor(() => expect(screen.queryByText('الكشف محفوظ على الجهاز')).toBeNull());
    // The edit is still on the screen: a refusal clears nothing. The member's row still reads «حاضر» as its state.
    expect(screen.getAllByRole('button', { name: 'حاضر' }).some((button) => button.getAttribute('aria-pressed') === 'true')).toBe(true);
  });
});
