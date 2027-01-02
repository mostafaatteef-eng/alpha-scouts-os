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
    // The registry, the people behind it and the distribution screen are the three tabs an account with the members
    // area always holds: reading the list, seeing who is behind it and placing them are the same area. «الأشخاص» joined
    // as a tab on 2027-01-02 instead of standing as its own area.
    expect(within(bar).getAllByRole('link').map((link) => link.textContent)).toEqual(['الأعضاء', 'الأشخاص', 'التوزيع']);
    expect(screen.queryByText('عضو جديد')).not.toBeInTheDocument();
    expect(screen.queryByText('أكواد التفعيل')).not.toBeInTheDocument();
  });

  it('with the create and appointment areas, the whole members bar comes back', async () => {
    setCapabilityRepository(repository({ members: true, membersCreate: true, appointments: true, activation: true }));
    render(<MemoryRouter initialEntries={['/admin/members/import']}><MembersTabs /></MemoryRouter>);

    const bar = await screen.findByRole('navigation', { name: 'أقسام الأعضاء' });
    expect(within(bar).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'الأعضاء', 'الأشخاص', 'التوزيع', 'عضو جديد', 'استيراد', 'الإدخال الجماعي', 'التعيينات', 'أكواد التفعيل',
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

    // The menu carries «الأعضاء» and nothing else for this area: «الأشخاص» is a tab inside it since 2027-01-02, not a
    // second entry beside it. The tab itself is asserted in the members-bar test above.
    expect(await screen.findAllByRole('link', { name: /الأعضاء/ })).not.toHaveLength(0);
    expect(screen.queryByRole('link', { name: /^الأشخاص$/ })).not.toBeInTheDocument();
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

describe('the answer the shell reads', () => {
  // The defect this covers: the loader built its answer from its own key list, so a key the database answered and the
  // list did not know was dropped in silence — the menu entry it opened disappeared with no error anywhere. The gate
  // compares the two lists; this proves the loader itself keeps what it is given.
  it('keeps every boolean the database answers, including a key the list does not know', async () => {
    const { setSupabaseClient, resetSupabaseClient } = await import('../../src/core/supabase/client');
    const { SupabaseCapabilityRepository } = await import('../../src/core/capabilities');
    const fake = {
      auth: { getSession: async () => ({ data: { session: { access_token: 'token' } }, error: null }) },
      rpc: async () => ({
        data: { members: true, 'messaging.view': true, 'messaging.send': false, 'area.from.the.future': true },
        error: null,
      }),
    };
    setSupabaseClient(fake as never);
    try {
      const repository = new SupabaseCapabilityRepository({ VITE_SUPABASE_URL: 'https://x.test', VITE_SUPABASE_ANON_KEY: 'k' } as never);
      const answer = (await repository.load()) as Record<string, boolean>;
      expect(answer.members).toBe(true);
      expect(answer['messaging.view']).toBe(true);
      expect(answer['messaging.send']).toBe(false);
      expect(answer['area.from.the.future']).toBe(true);
      // A known key the answer omits is false, never undefined: the menu reads a boolean.
      expect(answer.roles).toBe(false);
    } finally {
      resetSupabaseClient();
    }
  });

  it('lists every key the door answers, so no area can be hidden by a stale list', async () => {
    const { CAPABILITY_KEYS } = await import('../../src/core/capabilities');
    expect([...CAPABILITY_KEYS].sort()).toEqual([...Object.keys(NO_CAPABILITIES)].sort());
    for (const key of ['messaging.view', 'messaging.send', 'messaging.broadcast', 'messaging.read', 'progression']) {
      expect(CAPABILITY_KEYS).toContain(key);
      expect(NO_CAPABILITIES[key as keyof Capabilities]).toBe(false);
    }
  });
});
