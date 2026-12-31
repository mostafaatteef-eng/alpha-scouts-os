import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Challenges } from '../../src/app/pages/Challenges';
import { setLeadershipRepository, type ChallengeBankData, type LeadershipRepository } from '../../src/core/leadership';

const bank: ChallengeBankData = {
  period: { from: '2026-10-01', to: '2026-12-31' },
  grouping: 'the same text after trimming and collapsing spaces',
  entries: 4,
  challenges: [
    {
      challenge: 'الوقت ما كفاش',
      wording: 'الوقت ما كفاش',
      kind: 'part',
      occurrences: 3,
      meetings: 3,
      units: 1,
      leaders: 1,
      lastSeen: '2026-12-28',
      support: 'قاعة أوسع',
    },
  ],
};

const repository = (result: Awaited<ReturnType<LeadershipRepository['challengeBank']>>): LeadershipRepository => ({
  isConfigured: true,
  challengeBank: async () => result,
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <Challenges />
    </MemoryRouter>,
  );

afterEach(() => setLeadershipRepository(null));

describe('the repeated challenges bank', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('says it is reading before it has an answer', async () => {
    setLeadershipRepository(repository({ ok: true, data: bank }));
    renderPage();
    expect(screen.getByTestId('challenges-loading')).toBeInTheDocument();
  });

  it('shows the recurring challenge with its counts and the support asked for', async () => {
    setLeadershipRepository(repository({ ok: true, data: bank }));
    renderPage();
    expect(await screen.findByTestId('challenges-list')).toBeInTheDocument();
    expect(screen.getByText('الوقت ما كفاش')).toBeInTheDocument();
    expect(screen.getByText('قاعة أوسع')).toBeInTheDocument();
    // How it grouped is printed, so the reader knows the limit of the count.
    expect(screen.getByTestId('challenges-grouping').textContent).toContain('التجميع');
  });

  it('an empty period says why it is empty instead of showing nothing', async () => {
    setLeadershipRepository(repository({ ok: true, data: { ...bank, entries: 0, challenges: [] } }));
    renderPage();
    expect(await screen.findByTestId('challenges-empty')).toBeInTheDocument();
    expect(screen.getByText('مفيش تحديات مسجلة في الفترة دي')).toBeInTheDocument();
  });

  it('a failed read is an error with a way to retry, never an empty bank', async () => {
    setLeadershipRepository(repository({ ok: false, reason: 'error', messageKey: 'leadership.states.error' }));
    renderPage();
    expect(await screen.findByTestId('challenges-error')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'جرّب تاني' })).toBeInTheDocument();
    expect(screen.queryByTestId('challenges-empty')).toBeNull();
  });
});
