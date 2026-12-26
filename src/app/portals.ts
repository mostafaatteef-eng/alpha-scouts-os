import {
  Award, CalendarCheck, ClipboardList, FilePlus2, Images, KeyRound, LayoutDashboard, Network, Settings,
  ShieldCheck, SlidersHorizontal, User, UserCog, Users, Wallet, type LucideIcon,
} from 'lucide-react';

export type PortalId = 'admin' | 'leader' | 'member' | 'parent';

export interface PortalNavItem {
  key: string;
  path: string;
  labelKey: string;
  icon: LucideIcon;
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
    nav: [
      { key: 'dashboard', path: '/admin', labelKey: 'nav.dashboard', icon: LayoutDashboard, screen: true },
      { key: 'organization', path: '/admin/organization', labelKey: 'nav.organization', icon: Network, screen: true },
      { key: 'applications', path: '/admin/applications', labelKey: 'nav.applications', icon: FilePlus2, screen: true },
      { key: 'members', path: '/admin/members', labelKey: 'nav.members', icon: Users, screen: true },
      { key: 'activation', path: '/admin/activation', labelKey: 'nav.activation', icon: KeyRound, screen: true },
      { key: 'appointments', path: '/admin/appointments', labelKey: 'nav.appointments', icon: UserCog, screen: true },
      { key: 'activities', path: '/admin/activities', labelKey: 'nav.activities', icon: CalendarCheck, screen: true },
      { key: 'media', path: '/admin/media', labelKey: 'nav.media', icon: Images, screen: true },
      { key: 'configuration', path: '/admin/configuration', labelKey: 'nav.configuration', icon: SlidersHorizontal, screen: true },
      { key: 'roles', path: '/admin/roles', labelKey: 'nav.roles', icon: ShieldCheck, screen: true },
      { key: 'finance', path: '/admin/finance', labelKey: 'nav.finance', icon: Wallet, screen: false },
      { key: 'permissions', path: '/admin/permissions', labelKey: 'nav.permissions', icon: ShieldCheck, screen: false },
      { key: 'settings', path: '/admin/settings', labelKey: 'nav.settings', icon: Settings, screen: false },
    ],
  },
  leader: {
    id: 'leader',
    labelKey: 'portal.leader',
    home: '/leader',
    nav: [
      { key: 'dashboard', path: '/leader', labelKey: 'nav.myUnit', icon: LayoutDashboard, screen: false },
      { key: 'attendance', path: '/leader/attendance', labelKey: 'nav.attendance', icon: ClipboardList, screen: false },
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
