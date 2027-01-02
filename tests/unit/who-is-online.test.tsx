import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { initI18n } from '../../src/app/i18n';
import { WhoIsOnline } from '../../src/app/components/WhoIsOnline';
import { setPresenceRepository, type OnlinePerson, type PresenceRepository } from '../../src/core/presence';

/**
 * «مين فاتح السيستم».
 *
 * What is checked is what the card would otherwise get wrong quietly: an empty answer reads as "the office is quiet",
 * not as a zero; a refusal is a sentence, not an empty list that looks like nobody is working; and the row carries the
 * three things a reader needs — who, what role, and how long ago.
 */

const person = (over: Partial<OnlinePerson> = {}): OnlinePerson => ({
  userId: 'u-1', fullName: 'مصطفى عاطف', roles: ['config_admin'],
  lastSeenAt: '2027-01-02T05:00:00Z', sessionStartedAt: '2027-01-02T04:20:00Z', minutesAgo: 1, ...over,
});

function fake(result: Awaited<ReturnType<PresenceRepository['online']>>) {
  const repo: PresenceRepository = {
    isConfigured: true,
    touch: vi.fn(async () => true),
    online: vi.fn(async () => result),
  };
  setPresenceRepository(repo);
  return repo;
}

beforeAll(async () => { await initI18n(); });
afterEach(() => { setPresenceRepository(null); vi.clearAllMocks(); });

describe('who is online', () => {
  it('lists a person with the role and how long ago he was seen', async () => {
    fake({ ok: true, data: [person()] });
    render(<WhoIsOnline />);
    await waitFor(() => expect(screen.getByText('مصطفى عاطف')).toBeTruthy());
    expect(screen.getByText('مؤسس')).toBeTruthy();
    // The Arabic plural rule picks the `_one` form for a single minute, and that form does not repeat the number.
    expect(screen.getByText(/من دقيقة/)).toBeTruthy();
  });

  it('says the office is quiet rather than showing a zero', async () => {
    fake({ ok: true, data: [] });
    render(<WhoIsOnline />);
    await waitFor(() => expect(screen.getByText(/مفيش حد تاني فاتح السيستم/)).toBeTruthy());
  });

  it('writes the refusal instead of an empty list', async () => {
    fake({ ok: false, reason: 'forbidden' });
    render(<WhoIsOnline />);
    await waitFor(() => expect(screen.getByText(/مش من حقه يشوف/)).toBeTruthy());
  });
});
