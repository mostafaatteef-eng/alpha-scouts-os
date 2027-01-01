import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { ContactRequests } from '../../src/app/pages/ContactRequests';
import { setContactRepository, type ContactRepository } from '../../src/core/contact';

/**
 * One way to reach the sender, or two.
 *
 * Since 0374 the message carries an address and a number instead of one free box, so the screen has to draw what is
 * actually there: both when both are, the reply button for the one that exists, and a plain sentence when neither does.
 */

function fake(requests: { contactEmail: string | null; contactPhone: string | null }[]) {
  const repo: ContactRepository = {
    isConfigured: true,
    async submit() { return { ok: true as const, data: 'recorded' as const }; },
    async board() {
      return { ok: true as const, data: { open: requests.length, requests: requests.map((r, i) => ({
        id: `c-${i}`, name: 'زائر', message: 'رسالة اختبار طويلة بما يكفي للعرض', locale: 'ar',
        createdAt: '2027-01-01T10:00:00Z', handledAt: null, ...r,
      })) } };
    },
    async markHandled() { return { ok: true as const, data: true }; },
  };
  setContactRepository(repo);
}

beforeAll(async () => { await initI18n(); });
afterEach(() => { setContactRepository(null); vi.clearAllMocks(); });

describe('the messages screen after the split', () => {
  it('shows the address and the number when both were given, and both reply buttons', async () => {
    fake([{ contactEmail: 'mona@example.com', contactPhone: '01012345678' }]);
    render(<MemoryRouter><ContactRequests /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('mona@example.com')).toBeTruthy());
    expect(screen.getByText('01012345678')).toBeTruthy();
    expect(screen.getByRole('link', { name: /رد بالإيميل/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /رد على واتساب/ })).toBeTruthy();
  });

  it('offers only the number buttons when there is no address', async () => {
    fake([{ contactEmail: null, contactPhone: '01012345678' }]);
    render(<MemoryRouter><ContactRequests /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText('01012345678')).toBeTruthy());
    expect(screen.queryByRole('link', { name: /رد بالإيميل/ })).toBeNull();
    expect(screen.getByRole('link', { name: /اتصل/ })).toBeTruthy();
  });

  it('says there is no way to answer rather than drawing a dead button', async () => {
    fake([{ contactEmail: null, contactPhone: null }]);
    render(<MemoryRouter><ContactRequests /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/مفيش إيميل ولا رقم/)).toBeTruthy());
  });
});
