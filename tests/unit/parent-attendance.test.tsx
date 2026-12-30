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
import { setParentRepository, type ParentRepository } from '../../src/core/parent';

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
  status: 'active',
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

/**
 * The screen that lists the children (`/parent`) and this one must answer "is this account linked?" from the same
 * read. The stub is `my_children`, and the tests below drive the two answers apart on purpose.
 */
function fakeParent(linked: boolean) {
  const repo = {
    isConfigured: true,
    children: vi.fn(async () => ({ ok: true as const, data: { linked, children: [] } })),
    fees: vi.fn(async () => ({ ok: true as const, data: { linked, children: [], outstandingMinor: 0 } })),
  } as unknown as ParentRepository;
  setParentRepository(repo);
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
  setParentRepository(null);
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

  it('shows an empty state that says the link is the administration’s job, when the children read says unlinked', async () => {
    fake({ children: [] });
    fakeParent(false);
    renderPage();
    await waitFor(() => expect(screen.getByText('مفيش أبناء مربوطين بحسابك')).toBeTruthy());
  });

  it('never says "no children linked" when /parent says the account is linked', async () => {
    // The defect measured on production on 30 December: a withdrawn child was on /parent and this screen said the
    // account had no children. The link is not this screen's question, so its answer is not this screen's sentence.
    fake({ children: [] });
    const mine = fakeParent(true);
    renderPage();
    await waitFor(() => expect(screen.getByText('مفيش سجلات حضور')).toBeTruthy());
    expect(mine.children).toHaveBeenCalled();
    expect(screen.queryByText('مفيش أبناء مربوطين بحسابك')).toBeNull();
  });

  it('says nothing about the link when the children read does not answer', async () => {
    fake({ children: [] });
    setParentRepository(null); // unconfigured: the read fails, so the answer is unknown, not "unlinked"
    renderPage();
    await waitFor(() => expect(screen.getByText('مفيش سجلات حضور')).toBeTruthy());
    expect(screen.queryByText('مفيش أبناء مربوطين بحسابك')).toBeNull();
  });

  it('names the member’s own status beside the name', async () => {
    fake({ children: [child({ status: 'withdrawn', meetings: 0, ratePercent: null, attended: 0, monthAbsent: 0 })] });
    fakeParent(true);
    renderPage();
    await waitFor(() => expect(screen.getByText('منسحب')).toBeTruthy());
    expect(screen.getByText('أحمد علي')).toBeTruthy();
  });
});
