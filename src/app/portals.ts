import {
  ArrowDownToLine, Award, Medal, CalendarCheck, CalendarDays, ClipboardList, FilePlus2, Images, KeyRound, LayoutDashboard, Network, Settings,
  BookOpen, FileBarChart, Route, Inbox, Tent, ClipboardCheck, Library, Layers, FolderLock,
  BusFront, FileBadge, GitBranch, ListChecks, ShieldCheck, HandHeart, HeartPulse, Megaphone, MessageSquare, Package, Receipt,
  SlidersHorizontal, TriangleAlert, Upload, User, UserCog, UserPlus, Users, Wallet, type LucideIcon,
} from 'lucide-react';

import type { Capability } from '../core/capabilities';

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
  /**
   * The area this entry belongs to. An entry whose area the account does not hold is **not rendered at all** — the
   * owner's rule: a link a person cannot use is not shown and then refused (0075, `app.my_capabilities`). An entry
   * with no capability is shown to anyone signed in.
   */
  // A module may answer its own capability (`messaging.view` comes from the messaging module). The shell reads one
  // map and does not care which function produced a key.
  capability?: string;
  /**
   * How early this entry belongs in the phone's bar, if it belongs there at all. `1` is the first slot.
   *
   * The bar used to carry whichever three entries the list happened to start with, so an administrator's one-tap
   * destinations were «لوحة المتابعة», «التقارير» and «الهيكل» — two screens read occasionally and one read at setup —
   * while the registry they open every day sat behind «المزيد». The rank is per portal, because an administrator, a
   * unit leader and a parent do not do the same three things. An entry with no rank follows the ranked ones in list
   * order, which is what the sheet shows.
   */
  primary?: number;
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
      { key: 'dashboard', path: '/admin', labelKey: 'nav.dashboard', icon: LayoutDashboard, primary: 1, screen: true, group: 'nav.group.oversight' },
      // Reports carry no capability key on purpose: the truth is "any one of the five report areas", and the area
      // screen reads `report_filters` (0160) to draw only the tabs the person holds.
      { key: 'reports', path: '/admin/reports', labelKey: 'nav.reports', icon: FileBarChart, screen: true, group: 'nav.group.oversight' },
      // The log the owner opens when something changed and nobody knows who changed it (0270). Its area key is
      // `audit`, which only the administrator holds today, so a leader never sees a link that would refuse them.
      // What is waiting on a decision, in one screen (0351). It stands on the administrative area: the four modules keep
      // their own queues, and this is the door for the person who decides across them.
      { key: 'tasks', path: '/admin/tasks', labelKey: 'nav.tasks', capability: 'organization', icon: ClipboardList, screen: true, group: 'nav.group.oversight' },
      { key: 'audit', path: '/admin/audit', labelKey: 'nav.auditLog', capability: 'audit', icon: ShieldCheck, screen: true, group: 'nav.group.oversight' },
      { key: 'organization', path: '/admin/organization', labelKey: 'nav.organization', capability: 'organization', icon: Network, screen: true, group: 'nav.group.people' },
      // M02 appointments: who holds which post, where and for how long. The screen, its tab under «الأعضاء» and its
      // links from every node of the chart all shipped; the menu entry did not, and a screen that shipped with no way
      // in is a screen nobody has (the same defect the consents entry above carries a note about). `nav.appointments`
      // was already in both locales, unused. It stands on `organization` because that is the area the chart it belongs
      // to stands on; what the person may do inside is `organization.assign`, which the screen reads itself.
      { key: 'appointments', path: '/admin/appointments', labelKey: 'nav.appointments', capability: 'organization', icon: UserCog, screen: true, group: 'nav.group.people' },
      { key: 'members', path: '/admin/members', labelKey: 'nav.members', capability: 'members', icon: Users, screen: true, group: 'nav.group.people' },
      // M03 intake: the office's queue. It stands on its own key (`applications`, 0281) because an account without
      // intake must not see an entry that refuses.
      { key: 'admissions', path: '/admin/admissions', labelKey: 'nav.admissions', capability: 'applications', icon: UserPlus, screen: true, group: 'nav.group.people' },
      // M19 member files: the registry the papers belong to is the key; the module answers its own door (0282).
      { key: 'documents', path: '/admin/documents', labelKey: 'nav.documents', capability: 'members', icon: FolderLock, screen: true, group: 'nav.group.people' },
      // The consent register: a screen that shipped with no way in is a screen nobody has. The parent portal's own
      // «الموافقات» screen does not exist: there is no `/parent/consents` route and no consent page in the tree at all
      // (measured 2026-12-29 — the line that used to sit here named a screen nobody had built, which is how the gap
      // survived the route check). Building it is a decision the owner has not made yet.
      // One entry for people, replacing the register and the accounts entries (owner's decision 2026-12-28: merge
      // the screen, not the data). The two screens stay reachable from a row and from the links at the bottom.
      { key: 'people', path: '/admin/people', labelKey: 'nav.people', capability: 'members', icon: Users, primary: 2, screen: true, group: 'nav.group.people' },
      // M17. The entry stands on an area the account already holds — the registry the record belongs to — because
      // this module adds no key of its own to the shell's answer (the owner's rule, 2026-12-27: one migration adds
      // every new key at the end). What the person may do inside is `app.health_capabilities` (0105), which the
      // screens read themselves.
      { key: 'health', path: '/admin/health', labelKey: 'nav.health', capability: 'members', icon: HeartPulse, screen: true, group: 'nav.group.people' },
      { key: 'activities', path: '/admin/activities', labelKey: 'nav.activities', capability: 'activities', icon: CalendarCheck, screen: true, group: 'nav.group.programme' },
      { key: 'camps', path: '/admin/camps', labelKey: 'nav.camps', capability: 'activities', icon: Tent, screen: true, group: 'nav.group.programme' },
      { key: 'badges', path: '/admin/badges', labelKey: 'nav.badges', capability: 'progression', icon: Medal, screen: true, group: 'nav.group.programme' },
      // The promise and the law stand on the curriculum key, which the catalogue has carried since 0012. The board
      // answers the finer questions itself (`app.promise_law_capabilities`, 0202): writing the text, reviewing it and
      // approving it are three different authorities, and the menu does not pretend they are one.
      { key: 'promise-law', path: '/admin/promise-law', labelKey: 'nav.promiseLaw', capability: 'curriculum', icon: BookOpen, screen: true, group: 'nav.group.programme' },
      { key: 'content-review', path: '/admin/content-review', labelKey: 'nav.contentReview', capability: 'curriculum', icon: ClipboardCheck, screen: true, group: 'nav.group.programme' },
      { key: 'references', path: '/admin/references', labelKey: 'nav.references', capability: 'curriculum', icon: Library, screen: true, group: 'nav.group.programme' },
      { key: 'progression-levels', path: '/admin/progression-levels', labelKey: 'nav.progressionLevels', capability: 'curriculum', icon: Layers, screen: true, group: 'nav.group.programme' },
      // The ladder as a journey, beside the levels table: same data, drawn for a person rather than for an editor.
      { key: 'stage-journey', path: '/admin/stage-journey', labelKey: 'nav.stageJourney', capability: 'curriculum', icon: Route, screen: true, group: 'nav.group.programme' },
      { key: 'media', path: '/admin/media', labelKey: 'nav.media', capability: 'media', icon: Images, screen: true, group: 'nav.group.programme' },
      // The camps area rides on the programme's own key: a camp is planned per activity, and a leader who may run the
      // programme is the person who takes the children to it. The module answers its own door (0118); the menu reads
      // the one area key that exists, because a key added for one module is a key every module's rebuild has to carry.
      // The path and the module key stay `transport`: the owner's decision of 2026-12-28 renamed what the area is
      // about (camps, not transport), not the data behind it, and every trip, vehicle and route stays where it was.
      { key: 'transport', path: '/admin/transport', labelKey: 'nav.transport', capability: 'activities', icon: Tent, screen: true, group: 'nav.group.programme' },
      // The certificate area stands on the programme key (`progression`), which M05/M06 already answer: a certificate
      // is the paper half of a rank or badge award. The module's own door answers the finer questions inside it
      // (`app.certificate_capabilities`, 0111) — no key was added to the shell's answer for this module.
      { key: 'certificates', path: '/admin/certificates', labelKey: 'nav.certificates', capability: 'progression', icon: FileBadge, screen: true, group: 'nav.group.programme' },
      // One entry, three screens: the meetings and their preparation, the patrols and their leaders, and the plan the
      // leader uploads. The area stands on `attendance` — a meeting is where the register is taken — and the patrols
      // and the plan tabs answer their own keys (`members`, `activities`), so the bar and the screens agree.
      { key: 'meetings', path: '/admin/meetings', labelKey: 'nav.meetings', capability: 'attendance', icon: ClipboardList, screen: true, group: 'nav.group.programme' },
      { key: 'calendar', path: '/admin/calendar', labelKey: 'nav.calendar', capability: 'calendar', icon: CalendarDays, screen: true, group: 'nav.group.programme' },
      { key: 'announcements', path: '/admin/announcements', labelKey: 'nav.announcements', capability: 'announcements', icon: Megaphone, screen: true, group: 'nav.group.programme' },
      // A conversation is not oversight: it is the channel people use to reach each other, and it reads as a
      // heading of its own rather than as a second «المتابعة» further down the list.
      { key: 'messages', path: '/admin/messages', labelKey: 'nav.messages', capability: 'messaging.view', icon: MessageSquare, primary: 3, screen: true, group: 'nav.group.communication' },
      { key: 'contact-requests', path: '/admin/contact-requests', labelKey: 'nav.contactRequests', capability: 'messaging.view', icon: Inbox, screen: true, group: 'nav.group.communication' },
      { key: 'inventory', path: '/admin/inventory', labelKey: 'nav.inventory', capability: 'inventory', icon: Package, screen: true, group: 'nav.group.stores' },
      { key: 'configuration', path: '/admin/configuration', labelKey: 'nav.configuration', capability: 'configuration', icon: SlidersHorizontal, screen: true, group: 'nav.group.governance' },
      // One entry, two screens behind a tab bar (owner's decision 2026-12-28: merge the screens, keep every function).
      // The permissions screen keeps its own path, so every link that named it still lands on it.
      { key: 'roles', path: '/admin/roles', labelKey: 'nav.roles', capability: 'roles', icon: ShieldCheck, screen: true, group: 'nav.group.governance' },
      // Accounts an administrator creates (0171). Same area key as the permissions screen: whoever may decide what an
      // account can do is whoever may create it.

      // The money area: five screens behind one entry (0099 owns the `finance` key, M14 reads the same one).
      { key: 'settings', path: '/admin/settings', labelKey: 'nav.settings', icon: Settings, screen: false, group: 'nav.group.governance' },
      { key: 'finance', path: '/admin/finance', labelKey: 'nav.finance', capability: 'finance', icon: Wallet, screen: true, group: 'nav.group.money' },
      // M14's spending screens: a second entry in the same group and on the same key. Money in and money out are
      // two subjects done by two people, and the permissions that separate them show in the menu.
      { key: 'expenses', path: '/admin/expenses', labelKey: 'nav.expenses', capability: 'finance', icon: Receipt, screen: true, group: 'nav.group.money' },
    ],
  },
  leader: {
    id: 'leader',
    labelKey: 'portal.leader',
    home: '/leader',
    // The leader's own portal, ordered by what a leader does on a meeting night and then by the work around it: the
    // centre, the register, the unit's own people, the activities, the paper (certificates, awards, badges), the
    // service hours, the calendar, the messages and the feed. Every entry stands on an area the account holds, and an
    // entry whose area it does not hold is not rendered at all (0075).
    nav: [
      { key: 'centre', path: '/leader', labelKey: 'nav.centre', capability: 'attendance', icon: ClipboardList, primary: 1, screen: true },
      { key: 'attendance', path: '/leader/attendance', labelKey: 'nav.attendance', capability: 'attendance', icon: ClipboardList, primary: 2, screen: true },
      // The unit's own people. `screen: false` until the registry was mounted here: a leader who may see their scouts
      // and their guardians had no screen for them in their own portal (measured 2026-12-28).
      // No `primary` rank: the leader's three one-tap destinations are the centre, the register and the service hours
      // (`tests/unit/nav-primary.test.ts`), and the registry follows them in the sheet.
      // The unit's meetings and patrols: the evening a leader runs and the patrols inside it. One entry, three screens
      // behind a tab bar; the register stays a destination of its own beside them.
      { key: 'meetings', path: '/leader/meetings', labelKey: 'nav.meetings', capability: 'attendance', icon: ClipboardList, screen: true },
      { key: 'members', path: '/leader/members', labelKey: 'nav.unitMembers', capability: 'members', icon: Users, screen: true },
      { key: 'activities', path: '/leader/activities', labelKey: 'nav.activities', capability: 'activities', icon: CalendarCheck, screen: true },
      { key: 'camps', path: '/leader/camps', labelKey: 'nav.camps', capability: 'activities', icon: Tent, screen: true },
      // Transport rides on the programme's own key, exactly as in the administrative portal: M18 is planned per
      // activity, and the person who runs the programme is the person who moves the children.
      { key: 'transport', path: '/leader/transport', labelKey: 'nav.transport', capability: 'activities', icon: BusFront, screen: true },
      { key: 'certificates', path: '/leader/certificates', labelKey: 'nav.certificates', capability: 'progression', icon: FileBadge, screen: true },
      { key: 'awards', path: '/leader/awards', labelKey: 'nav.progression', capability: 'progression', icon: Award, screen: true },
      { key: 'badges', path: '/leader/badges', labelKey: 'nav.badges', capability: 'progression', icon: Medal, screen: true },
      { key: 'service', path: '/leader/service', labelKey: 'nav.service', capability: 'service', icon: HandHeart, primary: 3, screen: true },
      { key: 'calendar', path: '/leader/calendar', labelKey: 'nav.calendar', capability: 'calendar', icon: CalendarDays, screen: true },
      { key: 'messages', path: '/leader/messages', labelKey: 'nav.messages', capability: 'messaging.view', icon: MessageSquare, screen: true },
      { key: 'announcements', path: '/leader/announcements', labelKey: 'nav.announcements', capability: 'announcements', icon: Megaphone, screen: true },
      // Reports carry no capability key, exactly as in the administrative portal: the truth is "any one of five
      // report areas", and the area screen reads `report_filters` (0139) to draw only the tabs the person holds.
      { key: 'reports', path: '/leader/reports', labelKey: 'nav.reports', icon: FileBarChart, screen: true },
      // The bridge back to the organisation. A group leader's home is this portal, and the group's structure,
      // membership and money are still their work; `app.portal_access` (0254) is what lets them through the guard, and
      // this entry is what tells them the door exists. `organization` is the key every account that governs holds, and
      // a unit leader holds none of it, so the entry is absent from a unit leader's menu rather than shown and refused.
      { key: 'governance', path: '/admin', labelKey: 'nav.governance', capability: 'organization', icon: Network, screen: true },
    ],
  },
  member: {
    id: 'member',
    labelKey: 'portal.member',
    home: '/member',
    nav: [
      { key: 'dashboard', path: '/member', labelKey: 'nav.myProgress', icon: LayoutDashboard, screen: true },
      { key: 'progress', path: '/member/progress', labelKey: 'nav.myProgressRanks', icon: Award, screen: true },
      { key: 'promise', path: '/member/promise', labelKey: 'nav.myPromise', icon: BookOpen, screen: true },
      { key: 'activities', path: '/member/activities', labelKey: 'nav.activities', icon: CalendarCheck, screen: true },
      { key: 'announcements', path: '/member/announcements', labelKey: 'nav.announcements', icon: Megaphone, screen: true },
      // The certificate the journey ends with. It carries no capability key, like the rest of the member portal: the
      // screen is the scout's own, the server answers for the caller only, and an empty state is an honest answer.
      { key: 'my-certificates', path: '/member/certificates', labelKey: 'nav.myCertificates', icon: FileBadge, screen: true },
      { key: 'profile', path: '/member/profile', labelKey: 'nav.profile', icon: User, screen: true },
    ],
  },
  parent: {
    id: 'parent',
    labelKey: 'portal.parent',
    home: '/parent',
    nav: [
      { key: 'dashboard', path: '/parent', labelKey: 'nav.myChildren', icon: LayoutDashboard, primary: 1, screen: true },
      { key: 'attendance', path: '/parent/attendance', labelKey: 'nav.childAttendance', icon: CalendarCheck, screen: true },
      // What each child is registered on and the answer the guardian owes (0353). The camp screen could record the
      // answer the guardian gave; until this entry there was nowhere for the guardian to give it himself.
      { key: 'consents', path: '/parent/consents', labelKey: 'nav.consents', icon: ShieldCheck, screen: true },
      // The guardian's feed has a screen and a route; without an entry it was reachable only by typing the URL.
      { key: 'announcements', path: '/parent/announcements', labelKey: 'nav.announcements', icon: Megaphone, screen: true },
      { key: 'fees', path: '/parent/fees', labelKey: 'nav.fees', icon: Wallet, screen: true },
      // The certificates a child was issued. The guardian reads them through the link the registry recorded (0324),
      // and the paper is the same sheet the scout and the administrator print.
      { key: 'certificates', path: '/parent/certificates', labelKey: 'nav.myCertificates', icon: FileBadge, screen: true },
      // What the organisation wrote to the guardians (0325). A broadcast, read back - not a conversation the guardian
      // is a party to.
      { key: 'messages', path: '/parent/messages', labelKey: 'nav.messages', icon: Megaphone, screen: true },
    ],
  },
};


/**
 * The bar and the sheet, decided once.
 *
 * Three areas plus «المزيد» is what fits a 320 screen as four equal columns; four plus the button fell off the edge
 * when it was measured. So the bar carries three, chosen by `primary` and not by list order, and the sheet carries the
 * rest in the order the list keeps (which is grouped, so the sheet reads as the product's shape rather than a pile).
 *
 * A portal with four destinations or fewer shows all of them and no sheet: a leader with four things to do does not
 * need a second place to look for the fifth.
 */
export const BAR_LIMIT = 3;

export interface BarSplit {
  bar: PortalNavItem[];
  overflow: PortalNavItem[];
}

export function splitBar(nav: PortalNavItem[], has: (capability?: string) => boolean, limit = BAR_LIMIT): BarSplit {
  const visible = nav.filter((item) => item.screen && (!item.capability || has(item.capability)));
  if (visible.length <= limit + 1) return { bar: visible, overflow: [] };
  // A stable sort: equal ranks keep the list's own (grouped) order, so the bar is the same on every render.
  const ranked = visible
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (a.item.primary ?? 99) - (b.item.primary ?? 99) || a.index - b.index)
    .map(({ item }) => item);
  return { bar: ranked.slice(0, limit), overflow: ranked.slice(limit) };
}
