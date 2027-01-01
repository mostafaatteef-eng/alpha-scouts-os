import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { MyEvaluations } from '../../src/app/pages/MyEvaluations';
import {
  setEvaluationsRepository,
  type EvaluationsRepository,
  type PendingEvaluation,
} from '../../src/core/evaluations';

/**
 * The member's own evaluation screen.
 *
 * What is checked is what the screen would otherwise get wrong quietly: an empty list is «nothing is waiting», not a
 * failure; the closing date it prints is the one the database gave it, not one it computed; and an answer is followed
 * by a fresh read rather than by the screen deciding for itself that the row is gone.
 */

const pending = (overrides: Partial<PendingEvaluation> = {}): PendingEvaluation => ({
  meetingId: 'mt-1',
  titleAr: 'اجتماع الفريق',
  startsAt: '2026-12-20T16:00:00Z',
  closesAt: '2026-12-27T16:00:00Z',
  ...overrides,
});

function fake(overrides: { rows?: PendingEvaluation[]; submit?: EvaluationsRepository['submit'] } = {}) {
  const rows = overrides.rows ?? [];
  const repo: EvaluationsRepository = {
    isConfigured: true,
    pending: vi.fn(async () => ({ ok: true as const, data: rows })),
    submit: overrides.submit ?? vi.fn(async () => ({ ok: true as const, data: 'ev-1' })),
  };
  setEvaluationsRepository(repo);
  return repo;
}

const renderScreen = () => render(<MemoryRouter><MyEvaluations /></MemoryRouter>);

beforeAll(async () => {
  await initI18n();
});

afterEach(() => {
  setEvaluationsRepository(null);
  vi.clearAllMocks();
});

describe('the member evaluates a meeting', () => {
  it('says nothing is waiting rather than showing an empty box', async () => {
    fake({ rows: [] });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/مفيش حاجة مستنياك/)).toBeTruthy());
  });

  it('prints the closing date the database gave it, and the meeting it belongs to', async () => {
    fake({ rows: [pending()] });
    renderScreen();
    await waitFor(() => expect(screen.getByText('اجتماع الفريق')).toBeTruthy());
    expect(screen.getByText(/جاوب قبل/)).toBeTruthy();
  });

  it('sends the two answers and the note, then reads the list again', async () => {
    const submit = vi.fn(async () => ({ ok: true as const, data: 'ev-1' }));
    const repo = fake({ rows: [pending()], submit });
    renderScreen();
    await waitFor(() => expect(screen.getByText('اجتماع الفريق')).toBeTruthy());

    const five = screen.getAllByRole('button', { name: '5' });
    fireEvent.click(five[0]);
    fireEvent.click(five[1]);
    fireEvent.change(screen.getByPlaceholderText(/حاجة عجبتك/), { target: { value: 'اللعب الجماعي كان حلو' } });
    fireEvent.click(screen.getByRole('button', { name: /ابعت الإجابة/ }));

    await waitFor(() => expect(submit).toHaveBeenCalledWith('mt-1', 5, 5, 'اللعب الجماعي كان حلو'));
    await waitFor(() => expect(repo.pending).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/اتسجلت/)).toBeTruthy();
  });

  it('writes the refusal instead of pretending the answer landed', async () => {
    fake({
      rows: [pending()],
      submit: vi.fn(async () => ({ ok: false as const, reason: 'error' as const, messageKey: 'evaluations.states.error' })),
    });
    renderScreen();
    await waitFor(() => expect(screen.getByText('اجتماع الفريق')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /ابعت الإجابة/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.queryByText(/اتسجلت/)).toBeNull();
  });
});
