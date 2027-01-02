import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { LeaderDashboard } from '../../src/app/pages/leader/Dashboard';
import {
  setLeaderDashboardRepository,
  type LeaderUnit,
} from '../../src/core/leader/dashboard';

/**
 * The leader's figures.
 *
 * Two things held down here, both of which the screen could get wrong without any test noticing otherwise: a rate the
 * database could not compute must read as a dash and never as 0%, and an account with no unit must get the sentence
 * that tells them who to ask rather than an empty page or an error.
 */
beforeAll(async () => {
  await initI18n('ar');
});

const unit = (over: Partial<LeaderUnit> = {}): LeaderUnit => ({
  unitId: 'u-1',
  unitCode: 'UA',
  unitNameAr: 'فرقة أ',
  membersActive: 24,
  lastMeeting: {
    meetingId: 'm-1',
    titleAr: 'اجتماع أسبوعي',
    startsAt: '2026-12-20T16:00:00Z',
    attended: 18,
    expected: 24,
    rate: 75,
    place: null,
  },
  rate6: 80,
  badgesMonth: 3,
  pending: { badges: 2, service: 1 },
  nextMeeting: {
    meetingId: 'm-2',
    titleAr: 'اجتماع قادم',
    startsAt: '2026-12-30T16:00:00Z',
    attended: null,
    expected: null,
    rate: null,
    place: 'المقر',
  },
  needsFollowUp: [
    { memberId: 'mem-1', name: 'يوسف الشريف', scoutCode: 'AS-1', absentLast: true, rate6: 40 },
  ],
  ...over,
});

const renderDash = () =>
  render(
    <MemoryRouter>
      <LeaderDashboard />
    </MemoryRouter>,
  );

describe('the leader dashboard', () => {
  it('draws the unit figures from the read', async () => {
    setLeaderDashboardRepository({ isConfigured: true, load: async () => ({ ok: true as const, data: [unit()] }) });
    renderDash();
    expect(await screen.findByText('فرقة أ')).toBeInTheDocument();
    expect(screen.getByText('24')).toBeInTheDocument();
    expect(screen.getByText('75٪')).toBeInTheDocument();
    expect(screen.getByText('80٪')).toBeInTheDocument();
  });

  it('says nothing is waiting when nothing is pending, rather than drawing an empty list', async () => {
    setLeaderDashboardRepository({
      isConfigured: true,
      load: async () => ({ ok: true as const, data: [unit({ pending: { badges: 0, service: 0 } })] }),
    });
    renderDash();
    expect(await screen.findByText(/مفيش حاجة مستنية قرارك/)).toBeInTheDocument();
  });

  it('names what is waiting, with a way to it', async () => {
    setLeaderDashboardRepository({ isConfigured: true, load: async () => ({ ok: true as const, data: [unit()] }) });
    renderDash();
    const badges = await screen.findByText(/شارة مستنية اعتماد/);
    expect(badges.closest('a')).toHaveAttribute('href', '/leader/badges');
    expect(screen.getByText(/ساعات خدمة مستنية قرار/).closest('a')).toHaveAttribute('href', '/leader/service');
  });

  it('shows a dash, not zero, when the unit has held no meeting', async () => {
    setLeaderDashboardRepository({
      isConfigured: true,
      load: async () => ({ ok: true as const, data: [unit({ lastMeeting: null, rate6: null })] }),
    });
    renderDash();
    await screen.findByText('فرقة أ');
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText('0٪')).not.toBeInTheDocument();
  });

  it('offers the register for the next meeting, and says so', async () => {
    setLeaderDashboardRepository({ isConfigured: true, load: async () => ({ ok: true as const, data: [unit()] }) });
    renderDash();
    // The button opens the register, so it says «افتح كشف الحضور»: «تحضير الاجتماع» is the preparation sheet, which is a
    // different screen (2027-01-02).
    expect(await screen.findByText('افتح كشف الحضور')).toBeInTheDocument();
    expect(screen.getByText('افتح كشف الحضور').closest('a')).toHaveAttribute('href', '/leader/attendance');
  });

  it('tells an account with no unit who to ask', async () => {
    setLeaderDashboardRepository({ isConfigured: true, load: async () => ({ ok: true as const, data: [] }) });
    renderDash();
    expect(await screen.findByText(/مفيش وحدة مسندة لك/)).toBeInTheDocument();
  });

  it('draws nothing at all when the read fails, so the meeting list below is not covered by an error', async () => {
    setLeaderDashboardRepository({
      isConfigured: true,
      load: async () => ({ ok: false as const, reason: 'error' as const, messageKey: 'leaderCentre.states.error' }),
    });
    const { container } = renderDash();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(container.querySelector('.ld-units')).toBeNull();
    expect(container.querySelector('.ld-empty')).toBeNull();
  });
});
