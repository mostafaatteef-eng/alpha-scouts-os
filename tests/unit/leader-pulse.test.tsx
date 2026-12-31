import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { LeaderPulse } from '../../src/app/components/LeaderPulse';
import { setLeadershipRepository, type LeadershipRepository, type MonthlyCompetitionData } from '../../src/core/leadership';

const month: MonthlyCompetitionData = {
  month: '2026-12',
  from: '2026-12-01',
  to: '2026-12-31',
  weighting: 'equal weights over the four criteria that have a source',
  scored: ['commitment', 'planning', 'execution', 'variety'],
  unscored: [
    { key: 'satisfaction', reason: 'nothing asks a member to evaluate a meeting' },
    { key: 'impact', reason: 'nothing records what a member gained' },
  ],
  candidates: 3,
  ranking: [
    {
      leader: 'p-1',
      nameAr: 'يوسف سامي',
      score: 71,
      meetings: 5,
      reported: 4,
      criteria: { commitment: 80, planning: 100, execution: 60, variety: 44 },
    },
  ],
};

const repository = (result: Awaited<ReturnType<LeadershipRepository['monthlyCompetition']>>): LeadershipRepository => ({
  isConfigured: true,
  challengeBank: async () => ({ ok: false, reason: 'error', messageKey: 'leadership.states.error' }),
  monthlyCompetition: async () => result,
});

const renderBlock = () =>
  render(
    <MemoryRouter>
      <LeaderPulse />
    </MemoryRouter>,
  );

afterEach(() => setLeadershipRepository(null));

describe('the leader block on the dashboard', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('shows the month leader with the four numbers behind the score', async () => {
    setLeadershipRepository(repository({ ok: true, data: month }));
    renderBlock();
    expect(await screen.findByTestId('leader-pulse-body')).toBeInTheDocument();
    expect(screen.getByText('يوسف سامي')).toBeInTheDocument();
    expect(screen.getByText(/71/)).toBeInTheDocument();
    // The two criteria with no source are named, so four of six is never read as a complete judgement.
    expect(screen.getByTestId('leader-pulse-unscored').textContent).toContain('رضا الأفراد');
    expect(screen.getByTestId('leader-pulse-unscored').textContent).toContain('قياس الأثر');
  });

  it('an empty month says why nobody competed, instead of showing a zero', async () => {
    setLeadershipRepository(repository({ ok: true, data: { ...month, candidates: 0, ranking: [] } }));
    renderBlock();
    expect(await screen.findByTestId('leader-pulse-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('leader-pulse-body')).toBeNull();
  });

  it('a failed read leaves a sentence, not an empty block', async () => {
    setLeadershipRepository(repository({ ok: false, reason: 'error', messageKey: 'leadership.states.error' }));
    renderBlock();
    expect(await screen.findByTestId('leader-pulse-failed')).toBeInTheDocument();
  });
});
