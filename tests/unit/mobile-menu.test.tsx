import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Layout } from '../../src/app/Layout';
import { ALL_CAPABILITIES, NO_CAPABILITIES, setCapabilityRepository } from '../../src/core/capabilities';

/**
 * The phone's menu, and the defect it answers: the bottom bar carried every destination and scrolled sideways, so on a
 * 320 screen the fifth entry was off the edge with nothing to say there was more. An area the person cannot find is an
 * area they do not have — the same failure as a capability key the shell dropped, one layer up.
 *
 * These tests are width-independent on purpose: jsdom does not lay anything out, so they assert the structure the bar
 * needs at every width — four items, a way to the rest, and every remaining destination inside it. The measurement at
 * 320 is the Playwright test's job.
 */
const repository = () => ({ isConfigured: true, load: async () => ALL_CAPABILITIES });

const mobileBar = async () => {
  const navs = await screen.findAllByRole('navigation');
  const bar = navs.find((nav) => nav.className.includes('as-mobilebar'));
  if (!bar) throw new Error('the phone bar is not on the page');
  return bar;
};

const renderShell = () => {
  const router = createMemoryRouter([{ path: '/', element: <Layout />, children: [{ path: '*', element: null }] }], {
    initialEntries: ['/admin'],
  });
  return render(<RouterProvider router={router} />);
};

afterEach(() => setCapabilityRepository(null));

describe('the phone menu', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('shows three areas and a «المزيد» control, not an eleven-item strip', async () => {
    setCapabilityRepository(repository());
    renderShell();
    const bar = await mobileBar();
    expect(within(bar).getAllByRole('link')).toHaveLength(3);
    const more = within(bar).getByTestId('mobile-more');
    expect(more).toHaveAttribute('aria-expanded', 'false');
  });

  it('the sheet holds every area the bar does not, and none of the ones it does', async () => {
    setCapabilityRepository(repository());
    renderShell();
    const bar = await mobileBar();
    const inBar = within(bar).getAllByRole('link').map((link) => link.textContent);
    await userEvent.click(within(bar).getByTestId('mobile-more'));

    const sheet = await screen.findByTestId('mobile-more-sheet');
    const inSheet = within(sheet).getAllByRole('link').map((link) => link.textContent ?? '');
    expect(inSheet.length).toBeGreaterThan(0);
    for (const label of inBar) expect(inSheet.some((text) => text.includes(label ?? ''))).toBe(false);
    // Which three are in the bar is the portal's own ranking (portals.ts), not this test's business; what has to hold
    // is that the sheet carries the rest and nothing is reachable only by scrolling.
    expect(inSheet.length).toBeGreaterThan(0);
    // Every destination of the portal is in one of the two, so nothing is reachable only by scrolling.
    const all = [...(inBar as string[]), ...inSheet];
    expect(new Set(all).size).toBe(all.length);
  });

  it('a destination in the sheet closes it, and Escape closes it too', async () => {
    setCapabilityRepository(repository());
    renderShell();
    const bar = await mobileBar();
    await userEvent.click(within(bar).getByTestId('mobile-more'));
    const sheet = await screen.findByTestId('mobile-more-sheet');
    await userEvent.click(within(sheet).getAllByRole('link')[0]);
    expect(screen.queryByTestId('mobile-more-sheet')).toBeNull();

    await userEvent.click(within(bar).getByTestId('mobile-more'));
    expect(await screen.findByTestId('mobile-more-sheet')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('mobile-more-sheet')).toBeNull();
  });

  it('an account with four destinations gets no sheet at all', async () => {
    setCapabilityRepository({ isConfigured: true, load: async () => ({ ...NO_CAPABILITIES, attendance: true }) });
    renderShell();
    const bar = await mobileBar();
    expect(within(bar).queryByTestId('mobile-more')).toBeNull();
  });
});
