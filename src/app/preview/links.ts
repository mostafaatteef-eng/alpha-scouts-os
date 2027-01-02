/**
 * Keeping the preview inside the preview.
 *
 * A screen drawn in the preview still holds its own links: the register's "open the register" button points at
 * `/leader/attendance?meeting=…`, which is the real route. Clicked inside the preview it left the fixtures and landed
 * on a screen with no backend — the preview stopped being a preview at the first click.
 *
 * This maps a real path to the preview that draws the same screen, carrying the query along, so a click inside the
 * preview stays inside the preview. A path with no preview is left alone: a link the preview cannot draw must behave
 * like the real link, not like a dead end.
 */
const PATH_TO_PREVIEW: Record<string, string> = {
  '/leader': 'centre',
  '/leader/attendance': 'register',
  '/leader/attendance?offline=1': 'register-offline',
  '/parent/attendance': 'parent-attendance',
  '/parent/progress': 'parent-progress',
  '/leader/service': 'service',
  '/leader/awards': 'progression',
  '/leader/badges': 'badges',
  '/admin/badges': 'badges',
  '/member/progress': 'member-progress',
  '/admin/meetings': 'meetings',
  '/leader/meetings': 'meetings',
  '/member/patrol': 'patrol-roll-call',
  '/admin/patrols': 'patrols',
  '/leader/patrols': 'patrols',
  '/admin/plans': 'leader-plans',
  '/leader/plans': 'leader-plans',
  '/admin/calendar': 'calendar',
  '/leader/calendar': 'calendar',
  '/leader/service/totals': 'service-totals',
  '/admin': 'dashboard',
  '/admin/members': 'members',
  '/admin/members/distribution': 'distribution',
  '/admin/organization': 'organization',
  '/admin/guardians': 'guardians',
  '/admin/appointments': 'appointments',
  '/admin/activation': 'activation',
  '/admin/media': 'media',
  '/admin/activities': 'activities',
  '/admin/reports': 'reports',
  '/admin/reports/fees': 'reports',
  '/admin/reports/progression': 'reports',
  '/admin/reports/activities': 'reports',
  '/admin/reports/library': 'reports',
  '/admin/activities/new': 'activity-form',
  '/admin/inventory': 'inventory',
  '/admin/inventory/move': 'inventory-move',
  '/admin/inventory/low': 'inventory-low',
  '/admin/transport': 'trips',
  '/admin/transport/vehicles': 'vehicles',
  '/admin/transport/routes': 'transport-routes',
  '/admin/announcements': 'announcements',
  '/admin/messages': 'messages',
  '/leader/announcements': 'announcement-feed',
  '/member/announcements': 'announcement-feed',
  '/parent/announcements': 'announcement-feed',
  '/admin/configuration': 'configuration',
  '/admin/activity-fields': 'activity-fields',
  '/admin/workflow': 'workflow',
  '/admin/roles': 'roles',
  '/admin/permissions': 'permissions',
  '/admin/health': 'health-incidents',
  '/admin/health/coverage': 'health-coverage',
  '/admin/finance': 'fees-subscriptions',
  '/admin/finance/subscriptions': 'fees-subscriptions',
  '/admin/finance/invoices': 'fees-invoices',
  '/admin/finance/payment': 'fees-payment',
  '/admin/finance/arrears': 'fees-arrears',
};

export function previewHref(href: string): string | null {
  if (!href.startsWith('/') || href.startsWith('//')) return null;
  const [path, query] = href.split('?');
  const memberDetail = path.match(/^\/admin\/members\/([^/]+)$/);
  // A meeting and a patrol are opened at their own path, in either portal. The preview draws one fixed example of each,
  // which is what makes the screen reviewable without a database; the click stays inside the preview either way.
  const meetingPrepare = path.match(/^\/(?:admin|leader)\/meetings\/[^/]+\/prepare$/);
  const meetingDetail = path.match(/^\/(?:admin|leader)\/meetings\/[^/]+$/);
  const patrolDetail = path.match(/^\/(?:admin|leader)\/patrols\/[^/]+$/);
  const key = memberDetail && !['new', 'distribution', 'import'].includes(memberDetail[1])
    ? 'member-detail'
    : meetingPrepare
      ? 'meeting-preparation'
      : meetingDetail
        ? 'meeting-dossier'
        : patrolDetail
          ? 'patrol-detail'
          : PATH_TO_PREVIEW[path];
  if (!key) return null;
  return `/dev/preview/${key}${query ? `?${query}` : ''}`;
}
