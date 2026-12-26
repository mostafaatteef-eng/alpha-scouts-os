import { createHashRouter, Navigate } from 'react-router-dom';
import { Layout } from './Layout';
import { PortalHome } from './pages/PortalHome';
import { NotFound } from './pages/NotFound';
import { Login } from './pages/Login';
import { Organization } from './pages/Organization';
import { Members } from './pages/Members';

/**
 * Hash routing keeps the static build deployable on any host without rewrite
 * rules (Cloudflare Pages, a bucket, a file server). It can move to browser
 * routing when the host's SPA rewrite is configured and verified.
 */
export const router = createHashRouter([
  { path: '/login', element: <Login /> },
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Navigate to="/admin" replace /> },
      { path: 'admin', element: <PortalHome portal="admin" /> },
      { path: 'admin/organization', element: <Organization /> },
      { path: 'admin/members', element: <Members /> },
      { path: 'admin/activities', element: <PortalHome portal="admin" /> },
      { path: 'admin/finance', element: <PortalHome portal="admin" /> },
      { path: 'admin/permissions', element: <PortalHome portal="admin" /> },
      { path: 'admin/settings', element: <PortalHome portal="admin" /> },
      { path: 'leader', element: <PortalHome portal="leader" /> },
      { path: 'leader/attendance', element: <PortalHome portal="leader" /> },
      { path: 'leader/members', element: <PortalHome portal="leader" /> },
      { path: 'leader/awards', element: <PortalHome portal="leader" /> },
      { path: 'member', element: <PortalHome portal="member" /> },
      { path: 'member/activities', element: <PortalHome portal="member" /> },
      { path: 'member/profile', element: <PortalHome portal="member" /> },
      { path: 'parent', element: <PortalHome portal="parent" /> },
      { path: 'parent/consents', element: <PortalHome portal="parent" /> },
      { path: 'parent/fees', element: <PortalHome portal="parent" /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);
