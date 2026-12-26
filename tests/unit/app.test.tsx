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

  it('renders the leader portal with its own navigation', () => {
    renderAt('/leader', 'leader');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('بوابة القائد');
    // The link appears twice by design: the desktop sidebar and the mobile bar are
    // both in the DOM and CSS shows one of them.
    expect(screen.getAllByRole('link', { name: /تحضير الاجتماع/ }).length).toBeGreaterThan(0);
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

  it('keeps every portal destination in the mobile bar', () => {
    renderAt('/admin', 'admin');
    for (const label of ['لوحة المتابعة', 'الهيكل التنظيمي', 'طلبات الانضمام', 'الأعضاء', 'الأنشطة', 'المالية', 'الصلاحيات', 'الإعدادات']) {
      expect(screen.getAllByRole('link', { name: label }).length).toBeGreaterThan(0);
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
