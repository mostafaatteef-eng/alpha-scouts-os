import {
  Award, CalendarCheck, ClipboardList, FilePlus2, KeyRound, LayoutDashboard, Network, Settings,
  ShieldCheck, User, Users, Wallet, type LucideIcon,
} from 'lucide-react';

export type PortalId = 'admin' | 'leader' | 'member' | 'parent';

export interface PortalNavItem {
  key: string;
  path: string;
  labelKey: string;
  icon: LucideIcon;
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
      { key: 'dashboard', path: '/admin', labelKey: 'nav.dashboard', icon: LayoutDashboard },
      { key: 'organization', path: '/admin/organization', labelKey: 'nav.organization', icon: Network },
      { key: 'applications', path: '/admin/applications', labelKey: 'nav.applications', icon: FilePlus2 },
      { key: 'members', path: '/admin/members', labelKey: 'nav.members', icon: Users },
      { key: 'activation', path: '/admin/activation', labelKey: 'nav.activation', icon: KeyRound },
      { key: 'activities', path: '/admin/activities', labelKey: 'nav.activities', icon: CalendarCheck },
      { key: 'finance', path: '/admin/finance', labelKey: 'nav.finance', icon: Wallet },
      { key: 'permissions', path: '/admin/permissions', labelKey: 'nav.permissions', icon: ShieldCheck },
      { key: 'settings', path: '/admin/settings', labelKey: 'nav.settings', icon: Settings },
    ],
  },
  leader: {
    id: 'leader',
    labelKey: 'portal.leader',
    home: '/leader',
    nav: [
      { key: 'dashboard', path: '/leader', labelKey: 'nav.myUnit', icon: LayoutDashboard },
      { key: 'attendance', path: '/leader/attendance', labelKey: 'nav.attendance', icon: ClipboardList },
      { key: 'members', path: '/leader/members', labelKey: 'nav.unitMembers', icon: Users },
      { key: 'awards', path: '/leader/awards', labelKey: 'nav.progression', icon: Award },
    ],
  },
  member: {
    id: 'member',
    labelKey: 'portal.member',
    home: '/member',
    nav: [
      { key: 'dashboard', path: '/member', labelKey: 'nav.myProgress', icon: LayoutDashboard },
      { key: 'activities', path: '/member/activities', labelKey: 'nav.activities', icon: CalendarCheck },
      { key: 'profile', path: '/member/profile', labelKey: 'nav.profile', icon: User },
    ],
  },
  parent: {
    id: 'parent',
    labelKey: 'portal.parent',
    home: '/parent',
    nav: [
      { key: 'dashboard', path: '/parent', labelKey: 'nav.myChildren', icon: LayoutDashboard },
      { key: 'consents', path: '/parent/consents', labelKey: 'nav.consents', icon: ShieldCheck },
      { key: 'fees', path: '/parent/fees', labelKey: 'nav.fees', icon: Wallet },
    ],
  },
};
