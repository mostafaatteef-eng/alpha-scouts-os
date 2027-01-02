import { createHashRouter, Navigate, useLocation, useMatches } from 'react-router-dom';
import { Layout } from './Layout';
import { ShellBoundary } from './ScreenBoundary';
import { PortalHome } from './pages/PortalHome';
import { NotFound } from './pages/NotFound';
import { RouteError } from './pages/RouteError';
import { lazy, Suspense } from 'react';
import { RequireSession } from './RequireSession';
import { MembersArea } from './pages/MembersArea';
import { InventoryArea } from './pages/InventoryArea';
import { FinanceArea } from './pages/FinanceArea';
import { ExpensesArea } from './pages/ExpensesArea';
import { ActivitiesArea } from './pages/ActivitiesArea';
import { MeetingsArea } from './pages/MeetingsArea';
import { PortalGuard } from './PortalGuard';
import { ReportsArea } from './pages/ReportsArea';
import { CertificatesArea } from './pages/CertificatesArea';
import { HealthArea } from './pages/HealthArea';
import { TransportArea } from './pages/TransportArea';
import { AdmissionArea } from './pages/AdmissionArea';
import { DocumentsArea } from './pages/DocumentsArea';
import { AccessArea } from './pages/AccessArea';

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
const PublicHome = lazy(() => import('./pages/PublicHome').then((module) => ({ default: module.PublicHome })));
const ChangePassword = lazy(() => import('./pages/ChangePassword').then((module) => ({ default: module.ChangePassword })));

function ChangePasswordRoute() {
  return <Suspense fallback={<div role="status" aria-label="Loading" />}><ChangePassword /></Suspense>;
}

function RootShell() {
  const { pathname } = useLocation();
  const matches = useMatches();
  // A route that does not exist is not a protected route. Telling a visitor who mistyped a URL that the page exists
  // but needs a session is a lie, and it hides the one screen that says so honestly.
  const unknown = matches.some((match) => (match.handle as { notFound?: boolean } | undefined)?.notFound);
  if (pathname === '/') return <Suspense fallback={<div role="status" aria-label="Loading" />}><PublicHome /></Suspense>;
  if (unknown) return <NotFound />;
  // The shell belongs to a signed-in session. Without one, the gate draws the way in on its own: a visitor with no
  // session must never be shown the administration menu, and a login card inside that chrome reads as if the menus
  // were theirs. The gate is what decides, so a valid session sees exactly what it saw before.
  return (
    <RequireSession>
      <ShellBoundary>
        <Layout />
      </ShellBoundary>
    </RequireSession>
  );
}

// A root route with no path of its own: it adds one thing to every route below it — the screen shown when a
// route cannot be drawn at all, which after a deploy is a chunk the deploy removed. See `RouteError`.
export const router = createHashRouter([
  {
    errorElement: <RouteError />,
    children: [
  { path: '/login', lazy: async () => ({ Component: (await import('./pages/Login')).Login }) },
  // AAL1 sessions must be able to complete TOTP before the protected administration shell loads.
  { path: '/mfa', lazy: async () => ({ Component: (await import('./pages/Mfa')).Mfa }) },
  // The refusal screen for a signed-in account the server gives no portal. It sits outside the shell: there is no area
  // to draw navigation for, and a menu beside a refusal reads as if its screens were the person's. A visitor with no
  // session is sent from here to the sign-in screen by the page itself.
  { path: '/no-access', lazy: async () => ({ Component: (await import('./pages/NoAccess')).NoAccess }) },
  // The forced change after a temporary password. It sits OUTSIDE the application shell on purpose: a session holding a
  // temporary password must not be shown the navigation, because every entry in it is a way past the thing the screen is
  // forcing. The gate sends any protected path here, and here is the only screen it will draw until the password changes.
  {
    path: '/change-password',
    element: (
      <RequireSession>
        <ChangePasswordRoute />
      </RequireSession>
    ),
  },
  // Public: a member activating an account has no session yet, so this route sits outside the gate.
  // The guardian's form: a link, no account, no session. It sits outside the gate for the same reason the
  // activation route does — the person opening it is not signed in and never will be.
  { path: '/activate', lazy: async () => ({ Component: (await import('./pages/Activate')).Activate }) },
  // Public: a person who forgot the password has no session, by definition. The recovery code they type was issued by
  // an administrator and handed over in person; nothing on this route can be reached without it.
  { path: '/reset-password', lazy: async () => ({ Component: (await import('./pages/ResetPassword')).ResetPassword }) },
  // Public: a member evaluating a meeting has no account — forty-two of them have none yet — so the token in the
  // address is the whole key. Nothing on this route reads a session.
  { path: '/feedback/:token', lazy: async () => ({ Component: (await import('./pages/Feedback')).Feedback }) },
  // Public: whoever holds a printed certificate checks it, and they have no account here. Same reason as the
  // activation route — the person opening it is not signed in and never will be.
  // Design review surface: a development page, outside the session gate and outside the portals.
  // The design comparison surfaces are gone: the dashboard is the real /admin screen now, and a
  // second copy of a screen is how the two drift apart. The old links still land somewhere real.
  { path: '/design/exec', element: <Navigate to="/admin" replace /> },
  { path: '/design/*', element: <Navigate to="/admin" replace /> },
  // Development harness: only exists in a dev build, never in a production bundle.
  ...(import.meta.env.DEV ? [{ path: '/dev/activities', lazy: async () => ({ Component: (await import('./pages/ActivitiesPreview')).ActivitiesPreview }) }] : []),
  ...(import.meta.env.DEV ? [{ path: '/dev/activate', lazy: async () => ({ Component: (await import('./pages/ActivatePreview')).ActivatePreview }) }] : []),
  // The public page lives outside the application shell, so its harness does too.
  ...(import.meta.env.DEV ? [{ path: '/dev/public', lazy: async () => ({ Component: (await import('./pages/PublicPreview')).PublicPreview }) }] : []),
  // One route for every screen that needs data to be judged: fixed fixtures, no backend, no session. It sits at the
  // root, outside the application shell, so the shell's own bars cannot hide a defect — and it does not exist in a
  // production build.
  ...(import.meta.env.DEV ? [{ path: '/dev/preview', lazy: async () => ({ Component: (await import('./pages/PreviewScreen')).PreviewScreen }) }] : []),
  ...(import.meta.env.DEV ? [{ path: '/dev/preview/:screen', lazy: async () => ({ Component: (await import('./pages/PreviewScreen')).PreviewScreen }) }] : []),
  {
    path: '/',
    element: <RootShell />,
    children: [
      { index: true, element: <Navigate to="/admin" replace /> },
      // Short paths a person may type or follow from outside. They resolve to the real
      // route instead of a not-found page.
      { path: 'members', element: <Navigate to="/admin/members" replace /> },
      { path: 'organization', element: <Navigate to="/admin/organization" replace /> },
      { path: 'login', element: <Navigate to="/login" replace /> },
      {
        element: (
          <RequireSession>
            <PortalGuard />
          </RequireSession>
        ),
        children: [
      { path: 'admin', lazy: async () => ({ Component: (await import('./pages/Dashboard')).Dashboard }) },
      // What is waiting on the person, in every portal: one screen, reached from the bell in the bar (0270).
      { path: 'notifications', lazy: async () => ({ Component: (await import('./pages/Notifications')).Notifications }) },
      // The nav entry has always pointed at /admin/contact-requests; the route said 'contact-requests', so the menu
      // link answered «الصفحة غير موجودة» while the screen sat in the bundle.
      { path: 'admin/contact-requests', lazy: async () => ({ Component: (await import('./pages/ContactRequests')).ContactRequests }) },
      // The audit log, for the owner: one entry, its own area key, refused by the function behind it as well.
      { path: 'admin/audit', lazy: async () => ({ Component: (await import('./pages/AuditLog')).AuditLog }) },
      { path: 'admin/organization', lazy: async () => ({ Component: (await import('./pages/Organization')).Organization }) },
      {
        // One menu entry, three screens: the register, issuing, and the designs. A layout route of its own, a sibling of
        // the other areas — nested inside another area it would draw that area's tab bar above its own. The print
        // routes are detail routes of a certificate or a batch.
        element: <CertificatesArea />,
        children: [
          { path: 'admin/certificates', lazy: async () => ({ Component: (await import('./pages/Certificates')).Certificates }) },
          { path: 'admin/certificates/new', lazy: async () => ({ Component: (await import('./pages/CertificateGenerate')).CertificateGenerate }) },
          { path: 'admin/certificates/request', lazy: async () => ({ Component: (await import('./pages/CertificateRequest')).CertificateRequest }) },
          { path: 'admin/certificates/queue', lazy: async () => ({ Component: (await import('./pages/CertificateQueue')).CertificateQueue }) },
          { path: 'admin/certificates/templates', lazy: async () => ({ Component: (await import('./pages/CertificateTemplates')).CertificateTemplates }) },
          { path: 'admin/certificates/print/batch/:batchId', lazy: async () => ({ Component: (await import('./pages/CertificatePrint')).CertificatePrint }) },
          { path: 'admin/certificates/print/certificate/:certificateId', lazy: async () => ({ Component: (await import('./pages/CertificatePrint')).CertificatePrint }) },
        ],
      },
      {
        // One menu entry, five screens: the tab bar is a layout route, so the paths below are untouched and every old
        // link still lands on the screen it named.
        element: <MembersArea />,
        children: [
          { path: 'admin/members', lazy: async () => ({ Component: (await import('./pages/Members')).Members }) },
          // «الأشخاص» is a filter of this registry since 2027-01-02, not a screen: the old address lands on the list
          // with the filter already set, so a bookmark opens the people it named. The filter is «الكل» — the old screen
          // listed every person, with an account or without one, and an address that opens on an empty list because
          // today nobody happens to hold a login would tell the office there are no members at all.
          { path: 'admin/people', element: <Navigate to="/admin/members?account=all" replace /> },
          // «التوزيع» and «التعيينات» are one tab with two methods since 2027-01-02: both addresses open the tab on
          // their own half, and the bar above them moves between the two.
          { path: 'admin/members/distribution', lazy: async () => ({ Component: (await import('./pages/Planning')).Planning }) },
          // «عضو جديد» + «استيراد» + «الإدخال الجماعي» are one tab with three methods since 2027-01-02: one screen,
          // three addresses. The old two keep landing on their own method (the third was never a path of its own).
          { path: 'admin/members/add', lazy: async () => ({ Component: (await import('./pages/MemberAdd')).MemberAdd }) },
          { path: 'admin/members/import', lazy: async () => ({ Component: (await import('./pages/MemberAdd')).MemberAdd }) },
          { path: 'admin/members/bulk', lazy: async () => ({ Component: (await import('./pages/MemberAdd')).MemberAdd }) },
                        ],
      },
      {
        // M03: one menu entry, two screens and one application. The tab bar is a layout route, a sibling of the other
        // areas, so no area's bar is ever drawn inside another's. An application's own record is a detail route of the
        // queue, not a tab.
        element: <AdmissionArea />,
        children: [
          { path: 'admin/admissions', lazy: async () => ({ Component: (await import('./pages/Admissions')).Admissions }) },
          { path: 'admin/admissions/new', lazy: async () => ({ Component: (await import('./pages/AdmissionForm')).AdmissionForm }) },
          { path: 'admin/admissions/:applicationId', lazy: async () => ({ Component: (await import('./pages/AdmissionDetail')).AdmissionDetail }) },
        ],
      },
      {
        // M19: one menu entry, four states of one list. The tab bar is a layout route, a sibling of the other areas.
        element: <DocumentsArea />,
        children: [
          { path: 'admin/documents', lazy: async () => ({ Component: (await import('./pages/MemberFiles')).MemberFiles }) },
          { path: 'admin/documents/expiring', lazy: async () => ({ Component: (await import('./pages/MemberFilesExpiring')).MemberFilesExpiring }) },
          { path: 'admin/documents/expired', lazy: async () => ({ Component: (await import('./pages/MemberFilesExpired')).MemberFilesExpired }) },
          { path: 'admin/documents/archived', lazy: async () => ({ Component: (await import('./pages/MemberFilesArchived')).MemberFilesArchived }) },
        ],
      },
      { path: 'admin/announcements', lazy: async () => ({ Component: (await import('./pages/Announcements')).Announcements }) },
      { path: 'leader/announcements', lazy: async () => ({ Component: (await import('./pages/AnnouncementFeed')).AnnouncementFeed }) },
      { path: 'member/announcements', lazy: async () => ({ Component: (await import('./pages/AnnouncementFeed')).AnnouncementFeed }) },
      { path: 'admin/messages', lazy: async () => ({ Component: (await import('./pages/Messages')).Messages }) },
      { path: 'admin/messages/:conversationId', lazy: async () => ({ Component: (await import('./pages/MessageThread')).MessageThread }) },
      { path: 'parent/announcements', lazy: async () => ({ Component: (await import('./pages/AnnouncementFeed')).AnnouncementFeed }) },
      // The direct «عضو جديد» form is closed (0283): a member row is created by an approved admission.
      { path: 'admin/members/new', element: <Navigate to="/admin/admissions/new" replace /> },
      { path: 'admin/members/:memberId', lazy: async () => ({ Component: (await import('./pages/MemberDetail')).MemberDetail }) },
      { path: 'admin/members/:memberId/edit', lazy: async () => ({ Component: (await import('./pages/MemberForm')).MemberForm }) },
      { path: 'admin/activation', lazy: async () => ({ Component: (await import('./pages/ActivationCodes')).ActivationCodes }) },
      { path: 'admin/appointments', lazy: async () => ({ Component: (await import('./pages/Planning')).Planning }) },
      { path: 'admin/guardians', lazy: async () => ({ Component: (await import('./pages/Guardians')).Guardians }) },
      { path: 'admin/media', lazy: async () => ({ Component: (await import('./pages/Media')).Media }) },
      { path: 'admin/badges', lazy: async () => ({ Component: (await import('./pages/Badges')).Badges }) },
      { path: 'admin/promise-law', lazy: async () => ({ Component: (await import('./pages/PromiseLaw')).PromiseLaw }) },
      { path: 'admin/content-review', lazy: async () => ({ Component: (await import('./pages/ContentReview')).ContentReview }) },
      { path: 'admin/references', lazy: async () => ({ Component: (await import('./pages/References')).References }) },
      { path: 'admin/progression-levels', lazy: async () => ({ Component: (await import('./pages/ProgressionLevels')).ProgressionLevels }) },
      // The same ladder drawn as a journey: one path, one card per stage. It reads `app.programme_ladder` and
      // nothing else, so it sits beside the levels screen rather than replacing it.
      { path: 'admin/stage-journey', lazy: async () => ({ Component: (await import('./pages/StageJourney')).StageJourney }) },
      { path: 'admin/configuration', lazy: async () => ({ Component: (await import('./pages/Configuration')).Configuration }) },
      { path: 'admin/calendar', lazy: async () => ({ Component: (await import('./pages/Calendar')).Calendar }) },
      {
        // One menu entry, three screens (and the activity form under the first): the tab bar is a layout route, so
        // every path below is the path it always was.
        element: <ActivitiesArea />,
        children: [
          { path: 'admin/activities', lazy: async () => ({ Component: (await import('./pages/Activities')).Activities }) },
          // One queue for what is waiting on a decision (0351). The four modules keep their own queues; this is the
          // decider's door onto the same rows.
          { path: 'admin/tasks', lazy: async () => ({ Component: (await import('./pages/Tasks')).Tasks }) },
          { path: 'admin/activities/:activityId', lazy: async () => ({ Component: (await import('./pages/CampDetail')).CampDetail }) },
          { path: 'admin/activities/new', lazy: async () => ({ Component: (await import('./pages/ActivityForm')).ActivityForm }) },
          { path: 'admin/activities/:activityId/roster', lazy: async () => ({ Component: (await import('./pages/ActivityRoster')).ActivityRoster }) },
          { path: 'admin/activity-fields', lazy: async () => ({ Component: (await import('./pages/ActivityFields')).ActivityFields }) },
          { path: 'admin/workflow', lazy: async () => ({ Component: (await import('./pages/WorkflowSettings')).WorkflowSettings }) },
        ],
      },
      {
        // The meetings area: one menu entry, three screens behind a tab bar — the meetings, the patrols, and the plan the
        // leader uploads. The screens shipped without this block once, so the tab bar and the six screens were in the
        // bundle and every path under them answered «الصفحة غير موجودة».
        element: <MeetingsArea />,
        children: [
          { path: 'admin/meetings', lazy: async () => ({ Component: (await import('./pages/Meetings')).Meetings }) },
          // The register in the administrative shell (2027-01-02). The meetings screen has always offered «مركز القائد»
          // at `${base}/attendance`, and in the administrative portal that address answered «الصفحة غير موجودة» — the
          // screen existed at /leader/attendance only, so an administrator was sent out of their own shell.
          { path: 'admin/attendance', lazy: async () => ({ Component: (await import('./pages/MeetingRegister')).MeetingRegister }) },
          // The repeated challenges the post-meeting reports recorded (0334): a tab of this area, because the reports are
          // written here and the bank is their output.
          { path: 'admin/meetings/challenges', lazy: async () => ({ Component: (await import('./pages/Challenges')).Challenges }) },
          // The monthly competition (0335): the same area, because it ranks on these meetings' reports.
          { path: 'admin/meetings/competition', lazy: async () => ({ Component: (await import('./pages/Competition')).Competition }) },
          { path: 'admin/meetings/:meetingId', lazy: async () => ({ Component: (await import('./pages/MeetingDossier')).MeetingDossier }) },
          { path: 'admin/meetings/:meetingId/prepare', lazy: async () => ({ Component: (await import('./pages/MeetingPreparation')).MeetingPreparation }) },
          { path: 'admin/meetings/:meetingId/report', lazy: async () => ({ Component: (await import('./pages/MeetingReport')).MeetingReport }) },
          { path: 'admin/meetings/:meetingId/feedback', lazy: async () => ({ Component: (await import('./pages/MeetingFeedback')).MeetingFeedback }) },
          { path: 'admin/patrols', lazy: async () => ({ Component: (await import('./pages/Patrols')).Patrols }) },
          { path: 'admin/patrols/:subunitId', lazy: async () => ({ Component: (await import('./pages/PatrolDetail')).PatrolDetail }) },
          { path: 'admin/plans', lazy: async () => ({ Component: (await import('./pages/LeaderPlans')).LeaderPlans }) },
        ],
      },
      {
        // One menu entry, three screens: the tab bar is a layout route, so the paths below are untouched.
        element: <InventoryArea />,
        children: [
          { path: 'admin/inventory', lazy: async () => ({ Component: (await import('./pages/Inventory')).Inventory }) },
          { path: 'admin/inventory/move', lazy: async () => ({ Component: (await import('./pages/InventoryMove')).InventoryMove }) },
          { path: 'admin/inventory/low', lazy: async () => ({ Component: (await import('./pages/InventoryLowStock')).InventoryLowStock }) },
        ],
      },
      {
        // One menu entry, four screens: the members' subscriptions (with the subscription types inside it), the
        // invoices, recording a payment, and the arrears. The tab bar is a layout route, so each path below is a path
        // the menu or the bar can name. The plans screen is gone (owner's decision 2026-12-28) and its old paths land
        // on the subscriptions screen rather than on a not-found page.
        element: <FinanceArea />,
        children: [
          { path: 'admin/finance', lazy: async () => ({ Component: (await import('./pages/FeesSubscriptions')).FeesSubscriptions }) },
          { path: 'admin/finance/subscriptions', lazy: async () => ({ Component: (await import('./pages/FeesSubscriptions')).FeesSubscriptions }) },
          { path: 'admin/finance/plans', element: <Navigate to="/admin/finance" replace /> },
          { path: 'admin/finance/invoices', lazy: async () => ({ Component: (await import('./pages/FeesInvoices')).FeesInvoices }) },
          { path: 'admin/finance/payment', lazy: async () => ({ Component: (await import('./pages/FeesPayment')).FeesPayment }) },
          { path: 'admin/finance/arrears', lazy: async () => ({ Component: (await import('./pages/FeesArrears')).FeesArrears }) },
        ],
      },
      {
        // The spending area, beside the fees area and not inside it: one menu entry, three screens — what was spent, the
        // shops it was paid to, and the month's plan against its spending. The tab bar is a layout route.
        element: <ExpensesArea />,
        children: [
          { path: 'admin/expenses', lazy: async () => ({ Component: (await import('./pages/Expenses')).Expenses }) },
          { path: 'admin/expenses/suppliers', lazy: async () => ({ Component: (await import('./pages/Suppliers')).Suppliers }) },
          { path: 'admin/expenses/budget', lazy: async () => ({ Component: (await import('./pages/ExpensesBudget')).ExpensesBudget }) },
        ],
      },
      {
        // M17: one menu entry, two screens and one member screen. The medical record is a detail route — it belongs to
        // the member, not to a bar — so it is reached from the member's file and from the coverage list.
        element: <HealthArea />,
        children: [
          { path: 'admin/health', lazy: async () => ({ Component: (await import('./pages/HealthIncidents')).HealthIncidents }) },
          { path: 'admin/health/coverage', lazy: async () => ({ Component: (await import('./pages/HealthCoverage')).HealthCoverage }) },
          { path: 'admin/health/member/:memberId', lazy: async () => ({ Component: (await import('./pages/MemberHealth')).MemberHealth }) },
        ],
      },
      {
        // One menu entry, three screens (and a trip's manifest under the first): the tab bar is a layout route, so
        // every path below is the path it is.
        element: <TransportArea />,
        children: [
          { path: 'admin/transport', lazy: async () => ({ Component: (await import('./pages/Trips')).Trips }) },
          { path: 'admin/transport/trips/:tripId', lazy: async () => ({ Component: (await import('./pages/TripParticipants')).TripParticipants }) },
          { path: 'admin/transport/vehicles', lazy: async () => ({ Component: (await import('./pages/Vehicles')).Vehicles }) },
          { path: 'admin/transport/routes', lazy: async () => ({ Component: (await import('./pages/TransportRoutes')).TransportRoutes }) },
        ],
      },
      {
        // One menu entry, five reports: the tab bar is a layout route, so every report has its own path a link can name.
        // The bar is drawn from the server's answer about which areas this account holds (`report_filters`, 0160), so a
        // tab and the screen behind it cannot disagree.
        element: <ReportsArea />,
        children: [
          { path: 'admin/reports', lazy: async () => ({ Component: (await import('./pages/Reports')).ReportsAttendance }) },
          { path: 'admin/reports/fees', lazy: async () => ({ Component: (await import('./pages/Reports')).ReportsFees }) },
          { path: 'admin/reports/progression', lazy: async () => ({ Component: (await import('./pages/Reports')).ReportsProgression }) },
          { path: 'admin/reports/activities', lazy: async () => ({ Component: (await import('./pages/Reports')).ReportsActivities }) },
        ],
      },
      {
        // One menu entry, two screens: the roles editor and the access administration. The owner's decision of
        // 2026-12-28 merged them; every path below is the path it always was, so an old link still lands on its screen.
        element: <AccessArea />,
        children: [
          { path: 'admin/roles', lazy: async () => ({ Component: (await import('./pages/Roles')).Roles }) },
          { path: 'admin/permissions', lazy: async () => ({ Component: (await import('./pages/Permissions')).Permissions }) },
        ],
      },
      { path: 'admin/accounts', lazy: async () => ({ Component: (await import('./pages/Accounts')).Accounts }) },
      { path: 'admin/settings', lazy: async () => ({ Component: (await import('./pages/AdminSettings')).AdminSettings }) },
      { path: 'leader', lazy: async () => ({ Component: (await import('./pages/LeaderCentre')).LeaderCentre }) },
      { path: 'leader/service', lazy: async () => ({ Component: (await import('./pages/ServiceHours')).ServiceHours }) },
      { path: 'leader/service/totals', lazy: async () => ({ Component: (await import('./pages/ServiceTotals')).ServiceTotals }) },
      { path: 'leader/calendar', lazy: async () => ({ Component: (await import('./pages/Calendar')).Calendar }) },
      { path: 'leader/attendance', lazy: async () => ({ Component: (await import('./pages/MeetingRegister')).MeetingRegister }) },
      // The leader's own copy of the areas that are their work as much as the administrator's (0254). One component and
      // one server call per screen, mounted under both bases; the screens' own links read the base they are drawn in
      // (`portalBase.ts`), so a leader is never sent into the administrative shell by a link inside their own portal.
      {
        // The unit's people: the registry, and the tabs the account's own areas open (a unit leader sees the list and
        // the guardians; the form, the import and the appointments are the membership commissioner's).
        element: <MembersArea />,
        children: [
          { path: 'leader/members', lazy: async () => ({ Component: (await import('./pages/Members')).Members }) },
          { path: 'leader/members/distribution', lazy: async () => ({ Component: (await import('./pages/UnitDistribution')).UnitDistribution }) },
          { path: 'leader/members/import', lazy: async () => ({ Component: (await import('./pages/MemberImport')).MemberImport }) },
          { path: 'leader/members/bulk', lazy: async () => ({ Component: (await import('./pages/BulkEntry')).BulkEntry }) },
          { path: 'leader/members/new', lazy: async () => ({ Component: (await import('./pages/MemberForm')).MemberForm }) },
          { path: 'leader/appointments', lazy: async () => ({ Component: (await import('./pages/Appointments')).Appointments }) },
          { path: 'leader/activation', lazy: async () => ({ Component: (await import('./pages/ActivationCodes')).ActivationCodes }) },
          { path: 'leader/guardians', lazy: async () => ({ Component: (await import('./pages/Guardians')).Guardians }) },
        ],
      },
      { path: 'leader/members/:memberId', lazy: async () => ({ Component: (await import('./pages/MemberDetail')).MemberDetail }) },
      { path: 'leader/members/:memberId/edit', lazy: async () => ({ Component: (await import('./pages/MemberForm')).MemberForm }) },
      {
        element: <CertificatesArea />,
        children: [
          { path: 'leader/certificates', lazy: async () => ({ Component: (await import('./pages/Certificates')).Certificates }) },
          { path: 'leader/certificates/new', lazy: async () => ({ Component: (await import('./pages/CertificateGenerate')).CertificateGenerate }) },
          { path: 'leader/certificates/templates', lazy: async () => ({ Component: (await import('./pages/CertificateTemplates')).CertificateTemplates }) },
          { path: 'leader/certificates/print/batch/:batchId', lazy: async () => ({ Component: (await import('./pages/CertificatePrint')).CertificatePrint }) },
          { path: 'leader/certificates/print/certificate/:certificateId', lazy: async () => ({ Component: (await import('./pages/CertificatePrint')).CertificatePrint }) },
        ],
      },
      {
        element: <ActivitiesArea />,
        children: [
          { path: 'leader/activities', lazy: async () => ({ Component: (await import('./pages/Activities')).Activities }) },
          { path: 'leader/activities/:activityId', lazy: async () => ({ Component: (await import('./pages/CampDetail')).CampDetail }) },
          { path: 'leader/activities/new', lazy: async () => ({ Component: (await import('./pages/ActivityForm')).ActivityForm }) },
          { path: 'leader/activities/:activityId/roster', lazy: async () => ({ Component: (await import('./pages/ActivityRoster')).ActivityRoster }) },
          { path: 'leader/activity-fields', lazy: async () => ({ Component: (await import('./pages/ActivityFields')).ActivityFields }) },
        ],
      },
      {
        // The same three screens in the leader's portal, on the same paths the tab bar builds from the area base.
        element: <MeetingsArea />,
        children: [
          { path: 'leader/meetings', lazy: async () => ({ Component: (await import('./pages/Meetings')).Meetings }) },
          { path: 'leader/meetings/:meetingId', lazy: async () => ({ Component: (await import('./pages/MeetingDossier')).MeetingDossier }) },
          { path: 'leader/meetings/:meetingId/prepare', lazy: async () => ({ Component: (await import('./pages/MeetingPreparation')).MeetingPreparation }) },
          { path: 'leader/patrols', lazy: async () => ({ Component: (await import('./pages/Patrols')).Patrols }) },
          { path: 'leader/patrols/:subunitId', lazy: async () => ({ Component: (await import('./pages/PatrolDetail')).PatrolDetail }) },
          { path: 'leader/plans', lazy: async () => ({ Component: (await import('./pages/LeaderPlans')).LeaderPlans }) },
        ],
      },
      {
        // The children are moved by the person who runs the programme: a unit leader holds `activities`, which is the
        // key the transport module already stands on (0118), so the trips are mounted in their portal too.
        element: <TransportArea />,
        children: [
          { path: 'leader/transport', lazy: async () => ({ Component: (await import('./pages/Trips')).Trips }) },
          { path: 'leader/transport/trips/:tripId', lazy: async () => ({ Component: (await import('./pages/TripParticipants')).TripParticipants }) },
          { path: 'leader/transport/vehicles', lazy: async () => ({ Component: (await import('./pages/Vehicles')).Vehicles }) },
          { path: 'leader/transport/routes', lazy: async () => ({ Component: (await import('./pages/TransportRoutes')).TransportRoutes }) },
        ],
      },
      {
        element: <ReportsArea />,
        children: [
          { path: 'leader/reports', lazy: async () => ({ Component: (await import('./pages/Reports')).ReportsAttendance }) },
          { path: 'leader/reports/progression', lazy: async () => ({ Component: (await import('./pages/Reports')).ReportsProgression }) },
          { path: 'leader/reports/activities', lazy: async () => ({ Component: (await import('./pages/Reports')).ReportsActivities }) },
        ],
      },
      // The leader portal's messages entry pointed at a route that did not exist: the menu drew it for every account
      // holding `messaging.view` and the click landed on «not found» (found while auditing the portal, 2026-12-28).
      { path: 'leader/messages', lazy: async () => ({ Component: (await import('./pages/Messages')).Messages }) },
      { path: 'leader/messages/:conversationId', lazy: async () => ({ Component: (await import('./pages/MessageThread')).MessageThread }) },
      { path: 'member/progress', lazy: async () => ({ Component: (await import('./pages/MemberProgress')).MemberProgress }) },
      { path: 'member/promise', lazy: async () => ({ Component: (await import('./pages/MemberPromise')).MemberPromise }) },
      { path: 'leader/awards', lazy: async () => ({ Component: (await import('./pages/Progression')).Progression }) },
      { path: 'leader/badges', lazy: async () => ({ Component: (await import('./pages/Badges')).Badges }) },
      // The scout's own portal: three screens over one server read (0065). There is no member id in the path or in
      // the call, so these screens cannot be pointed at somebody else.
      { path: 'member', lazy: async () => ({ Component: (await import('./pages/MemberHome')).MemberHome }) },
      { path: 'member/activities', lazy: async () => ({ Component: (await import('./pages/MemberActivities')).MemberActivities }) },
      { path: 'member/activities/:activityId', lazy: async () => ({ Component: (await import('./pages/MemberActivityDetail')).MemberActivityDetail }) },
      { path: 'member/evaluations', lazy: async () => ({ Component: (await import('./pages/MyEvaluations')).MyEvaluations }) },
      { path: 'member/profile', lazy: async () => ({ Component: (await import('./pages/MemberProfile')).MemberProfile }) },
      { path: 'member/patrol', lazy: async () => ({ Component: (await import('./pages/PatrolRollCall')).PatrolRollCall }) },
      // The roll call a scout takes when he leads a patrol (0252). It sits in the member portal because that is where
      // `app.portal_access` sends a scout, and it has no menu entry: the member home draws the way in only when
      // `my_led_patrol` answers, which is the same question the write asks again.
      // The scout's own certificates (0268). Two screens: the list, and the paper for one of them. Both read the
      // caller's own record — the server takes no member id — so a scout cannot open a classmate's certificate.
      { path: 'member/certificates', lazy: async () => ({ Component: (await import('./pages/MemberCertificates')).MemberCertificates }) },
      { path: 'member/certificates/:certificateId', lazy: async () => ({ Component: (await import('./pages/MemberCertificatePrint')).MemberCertificatePrint }) },
      { path: 'parent', lazy: async () => ({ Component: (await import('./pages/ParentPortal')).ParentHome }) },
      { path: 'parent/attendance', lazy: async () => ({ Component: (await import('./pages/ParentAttendance')).ParentAttendance }) },
      { path: 'parent/progress', lazy: async () => ({ Component: (await import('./pages/ParentProgress')).ParentProgress }) },
      { path: 'parent/fees', lazy: async () => ({ Component: (await import('./pages/ParentPortal')).ParentFees }) },
      { path: 'parent/messages', lazy: async () => ({ Component: (await import('./pages/ParentMessages')).ParentMessages }) },
      { path: 'parent/certificates', lazy: async () => ({ Component: (await import('./pages/ParentCertificates')).ParentCertificates }) },
      { path: 'parent/certificates/:memberId/:certificateId', lazy: async () => ({ Component: (await import('./pages/ParentCertificatePrint')).ParentCertificatePrint }) },
        ],
      },
      ...(import.meta.env.DEV ? [{ path: 'dev/shell', lazy: async () => ({ Component: (await import('./pages/ActivitiesPreview')).ActivitiesPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/activity-form', lazy: async () => ({ Component: (await import('./pages/ActivityFormPreview')).ActivityFormPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/inventory', lazy: async () => ({ Component: (await import('./pages/InventoryPreview')).InventoryPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/trips', lazy: async () => ({ Component: (await import('./pages/TripsPreview')).TripsPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/trip-participants', lazy: async () => ({ Component: (await import('./pages/TripParticipantsPreview')).TripParticipantsPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/vehicles', lazy: async () => ({ Component: (await import('./pages/VehiclesPreview')).VehiclesPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/transport-routes', lazy: async () => ({ Component: (await import('./pages/TransportRoutesPreview')).TransportRoutesPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/announcements', lazy: async () => ({ Component: (await import('./pages/AnnouncementsPreview')).AnnouncementsPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/dashboard', lazy: async () => ({ Component: (await import('./pages/DashboardPreview')).DashboardPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/members', lazy: async () => ({ Component: (await import('./pages/MembersPreview')).MembersPreview }) }] : []),
      // M17: the health screens inside the real shell, so the header and the phone bar are measured with them.
      ...(import.meta.env.DEV ? [{ path: 'dev/health', lazy: async () => ({ Component: (await import('./pages/HealthIncidentsPreview')).HealthIncidentsPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/health-coverage', lazy: async () => ({ Component: (await import('./pages/HealthCoveragePreview')).HealthCoveragePreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/health-record', lazy: async () => ({ Component: (await import('./pages/MemberHealthPreview')).MemberHealthPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/distribution', lazy: async () => ({ Component: (await import('./pages/UnitDistributionPreview')).UnitDistributionPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/activation', lazy: async () => ({ Component: (await import('./pages/ActivationCodesPreview')).ActivationCodesPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/organization', lazy: async () => ({ Component: (await import('./pages/OrganizationPreview')).OrganizationPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/appointments', lazy: async () => ({ Component: (await import('./pages/AppointmentsPreview')).AppointmentsPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/media', lazy: async () => ({ Component: (await import('./pages/MediaPreview')).MediaPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/configuration', lazy: async () => ({ Component: (await import('./pages/ConfigurationPreview')).ConfigurationPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/activity-fields', lazy: async () => ({ Component: (await import('./pages/ActivityFieldsPreview')).ActivityFieldsPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/workflow', lazy: async () => ({ Component: (await import('./pages/WorkflowPreview')).WorkflowPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/centre', lazy: async () => ({ Component: (await import('./pages/LeaderCentrePreview')).LeaderCentrePreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/register', lazy: async () => ({ Component: (await import('./pages/MeetingRegisterPreview')).MeetingRegisterPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/parent-attendance', lazy: async () => ({ Component: (await import('./pages/ParentAttendancePreview')).ParentAttendancePreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/parent-progress', lazy: async () => ({ Component: (await import('./pages/ParentProgressPreview')).ParentProgressPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/register-offline', lazy: async () => ({ Component: (await import('./pages/MeetingRegisterOfflinePreview')).MeetingRegisterOfflinePreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/roles', lazy: async () => ({ Component: (await import('./pages/RolesPreview')).RolesPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/permissions', lazy: async () => ({ Component: (await import('./pages/PermissionsPreview')).PermissionsPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/reports', lazy: async () => ({ Component: (await import('./pages/ReportsPreview')).ReportsPreview }) }] : []),
      ...(import.meta.env.DEV ? [{ path: 'dev/signed-in', lazy: async () => ({ Component: (await import('./pages/DashboardPreview')).DashboardPreview }) }] : []),
      { path: '*', element: <NotFound />, handle: { notFound: true } },
    ],
  },
] },
]);
