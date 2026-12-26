import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Layout } from '../../src/app/Layout';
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
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('الإدارة والتنفيذيون');
  });

  it('renders the leader portal, and lists only the sections that exist', () => {
    renderAt('/leader', 'leader');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('بوابة القائد');
    // The register is a screen now, so its entry is in the menu — and it points at the screen, not at a placeholder.
    const register = screen.getAllByRole('link', { name: /تحضير الاجتماع/ });
    expect(register.length).toBeGreaterThan(0);
    for (const link of register) expect(link).toHaveAttribute('href', '/leader/attendance');
    // The two leader screens that are not built yet stay out of the menu until they are.
    expect(screen.queryAllByRole('link', { name: /أعضاء الفرقة/ })).toHaveLength(0);
    expect(screen.queryAllByRole('link', { name: /الشارات والترقيات/ })).toHaveLength(0);
  });

  it('lists exactly the admin screens that exist, and nothing else', () => {
    renderAt('/admin', 'admin');
    const labels = screen.getAllByRole('link').map((link) => link.textContent?.trim());
    for (const built of ['الهيكل التنظيمي', 'الأعضاء', 'أكواد التفعيل', 'الأنشطة', 'طلبات الانضمام']) {
      expect(labels).toContain(built);
    }
    // A path with no screen behind it is not a link in the menu.
    for (const missing of ['المالية', 'الصلاحيات', 'الإعدادات']) {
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
      await screen.findByText(configured ? 'يلزم تسجيل الدخول' : 'لم يتم توصيل الخادم بعد'),
    ).toBeInTheDocument();
    expect(screen.queryByText('قاعدة البيانات غير متحقة')).toBeNull();
  });

  it('keeps every existing screen reachable from the mobile bar too', () => {
    renderAt('/admin', 'admin');
    // The sidebar and the mobile bar are both in the DOM and CSS shows one of them. Every screen that
    // exists must appear in both, otherwise a phone user loses a destination a desktop user has.
    for (const label of ['لوحة المتابعة', 'الهيكل التنظيمي', 'طلبات الانضمام', 'الأعضاء', 'أكواد التفعيل', 'الأنشطة']) {
      expect(screen.getAllByRole('link', { name: label }).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('renders no control that has no behaviour', () => {
    renderAt('/admin', 'admin');
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'الإدارة والتنفيذيون' })).toBeNull();
  });

  it('renders a not-found page for an unknown route', () => {
    renderAt('/does-not-exist', null);
    expect(screen.getByText('الصفحة غير موجودة')).toBeInTheDocument();
  });
});
