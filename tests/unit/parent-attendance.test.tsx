import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { formatNumber } from '../../src/core/format';
import { ParentAttendance } from '../../src/app/pages/ParentAttendance';
import {
  setGuardianAttendanceRepository,
  type GuardianAttendanceRepository,
  type GuardianChild,
} from '../../src/core/attendance/guardian';

/**
 * The parent's attendance screen.
 *
 * The three cases that matter are the ones a summary gets wrong quietly: a child with no meetings yet must not read as
 * 0%, a meeting nobody recorded must not be counted as an absence, and an account that is not a guardian must be told
 * so instead of shown an empty list that looks like "your child has no attendance".
 */

const child = (overrides: Partial<GuardianChild> = {}): GuardianChild => ({
  memberId: 'mb-1',
  scoutCode: 'AS-2026-0142',
  name: 'أحمد علي',
  unitNameAr: 'فرقة الفهود',
  relation: 'father',
  isPrimary: true,
  meetings: 10,
  attended: 8,
  absent: 1,
  excused: 1,
  late: 0,
  ratePercent: 80,
  monthMeetings: 3,
  monthAbsent: 1,
  lastMeetings: [],
  ...overrides,
});

function fake(overrides: {
  children?: GuardianChild[];
  summary?: Awaited<ReturnType<GuardianAttendanceRepository['summary']>>;
  childDetail?: Awaited<ReturnType<GuardianAttendanceRepository['child']>>;
} = {}) {
  const repo: GuardianAttendanceRepository = {
    isConfigured: true,
    summary: vi.fn(async () => overrides.summary ?? { ok: true as const, data: overrides.children ?? [child()] }),
    child: vi.fn(async () => overrides.childDetail ?? {
      ok: true as const,
      data: { memberId: 'mb-1', name: 'أحمد علي', scoutCode: 'AS-2026-0142', unitNameAr: 'فرقة الفهود', meetings: [] },
    }),
  };
  setGuardianAttendanceRepository(repo);
  return repo;
}

const renderPage = () =>
  render(
    <MemoryRouter>
      <ParentAttendance />
    </MemoryRouter>,
  );

beforeAll(async () => {
  await initI18n();
});

afterEach(() => {
  setGuardianAttendanceRepository(null);
});

describe('the parent attendance screen', () => {
  it('shows the rate and the sentence the parent came for', async () => {
    fake({ children: [child({ ratePercent: 80, attended: 8, meetings: 10 })] });
    renderPage();
    await waitFor(() => expect(screen.getByText('أحمد علي')).toBeTruthy());
    // The digits are the locale's, not the test's: the assertion asks the formatter what it renders rather than
    // hardcoding a numeral shape the app may change.
    expect(screen.getByText(`${formatNumber(80)}٪`)).toBeTruthy();
    expect(screen.getByText(new RegExp(`حضر ${formatNumber(8)} من ${formatNumber(10)} اجتماع`))).toBeTruthy();
  });

  it('shows an unknown rate as a dash, never as zero, when the unit has held no meeting', async () => {
    fake({ children: [child({ ratePercent: null, meetings: 0, attended: 0, monthAbsent: 0 })] });
    renderPage();
    await waitFor(() => expect(screen.getByText('أحمد علي')).toBeTruthy());
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('0٪')).toBeNull();
    expect(screen.getByText(/مافيش اجتماعات لسه/)).toBeTruthy();
  });

  it('names the absences this month only when there are some', async () => {
    fake({ children: [child({ monthAbsent: 2 })] });
    renderPage();
    await waitFor(() => expect(screen.getByText(new RegExp(`الشهر ده: ${formatNumber(2)} غياب`))).toBeTruthy());
  });

  it('opens one child and lists the meetings, with an unrecorded one named as unrecorded', async () => {
    const repo = fake({
      childDetail: {
        ok: true,
        data: {
          memberId: 'mb-1',
          name: 'أحمد علي',
          scoutCode: 'AS-2026-0142',
          unitNameAr: 'فرقة الفهود',
          meetings: [
            { meetingId: 'mt-1', titleAr: 'اجتماع الوحدة', startsAt: '2026-12-20T16:00:00Z', state: 'absent', reason: 'مرض' },
            { meetingId: 'mt-2', titleAr: 'يوم الخدمة', startsAt: '2026-12-13T16:00:00Z', state: 'not_recorded', reason: null },
          ],
        },
      },
    });
    renderPage();
    await waitFor(() => expect(screen.getByText('أحمد علي')).toBeTruthy());
    await userEvent.click(screen.getByRole('button', { name: /شوف الاجتماعات/ }));
    await waitFor(() => expect(repo.child).toHaveBeenCalledWith('mb-1', 20));
    expect(await screen.findByText('مش مسجّل')).toBeTruthy();
    expect(screen.getByText('غايب')).toBeTruthy();
    expect(screen.getByText('اجتماع الوحدة')).toBeTruthy();
  });

  it('tells an account that is not a guardian why it sees nothing', async () => {
    fake({ summary: { ok: false, reason: 'forbidden', messageKey: 'parentAttendance.states.forbidden' } });
    renderPage();
    await waitFor(() => expect(screen.getByText('الحساب ده مش مربوط كولي أمر بأي ابن.')).toBeTruthy());
  });

  it('shows an empty state that says the link is the administration’s job', async () => {
    fake({ children: [] });
    renderPage();
    await waitFor(() => expect(screen.getByText('مفيش أبناء مربوطين بحسابك')).toBeTruthy());
  });
});
