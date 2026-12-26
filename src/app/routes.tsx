import { createHashRouter, Navigate, Outlet, useLocation } from 'react-router-dom';
import { Layout } from './Layout';
import { PortalHome } from './pages/PortalHome';
import { Dashboard } from './pages/Dashboard';
import { DashboardPreview } from './pages/DashboardPreview';
import { MembersPreview } from './pages/MembersPreview';
import { ApplicationsPreview } from './pages/ApplicationsPreview';
import { NotFound } from './pages/NotFound';
import { Login } from './pages/Login';
import { Activate } from './pages/Activate';
import { PublicHome } from './pages/PublicHome';
import { AuthReturn } from './AuthReturn';
import { isProviderReturn } from '../core/auth/urls';
import { ActivatePreview } from './pages/ActivatePreview';
import { Organization } from './pages/Organization';
import { OrganizationPreview } from './pages/OrganizationPreview';
import { Appointments } from './pages/Appointments';
import { AppointmentsPreview } from './pages/AppointmentsPreview';
import { Media } from './pages/Media';
import { MediaPreview } from './pages/MediaPreview';
import { Configuration } from './pages/Configuration';
import { ConfigurationPreview } from './pages/ConfigurationPreview';
import { PublicPreview } from './pages/PublicPreview';
import { Members } from './pages/Members';
import { ActivationCodes } from './pages/ActivationCodes';
import { ActivationCodesPreview } from './pages/ActivationCodesPreview';
import { Applications } from './pages/Applications';
import { Activities } from './pages/Activities';
import { ActivitiesPreview } from './pages/ActivitiesPreview';
import { ActivityForm } from './pages/ActivityForm';
import { ActivityFormPreview } from './pages/ActivityFormPreview';
import { RequireSession } from './RequireSession';

/**
 * Hash routing keeps the static build deployable on any host without rewrite
 * rules (Cloudflare Pages, a bucket, a file server). It can move to browser
 * routing when the host's SPA rewrite is configured and verified.
 */
/**
 * The root is two things depending on where you are: the public page at exactly `/`, and the application
 * shell everywhere else. A second route on the same path is ambiguous — the router picks one and the
 * other silently never renders — so the choice is made here, in one place.
 */
function RootShell() {
  const { pathname } = useLocation();
  // A provider return lands on the site root with a one-time code. The root is the public page, which
  // never asks the auth provider for anything, so the code would otherwise never be exchanged.
  if (isProviderReturn()) return <AuthReturn />;
  return pathname === '/' ? <PublicHome /> : <Layout />;
}

export const router = createHashRouter([
  { path: '/login', element: <Login /> },
  // Public: a member activating an account has no session yet, so this route sits outside the gate.
  { path: '/activate', element: <Activate /> },
  // Design review surface: a development page, outside the session gate and outside the portals.
  // The design comparison surfaces are gone: the dashboard is the real /admin screen now, and a
  // second copy of a screen is how the two drift apart. The old links still land somewhere real.
  { path: '/design/exec', element: <Navigate to="/admin" replace /> },
  { path: '/design/*', element: <Navigate to="/admin" replace /> },
  // Development harness: only exists in a dev build, never in a production bundle.
  ...(import.meta.env.DEV ? [{ path: '/dev/activities', element: <ActivitiesPreview /> }] : []),
  ...(import.meta.env.DEV ? [{ path: '/dev/activate', element: <ActivatePreview /> }] : []),
  // The public page lives outside the application shell, so its harness does too.
  ...(import.meta.env.DEV ? [{ path: '/dev/public', element: <PublicPreview /> }] : []),
  {
    path: '/',
    element: <RootShell />,
    children: [
      { index: true, element: <Navigate to="/admin" replace /> },
      // Short paths a person may type or follow from outside. They resolve to the real
      // route instead of a not-found page.
      { path: 'members', element: <Navigate to="/admin/members" replace /> },
      { path: 'organization', element: <Navigate to="/admin/organization" replace /> },
      { path: 'applications', element: <Navigate to="/admin/applications" replace /> },
      { path: 'login', element: <Navigate to="/login" replace /> },
      {
        element: (
          <RequireSession>
            <Outlet />
          </RequireSession>
        ),
        children: [
      { path: 'admin', element: <Dashboard /> },
      { path: 'admin/organization', element: <Organization /> },
      { path: 'admin/members', element: <Members /> },
      { path: 'admin/activation', element: <ActivationCodes /> },
      { path: 'admin/appointments', element: <Appointments /> },
      { path: 'admin/media', element: <Media /> },
      { path: 'admin/configuration', element: <Configuration /> },
      { path: 'admin/applications', element: <Applications /> },
      { path: 'admin/activities', element: <Activities /> },
      { path: 'admin/activities/new', element: <ActivityForm /> },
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
        ],
      },
      ...(import.meta.env.DEV ? [{ path: 'dev/shell', element: <ActivitiesPreview /> }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/activity-form', element: <ActivityFormPreview /> }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/dashboard', element: <DashboardPreview /> }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/members', element: <MembersPreview /> }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/activation', element: <ActivationCodesPreview /> }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/organization', element: <OrganizationPreview /> }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/appointments', element: <AppointmentsPreview /> }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/media', element: <MediaPreview /> }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/configuration', element: <ConfigurationPreview /> }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/signed-in', element: <DashboardPreview /> }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/applications', element: <ApplicationsPreview /> }] : []),
      { path: '*', element: <NotFound /> },
    ],
  },
]);
