import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { PromiseLaw } from '../../src/app/pages/PromiseLaw';
import { setContentRepository, type ContentRepository } from '../../src/core/content';

/**
 * «الوعد والقانون» must end too.
 *
 * The screen already races its reads against a watchdog, so a read that never settles becomes a failure. What it did
 * not survive was a read that throws while the array is being built - `repo.capabilities()` runs outside
 * `allSettled`, so a synchronous throw rejected `load()` and the effect swallowed it, leaving «جارٍ تحميل السجل…» up.
 * The same shape sat in `act()`: `setBusy(null)` lived on the success path, so a write that threw left the row busy
 * with nothing said.
 */

const answer = <T,>(value: T) => ({ ok: true as const, data: value });

const repository = (board: () => Promise<unknown>): ContentRepository => ({
  isConfigured: true,
  capabilities: async () => answer({ view: true, manage: true, submit: false, review: true, approve: true, admin: true }),
  board,
}) as unknown as ContentRepository;

beforeAll(async () => { await initI18n(); });
afterEach(() => { setContentRepository(null); });

describe('the promise and law screen always leaves loading', () => {
  it('says the read failed when the read throws before it becomes a promise', async () => {
    setContentRepository(repository(() => { throw new Error('client not built'); }));
    render(<MemoryRouter><PromiseLaw /></MemoryRouter>);
    await waitFor(() => expect(screen.queryByText('جارٍ تحميل السجل…')).toBeNull());
    expect(screen.getByText('تعذّر تحميل السجل.')).toBeTruthy();
  });

  it('says what the repository answered when it answers a failure', async () => {
    setContentRepository(repository(async () => ({ ok: false, reason: 'forbidden', messageKey: 'content.states.forbidden' })));
    render(<MemoryRouter><PromiseLaw /></MemoryRouter>);
    await waitFor(() => expect(screen.queryByText('جارٍ تحميل السجل…')).toBeNull());
  });
  it('explains an empty board instead of drawing four empty boxes', async () => {
    setContentRepository(repository(async () => answer({ texts: [], uncoveredStages: [], stages: [] })));
    render(<MemoryRouter><PromiseLaw /></MemoryRouter>);
    await waitFor(() => expect(screen.queryByText('جارٍ تحميل السجل…')).toBeNull());
    expect(screen.getByText('مفيش محتوى مكتوب بعد')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /حفظ/ })).toBeNull();
  });
});
