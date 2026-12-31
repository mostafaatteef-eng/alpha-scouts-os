import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Competition } from '../../src/app/pages/Competition';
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
  candidates: 1,
  ranking: [
    {
      leader: 'p-1',
      nameAr: 'يوسف سامي',
      score: 62.5,
      meetings: 4,
      reported: 3,
      criteria: { commitment: 75, planning: 100, execution: 50, variety: 25 },
    },
  ],
};

const repository = (result: Awaited<ReturnType<LeadershipRepository['monthlyCompetition']>>): LeadershipRepository => ({
  isConfigured: true,
  challengeBank: async () => ({ ok: false, reason: 'error', messageKey: 'leadership.states.error' }),
  monthlyCompetition: async () => result,
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <Competition />
    </MemoryRouter>,
  );

afterEach(() => setLeadershipRepository(null));

describe('the monthly competition', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('draws a loading state before the month is computed', () => {
    setLeadershipRepository(repository({ ok: true, data: month }));
    renderPage();
    expect(screen.getByTestId('competition-loading')).toBeInTheDocument();
  });

  it('ranks the leader with the four numbers behind the score', async () => {
    setLeadershipRepository(repository({ ok: true, data: month }));
    renderPage();
    expect(await screen.findByTestId('competition-ranking')).toBeInTheDocument();
    expect(screen.getByText(/يوسف سامي/)).toBeInTheDocument();
    expect(screen.getByText(/62\.5/)).toBeInTheDocument();
  });

  it('names the two criteria it could not score, with the reason', async () => {
    setLeadershipRepository(repository({ ok: true, data: month }));
    renderPage();
    const block = await screen.findByTestId('competition-unscored');
    expect(block.textContent).toContain('رضا الأفراد');
    expect(block.textContent).toContain('قياس الأثر');
    expect(block.textContent).toContain('nothing asks a member to evaluate a meeting');
  });

  it('prints the weighting, so equal weights are not read as the owner rule', async () => {
    setLeadershipRepository(repository({ ok: true, data: month }));
    renderPage();
    expect((await screen.findByTestId('competition-weighting')).textContent).toContain('equal weights');
  });

  it('a month with nobody in it says why, and a failed read is an error', async () => {
    setLeadershipRepository(repository({ ok: true, data: { ...month, candidates: 0, ranking: [] } }));
    const { unmount } = renderPage();
    expect(await screen.findByTestId('competition-empty')).toBeInTheDocument();
    unmount();
    setLeadershipRepository(repository({ ok: false, reason: 'forbidden', messageKey: 'leadership.states.forbidden' }));
    renderPage();
    expect(await screen.findByTestId('competition-error')).toBeInTheDocument();
  });
});
