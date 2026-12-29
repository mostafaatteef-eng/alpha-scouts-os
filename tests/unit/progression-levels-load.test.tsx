import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ProgressionLevels } from '../../src/app/pages/ProgressionLevels';
import { setContentRepository, type ContentRepository } from '../../src/core/content';

/**
 * The levels screen must end, whatever the reads do.
 *
 * The owner filmed it on 2026-12-29: «مستويات التقدم» sat on «جارٍ تحميل السجل…» and never moved. The repository
 * promises never to throw, so the screen's bare `await` looked safe - but a throw from anywhere around those calls
 * (the client factory, a mapping, a session that is gone) rejected `load()`, and the effect's `void load()` swallowed
 * it. The state stayed `loading`, which tells the admin the data is still coming when it is not. Both endings are
 * pinned here: a rejection and an answered failure each reach a state the screen can draw.
 */

const answer = <T,>(value: T) => ({ ok: true as const, data: value });

const repository = (progression: () => Promise<unknown>): ContentRepository => ({
  isConfigured: true,
  capabilities: async () => answer({ view: true, manage: true, submit: false, review: true, approve: true, admin: true }),
  progression,
  references: async () => answer([]),
}) as unknown as ContentRepository;

const draw = () => render(<MemoryRouter><ProgressionLevels /></MemoryRouter>);

beforeAll(async () => { await initI18n(); });
afterEach(() => { setContentRepository(null); });

describe('the progression levels screen always leaves loading', () => {
  it('says the read failed when the read throws', async () => {
    setContentRepository(repository(async () => { throw new Error('network down'); }));
    draw();
    await waitFor(() => expect(screen.queryByText('جارٍ تحميل السجل…')).toBeNull());
    expect(screen.getByText('تعذّر تحميل السجل.')).toBeTruthy();
  });

  it('says what the repository answered when it answers a failure', async () => {
    setContentRepository(repository(async () => ({ ok: false, reason: 'forbidden', messageKey: 'content.states.forbidden' })));
    draw();
    await waitFor(() => expect(screen.queryByText('جارٍ تحميل السجل…')).toBeNull());
    expect(screen.queryByText('تعذّر تحميل السجل.')).toBeNull();
  });

  it('draws the empty grid it was given rather than staying on loading', async () => {
    setContentRepository(repository(async () => answer({ levels: [], cells: [], cellsTotal: 0, cellsApproved: 0 })));
    draw();
    await waitFor(() => expect(screen.queryByText('جارٍ تحميل السجل…')).toBeNull());
  });
});
