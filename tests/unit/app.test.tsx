import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Layout } from '../../src/app/Layout';
import { MembersTabs } from '../../src/app/pages/MembersTabs';
import { PortalHome } from '../../src/app/pages/PortalHome';
import { NotFound } from '../../src/app/pages/NotFound';
import type { PortalId } from '../../src/app/portals';

function renderAt(path: string, portal: PortalId | null) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Layout />,
        children: portal
          ? [{ path: '*', element: <PortalHome portal={portal} /> }]
          : [{ path: '*', element: <NotFound /> }],
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

describe('application shell and portal routes', () => {
  beforeAll(async () => { await initI18n('ar'); });
  afterAll(() => { document.documentElement.setAttribute('dir', 'rtl'); });

  it('defaults to Arabic and RTL', () => {
    renderAt('/admin', 'admin');
    expect(document.documentElement.getAttribute('dir')).toBe('rtl');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('الإدارة');
  });

  it('renders the leader portal, and lists only the sections that exist', () => {
    renderAt('/leader', 'leader');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('بوابة القائد');
    // The register is a screen now, so its entry is in the menu — and it points at the screen, not at a placeholder.
    // The entry names the register, not the preparation sheet: the sheet is a meeting's own `/prepare` screen, and the
    // label sent a leader looking for one thing and landing on another (2027-01-02).
    const register = screen.getAllByRole('link', { name: /كشف الحضور/ });
    expect(register.length).toBeGreaterThan(0);
    for (const link of register) expect(link).toHaveAttribute('href', '/leader/attendance');
    // The progression screen exists now (0080/0081), so its entry is in the menu and points at it.
    const awards = screen.getAllByRole('link', { name: /الشارات والترقيات/ });
    expect(awards.length).toBeGreaterThan(0);
    for (const link of awards) expect(link).toHaveAttribute('href', '/leader/awards');
    // The unit's own people: a placeholder until 2026-12-28, a screen since (0254). The entry is in the menu and it
    // points at the registry, not at a page that only says the portal exists.
    const unitMembers = screen.getAllByRole('link', { name: /أعضاء الفرقة/ });
    expect(unitMembers.length).toBeGreaterThan(0);
    for (const link of unitMembers) expect(link).toHaveAttribute('href', '/leader/members');
  });

  it('lists exactly the admin screens that exist, and nothing else', () => {
    renderAt('/admin', 'admin');
    const labels = screen.getAllByRole('link').map((link) => link.textContent?.trim());
    // One entry per subject: the register, the accounts and the people screen are one area, and since 2027-01-02 the
    // people screen is a tab inside it rather than a menu entry of its own.
    for (const built of ['الهيكل التنظيمي', 'الأعضاء', 'الأنشطة', 'المالية', 'الأدوار والصلاحيات']) {
      expect(labels).toContain(built);
    }
    expect(labels).not.toContain('الأشخاص');
    // A path with no screen behind it is not a link in the menu, and the permissions screen is no longer a menu entry
    // of its own: it is a tab of «الأدوار والصلاحيات» since 2026-12-28.
    for (const missing of ['الإعدادات', 'الصلاحيات']) {
      expect(labels).not.toContain(missing);
    }
  });

  it('renders the member and parent portals', () => {
    const member = renderAt('/member', 'member');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('بوابة العضو');
    member.unmount();
    renderAt('/parent', 'parent');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('بوابة الوالدين');
  });

  it('reports the connection state it measured, with no permanent status card', async () => {
    // The state this page reports depends on whether this build has a backend configured, so the
    // assertion follows the same branch the page does instead of hardcoding one environment's
    // answer. What must never appear is the old fixed FAIL card, whatever the state is.
    renderAt('/admin', 'admin');
    const configured = Boolean(import.meta.env.VITE_SUPABASE_URL);
    expect(
      await screen.findByText(configured ? 'يلزم تسجيل الدخول' : 'مفيش بيانات للعرض'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/قاعدة البيانات/)).toBeNull();
  });

  it('keeps every existing screen reachable from the mobile bar and its sheet', async () => {
    renderAt('/admin', 'admin');
    // The sidebar and the phone's menu are both in the DOM and CSS shows one of them. On a phone the bar carries the
    // first three destinations and «المزيد» carries the rest, so a screen that exists must appear in the sidebar and in
    // one of those two — a destination in neither is a destination a phone user does not have.
    const bar = screen.getAllByRole('navigation').find((nav) => nav.className.includes('as-mobilebar'));
    if (!bar) throw new Error('the phone bar is not on the page');
    await userEvent.click(within(bar).getByTestId('mobile-more'));
    const sheet = await screen.findByTestId('mobile-more-sheet');
    for (const label of ['لوحة المتابعة', 'الهيكل التنظيمي', 'الأعضاء', 'الأنشطة']) {
      const inPhoneMenu = within(bar).queryAllByRole('link', { name: label }).length
        + within(sheet).queryAllByRole('link', { name: label }).length;
      expect(inPhoneMenu, label).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByRole('link', { name: label }).length, label).toBeGreaterThanOrEqual(2);
    }
  });

  it('gives every screen route a way in: a menu entry, or a tab of the area it belongs to', async () => {
    // The defect this closes: `/admin/consents` shipped, worked, and had no menu entry — a screen nobody could reach.
    // A route counts as reachable when it is in the portal's nav, or a tab drawn by one of the area tab bars, or a
    // detail route that belongs to a screen already reachable (`/new`, `/edit`, `:id`, `/import`, `/low`, `/move`).
    const { readFileSync, readdirSync, existsSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const path = await import('node:path');
    const here = path.dirname(fileURLToPath(import.meta.url));
    const srcDir = path.resolve(here, '../../src/app');

    const routeSource = readFileSync(path.join(srcDir, 'routes.tsx'), 'utf8');
    // A route that renders `<Navigate>` is not a screen: it is where an old link lands now (the plans screen became a
    // tab of the subscriptions screen on 2026-12-28), and there is nothing behind it to reach.
    const routeLines = routeSource.split('\n').filter((line) => !line.includes('<Navigate'));
    const routes = routeLines.flatMap((line) => [...line.matchAll(/path: '([^']+)'/g)].map((m) => m[1]));
    // A path that renders the same screen as a reachable path is an alias of it, and reachable for the same reason:
    // `/admin/finance/subscriptions` is the subscriptions screen under the path it has always had.
    const componentOf = new Map<string, string>();
    for (const match of routeSource.matchAll(/path: '([^']+)'[^\n]*import\('\.\/pages\/([^']+)'\)\)\.(\w+)/g)) {
      componentOf.set(match[1], `${match[2]}#${match[3]}`);
    }
    const nav = readFileSync(path.join(srcDir, 'portals.ts'), 'utf8');
    const navPaths = new Set([...nav.matchAll(/path: '([^']+)'/g)].map((m) => m[1]));
    const tabPaths = new Set<string>();
    for (const file of readdirSync(path.join(srcDir, 'pages'))) {
      if (!file.endsWith('Tabs.tsx')) continue;
      const source = readFileSync(path.join(srcDir, 'pages', file), 'utf8');
      for (const m of source.matchAll(/to: '([^']+)'/g)) tabPaths.add(m[1]);
      // A bar mounted in two portals writes its paths from the base it is drawn in (`to: `${base}/members``, 0254), so
      // the same tab is reachable at both addresses. Reading only the literal form is how a tab bar that moved would
      // read as no tab bar at all, and 26 screens would be reported as having no way in.
      for (const m of source.matchAll(/to: `\$\{base\}([^`]*)`/g)) {
        tabPaths.add(`/admin${m[1]}`);
        tabPaths.add(`/leader${m[1]}`);
      }
    }
    // The people list replaced two menu entries on 2026-12-28, so its own links are the way in those screens have now:
    // its rows open a record and its footer opens the accounts screen. A route it links to is reachable, exactly as a
    // tab of an area is.
    // «الأشخاص» became a filter of the registry on 2027-01-02, and its way into the accounts screen went with it: the
    // registry now draws the accounts with no member record, and that list's link is what reaches `/admin/accounts`.
    const peoplePath = path.join(srcDir, 'pages', 'People.tsx');
    if (existsSync(peoplePath)) {
      for (const m of readFileSync(peoplePath, 'utf8').matchAll(/to="([^"$]+)"/g)) tabPaths.add(m[1]);
    }
    const registryPath = path.join(srcDir, 'pages', 'Members.tsx');
    if (existsSync(registryPath)) {
      for (const m of readFileSync(registryPath, 'utf8').matchAll(/to="([^"$]+)"/g)) tabPaths.add(m[1]);
    }
    // The roll call has no menu entry and no tab on purpose: its way in is a card on the member home, drawn only for a
    // scout who leads a patrol (0252). A card that opens a screen is a way in, so the home is read the same way the
    // people list is.
    const memberHomePath = path.join(srcDir, 'pages', 'MemberHome.tsx');
    if (existsSync(memberHomePath)) {
      for (const m of readFileSync(memberHomePath, 'utf8').matchAll(/to="([^"$]+)"/g)) tabPaths.add(m[1]);
    }
    // `/bulk` joins the aliases on 2027-01-02: it is the bulk method of the «إضافة أعضاء» tab, reachable from that
    // tab exactly as `/import` is.
    const isDetail = (route: string) => route.includes(':') || /\/(new|edit|import|bulk|low|move|totals)$/.test(route);

    const reachableComponents = new Set(
      [...navPaths, ...tabPaths]
        .map((pathName) => componentOf.get(pathName.replace(/^\//, '')))
        .filter((component): component is string => Boolean(component)),
    );

    const unreachable = routes
      .filter((route) => route.startsWith('admin/') || route.startsWith('leader/') || route.startsWith('member/') || route.startsWith('parent/'))
      .map((route) => `/${route}`)
      .filter((pathName) => !navPaths.has(pathName) && !tabPaths.has(pathName) && !isDetail(pathName))
      .filter((pathName) => !reachableComponents.has(componentOf.get(pathName.replace(/^\//, '')) ?? ''));

    expect(unreachable, 'screens with no menu entry and no tab').toEqual([]);
  });

  it('renders no control that has no behaviour', () => {
    renderAt('/admin', 'admin');
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'الإدارة والتنفيذيون' })).toBeNull();
  });

  it('draws one tab bar for the members screens, pointing at the paths that already existed', () => {
    // The consolidation is a tab bar over the existing routes, not a re-route: the hrefs below are the paths the
    // product had before it, so a bookmarked link, a message and the back button all still land where they did.
    const view = render(
      <MemoryRouter initialEntries={['/admin/members/import']}>
        <MembersTabs />
      </MemoryRouter>,
    );
    const bar = screen.getByRole('navigation', { name: 'أقسام الأعضاء' });
    expect(bar).toBeInTheDocument();
    const hrefs = within(bar).getAllByRole('link').map((link) => link.getAttribute('href'));
    // The sixth tab (guardians, 0069) is absent for an account without the area — the capability seam answers
    // "everything visible" in this test, so it is present here; `guardians.test.tsx` pins the absent case.
    // Nine tabs became seven on 2027-01-02: «عضو جديد» + «استيراد» + «الإدخال الجماعي» are one tab with three methods,
    // and `/admin/members/import` — the address this test opens — is the file method of it.
    // «التوزيع» and «التعيينات» are one tab since 2027-01-02; it opens on the distribution, and the method bar above
    // the two screens moves between them.
    expect(hrefs).toEqual([
      '/admin/members',
      '/admin/members/distribution',
      '/admin/members/add',
      '/admin/activation',
      '/admin/guardians',
    ]);
    // The tab for the screen that is open says so, and only that one.
    expect(within(bar).getByRole('link', { name: 'إضافة أعضاء' })).toHaveAttribute('aria-current', 'page');
    expect(within(bar).getByRole('link', { name: 'الأعضاء' })).not.toHaveAttribute('aria-current');
    view.unmount();
  });

  it('gives the accounts screen a menu entry, not only an address', () => {
    // The screen worked and nobody could reach it: its only link lived in a block on the members registry that appears
    // only when an account has no member record, and there are none (2027-01-02).
    renderAt('/admin', 'admin');
    const links = screen.getAllByRole('link', { name: /الحسابات/ });
    expect(links.some((link) => link.getAttribute('href') === '/admin/accounts')).toBe(true);
  });

  it('renders a not-found page for an unknown route', () => {
    renderAt('/does-not-exist', null);
    expect(screen.getByText('الصفحة غير موجودة')).toBeInTheDocument();
  });
});
