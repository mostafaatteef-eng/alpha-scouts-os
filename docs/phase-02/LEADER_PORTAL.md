# The leader's portal: what the leadership roles open today, and what the portal has to hold

| | |
|---|---|
| Decision | The owner, 2026-12-28: «القائد يدخل بوابة القائد، مش بوابة الإدارة». |
| Roles in scope | `gsl` (Group Scout Leader), `dgsl` (Deputy), `unit_leader` (Unit Leader). |
| Deprecated role | `leader`, from 0012, mapped to no post since 0039. |
| Migration | `0254_leader_portal_routing.sql`. |
| Measured against | the tree at `cd437d5`, built by `node db/scripts/role-matrix.mjs`'s harness: every migration applied to an in-process PostgreSQL, the shipped seed loaded, one account per role. |

Everything below is read from the database and the code, not from the role names. The two sources are
`role_permissions` (what a role carries) and `app.my_capabilities()` (what a screen is told), and the screen list is
`src/app/portals.ts` (the menu) with `src/app/routes.tsx` (the screens behind it).

## 1. What each leadership role opens in the administrative portal today

`app.my_capabilities()` answers with the keys the menu reads. The table is that answer, one row per menu entry.

| Menu entry (administrative portal) | Key it stands on | `gsl` | `dgsl` | `unit_leader` | `leader` (deprecated) |
|---|---|---|---|---|---|
| لوحة المتابعة `/admin` | — (always shown) | ✓ | ✓ | ✓ | ✓ |
| التقارير `/admin/reports` | — (the area asks `report_filters`) | ✓ | ✓ | ✓ | ✓ (nothing open inside) |
| الهيكل `/admin/organization` | `organization` | ✓ | ✓ | — | — |
| الأشخاص `/admin/people` | `members` | ✓ | ✓ | ✓ | ✓ |
| الصحة `/admin/health` | `members` (the screen's own door: `safeguarding.read`) | ✓ menu, refused inside | ✓ menu, refused inside | ✓ menu, refused inside | ✓ menu, refused inside |
| الأنشطة `/admin/activities` | `activities` | ✓ | ✓ | ✓ | ✓ |
| الشارات `/admin/badges` | `progression` | ✓ | ✓ | ✓ | ✓ |
| الإعلام `/admin/media` | `media` | ✓ | ✓ | — | — |
| النقل `/admin/transport` | `activities` | ✓ | ✓ | ✓ | ✓ |
| الشهادات `/admin/certificates` | `progression` (+ `certificate_capabilities`) | ✓ | ✓ | ✓ | ✓ |
| التقويم `/admin/calendar` | `calendar` | ✓ | ✓ | ✓ | — |
| الإعلانات `/admin/announcements` | `announcements` | ✓ | ✓ | — | — |
| المحادثات `/admin/messages` | `messaging.view` | ✓ | ✓ | — | ✓ |
| العهد `/admin/inventory` | `inventory` | ✓ | ✓ | — | — |
| الإعدادات `/admin/configuration` | `configuration` | — | — | — | — |
| الأدوار والصلاحيات `/admin/roles` | `roles` | — | — | — | — |
| المالية `/admin/finance` | `finance` | ✓ | ✓ | — | — |
| المصروفات `/admin/expenses` | `finance` | ✓ | ✓ | — | — |

Screens reachable by address inside those areas, and the key each one stands on:

| Screen | Key | `gsl` | `dgsl` | `unit_leader` | `leader` |
|---|---|---|---|---|---|
| سجل الأعضاء، التوزيع، بطاقة العضو | `members` | ✓ | ✓ | ✓ | ✓ |
| إضافة عضو، الاستيراد، الإدخال المجمّع | `membersCreate` | ✓ | ✓ | — | ✓ |
| تعديل عضو | `membersUpdate` | — | — | — | ✓ |
| أولياء الأمور | `guardians` | ✓ | ✓ | ✓ | ✓ |
| التعيينات | `appointments` | ✓ | ✓ | — | — |
| أكواد التنشيط | `activation` | ✓ | ✓ | — | — |
| الحسابات | `roles` | — | — | — | — |
| إصدار شهادة، تصميم الشهادة | `certificate_capabilities` (`progression.manage`) | ✓ | ✓ | ✓ | ✓ |
| حركة عهدة | `inventoryMove` | — | ✓ | — | — |
| حقول النشاط، مسار الاعتماد | `activityFields` / `workflow` | — | — | — | — |

**What they do there, in one line each.** A `unit_leader` runs one unit: they record attendance, run activities, see
their scouts, award badges and issue certificates. A `dgsl` runs operations across the group: the same, plus the
structure, membership, media, the stores and the guardians. A `gsl` is the group's accountable officer: everything the
deputy does, plus approvals (finance, applications, progression) and archiving, and minus the store movements.

Two findings from the same measurement:

* **A `unit_leader` opens the organisation's dashboard, its reports and its health area today.** The health screen
  refuses them (no `safeguarding.read`), but the dashboard and the reports do not ask for a unit: they are
  organisation-wide screens reached from an account that runs one unit. That is a scope question the routing change
  does not answer, and it is recorded here rather than fixed by guesswork.
* **`leader` cannot open two of the leader portal's own screens.** It carries no `service.view` and no
  `calendar.view`, so `/leader/service` and `/leader/calendar` are absent from its menu — another reason to retire the
  role rather than widen it. It also carries `members.create`, `members.update` and the four messaging codes, which
  `unit_leader` does not.

## 2. The gap: the leader portal, screen by screen

The leader portal before this change: the centre and the register (meetings), service hours, the calendar, awards,
badges, the announcements feed, a `members` entry pointing at a placeholder, and a `messages` entry pointing at **a
route that did not exist**.

| Administrative screen | Leader portal, before | Verdict |
|---|---|---|
| لوحة المتابعة | Leader centre (`/leader`) with the leader dashboard and the unit's meetings | counterpart exists, narrower by design |
| التقارير | none | **same screen, limited scope**: the area already draws its tabs from `report_filters` per account, so it is mounted, not rebuilt |
| الهيكل | none | **not a leader's screen**: organisation structure is the group leader's governance work — the bridge (§3), not a new screen |
| الأشخاص | entry with no screen | **same screen**: the registry already scopes its rows by `app.can_access_member`; mounted at `/leader/members` |
| الصحة | none | **needs its own door**: `safeguarding.read` is held by none of the three roles; the module's own gate refuses them, so nothing is mounted |
| الأنشطة | none | **same screen, limited scope**: `activities.manage` is held by all three; mounted at `/leader/activities` |
| الشارات | `/leader/badges` | counterpart exists |
| الإعلام | none | **the bridge**: a media commissioner's work, not a unit's |
| النقل | none | **same screen**: it stands on `activities`; mounted at `/leader/transport` |
| الشهادات | none | **same screen**: `progression` is held by all three; mounted at `/leader/certificates` |
| التقويم | `/leader/calendar` | counterpart exists |
| الإعلانات | feed only (`/leader/announcements`) | **compose is a new screen** if a unit leader is to post; today only `gsl`/`dgsl` hold `announcements`, so it is the bridge for them and a decision for the owner |
| المحادثات | entry, no route | **defect**: the route is added |
| العهد | none | **the bridge** (dgsl holds `inventory.manage`) |
| المالية / المصروفات | none | **the bridge** (gsl holds `finance.approve`) |
| الإعدادات / الأدوار | none held | nothing to mount: correctly refused |

## 3. What the change does

1. **`app.account_roles(user)`** — the roles an account holds, from `user_roles` *and* from the post a live appointment
   points at. A real group leader or unit leader is made by an appointment, not by a row in `user_roles`; a rule that
   reads only one of the two routes the real people by accident.
2. **`app.my_portal()`** — the leader portal for `leader`, `gsl`, `dgsl`, `unit_leader`; the administrative portal for
   anything that administers the organisation. An administrative role wins over a leadership one.
3. **`app.portal_access()`** — the home portal and the areas the account may enter, in one answer. This is what keeps
   a group leader's governance screens open while a unit leader is held to their own portal: `gsl` and `dgsl` may
   enter the administrative area, `unit_leader` may not. Without it, routing the group leader would have closed
   structure, membership, finance, media and the stores — a function removed by a routing change.
4. **The leader portal's menu** gains the registry, the activities, the transport, the certificates, the reports, and
   the governance bridge (`/admin`, drawn only for an account holding `organization`).
5. **`leader` is left exactly as it was.** Making it a synonym of `unit_leader` was tried and reverted: copying
   `unit_leader`'s grants turned three deliberate refusals in the harness green at once (certificate issue, badge
   approval, another unit's calendar), because `unit_leader` carries `progression.manage` and `attendance.manage` that
   `leader` does not. The role holds no post and no real person holds it. **Recommendation: retire it and move its four
   test accounts to `unit_leader`** — the owner decides.

## 4. What is still open

* **Announcements composition for a leader.** `gsl` and `dgsl` hold `announcements` and reach the compose screen
  through the bridge; a `unit_leader` holds nothing, so a unit leader cannot post. If the owner wants a unit leader to
  post to their own unit, that is a new screen with a unit scope, and a decision.
* **The organisation-wide dashboard and reports on a unit leader's account.** They open today and are not scoped to a
  unit. After this change they are no longer reachable, which is the honest state until the screens learn a unit scope.
* **`/no-access` has no route.** `resolveHomePath()` answers `/no-access` for an account holding nothing, and the
  router has no such path, so the person lands on «not found». Pre-existing; recorded, not fixed here.
