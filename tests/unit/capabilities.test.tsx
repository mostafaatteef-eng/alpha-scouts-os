import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Layout } from '../../src/app/Layout';
import { MembersTabs } from '../../src/app/pages/MembersTabs';
import { InventoryTabs } from '../../src/app/pages/InventoryTabs';
import { ActivitiesTabs } from '../../src/app/pages/ActivitiesTabs';
import { ALL_CAPABILITIES, NO_CAPABILITIES, setCapabilityRepository, type Capabilities } from '../../src/core/capabilities';

/**
 * The owner's rule: a tab, a link or a button the person cannot use is not shown at all — absent from the DOM, not
 * hidden with CSS. These tests assert absence, not styling.
 */
const repository = (granted: Partial<Capabilities>) => ({
  isConfigured: true,
  load: async () => ({ ...NO_CAPABILITIES, ...granted }),
});

const renderShell = (path: string) => {
  const router = createMemoryRouter([{ path: '/', element: <Layout />, children: [{ path: '*', element: null }] }], {
    initialEntries: [path],
  });
  return render(<RouterProvider router={router} />);
};

afterEach(() => setCapabilityRepository(null));

describe('what the interface offers', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('a store reader sees the items and the shortages, and no movement at all', async () => {
    setCapabilityRepository(repository({ inventory: true }));
    render(<MemoryRouter initialEntries={['/admin/inventory']}><InventoryTabs /></MemoryRouter>);

    const bar = await screen.findByRole('navigation', { name: 'أقسام المخزن' });
    const labels = within(bar).getAllByRole('link').map((link) => link.textContent);
    expect(labels).toEqual(['الأصناف', 'نواقص المخزون']);
    // Absent from the document, not merely hidden.
    expect(screen.queryByText('حركة على صنف')).not.toBeInTheDocument();
  });

  it('an account that may move stock sees all three tabs', async () => {
    setCapabilityRepository(repository({ inventory: true, inventoryMove: true }));
    render(<MemoryRouter initialEntries={['/admin/inventory/move']}><InventoryTabs /></MemoryRouter>);

    const bar = await screen.findByRole('navigation', { name: 'أقسام المخزن' });
    const links = within(bar).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['الأصناف', 'حركة على صنف', 'نواقص المخزون']);
    expect(within(bar).getByRole('link', { name: 'حركة على صنف' })).toHaveAttribute('aria-current', 'page');
  });

  it('the members bar drops the tabs this account cannot use, and keeps the registry', async () => {
    setCapabilityRepository(repository({ members: true }));
    render(<MemoryRouter initialEntries={['/admin/members']}><MembersTabs /></MemoryRouter>);

    const bar = await screen.findByRole('navigation', { name: 'أقسام الأعضاء' });
    expect(within(bar).getAllByRole('link').map((link) => link.textContent)).toEqual(['الأعضاء']);
    expect(screen.queryByText('عضو جديد')).not.toBeInTheDocument();
    expect(screen.queryByText('أكواد التفعيل')).not.toBeInTheDocument();
  });

  it('with the create and appointment areas, the whole members bar comes back', async () => {
    setCapabilityRepository(repository({ members: true, membersCreate: true, appointments: true, activation: true }));
    render(<MemoryRouter initialEntries={['/admin/members/import']}><MembersTabs /></MemoryRouter>);

    const bar = await screen.findByRole('navigation', { name: 'أقسام الأعضاء' });
    expect(within(bar).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'الأعضاء', 'عضو جديد', 'استيراد', 'التعيينات', 'أكواد التفعيل',
    ]);
  });

  it('the activities bar is one entry with three tabs, and drops the two governance tabs', async () => {
    setCapabilityRepository(repository({ activities: true }));
    render(<MemoryRouter initialEntries={['/admin/activities']}><ActivitiesTabs /></MemoryRouter>);

    const bar = await screen.findByRole('navigation', { name: 'أقسام الأنشطة' });
    expect(within(bar).getAllByRole('link').map((link) => link.textContent)).toEqual(['الأنشطة']);
    // The fields and the path are screens the account cannot open, so they are not in the document.
    expect(screen.queryByText('حقول النشاط')).not.toBeInTheDocument();
    expect(screen.queryByText('مسار النشاط')).not.toBeInTheDocument();
  });

  it('and shows all three for an account that holds the configuration and the path', async () => {
    setCapabilityRepository(repository({ activities: true, activityFields: true, workflow: true }));
    render(<MemoryRouter initialEntries={['/admin/workflow']}><ActivitiesTabs /></MemoryRouter>);

    const bar = await screen.findByRole('navigation', { name: 'أقسام الأنشطة' });
    const links = within(bar).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['الأنشطة', 'حقول النشاط', 'مسار النشاط']);
    expect(within(bar).getByRole('link', { name: 'مسار النشاط' })).toHaveAttribute('aria-current', 'page');
  });

  it('the shell\'s menu carries no link to an area the account does not hold', async () => {
    setCapabilityRepository(repository({ members: true }));
    renderShell('/admin/members');

    // The members entry is there…
    expect(await screen.findAllByRole('link', { name: /الأعضاء/ })).not.toHaveLength(0);
    // …and the store, the calendar of roles and the governance screens are absent from the menu entirely.
    for (const label of ['المخزون', 'الصلاحيات', 'الإعداد']) {
      expect(screen.queryByRole('link', { name: label })).not.toBeInTheDocument();
    }
  });

  it('a failed or missing answer hides nothing', async () => {
    setCapabilityRepository({ isConfigured: true, load: async () => null });
    render(<MemoryRouter initialEntries={['/admin/inventory']}><InventoryTabs /></MemoryRouter>);

    const bar = await screen.findByRole('navigation', { name: 'أقسام المخزن' });
    expect(within(bar).getAllByRole('link')).toHaveLength(3);
  });

  it('every area key the menu names exists in the capability answer', async () => {
    // A typo in `portals.ts` would silently hide a link forever; the type makes it a compile error, and this makes it a
    // test failure too, for the day someone builds the list from a string.
    const { PORTALS } = await import('../../src/app/portals');
    const known = new Set(Object.keys(ALL_CAPABILITIES));
    // A module that answers its own capabilities today (`messaging.view` from `app.messaging_capabilities`, merged into
    // the shell's map by `useCapabilities`) is known without being in `my_capabilities`. The day 0084 carries it there,
    // this line goes and the assertion covers it like the rest.
    known.add('messaging.view');
    for (const portal of Object.values(PORTALS)) {
      for (const item of portal.nav) {
        if (item.capability) expect(known.has(item.capability), `${item.key}: ${item.capability}`).toBe(true);
      }
    }
  });
});
