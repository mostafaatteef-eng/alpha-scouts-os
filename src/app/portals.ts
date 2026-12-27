import {
  ArrowDownToLine, Award, CalendarCheck, ClipboardList, FilePlus2, Images, KeyRound, LayoutDashboard, Network, Settings,
  GitBranch, ListChecks, ShieldCheck, HandHeart, Megaphone, Package, SlidersHorizontal, TriangleAlert, Upload, User, UserCog, UserPlus, Users, Wallet, type LucideIcon,
} from 'lucide-react';

export type PortalId = 'admin' | 'leader' | 'member' | 'parent';

export interface PortalNavItem {
  key: string;
  path: string;
  labelKey: string;
  icon: LucideIcon;
  /**
   * The heading this item sits under, as an i18n key. An eleven-item flat list is a wall; the headings are what make
   * the shape of the product readable at a glance. Items without a group render directly under the previous heading.
   */
  group?: string;
  /**
   * Whether a screen actually exists at this path.
   *
   * A menu entry that leads to a placeholder promises something the product cannot do, and the person
   * clicking it learns the product is unfinished rather than what it can do. Entries stay here with
   * `screen: false` until their screen exists; the navigation renders only the true ones.
   */
  screen: boolean;
}

export interface Portal {
  id: PortalId;
  labelKey: string;
  home: string;
  nav: PortalNavItem[];
}

/** The four portals of one application: navigation is data, not a second app. */
export const PORTALS: Record<PortalId, Portal> = {
  admin: {
    id: 'admin',
    labelKey: 'portal.admin',
    home: '/admin',
    // Ordered by the headings, not alphabetically: a grouped menu whose items jump between groups is worse than a
    // flat one, because the headings then lie about the shape of the list.
    nav: [
      { key: 'dashboard', path: '/admin', labelKey: 'nav.dashboard', icon: LayoutDashboard, screen: true, group: 'nav.group.oversight' },
      { key: 'applications', path: '/admin/applications', labelKey: 'nav.applications', icon: FilePlus2, screen: true, group: 'nav.group.oversight' },
      { key: 'organization', path: '/admin/organization', labelKey: 'nav.organization', icon: Network, screen: true, group: 'nav.group.people' },
      { key: 'members', path: '/admin/members', labelKey: 'nav.members', icon: Users, screen: true, group: 'nav.group.people' },
      { key: 'memberNew', path: '/admin/members/new', labelKey: 'nav.memberNew', icon: UserPlus, screen: true, group: 'nav.group.people' },
      { key: 'memberImport', path: '/admin/members/import', labelKey: 'nav.memberImport', icon: Upload, screen: true, group: 'nav.group.people' },
      { key: 'appointments', path: '/admin/appointments', labelKey: 'nav.appointments', icon: UserCog, screen: true, group: 'nav.group.people' },
      { key: 'activation', path: '/admin/activation', labelKey: 'nav.activation', icon: KeyRound, screen: true, group: 'nav.group.people' },
      { key: 'activities', path: '/admin/activities', labelKey: 'nav.activities', icon: CalendarCheck, screen: true, group: 'nav.group.programme' },
      { key: 'announcements', path: '/admin/announcements', labelKey: 'nav.announcements', icon: Megaphone, screen: true, group: 'nav.group.programme' },
      { key: 'media', path: '/admin/media', labelKey: 'nav.media', icon: Images, screen: true, group: 'nav.group.programme' },
      { key: 'activityFields', path: '/admin/activity-fields', labelKey: 'nav.activityFields', icon: ListChecks, screen: true, group: 'nav.group.programme' },
      { key: 'inventory', path: '/admin/inventory', labelKey: 'nav.inventory', icon: Package, screen: true, group: 'nav.group.stores' },
      { key: 'inventoryMove', path: '/admin/inventory/move', labelKey: 'nav.inventoryMove', icon: ArrowDownToLine, screen: true, group: 'nav.group.stores' },
      { key: 'inventoryLow', path: '/admin/inventory/low', labelKey: 'nav.inventoryLow', icon: TriangleAlert, screen: true, group: 'nav.group.stores' },
      { key: 'configuration', path: '/admin/configuration', labelKey: 'nav.configuration', icon: SlidersHorizontal, screen: true, group: 'nav.group.governance' },
      { key: 'roles', path: '/admin/roles', labelKey: 'nav.roles', icon: ShieldCheck, screen: true, group: 'nav.group.governance' },
      { key: 'workflow', path: '/admin/workflow', labelKey: 'nav.workflow', icon: GitBranch, screen: true, group: 'nav.group.governance' },
      { key: 'permissions', path: '/admin/permissions', labelKey: 'nav.permissions', icon: ShieldCheck, screen: false, group: 'nav.group.governance' },
      { key: 'finance', path: '/admin/finance', labelKey: 'nav.finance', icon: Wallet, screen: false, group: 'nav.group.money' },
      { key: 'settings', path: '/admin/settings', labelKey: 'nav.settings', icon: Settings, screen: false, group: 'nav.group.governance' },
    ],
  },
  leader: {
    id: 'leader',
    labelKey: 'portal.leader',
    home: '/leader',
    nav: [
      { key: 'centre', path: '/leader', labelKey: 'nav.centre', icon: ClipboardList, screen: true },
      { key: 'attendance', path: '/leader/attendance', labelKey: 'nav.attendance', icon: ClipboardList, screen: true },
      { key: 'service', path: '/leader/service', labelKey: 'nav.service', icon: HandHeart, screen: true },
      { key: 'members', path: '/leader/members', labelKey: 'nav.unitMembers', icon: Users, screen: false },
      { key: 'awards', path: '/leader/awards', labelKey: 'nav.progression', icon: Award, screen: false },
    ],
  },
  member: {
    id: 'member',
    labelKey: 'portal.member',
    home: '/member',
    nav: [
      { key: 'dashboard', path: '/member', labelKey: 'nav.myProgress', icon: LayoutDashboard, screen: false },
      { key: 'activities', path: '/member/activities', labelKey: 'nav.activities', icon: CalendarCheck, screen: false },
      { key: 'profile', path: '/member/profile', labelKey: 'nav.profile', icon: User, screen: false },
    ],
  },
  parent: {
    id: 'parent',
    labelKey: 'portal.parent',
    home: '/parent',
    nav: [
      { key: 'dashboard', path: '/parent', labelKey: 'nav.myChildren', icon: LayoutDashboard, screen: false },
      { key: 'consents', path: '/parent/consents', labelKey: 'nav.consents', icon: ShieldCheck, screen: false },
      { key: 'fees', path: '/parent/fees', labelKey: 'nav.fees', icon: Wallet, screen: false },
    ],
  },
};
