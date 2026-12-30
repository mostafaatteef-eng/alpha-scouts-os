# Changelog

## 2026-12-30: a success clears the identifier's count and leaves the address's window (0310)

- **The address count stops being clearable by one success.** `0309` started counting failed sign-ins by address as well
  as by identifier, and measured both from the last success. One successful sign-in therefore wiped the address's count
  too, so the spray ceiling `0309` added could be reset at will by signing in to any account from the same address.
  `0310` records a success without an address: the identifier's count still resets (a person who mistypes and then gets it
  right is not punished afterwards), and the address keeps its fifteen minutes of failures. The ladder in
  `supabase/functions/_shared/backoff.ts` is unchanged.
- **The drift gate is a script now.** `npm run db:drift` runs `db/scripts/check-migrations-applied.mjs` and `npm run
  verify` calls it last, so the check that production has applied every migration on the branch runs on every push from
  the machine that holds the connection. `--warn-when-unmeasured` makes a runner without `SUPABASE_DB_URL` print WARN and
  exit 0 instead of failing every deploy; the warning says the check did not happen.
- `0310` asserts the value it produced rather than a row count, using a documentation address and deleting its own rows;
  1823 database checks pass (was 1679 at the previous entry).

## 2026-12-29 — notifications with a producer and a reader, and a log you can read (0277)

- **Notifications, end to end.** `notifications` (0007) had a table, RLS and nothing else. `0277` gives it a unique
  identity per event (`user_id, kind, subject_id`), an audience function (`app.notification_audience`) that reads the
  same tables `app.has_permission` reads, and three real producers: a badge recorded and waiting for approval writes one
  row per approver in the same transaction as the award; a meeting that finished with no register and an invoice past its
  due date with a balance are materialised for the person who can act, when they open the bell or the screen
  (`app.notifications_sweep`, idempotent through the unique index). Reading, clearing one row and clearing all are
  `app.my_notifications`, `app.notification_read`, `app.notifications_read_all`. Nothing is written for anybody else.
- **The screen and the bell.** `/notifications` lists what is waiting with its facts, the screen that acts on it and a
  way to say it was seen; the shell's top bar carries the count, which the shell deliberately left out until it meant
  something. A kind this build does not know draws no link rather than a guessed route.
- **The audit log, read.** `audit_log` has recorded every change since 0008 with no reader. `app.audit_page` answers one
  page for an administrator: who (name read at query time from `profiles`), what (action), when (Cairo), which module
  (`app.audit_module_of`, drawn from the log itself) and the fields that actually differ. `/admin/audit` filters by
  module and by Cairo date, pages, and exports the rows it is showing as CSV — quoted, BOM-prefixed for Excel, and
  formula-guarded so a name is data and not a formula.
- **One new area key.** `app.my_capabilities()` appends `audit` (`is_admin() or audit.view`), the client's
  `CAPABILITY_KEYS` carries it, and the menu entry is absent for an account that does not hold it. The same expression
  refuses `audit_page` and `audit_modules`, so the menu and the screen cannot disagree.
- **After review, by looking at the screens:** a notification card printed two dates with nothing to tell them apart
  (the meeting's own time and the moment the row was written), so each is now labelled — «الحدث» / «اتسجل» /
  «الاستحقاق» for the event and «أُرسل» for the row — and only one is drawn when they are the same minute (the badge
  row carries `awarded_at` for exactly this). The audit log's answer to «مين» is no longer «مش معروف»: a row with no
  account is «النظام», with a hint that it was a data load or an automatic step, and a row whose account is gone says
  «حساب محذوف». The field column names the 88 columns of the audited tables in Arabic and keeps the identifier for a
  column it does not know. The module filter is «المجال», because «الوحدة» is an organisational unit elsewhere in this
  product.
- 23 new database checks (1679 total, 0 failed) and 16 new unit tests; two previews (`notifications`, `audit-log`) read
  at 390 and 1280 with no sideways scroll and correct RTL.

## 2026-12-29 — the landing page rewritten for the visitor it has

The owner read the deck and decided, section by section. The page is now what a cold visitor needs: what this is, what
their child does, how to start.

- **Three values, three programme areas.** «الخدمة» left قيمنا with its sentence and البرنامج with its own, and the
  section says «كل نشاط بيدخل تحت واحد من تلاتة مجالات». No fourth area was invented to keep a number.
- **Sixteen sentences and blocks gone.** The age-band policy, the programme approval cycle, the publishing-consent
  caption, the member-data question and its answer, «مفيش تسجيل ذاتي», the footer's «صفحة عامة», «منذ أول اجتماع»,
  «تُقاس بما يفعله العضو», the verification block, its FAQ question, the privacy line, the three join steps, the
  «مش لاقي قائد وحدتك» line, and the value and area named «الخدمة».
- **The hero speaks to a parent:** «مخيمات ورحلات ومهارات، من أول شبل لأول قائد.» and «بنعلّم الأطفال والشباب يعتمدوا
  على نفسهم، ويشتغلوا في فريق، ويساهموا في مجتمعهم — والأنشطة بيقودها الشباب نفسهم.»
- **The layout fault is fixed:** the highlighted phrase is a kicker above the heading, so it never lands after a full
  stop and it holds whatever the label's length. All four headings on the page use it.
- **The FAQ is two questions:** how do I join, and I forgot my password.
- **«تواصل معنا» is not in this patch.** Its copy is written and agreed; the section waits for the `contact_requests`
  table and the public insert path, because a submit button that posts nowhere is the dead control AGENTS.md rule 7
  forbids. The FAQ's join answer still describes the activation code until that section lands, so the page points at
  nothing that is not there.
- The public verification route is untouched: the landing page stops linking to it, and its removal belongs to the
  patch that owns it.

## 2026-12-29 — the rule becomes a gate, the badge comes out, the role gets its name

Three decisions from the owner after the sweep, folded into the same change.

- **The empty state is a state, not advice.** The line that told the reader the service was unavailable and to try again
  or call the administrator is gone from every screen in both languages, and with it every "try again", "reload the page"
  and "check your permissions". The removed sentences are not quoted here; this entry records the decision.
  What remains is the state line («مفيش بيانات للعرض» / "Nothing to show yet", «مفيش أعضاء لسه»، «مفيش نشاط بالحالة دي»)
  and the buttons that lead out of an empty screen. A failed read says what failed («مقدرناش نقرا البيانات») and stops
  there. `auth.genericNotice` left with its paragraph: the sign-in screen keeps the form and the link out.
- **The header badge is removed.** «نسخة تجريبية» / "Preview version" was the last thing in the product saying it was
  not the real thing. The badge, its key and the branch that rendered it are gone; nothing replaces it in the header.
- **The administrator is «مدير النظام».** 29 sentences renamed, and the role label on the accounts screen with them.
  «مسؤول» stays where it means a different responsibility (مسؤول التواصل، مسؤول مالي، بند من غير مسؤول). Tables, columns
  and identifiers are untouched.
- **`check-copy` makes it permanent.** `scripts/check-copy.mjs` reads both locale files, every string literal in `src`
  (comments stripped, previews excluded, so it covers `src/core/access/copy.ts` and the spreadsheet headers), and the
  three documents against their own narrower list. It fails with file and line on eight banned families — the database,
  the build, the server, the schema, the connection state, invented data, «مسؤول النظام», and «موظف»/staff as a word
  for a person — and it runs in `npm run verify`, so a push cannot bring any of them back. 214 sources, 10,624 strings.

## 2026-12-29 — the product's own voice: no sentence about how it was built

The owner asked that every sentence which signals a machine-made system leave the product. The tells were not in the
domain text; they were the product talking about itself.

- **The not-configured state, in 58 places, said what the build lacked.** The sentences that named the database, the
  server and the missing connection — in Arabic and in English — became the two sentences a product actually needs: the
  screen title «مفيش بيانات للعرض» / "Nothing to show yet", and, where the screen explains itself, what the screen is for.
  The state still says why it is empty; it no longer says what a build is missing.
- **The reassurance that nothing was invented is gone.** The sentences promising that no names, charts or figures were
  made up are gone; a screen that is empty says it is empty.
- **The screens stopped narrating their own wiring.** Lines describing where the data is read, where the totals are
  computed, and what the server does on the next request each became the fact the reader needs, or nothing.
- **Developer instructions left the product.** Lines telling the reader to run the app against a configured database, or
  naming a seed file or a migration, are gone from every screen in both languages.
- **Demo data keeps its label, in a product's words.** «بيانات صناعية» became «بيانات تجريبية» / "Sample data", and the
  preview badge reads «نسخة تجريبية» / "Preview version" instead of a line naming the server. Rule 8 still holds:
  development data is marked.
- **The portal home reports the account, not the plumbing.** The status card names the account and the last refresh
  instead of the connection, the session and the schema. The removed sentences are not quoted in this entry: the
  changelog records the decision, not the words that left.
- **Four dead keys deleted** (`status.designSystemReady`, `status.designSystemReadyBody`, `status.databaseUnverified`,
  `status.databaseUnverifiedBody`): no screen reads them, and each narrated the build.
- **The English documents speak in the project's voice.** README, `IMPLEMENTATION_STATUS.md` and `CHANGELOG.md` no
  longer describe the work as done by a producing side other than this repository: the deployment side applies
  migrations and owns the pipeline, and this repository writes, tests and ships.
- **Tests updated where they pinned the old sentences** (`advancement`, `app`, `auth`, `members`, `organization`,
  `unit-distribution`, `e2e/app.spec.ts`); the assertions now read the new copy, and two of them assert the stronger
  thing: that «قاعدة البيانات» never appears on the screen at all.
- No behaviour changed. No route, query, permission, migration or component was touched: `src/app/locales/*.json`,
  `src/core/access/copy.ts`, one public-page sentence, the four documents, and the tests that pin copy.

## 2026-12-28 — Phase 01: the shell's visual language and the motion register

- **Sidebar.** A panel (white on stone, one hairline) instead of a transparent column; sticky brand block; group
  headings at the heaviest weight in the column with a rule that runs to the panel edge, and 16px of air above each
  group. Measured before: the heading was 12px/600 in the muted colour against entries at 15px/500, so seven groups over
  twenty-one rows read as one flat list. Entries are 40px rows at 14px/500, icons pinned to a 1.75px stroke so twenty
  Lucide shapes read as one family, and the active row is a filled shape with a 3px inline-start bar rather than a tint
  alone.
- **Top bar.** The language and theme buttons step back to the quiet variant, the identity keeps its weight and is
  separated by a hairline, and the bar is 60px. The phone bar's labels go from 10px to 11px with a 48px target.
- **Content hierarchy.** Metric figures at 32px against 12px labels, card titles at 15px/700, table cells at 13.5px with
  11.5px headers: the scale is deliberately uneven so a screen has one obvious focus instead of a wall of one density.
- **Motion.** Five new tokens (`--as-dur-enter`, `--as-dur-sheet`, `--as-stagger`, `--as-rise`, `--as-ease-enter`) and
  `design-system/motion.css`: content rises 6px and fades once per first visit, rows and cards stagger 40ms apart, a
  sheet rises twice that far, and `prefers-reduced-motion` removes all of it. `useEnterOnce()` is the one line of shell
  behaviour added.
- No colour changed. No navigation structure changed: `portals.ts` and the menu data are untouched, so the six-group
  restructure is free to land on its own.

## 2026-12-28 — Phase 01: ALPHA Design System foundation

- **Palette.** Adopted the owner's Phase 01 palette as proposed — Deep Petrol `#123D40`, Primary Teal `#247B75`,
  Scout Gold `#C7A15C`, Stone `#F4F1EA`, Dark Text `#202B33` — and corrected only where measurement failed: teal is
  4.47:1 on Stone, so teal *text* uses `--as-primary-ink` `#1D6A65` (5.64:1) while `#247B75` stays the fill (white on
  it is 5.04:1); gold is 2.14:1 on Stone, so it is an accent fill only and gold text is `--as-gold-ink` `#6E5518`
  (6.26:1). Full table in `docs/DESIGN-SYSTEM.md`.
- **Type.** Self-hosted IBM Plex Sans Arabic (400/500/600/700) and Inter (variable 400–600), `design-system/fonts.css`.
  No request leaves the product for a font. Arabic is tuned on its own leading (1.75 body, 1.3 headings), zero
  letter-spacing, and figures get their own leading so a number never floats in a 1.75 line box.
- **Tokens.** `design-system/tokens.json` is rebuilt: colour, type, space, radius, elevation, motion, z-index, and a
  dark theme derived from the same petrol hue. `tokens.css` regenerated (`node scripts/build-tokens.mjs --check`
  passes).
- **Components.** `design-system/app.css` gains the Phase 01 layer: every state defined once (default, hover,
  focus-visible, active, disabled, loading, error, success), 44px touch targets on coarse pointers, tabs, pagination,
  stepper, toast, tooltip, uploader, chart frame, table-to-card list below 640px, two-column metrics on a phone, skip
  link, and a global reduced-motion guard. Two undefined custom properties (`--as-shadow-lg`, `--as-fs-sm`) that
  silently invalidated a shadow and a font size are fixed.
- No screen, route, permission, migration or query is touched in this change.



## 2026-12-28 — the owner's wording batch: camps, subscriptions, one access screen, an Arabic catalogue

- **«النقل والرحلات» is the camps area.** The menu entry, the area's tab bar and every `transport.*` sentence in
  `ar.json` and `en.json` now read as camps (a camp with a start, an end, a place, a vehicle and a roster). No path, no
  table, no function and no screen was removed: the vehicles-and-drivers screen and the routes screen are still there,
  under the same paths, because a camp still needs them.
- **The plans concept left the money area.** The «الخطط» tab, the `FeesPlans` screen and its development preview, and
  the `fees.plans.*` texts are gone. The work stayed: `FeesTypes` edits the subscription types (monthly, activity) inside
  the subscriptions screen, on the same `app.fees_plans` read and `fees_plan_save` write. `/admin/finance` is the
  subscriptions screen now; `/admin/finance/plans` lands there instead of on a not-found page.
- **Roles and permissions are one menu entry.** `AccessArea`/`AccessTabs` draw the two existing screens as tabs of one
  subject; `/admin/roles` and `/admin/permissions` keep their paths, so every old link still lands on its screen.
- **The permission catalogue reads in Arabic.** The permissions screen's picker, its module headings, its effective list
  and its override rows, and the roles screen's matrix, print `permissionLabelAr` / `permissionModuleAr` instead of the
  catalogue's English description. The code itself is unchanged and stays on the row as its title: it is what the
  server checks.
- **The import screen offers a template.** `public/templates/member-import-template.csv` carries exactly
  `IMPORT_COLUMNS`, and the screen downloads it beside the file picker. A test reads the file through the same
  `parseCsv`/`toRows` the upload uses and fails if the two lists ever drift apart.
- **A badge says how many of its lines it asks for.** `0251` carries `badges.requirements_required_count` into
  `app.member_badge_ledger` and `app.my_badge_requirements`; the scout's requirements screen prints «المطلوب 5 من 8» and
  the leader's badge screen prints «5 من 8 مطلوبين», with a null count reading as every line.
- **One name for badges and awards in the member portal:** `nav.myProgressRanks` and `progression.portal.title` are
  «الشارات والأوسمة». The leader's progression screen keeps «الشارات والترقيات»: the two are different screens, and one
  name for both would put two identical entries in one menu.

**Numbering note for the merge queue:** this branch's migration is `0251_badge_required_count_in_reads.sql`. A parallel
branch carries `0251_meetings_preparation_and_patrol_audience.sql`. Both are numbered 0251 and only one can win on
merge; the queue renumbers this one.
## 2026-12-28 — the leader enters the leader portal, and keeps the work that lives there

- `0255`: approving or rejecting a badge now asks `progression.approve` and nothing else. `0155` wrote the guard as
  `approve OR manage`, which undid the owner's own ruling recorded in the same file — a unit leader holds
  `progression.manage`, so they could approve a badge while the certificate path refused them the same kind of act.
  The door (`app.badge_capabilities`) answers the same expression, so the button and the function cannot disagree.
  `revoke` is left on `progression.manage` and recorded as a question in `BLOCKERS.md`, not changed.
- **Live defect fixed, found while auditing the portal:** the leader portal's «المحادثات» entry pointed at
  `/leader/messages`, a route that did not exist. The menu drew it for every account holding `messaging.view` — a
  leader, a group leader, a deputy — and the click landed on «not found». Found on a real account, not in a test:
  nothing in the suite checks that a menu entry's path is a route, and that check is now on the list.
- `0254` rewrites `app.my_portal()`: `leader`, `gsl`, `dgsl` and `unit_leader` are named the leader portal, and an
  administrative role still wins over a leadership one. The roles are read from `user_roles` **and** from the post a
  live appointment points at (`app.account_roles`), because a real leader is made by an appointment.
- `0254` adds `app.portal_access()` (and its `public` wrapper): the home portal plus every area the account may enter.
  A group leader may enter the administrative area — the structure, membership, finance and the stores are the group's
  work — and a unit leader may not. Routing alone would have closed the group leader's governance screens.
- **The deprecated `leader` role is left exactly as it was, and that is a measured decision.** Making it a synonym of
  `unit_leader` by copying that role's grants was written, then reverted: three deliberate refusals in
  `db/scripts/verify-schema.mjs` turned green the moment the grants landed — a `leader` who issues certificates,
  approves a badge, or reads another unit's calendar. The role carries no post and no real person holds it; retiring it
  is the owner's decision, with its four test accounts moved to `unit_leader`.
- The leader portal gains the member registry (with its own tabs and the member's file), the activities, the transport,
  the certificates and the reports, each mounted at a `/leader/...` address over the same component and the same
  server call as the administrative copy. Every screen's own links read the base they are drawn in
  (`src/app/portalBase.ts`), so no link inside the leader portal drops the person into the administrative shell.
- `docs/phase-02/LEADER_PORTAL.md` records what each leadership role opens today, the screen-by-screen gap against the
  leader portal, and what remains open (announcement composition for a unit leader; the organisation-wide dashboard and
  reports on a unit leader's account; `/no-access` having no route).


## 2026-12-27 — M08 Activities: cancellation and fee release

- `0127` adds the cancellation record (`cancelled_at` / `cancelled_by` / `cancellation_reason`, enforced by
  `activities_cancelled_ck`) and `activity_fee_charges`, the link between an activity fee and the M13 invoice that asks
  for it.
- `0128` adds `activity_fee_charge`, `activity_cancel_preview`, `activity_cancel` and `activity_fees` with their public
  wrappers: charging a participation fee as a real invoice, and cancelling an activity as one transaction that cancels
  the roster, reverses the payments, voids the unpaid invoices, releases the charges, notifies the registrants and
  audits the lot.
- `0129` closes the generic status move to `cancelled`, so there is one path.
- Screens: the cancellation dialog (`ActivityCancel`) opens from the activity's own moves and states what it will do
  before it does it; `activity-cancel` is added to the development preview.

## 2026-12-27 — M05 stage advancement: the promotion act (0125–0126)

- Added the act itself: `app.promote_member_stage` moves a scout to the stage their birthday puts them in, in a unit of
  that stage, with an effective date, a required reason and the name of whoever recorded it (0125).
- Added `member_stage_history`: one row per move, a partial unique index on (member, destination stage) that makes a
  double press impossible in the database, and a reversal that keeps the row and writes its own reason
  (`app.reverse_member_stage`).
- Added one read for the leader's panel — `app.member_advancement` — carrying the placement, the age level, the target,
  the units with their place counts, and the full history.
- `app.award_rank` now takes the effective date, locks the member row before reading the state, and answers a duplicate
  with `rank_already_awarded` instead of a constraint error (0125). The two-argument signature is dropped.
- Widened the act's gate to `progression.update` — the code the leader's template carries — through one predicate
  (`app.can_advance_programme`) and the same expression in `app.my_capabilities` (0125). No new permission code.
- Added the leader's panel (`StageAdvance`), its development preview (`/dev/preview/stage-advance`), the Arabic and
  English strings, 21 database checks, 13 unit tests and 4 measured layout tests at 320, 390 and 1440.
- Not done on purpose: no promotion to a stage the age does not name, no scheduled (future) promotion, and no delete of
  a promotion record.
## 2026-12-27 — member digital profile and external document links (0121–0122, in review)


## 2026-12-27 — privileged TOTP MFA and AAL2 authorization (PR #27, under CI review)

- Added migration 0153 to require a Supabase Auth AAL2 session for administrator and active finance-authorised accounts. The central app.is_admin and app.has_permission functions enforce the gate server-side while preserving appointment-derived permissions.
- Added a protected /mfa route for TOTP enrollment, QR/manual setup, challenge and verification. The route gate checks the server's MFA requirement and returns the person to the intended destination after verification.
- Added AAL1-denial/AAL2-restoration PGlite assertions for administrators and finance accounts, and confirmed ordinary unit leaders and guardians are not forced into privileged MFA.
- Extended the staging integration script to enroll real TOTP factors for synthetic administrator and finance accounts, verify AAL1 denial and AAL2 restoration, and remove the temporary Auth users/factors in cleanup.
- No production migration or real user MFA factor was applied. Hosted staging remains pending its separate project and GitHub secrets.

# Change log

## 2026-12-27 — isolated Supabase staging integration gate (PR #18)

- Added a manually triggered GitHub Actions workflow bound to the `supabase-staging` environment. It refuses the known production project ref and verifies that the database URL identifies the configured staging project.
- Added `db/scripts/verify-supabase-staging.mjs`: six temporary Auth identities (administrator, two unit leaders, member, guardian and finance), two synthetic members in separate development-only units, real Auth sign-in, RLS visibility checks, finance least-privilege, membership-number Edge Function sign-in and generic credential-failure checks.
- Generated member, guardian and Auth records are tracked for cleanup in a `finally` block. No real member data is used and no production migration or Edge Function deployment is part of this workflow.
- Added `docs/STAGING-TESTS.md` with the one-time staging project and GitHub environment secret setup.
- CI passed: 59 Vitest files, 1,088 database/RLS checks, 40 application E2E, 81 layout E2E and staging script syntax. Main Pages deployment run 52109885996 succeeded; all four desktop/mobile production smoke tests passed.
- **Not yet executed:** hosted staging role-matrix checks require a separate Supabase staging project and its GitHub environment secrets. This is not inferred from the green isolated test suite.

# CHANGELOG.md — ALPHA SCOUTS OS (ASOS)

## 2026-12-27 — member digital profile and external document links (0121–0123, CI + Pages deployed; Supabase activation pending)

- Added a member profile view from the members registry, showing personal, guardian and organisational placement details.
- Reconciled documents with owner decision B-04: HTTPS links, description and date only; no uploads or object storage. Migration 0122 removes the temporary storage bucket and upload-only metadata introduced in 0121, then creates scoped, audited external-link records.
- Added a development preview, Arabic/English labels, HTTPS URL validation, member-scoped SECURITY DEFINER RLS helpers, schema assertions and a scope guard on the SECURITY DEFINER member profile RPC.
- Added a preview-first manual Supabase migration workflow requiring SUPABASE_DB_URL; a second run with explicit production confirmation is required to apply.
- CI passed 410 unit tests, 1,063 database/security checks, 40 application E2E tests and 66 layout E2E tests; GitHub Pages deployment succeeded (run 52103367161). Live Supabase migrations remain unapplied and require the manual workflow.


## 2026-12-27 — executive dashboard analytics (0100, in review)

- Extended the existing `public.dashboard_summary(uuid)` contract with privacy-preserving attendance aggregates for the latest 12 Cairo weeks, grouped by stage and unit; upcoming registration/capacity totals; and task counts visible to the current account.
- Rebuilt `/admin` as an interactive executive dashboard: six KPIs, stage distribution, weekly attendance trend, attendance by unit, upcoming registration-versus-capacity chart, attendance mix, operational insights, task summary and upcoming activities.
- Added attendance filters for stage, unit and latest 4/8/12 recorded weeks. Stage and unit chart selection updates the attendance analysis. Added aggregate-only CSV export and browser print-to-PDF styling.
- Kept the dashboard on the existing summary RPC and `SECURITY INVOKER`; the analytics payload does not include member identifiers, names, birth dates, guardian data or health data.
- Restricted rank/badge/journey tables are excluded rather than receiving broader grants. Financial and safeguarding detail is not included in the general dashboard.
- Added backward compatibility: until migration 0100 is applied, the existing RPC payload remains readable and the dashboard explicitly labels the new analytics as pending rather than reporting false zeroes.
- Limitations: no historical membership-growth chart without membership event history; browser print-to-PDF rather than a native PDF pipeline; no XLSX generation or saved views.
- Status: synchronized with current `main`; CI passed on run 52095102912 (395 unit tests, 1,003 database checks, 34 app E2E and 55 responsive-layout E2E). Production migration 0100 and live verification remain release gates.

## 2026-12-27 — members can be distributed into their units (0094)

- **The distribution screen.** `/admin/members/distribution`, a seventh tab in the members area: the stages with the
  count of members waiting to be placed, a multi-select over the members sitting in a stage's intake unit, one target
  unit, a confirmation that states how many move and where to, and the record of every move. A per-unit view shows who
  is in each unit and moves people between them. Nothing is drawn that was not read: with no backend the screen says so.
- **The members list can be narrowed to a unit.** It could be searched by name and filtered by status but not by unit,
  so "who is in this unit" had no answer short of opening every row. `app.search_members` already took `p_unit`; the
  registry now passes it.
- **A move is one act, not forty.** `app.members_move(uuid[], uuid, text)` validates the whole selection first (member
  exists, is in scope, the unit is active and belongs to the member's stage and gender, the unit has the places), then
  writes one row per member in one transaction. One `update … where id = any(...)` from the browser would have run every
  row's capacity check against the same snapshot, so twelve members could enter a unit with two places left; the loop is
  what makes the placement trigger count what the previous statement wrote.
- **Refusals stay codes.** `members_required`, `member_not_found`, `member_out_of_scope`, `unit_not_found`,
  `unit_archived`, `unit_not_in_stage`, `gender_not_unit`, `unit_full` — the same codes the member form uses, because it
  is the same rule and must not be worded twice. The screen writes the sentence, in both locales.
- **The record has a home, so nothing new was created for it.** `audit_events` (0027) takes one row per moved member with
  the actor, the batch id, the from-unit and the to-unit, written in the same transaction as the move; `members_moves`
  reads it back joined to the member and the unit codes. `audit_events` is append-only by grant, not by convention.
- **No table, column or data change.** 0094 is functions only. The migration's header says why: `unit_id` already holds
  the fact, the audit trail already has a table, and the bulk write needs a function rather than a column.
- **The one convention it introduces**, and the reason it is in one place: a stage's **intake unit** is recognised by its
  code, `INTAKE-<stage code>`, computed by `app.intake_unit_code`. `members.unit_id` is `not null`, so there is no
  "unassigned" state; the members who have not been placed are the members sitting in that unit. DECISIONS.md records
  the assumption, the alternative column and what reversing it costs.
- **Checks.** 833 database checks, 0 failed (22 new: the read model, the intake code, a three-member move, the audit
  rows and their batch, the log read back, the no-op move, the cross-stage refusal, the empty selection, the full unit,
  the leader's scope in both directions, and the read gate). The new screen has 7 unit tests; the members list gained
  one for the unit filter; the two tab-bar tests that pin the members tabs were updated for the seventh tab.

## 2026-12-27 — M12 merged onto the shell that holds at 320 (0078, 0079)

- **Internal messaging arrives**: `conversations` with one thread per pair, `conversation_participants` as the audience
  snapshot, append-only `messages`, `message_reads` as the receipts, and one unread counter computed in one place. Staff
  only, twice over: the gate asks for a staff account *and* the permission, and a trigger refuses to add a scout or a
  guardian to a conversation.
- **Merged, not copied.** The bundle's versions of `Layout.tsx`, `routes.tsx`, `portals.ts`, the locales,
  `verify-schema.mjs` and `i18n.test.ts` were built before the 320 shell fix, so only their blocks were applied: the two
  routes, the two menu entries, the locale keys, the 39 database checks and the counters. The bundle's `Layout` would
  have restored the wrapping header.
- **One capability map.** `useCapabilities` merges the messaging module's own answer (`messaging.view` and friends) into
  the map `my_capabilities` produces, so the navigation keeps reading one object. The day 0084 carries those keys in
  `my_capabilities`, the merge call is what disappears.
- **The locale-key repair came with it**, applied as a block as the manifest required: `guardians` and `announcements`
  built their message key from a raw reason (`guardians.states.not_configured`), which rendered a Latin key as the page
  heading in the no-backend state. Both now map the reason to a key first.
- **Three checks moved, none were weakened.** The messaging block's fixture counts depended on the encryption fixtures
  that ran before it, so the messaging block now runs first: 807 database checks, 0 failed.

## 2026-12-27 — health data is encrypted, and the key is not in the repository (0083)

- **The four `_enc` columns hold ciphertext now.** They were named for an encryption that never existed: `0004` created
  `allergies_enc`, `conditions_enc`, `medication_enc` and `emergency_contact_enc` as `bytea`, and nothing ever wrote
  anything but plaintext into them. `app.member_health_write` encrypts with `pgp_sym_encrypt`, `app.member_health_read`
  decrypts, and both are gated on the safety role or the administrator plus access to that member.
- **The key is outside the repository, in a table no client can read.** `app.encryption_keys` sits in the `app`
  schema with row level security enabled and forced, no policy and no grant to any client role; the only reader is the
  `security definer` function `app.enc_key()`. The first draft read it from `current_setting('app.enc_key')`, which any
  session of that role could have read back — a setting is not a secret. `app.enc_key()` raises when the row is missing
  — no plaintext fallback, and no row written that could not be read back. **Losing the key loses the data**; the
  backup has to carry the key separately (recorded in DECISIONS).
- **National ID is not stored.** The owner's decision: no screen shows it, no operation needs it, so the column stays
  empty by policy and a future feature arrives with its own permission.
- **The verification harness loads pgcrypto**, so the checks prove the ciphertext: the stored bytes are `bytea`, they
  carry no plaintext, the round trip returns the original Arabic text, a leader is refused on both paths, and a write
  with no key is refused before anything is stored. 760 database checks in total.

## 2026-12-27 — the role templates catch up with «the system is for leaders» (0082)

- **Three grants were missing, not decided.** `gsl`, `dgsl` and `membership` could not register a member at all — no
  `members.create`, so the «عضو جديد» tab and the import were hidden from the three roles that run the membership file.
  `programme` held no `calendar.view`, so the role that plans the programme could not see the calendar it plans into.
  0082 grants both.
- **`membership` loses the half of its name that read like clerical work**: «مفوض العضوية والشؤون الإدارية» becomes
  «مفوض العضوية». The role stays — the membership commissioner is a leadership post, not a clerk.
- **`activity_lead` stays as a limited delegation** on one activity (attendance only), not a role, and gains nothing.
- **`app.my_capabilities()` is redefined without the `applications` key**, the last trace of the feature 0077 removed.
  0076 is applied, so the key is dropped by a new definition rather than by editing the old one.
- **The two governance tabs are asserted to be the administrator's alone.** If a functional role ever holds
  `configuration.view` or `workflow.view`, 0082 removes it and says so.
- No table and no business row is dropped. The only delete is on role grants, scoped to those two codes.
- Eight database checks were added for these decisions (743 total).

## 2026-12-27 — the enrolment queue leaves the product (0077), and the shell holds at 320

- **0077 removes the applications feature entirely**: the screen, its preview, `src/core/enrollment`, three routes, the
  portal entry and its capability, the registry and links entries, the dashboard's KPI and its "needs your decision"
  card, and the whole `applications` locale block. The five tables (`applications`, `application_decisions`,
  `application_windows`, `application_otp`, `application_attempts`), the two enums and the ten functions that served
  them are dropped by the migration, which counts every table first and stops on a single row. No other table held a
  foreign key to them, so nothing had to be unlinked.
- **The permission module leaves the catalogue with the feature.** `applications.view` and its ten siblings were still
  published in `permissions`, and the roles screen reads that table (0050), so a role editor would have offered a
  permission guarding a screen that no longer exists. Cleared in foreign-key order: `emergency_access_grants` (no
  cascade), then `permission_overrides`, `role_permissions`, then the catalogue rows.
- **Two migrations were numbered 0077.** The earlier "the screen goes, the record stays" file was superseded by the
  owner's final decision and is deleted; one `0077_applications_removed.sql` remains.
- **The account bar wrapped at 390 and the bottom bar cut its last item** — both live on the published site. The header
  is one row at every width now: the address truncates with an ellipsis, leaves the bar under 380, the theme button
  keeps its icon and gives up its word on a phone, and the bar carries the logo mark where the sidebar is hidden. The
  bottom bar keeps every destination, never wraps a label inside its own box, and snaps item to item as it scrolls.
- **The counters on the organisation screen grow on a phone** (15px label, 22px figure) with a row gap, instead of the
  13px line that read as grey text.
- **`tests/unit/locale-keys.test.ts` closes the gap that let a raw key reach production.** `nav.group.stores` was
  rendered by the sidebar and missing from both locales, so the menu printed the key itself. `i18n.test.ts` compares the
  two locales with each other, and two locales missing the same key compare equal. The new test reads every
  `t('…')`, `*Key:` and `group:` literal in the source and fails if either locale lacks it. It found four more:
  `inventory.empty`, `inventory.emptyAll`, `import.emptyCode`, `org.metrics.undefinedPositions`.
- **`e2e/layout.spec.ts` measures the shell instead of looking at it** — one row in the header, no page-wide horizontal
  scroll, no label cut inside its box, the last destination reachable in the bottom bar, and the identity readable or
  gone rather than squeezed. It runs on the development harness in `playwright.layout.config.ts` at 320, 390 and 1440,
  because the shell draws nothing without a session and a shipped build has no backend.

## 2026-12-27 — what the interface offers is what the account can use (0075)

- **The owner's rule:** a tab, a link or a button the person cannot use is **not shown at all** — absent from the DOM,
  not hidden by CSS. A menu entry that opens a screen which refuses is the interface promising something the product
  will not do.
- **One server answer, read by everything:** `app.my_capabilities()` (0075) returns the areas this account holds, each
  computed as `is_admin() or has_permission(...)`. The navigation (`portals.ts` → `capability` on the item), the area
  tab bars and each screen's own gate read it, so a link and its screen cannot disagree. No screen interprets a
  permission code for itself any more.
- **The store is one menu entry with three tabs** — items, a movement, below minimum — the same shape the members area
  took, with every old path unchanged (`/admin/inventory/move?item=…`, `/admin/inventory/low`). The movement tab is
  gated on `inventoryMove`, which is the same expression `app.inventory_move` uses, so a reader sees the items and the
  shortages and not the movement.
- **One bar, not two:** `AreaTabs` and `area-tabs.css` replaced the members-only copy, so the next area does not invent
  a third.
- **The tests assert absence:** a store reader finds no «حركة على صنف» in the document; an account with `members` alone
  finds one tab in the members bar; a failed capability answer hides nothing.

## 2026-12-27 — a direct grant on a unit opens the registry (0074)

- **The gap:** `app.can_access_member` asks about **appointment**, not permission — `is_admin`, the member's own
  account, `can_access_unit` (any `user_roles` row at that unit, or an active `leadership_positions` row), or a guardian
  link. It never looks at a permission code, a scope or an override. `app.search_members` (0066) added `members.view`,
  but its expansion kept only `array['role']` sources, so a `permission_overrides` row granting `members.view` on a unit
  reached nothing: an account holding exactly that saw zero members of a unit it may read.
- **The rule now:** a role grant **or a direct grant to the person** on a scope that covers the member's unit opens the
  registry. An override is a grant an administrator makes on the permissions screen, and a permission shown there that
  does nothing is the screen lying to them — worse than a refusal, because it is silent.
- **What the registry asks, audited:** the role templates holding `members.view` are admin, dgsl, gsl, leader,
  membership, unit_editor and unit_leader — **not** `parent` and **not** `member`, so a guardian link and a scout's own
  activation open nothing. A guardian with no administrative grant holds no `members.view`, reaches no unit, and reads
  their own child only, from the link. All four are checks now.
- **A delegation still does not open the registry.** Lent authority must not hand someone a roster of other people's
  children. The two rules are independent and both are checked.
- One definition: `app.member_registry_units()` is what opens the registry, and the search and the count both read it,
  so the page and its total cannot disagree.
- The harness proves all four cases: an override on the member's unit shows that member, an override on another unit
  shows nothing of the first, a delegation shows only the guardian's own child, and an account with no grant and no
  appointment reads nothing.
- **`AGENTS.md` §10 gained the bundle rule:** a bundle that carries a shared file is compared with HEAD before the
  merge, and one missing a single key, route, preview entry or check that exists at HEAD is rejected automatically.
  Shared files are merged by addition; `db/scripts/verify-schema.mjs` is never copied over. (Written after the M10
  bundle arrived with a locale file from before 0067.)
- **Two sentences that were not true on the store:** a reader (`inventory.view` only) was told «مش مسموح لك تشوف
  المخزن» while the store was on screen — it now says «مش مسموح لك تحرّك المخزن», a new key, and `inventory.states
  .forbidden` is untouched. And an item that is not in the store came back as «قراءة المخزن فشلت» — the `22023`
  `item_not_found` is now its own answer («الصنف مش موجود») with the way back to the picker.

## 2026-12-27 — the store answers for itself (0067)

- **The move screen asked for a permission nobody holds.** `inventory_move` (0063:552) accepts `inventory.update` or
  `inventory.manage`, but the screen's own gate was `capabilities.manage`, and so was the link into it from the list.
  An account holding `inventory.view`, `create` and `update` — the ordinary administrator — could open the store, see
  an item, and not record a movement. Both gates now use `move`.
- **`app.inventory_capabilities()` is the store's own answer**: `is_admin() or has_permission(...)` for each action,
  including `move`, which is named for the action rather than for a code. A screen that reads `my_permissions` and
  decides for itself what a code means is a second opinion about authorization; this one asks the server. The harness
  proves the case that failed: an account with view + create + update and **no** `manage` gets `move: true` and records
  a supply with no appointment.
- **An item that is not in the store no longer reads as a permission problem.** When the detail call fails, the screen
  says so and offers the way back to the picker instead of leaving the refusal to speak for itself.
- **`import.doneBody` fixed rather than recorded:** «{{members}} عضو اتسجلوا، و{{guardians}} ولي أمر» became two
  counters, each in its six forms — «3 أعضاء اتسجلوا، وولي أمر واحد» — and its exception left the i18n guard.
- **The i18n guard got its second rule:** a quantity placeholder that is not `{{count}}` — `{{hours}}`, `{{pending}}`,
  `{{members}}` — is a counter that never met the plural function, and the test now fails on it. The three values that
  genuinely quote a number are named one by one, and the list only shrinks.

## 2026-12-27 — the scout's portal (0065) and one scope expansion (0066)

- **The scout's own portal.** `/member` is a real screen: the member's own record, their attendance, their approved
  service hours, their unit's live announcements, their unit's activities and four badges. `/member/profile` is the
  full file and `/member/activities` the activities with every badge. All three read one server function,
  `app.my_member_home`, so the header's numbers and the sections' numbers are the same numbers.
- **No member id anywhere.** None of the portal functions takes a member parameter, so a screen cannot be pointed at
  another scout: `my_portal`, `my_member_home`, `my_activities`, `my_badges`, `my_attendance_totals`,
  `my_service_totals` — the harness asserts that none of them has a `uuid` argument. The isolation checks prove
  member A, B and C each read only their own row, and member A's page never contains member B's code.
- **The badges are derived, never granted.** `badges` and `member_badges` have existed since 0005 and nothing has ever
  written to them; the four rules read attendance, approved service hours and activity registrations and insert
  nothing. The harness proves the derivation by changing the data: one corrected attendance row takes the attendance
  badge away, and adding 45 approved hours earns the hundred-hour badge.
- **Every counter on the portal goes through the plural function**: «حضرت 5 من 5 اجتماعات» (few), «10 ساعات مستنية
  الاعتماد», «ساعة واحدة / ساعتان / 8 ساعات / 45 ساعة». The first draft wrote «5 اجتماع» and «8 ساعة» by hand, which is
  the same defect the service module shipped once; the six CLDR forms are in the locales and the i18n counter test fails
  any new counter that lacks them.
- **A scout's account gets its role at activation**, at the member's unit scope (the `activation-activate` function),
  and signing in sends them to `/member` (`app.my_portal`); a guard moves a scout away from `/admin` and `/leader`.
- **0066: a permission held above a unit reaches the unit.** `app.my_permitted_units(p_permissions, p_sources)` is one
  generic expansion; `my_attendance_units` (0064) and the new `my_service_units` are both calls to it. The service
  hours screen read the raw scopes and kept only `scope_type = 'unit'`, so an organisation-wide or section-wide holder
  saw «مفيش وحدة مرتبطة بحسابك» — the same defect 0064 fixed for the register.
- **0066: the registry reads by permission — from a role.** `app.search_members` and `app.count_members` ask
  `can_access_member` (what row level security already said) **or** `members.view` held by a role on a scope covering
  the member's unit. A **delegation does not open the registry**: this system holds children's records, and authority
  lent for a temporary job must not hand someone a roster of other people's children. The source filter is where that
  sentence lives, and the harness checks it — the guardian in the fixtures holds a delegated organisation-wide
  `members.view` and still sees only their own child.
- `app.can_access_unit` is untouched: it is the row level security every screen reads from, and changing what it means
  is the owner's decision, not a migration's.

## 2026-12-27 — the members screens are one entry with tabs

- **Five menu entries became one.** The registry, the new member, the import, the appointments and the activation codes
  were five peers in the menu, which reads as five different subjects. They are one subject: the members. The menu now
  carries `الأعضاء` once, and the five screens sit behind a tab bar (`MembersTabs`) drawn by a pathless layout route
  (`MembersArea`).
- **Every old path still works** — `/admin/members`, `/admin/members/new`, `/admin/members/import`, `/admin/appointments`,
  `/admin/activation`. The tab bar moves between screens; it is not a new router. A bookmark, a link in a message and the
  back button all land where they did.
- **The edit screen belongs to the registry tab:** `/admin/members/:id/edit` is the list with one row opened, so the tab
  bar shows «سجل الأعضاء» while editing.
- **No new permission and no migration.** The screens' own gates are unchanged.
- The bar scrolls sideways on a phone instead of wrapping into two rows that push the content down; at 390 it fits in one
  row with all five labels.
- One unit test asserts the five hrefs, the navigation's accessible name and `aria-current` on the active tab. A
  development harness (`members-tabs`) draws the bar over the registry fixture for the two screenshots.

## 2026-12-27 — inventory and the uniform store (0063), merged

- **M15 Inventory** merged from a patch bundle: items with a kind, a unit of measure and a minimum; movements of kind
  supply, issue (to a member, a unit or a meeting) and stocktake; and a low-stock screen. **The balance is the sum of
  the movements**, and `inventory_items.quantity_on_hand` is a cache written only by the movement trigger — a guard
  refuses any other write to it, and `app.inventory_reconcile` proves the cache equals the sum.
- **A movement is never edited or deleted**, an issue larger than the shelf is refused as `insufficient_stock` with the
  available and requested quantities, and the unit of measure is locked after the first movement.
- **Two blockers found and fixed by the module's owner before merge:** `inventory_move` asked for `inventory.manage`,
  which no role holds, so the owner's own account could not move stock; and `inventory_reconcile` had no `execute`
  grant, so its own check failed with `permission denied`. The first is the class recorded in `AGENTS.md` §10.
- **Merge work done here:** routes, nav (a new `nav.group.stores` heading), preview registry and links applied to a moved
  tree; locales merged rather than overwritten; the database block placed above the summary; `inventoryFixture`'s
  `move` given an explicit `Promise<InventoryWrite>` return type (tsc failed without it); the three quantity sentences
  changed from `{{count}}` to `{{quantity}}`, because a quantity with a unit of measure is not an Arabic count and the
  plural rule does not apply to «40 قطعة»; and one test changed from `getByText` to `getAllByText` where the same number
  appears in the notice and in the ledger.


## 2026-12-27 — service hours (0062), merged

- **M20 Service hours** merged from a patch bundle: a leader records hours against a member, edits a record, and a
  reviewer approves or rejects with a reason; two totals screens read what the database computes (`service_member_totals`,
  `service_unit_totals`). 33 database checks, 15 unit tests, two preview screens.
- **The hours counter is a counter**: «ساعة واحدة / ساعتان / 3 ساعات / 6 ساعات / 11 ساعة / 100 ساعة», through
  `service.hoursCount` with the six CLDR forms — the v1 bundle wrote `{{count}} ساعة` by hand and produced «6 ساعة».
- **Merge work done here:** the two routes and the nav entry applied to a moved tree; the locale namespace merged rather
  than overwritten; the database block placed above the summary; **11 bare-element selectors in the module's stylesheets
  moved onto classes** (`.sv-field__input`, `.st-field__input`, `.sv-reject__input`) so the page-scope test keeps its
  guarantee; the English `hoursCount` given the three forms the counter test requires in both locales; and one test
  changed from `getByText` to `findByText` where it raced the fetch — it failed once here and passed in the module's own
  tree, which is the definition of a flaky test rather than a passing one.


## 2026-12-27 — announcements (0061), merged; and a permission held for the whole organisation opens the register (0064)

- **M11 Announcements** arrived as a patch bundle and was merged here: one audience per announcement
  (`all` / `stage` / `unit` / `role`), a Cairo publication day, an optional inclusive expiry, and a state computed in one
  place (`app.announcement_state`) that both the staff list and the reader's feed ask. Four routes (management, and the
  feed in the leader, member and parent portals), two preview screens, 35 database checks, 11 unit tests.
  **Merge work done here:** the four route/nav/registry/link lines applied to a tree that had moved on since the patch's
  base, the locale namespaces merged rather than overwritten, the database block inserted above the summary line, and
  the patch's own stylesheet moved off bare-element selectors (`.an-field input` → `.an-field__input`) because the
  scope test added yesterday rejects new ones.
- **`app.my_attendance_units` (0064)**: the leader centre kept only `scope_type = 'unit'` from `my_permission_scopes`, so
  a person holding `attendance.view`/`.update` for the whole organisation was told «مفيش وحدة مرتبطة بحسابك» while the
  database would have accepted their write — the owner's own account among them. The function expands the scope a
  person holds (unit, section or organisation) into the units it reaches, and the screen reads units from it.
- **A person with no attendance permission gets an empty list, not an error**, and a section-scoped holder sees exactly
  the units of that section — both asserted in the harness.


## 2026-12-27 — who corrected a register row, and the attendance rate (0060)

- **`app.meeting_register` names the people**: `recorded_by_name`, `corrected_by_name` and `corrected_at`. The register
  knew a row had been corrected and not by whom, which is the first question asked about a corrected register.
- **The rate has one definition, in the database**: a meeting that has **started** counts, `present` and `late` are
  attendance, and a member with no row was not there. `app.attendance_rates(org, from, to)` answers the same question
  per member over a range, and the register reads the same definition — a rate computed in the screen would be a second
  one, and the two would disagree in front of a parent.
- **A meeting that has not happened is not counted against anybody**, and a member is not charged for meetings before
  they joined.
- **The register shows it**: «صحّحها {{الاسم}}» on a corrected row, and «حضور ٨٠٪ من ٥ اجتماعات» per member. The rate
  sentence uses the plural keys, like every other counter.
- **A counter test now exists** (`tests/unit/counter-plurals.test.ts`): any sentence with `{{count}}` must carry the six
  Arabic forms. 26 older counters do not yet, and are listed as debt that only shrinks — the same ratchet as the CSS
  scope test, which went from 31 to 26 in this zip.

## 2026-12-27 — the member form asks before it draws

- **A page stylesheet was styling a shared component's elements.** `.mf-field input { padding … }` reached inside
  `DateField` and ate its 22px boxes: the year showed as `20`. The rules now carry the page's own class
  (`.mf-field__input`), and `tests/unit/page-css-scope.test.ts` fails on any page rule that ends in a bare
  `input`/`select`/`textarea`/`button`. 26 legacy rules remain, listed as a ratchet that only shrinks.
- **The form asks the database for permission before it draws**: `public.has_permission('members.create' | 'members.update')`
  is read with the member, and a person without it sees why instead of filling a form that will be refused at the end.
- **The unit list is filtered strictly by stage**: no stage chosen means no units to choose, and the control is disabled
  until one is.
- **Capacity is proved on a unit built for it**: two places, two members, the third refused as `unit_full` naming the
  unit — and editing a member in a full unit is still allowed, because capacity is about joining.


## 2026-12-27 — every date field is the product's own, and the registry has a way in

- **The member form shipped with the browser's date control**, which draws `mm/dd/yyyy` in the browser's language on an
  Arabic screen: `lang` is ignored for `input type="date"`. The product already had `DateField` for exactly this, so the
  fix is not two fields — **every date in the product now passes through it**. `DateField` gained a `date` mode that
  drops the two time boxes and answers `YYYY-MM-DD`, and `Applications` (which still had a native date input) was moved
  onto it too.
- **A test now fails if any screen draws its own date control**: `tests/unit/date-inputs.test.ts` scans `src/` for
  `type="date"`, `datetime-local`, `time`, `month` and `week`. A second implementation cannot come back quietly.
- **«عضو جديد» is a button inside the registry**, not only a menu entry: the menu asks a person to know the screen
  exists, and the registry is where they look for a member.
- **Required fields say so before the save**: first name, family name, gender, stage and unit carry a marker drawn by the
  label, so the field's accessible name stays the label and the mark is the same asterisk `DateField` uses.
- **The small glyph in the notes box was the textarea's resize grip** — a browser affordance that lands in the corner a
  control is expected in, in a right-to-left layout. The box no longer resizes; three lines is what notes need.


## 2026-12-27 — adding a member and editing one, from the screen (0059)

- **The registry could read and search; nothing in the product could write a member** except an approved application and
  the import. `app.members_save` writes a new member or an existing one, and `app.member_for_edit` gives the form the
  values it starts from.
- **A refusal is a code here too.** The function raises with `message` = a code and `detail` = its parameters as JSON
  (`app.save_problem`), so the screen writes the sentence under the field the code belongs to. The rules stay in the
  triggers — placement, gender, capacity — and the function asks them first only so the screen can name the field; if
  the two ever disagree, the trigger wins and the write fails.
- **The number is the registry's.** `app.issue_membership_number` allocates it inside the transaction; a number typed
  into the form for a new member is checked and used only if it is free, and an existing member's number never changes
  (0015 refuses it).
- **One guardian per phone**, the same normalisation as the import (`0…` → `+20…`, Arabic digits translated), and
  clearing the guardian on an edit removes the link without deleting the person — a parent may still have another child
  in the unit.
- **A unit that is full is a refusal with a name**: «الفرقة «n1-a» كاملة (24 أعضاء)», not a silent save.
- **`/admin/members/new` and `/admin/members/:id/edit`**, with the units filtered to the chosen stage, and a preview
  entry (`/dev/preview/member-form`) over fixed fixtures.
- **Three product decisions recorded** (`DECISIONS.md`, `BLOCKERS.md`): guardian consent removed, documents are external
  links, no public application form. B-04, B-10, B-29, B-30 and B-31 are decided, not open.


## 2026-12-27 — 0055 was restored byte for byte, and the refusal codes moved to 0058

- **A process error, corrected in the right direction.** `0055_member_import.sql` had been applied to the database and
  was then edited in place to change how a refusal is worded. The tree and the database disagreed, which is the one
  state a migration history cannot survive. `0055` is back to its applied content — verified by hash,
  `bddcfa85cac48fde172f86608fed2b94c6cae6ffc48b914a9faef1c7a500ff95` — and the change is a new migration.
- **`0058_import_problem_codes.sql`** adds `app.import_problem(code, params)` and re-creates the import functions with
  `create or replace`, so the database ends up holding exactly what the tree holds.
- **The rule is written into `AGENTS.md` §10**, not only agreed in conversation: a migration that has been applied to
  any environment is never edited again — not its SQL, not a comment, not a sentence inside it. The next number is how
  a change is made, and `create or replace` is how a function is corrected.
- **Numbering, as assigned:** `0058` refusal codes, `0059` `members_save` and the member screen, `0060` who corrected a
  register row.


## 2026-12-27 — a refusal is a code, and the sentence is written by the interface

- **`app.members_import_validate` no longer builds sentences.** It answers `{code: 'unit_not_in_section', params: {unit:
  'B-9', section: 'north-1'}}`, and the screen turns that into Arabic from `import.problem.*` in the locales. The reason
  is not style: a sentence built in SQL makes every wording change a migration, and the wording of a refusal is the
  part most likely to change.
- **The screens carried mixed-language refusals before this**: «unit_code غير موجود في القسم: B-9». Latin identifiers
  from our side inside an Arabic sentence are a broken template, not a technical term. The rule is now asserted twice:
  a unit test over every code in both locales (no Latin letter of ours in an Arabic sentence), and a DB check that the
  server returns nothing but ASCII codes and parameter names — the person's own values, like `B-9`, are the only
  exception.
- **`app.import_problem(code, params)`** is the one place a refusal is shaped, so every code has the same two keys.
- **A permission code now says what it means.** The workflow screen's permission field shows the code (it is the code
  the database checks) with its Arabic sentence underneath — «تعديل الأنشطة» — composed from the catalogue's
  `module.action` shape by `src/core/permissions/labels.ts`. A code the catalogue does not know says so in plain Arabic
  instead of guessing.
- **`check-docs` is green again**: the two GitHub Actions URLs in `IMPLEMENTATION_STATUS.md` and `TEST_REPORT.md` were
  removed; the run numbers and results stay, the repository URL does not. A check that is always red teaches people
  that red is normal.


## 2026-12-27 — importing a roster from a spreadsheet (0055)

- **The import exists as a screen**: `/admin/members/import`, three steps in the order the server enforces — choose
  what the file is about, read the file, look at what would happen, then write. Nothing is written before the button
  is pressed, and the screen says so in one line at the top.
- **The file never leaves the browser.** `FileReader` reads it, `src/core/import` turns it into rows, and the rows
  travel to the server as JSON. No upload, no storage bucket, so B-26 (file upload) stays closed and no new
  privileged surface was opened for this feature.
- **`.xlsx` as well as `.csv`**, with the spreadsheet parser loaded lazily: the `read-excel-file` browser chunk is
  **53,894 bytes** on its own and is fetched only when the chosen file ends in `.xlsx`. A CSV import never pays for it.
- **One validator, two callers.** `app.members_import_validate` is the single place that decides whether a row is
  acceptable; the dry run (`app.members_import_preview`) and the write (`app.members_import_commit`) both call it.
  A preview that could disagree with the write is the defect this shape removes.
- **The whole file or none of it.** The commit runs in one transaction: if any row is refused, nothing is inserted, and
  the screen cannot reach the write button while a row is refused. A half-imported roster is a roster nobody can trust.
- **A batch id, and an undo.** Every write records `member_imports` and `member_import_rows`; the screen lists the
  batches and undoes one. Undo removes exactly the members and guardians that batch created and refuses (`22023`) if a
  member of the batch already has a record, because deleting a member someone has since edited is not an undo.
- **The file's purpose is an explicit choice**: «أعضاء شغّالين» writes people as active members in their units,
  «أسماء تقديم» writes them as applicants who have not joined. A `status` column in the file overrides the choice, and
  the screen says that before the file is chosen.
- **The phone column is normalised, not trusted.** Arabic-Indic digits are translated, a leading `0` becomes `+20`,
  and the number is stored in the same form the rest of the system uses. One guardian per phone: two children of the
  same parent share one guardian record instead of producing two. A file without a phone column is accepted, and
  nothing is refused for the missing column.
- **The import does not create structure.** Section, stage and unit codes are resolved, and a code that does not exist
  refuses the row with the code named in the dry run. A typo must not silently create a unit.

## 2026-12-27 — the file button is a button, and the chosen file has a name
- The file input's native control rendered "No file chosen / Choose File" in English inside an Arabic card, and it sat
  next to the styled label instead of inside it. The input is now visually hidden inside the label (still focusable,
  with a focus ring on the label), and the chosen file's name appears under it on the inline-start edge.


## 2026-12-27 — a section with no units is a section (0056)

- **`app.org_chart` and `app.org_tree` joined `units` and `scout_stages` with an inner join**, so a section with no
  units returned no rows at all: it did not appear in the tree, and it did not appear in the section list of the unit
  form, because both are drawn from the same call. The first thing an administrator does — create a section — produced
  a screen that looked as if nothing had happened, and the unit form could never be submitted. Both functions now use
  left joins, and the unit columns are nullable because a section without units has no unit to describe.
- **The rule this family taught, written down:** a read that only returns things that already have children cannot show
  the first one. It is now asked of every read function, and the harness checks it as a rule: every section in the
  database must appear in the chart and in the tree.
- **A unit is created from the form and the tree redraws itself**, with no manual reload — asserted end to end in a
  unit test that counts the reads: the empty structure first, the unit after the write.
- **The import (0055) does not create structure.** It resolves a section, a stage and a unit by their codes and refuses
  a row whose structure does not exist, naming the codes in the dry-run. A typo in a unit code must not silently create
  a unit; the structure is a deliberate act by an administrator.

## 2026-12-27 — the structure can be started from the interface (0057), and a preview route to see it

- **`app.create_section` (0057)**: `create_unit` and `archive_section` existed and nothing created a section, while the
  unit form asks for a section as a required field. The application could not be started from its own interface. The
  function follows `create_unit` exactly: the code is validated (`^[a-z0-9-]{2,24}$`), `organization.create` is asked in
  the database, a duplicate code is refused with `22023`, and the audit entry is written in the same transaction.
- **The unit form reads `scout_stages`.** Its stage list was built out of the stages of existing units, so on a new
  organisation it offered nothing while the catalogue held nine stages — the screen was asking the wrong question, not
  blocked by a policy. The stages are read from the catalogue, and a test fails if the form offers anything but the
  nine.
- **«قسم جديد» is a form on the organisation screen**, in the structure module rather than in enrollment: enrollment
  consumes the structure, it does not create it.
- **`/dev/preview/<key>` — one route that draws any screen over fixed fixtures**, outside the application shell, for
  review at 390 and 1440 with no backend and no session. Seventeen screens are registered; a test fails when a
  `*Preview.tsx` page is not. It is refused in a production bundle three ways: the route is registered under
  `import.meta.env.DEV`, the registry carries a sentinel, and `scripts/check-bundle.mjs` fails the build if it finds the
  sentinel or any chunk named after a preview. `AGENTS.md` now requires a preview entry for every screen that needs
  data to be judged.
- **The preview sits outside the application shell.** It was registered among the shell's children, so the shell's
  top bar and bottom navigation were drawn around every preview — the very bars that hid the save button. It is a root
  route now, and a browser measurement confirms it: no shell element on the page, the strip present.
- **A click inside the preview stays inside the preview.** A previewed screen's own links point at real routes
  (`/leader/attendance?meeting=…`), so the first click left the fixtures. `previewHref` maps a real path to the preview
  that draws the same screen and carries the query, and a path with no preview is left alone.
- **The register is previewable with a full fixture**: twelve members across the four states, a corrected row, the
  counters, and the save bar in both conditions — off with nothing to save, on after a change. Measured at 1440 and 390:
  the button is 1244×40 and 194×40, the element at its centre point is the button itself, and the page carries no shell.

- **Every reference table a form reads is checked as a rule**: for each of `scout_stages`, `organizational_sections`,
  `subunit_types`, `position_definitions` and `configuration`, an administrator and a unit leader must read every row
  that exists. A missing policy is a failing check, not a report from the owner.

## 2026-12-27 — one version row, and the payload the server was refusing

- **The two configuration screens share one row.** The fields screen still printed the server's word `superseded` in
  English inside an Arabic page and offered «انشر» for a version the server refuses to publish, because the row and
  the status vocabulary had been copied into each screen. `VersionRow` and `versions.status.*` are now the only copy:
  a status the vocabulary does not know reads «حالة غير معروفة» instead of the machine value.
- **The label comes from which version is live, not from the stored status.** Every version that was ever published
  keeps `status = 'published'` in the store, so a row that had been replaced still read «منشور» next to the live one —
  a screen that told its reader there were two live versions. A row now reads «منشور» only when it is the live one,
  «متجاوَز» when a live version has replaced it, and «مسودة متحققة» while it is a draft. «ارجع للإصدار ده» is offered
  on the replaced rows only.
- **Going back works on both screens.** The workflow screen's «ارجع للإصدار ده» was refused while the same call made
  by hand succeeded: the screen rebuilt the payload from the stored version and always included
  `auto_close.days_after_end`, as a JSON null when there was no number. `app.validate_activity_workflow` refuses a key
  it finds that is not a number (`22023`), so the request was refused before anything was written. The key is now sent
  only when there is a number, and a round-trip test asserts that rebuilding a stored payload gives back exactly what
  the store holds.
- **The fields screen has «ارجع للإصدار ده» too**, with the same rule as the workflow screen: an old version is not
  published again, a new draft copies it with a written reason, and the old row stays superseded.
- **A permission code stays a permission code.** `activities.update` in the workflow table is not translated; it is
  the name the catalogue uses, and an Arabic label in its place would break the link between the screen and the
  catalogue.

## 2026-12-27 — the browser suite runs before a push, and the leader portal is tested as itself

- **`npm run verify:full`** is `verify` plus Playwright on both viewports, and `AGENTS.md` now says a push requires it.
  `verify` never ran the browser suite, so a green `verify` had never seen a rendered page: the end-to-end suite was
  failing while every other gate was green, and `main` moved ahead of production on that basis.
- **The leader portal is asserted as its real screen**: the end-to-end test still expected the old landing page
  («بوابة القائد», no navigation, "not connected yet") for `/#/leader`, which has been the leader centre since
  slice A. It now asserts the centre's own title, its navigation, and the state it reports in an unconfigured build,
  and it asserts that the landing-page notice is absent.
- **The guard for unfinished portals is general**: a list of portals whose screen is real, and a list of the ones
  still landing pages. Opening the next portal moves one line between the lists; the guard does not get deleted with
  the first portal that becomes real.
- **The navigation assertion asks for a visible link.** The first version matched the desktop sidebar, which is hidden
  at 390 — the mobile run failed on a hidden element, which is not evidence that the navigation is there.
- **The leader centre keeps its title in every state.** A screen that replaces its heading with an error message loses
  the one thing that tells a reader where they are, and a person arriving from a link cannot tell a broken screen from
  one that is working and has nothing to show. The state is now a card under the title, the same shape as the
  "no units" state.

## 2026-12-27 — the register (leader centre, slice B)

- **`/leader/attendance`** is a screen now: pick a meeting, one row per active member of its unit, one state each
  (present, absent, excused, late), an optional reason when the member was not there, and one save for the whole
  register. The leader's menu entry opens it, and each meeting in the centre has its own way in.
- **The screen only says "saved" when the server said so**: the success line prints the numbers `record_attendance`
  returned (rows written, rows corrected). A refusal keeps every edit on the screen and names the refusal. A request
  that came back with **no answer at all** says the outcome is unknown — not success — because a dropped network may
  or may not have committed, and a screen that guesses is worse than one that admits it. Retrying is safe: the same
  register is not written twice, and a retry after a successful first attempt is recorded as a correction.
- **Only the rows whose state changed are sent.** `record_attendance` counts a row it rewrites as a correction, so
  resending the whole list would report twenty corrections for one edited member. The counts a leader reads are the
  work they actually did.
- **After a save the register is read back from the server**, so the rows show what is stored — including the
  `corrected` mark on a row somebody changed — instead of what the screen hoped.
- **The save bar stays at the bottom of the screen on every width.** On a desktop the button was at the top of the
  card, so a register of thirty members meant scrolling back up to save. It is one bar, the same on a phone and on a
  desktop, and it carries the state of the register in words («مفيش تغيير لسه» / «N تغيير لسه متحفظش»).
- **The save bar sits above the shell's own bar.** Below 1024px the shell draws a navigation bar at the bottom of the
  screen, and the save bar was underneath it: the button was in the DOM, measured inside the viewport, and invisible.
  The bar is offset by the navigation's height, and the measurement now checks that the button is the element at its own
  centre point — not merely that it exists.
- **A pressed state is filled, not tinted.** The first version filled «حاضر» and left «متأخر» almost flat, so a row
  marked late looked like a row marked present with a reason box under it. Each state now has its own filled colour,
  and a reason box appears only for a member who was not there.
- **Recording is refused before the meeting starts**, in the database (`22023`) and on the screen: the states are
  disabled and the reason is written out, because a register filled a week early records intention and looks exactly
  like one filled afterwards.
- **The refusal, not the server's sentence**: the leader centre now maps a refusal code to a sentence in the person's
  language instead of printing whatever the server wrote.
- Counters carry Arabic's plural forms: members, recorded, left, written, corrected, unsaved — six forms each, and the
  English three, all in the i18n test's counter sweep.

## 2026-12-27 — the date field says `16:37`, not `16/37`

- **The separator belongs to the position, not to a second expression**: `{0:'/', 1:'/', 2:' ', 3:':'}` — a slash
  inside the date, a space between the date and the time, a colon inside the time. The fourth box was drawing the
  third box's slash, so the hour and the minute read as another date.
- **A test of the rendered text, not of the value**: the field is rendered with a known value and the boxes are read
  in order with the separators the component actually drew, which must be exactly `05/03/2027 16:37`. The old tests
  passed because they only asked what the field produced, and the field produced the right value all along.
- **The dead selector is gone**: `.df__input#year` matched nothing (the id is `<fieldId>-year`); the year box is
  widened by `.df__input--year`, a class the component really renders, and a stylesheet test now refuses a selector
  for an id or a placeholder that no element has.
- **No Latin placeholders in an Arabic field**: `YYYY`, `DD`, `MM` are gone; the label and the hint say what each box
  holds, and the hint is balanced so it does not leave one word on its own line.

## 2026-12-27 — the leader centre (slice A), and going back means a new version

- **`/leader`** is open and it is the leader's centre: their unit's meetings with what is recorded and whether
  recording is open yet, and a form to create one. The unit comes from the units where they hold `attendance.update`,
  so the list and the permission cannot disagree. The other leader entries stay closed until their screens exist.
- **Going back to an older version is a new version**: publishing a superseded row is refused by the server, so the
  workflow screen now offers "go back to this version", which proposes a copy with a reason — the old row keeps its
  place in the history. The configuration screen already did this through `rollback_configuration`.
- **No raw server text in an Arabic screen**: a refusal code becomes a sentence in the person's language, and the
  missing `superseded` status label is added to the workflow screen.

## 2026-12-27 — recording attendance, one mechanism (0054)

- **The permission is asked on the unit**: `attendance.update` in the unit's scope. A unit leader holds it because
  their appointment carries the role in that scope — there is no `isUnitLeader` anywhere. An administrator who wants a
  deputy to record attendance gives them the permission from the roles screen.
- **A register cannot be filled before the meeting starts** (`22023`): a register filled a week early records
  intention, and it looks exactly like a register filled afterwards.
- **Every row says who recorded it; a correction says who corrected it** — `corrected_by` and `corrected_at` are new,
  `recorded_by` stays the person who first wrote the row.
- **`app.record_attendance(meeting, entries)`** writes the whole register in one transaction, refuses a member from
  another unit, and counts what it wrote and what it corrected. `app.create_meeting`, `app.unit_meetings` and
  `app.meeting_register` are the rest of the centre's server half, each behind the same permission.

## 2026-12-27 — the permission question the screens were asking a function that was not there (0053)

- **`public.has_permission`**: a thin wrapper over `app.has_permission`, because PostgREST exposes `public` only and
  every screen that asked the question over `rpc` was answered PGRST202 — which reads to a person as "you do not have
  this permission". The workflow screen was closed to everybody, the owner included.
- **Invoker rights, no user parameter**: the check stays inside `app.has_permission`; the identity is the session. A
  wrapper that took a user id would be a privilege-escalation hole with a friendly name. `app.has_permission` is not
  touched.
- **Every other `rpc` name in the app was checked against the `public` functions in the migrations**: none other is
  missing.
- **The workflow table on a phone**: below 700px each edge is a card (from, to, permission, label, remove) instead of
  a sideways-scrolling table, and every column has a minimum width — the first one included, which is the one that was
  being cut.

## 2026-12-27 — the workflow screen and the transition buttons (no schema change)

- **`/admin/workflow`**: every edge as one table row — from, to, the permission that makes the move, and the button's
  name — so the whole rule can be read in one look instead of assembled from forms. Below it, the two switches:
  self-approval, and the automatic close with its days.
- **The automatic close says what it is**: a plain sentence states that it is recorded but not running, because a
  switch that looks live and does nothing is worse than no switch.
- **The activity list carries the moves**: each row shows the transitions this person may actually make, taken from
  `activity_workflow_for`, so a button that appears is a button that will work. A refusal that still happens (the
  configuration changed a second earlier) is shown as the server wrote it.

## 2026-12-27 — the activity workflow is configuration (0052)

- **The workflow is published configuration** (`domain = 'activity'`, `config_key = 'workflow'`): the edges, the
  permission each edge needs, whether a person may approve their own activity, and whether an activity closes itself
  after it ends — all of it data, changed from the settings screen without a migration.
- **Only two rules live in code**: no edge means no transition (an organisation with nothing published can move
  nothing, rather than falling back to a rule this file remembers), and every transition is written to the audit. An
  audit that can be switched off is not an audit.
- **`app.transition_activity(id, to, reason)`** asks, in order: does this move exist, may this person make it, is this
  person approving their own work when the configuration forbids it, and is it already there. The same move twice is
  not an error and not a second audit entry.
- **`app.validate_activity_workflow`** refuses an edge from an unknown status, an edge with no permission, an edge to
  itself, a duplicate edge, and a switch that is not a boolean.
- **`public.activity_workflow_for(activity)`** tells the screen only the moves this person may actually make.

## 2026-12-27 — the field screen, and the form that fills it (0051 unchanged)

- **`/admin/activity-fields`**: the published field list, the editor, and the versions side by side. Editing is a
  draft with a reason; publishing is a separate button behind `configuration.publish`, and a person without it sees
  "needs the publish permission" instead of a button that will fail.
- **The list is read, not written into the screen**: it comes from the published configuration through
  `activity_custom_fields`, so the list an administrator edits and the list a leader fills in are the same rows.
- **The form**: the activity form's review step carries the custom fields for the draft, saving the whole map through
  `set_activity_custom_fields`. A value whose field was removed from the definition is shown read-only with a note,
  because it exists and hiding it would be a quiet deletion.
- **`core/fields`**: the mapping between the editor's shape and the payload the server validates, the six types, and
  the problems the editor names before a round trip. The rules stay the database's.
- **`0051` is unchanged** and was not applied again.

## 2026-12-27 — custom fields on an activity: a published definition, and values the database checks (0051)

- **The definition is configuration, not a second settings system**: `domain = 'activity'`, `config_key = 'fields'`,
  through the same draft → publish → version → rollback path as the activity types (0043). `app.validate_field_definitions`
  adds the part only a field has — a type from a closed set (text, number, select, boolean, date, file), options for
  a select, and the two booleans — and then hands the payload to the generic validator.
- **Values live in `activities.custom_fields`**, keyed by field code, checked by the database at the moment of writing.
  A value of the wrong type, a select value outside its options, a bad date, an empty file path, and a key nobody
  defined are all refused with `22023`.
- **History is not rewritten**: a value whose field was removed or disabled survives a later save untouched, and can
  only be written back byte-identical — so the path cannot be used to store something nobody defined.
- **Required is a rule for the form, not for the archive**: the trigger checks shape on every write, while `required`
  is enforced by `app.set_activity_custom_fields` — the moment a person saves the form. A field that becomes required
  therefore cannot make an old activity unsaveable.
- **`public.activity_custom_fields(activity)`** answers with the enabled definitions and every stored value in one
  call, behind `activities.view` / `activities.create`.

## 2026-12-26 — owner-approved TEMS strategy

- Recorded ASOS-STR-001 and its seven binding strategic decisions, adoption classifications, grouped capabilities and phase gates.
- Linked the policy from the constitution and decisions; documented successful CI run 52008240702 without claiming full Phase 00 acceptance.
- Documentation only: no application, database, authorization or infrastructure changes.

## 2026-12-26 — a cached page recovers itself when a deploy removed the bundle it asks for

- **What happened:** after a deploy, a browser holding the previous `index.html` requested bundle files the new
  deploy had removed. They answered 404, nothing rendered, and the page was blank with no styling — on
  `/#/admin`, in front of the user.
- **Why the version check did not help:** it lives in the bundle, and the bundle was the thing that failed to load.
  A guard against this has to be in the HTML, because the HTML is what is cached.
- **The guard is an inline script in `index.html`, before any module script.** It listens for `error` in the capture
  phase (resource errors do not bubble) and reloads once with `?r=<timestamp>`; a marker in `sessionStorage` makes a
  loop impossible, and the application removes the marker after it mounts, so the next deploy can recover again.
- **Tested against the built `dist` in a real browser:** `e2e/asset-guard.spec.ts` intercepts the main module and
  answers 404 once, then asserts exactly one recovery navigation with the parameter, no second one, and the marker
  cleared — desktop and mobile, 4 passing.

## 2026-12-26 — four findings from the review of the new flow

- **The public read asked for columns a visitor is not granted.** `PUBLIC_COLUMNS` included `private_path` and
  `byte_size`; `anon` was granted neither in 0036, so the whole query would have failed with `42501` and the page
  would have shown no pictures at all. The public select now asks only for the granted columns, the staff list
  carries the two staff facts, and a database check pins both as unreadable by a visitor — the grant is not widened,
  because the path of the original is not the visitor's business.
- **A copy that could not be deleted after a refused publish was dropped silently.** It is recorded through
  `record_media_orphan`, and the answer is `copy_left_behind` — a state someone has to clear, not a generic failure.
- **The copy's content type was hard-coded to `image/jpeg`.** It now comes from the object itself, so a PNG is served
  as a PNG.
- The withdrawal path restores with the original's own type too.

## 2026-12-26 — publishing moves to a server-side function (0046, third design)

Three reviews rejected the browser-orchestrated flow, each finding a different way for it to stop halfway. The
reason was structural: copying a file between buckets and updating a row is a transaction across two systems, and a
browser cannot make one. Repairing the sequence again would have produced a fourth finding.

- **`media-publish` is an edge function** (`verify_jwt` on). It checks the caller's permission with the caller's own
  token, reads the original from the private bucket, writes the copy **straight to its final path** — no temporary
  key, so no half-written file in a public bucket — then updates the row, and undoes its own half if the row
  refuses. Withdrawing deletes the copy, confirms it is gone, marks the row, and writes the copy back from the
  original if that last step fails.
- **The screen makes one call.** `publish` and `unpublish` invoke the function and map its answer; no storage call
  happens in the browser at all, and a test asserts exactly that.
- **The server enforces the two rules the screen used to promise:** no DELETE policy on `media-private` for any
  client role, so a client can add an original and cannot remove one; and no SELECT policy on `media-public` for
  `anon`, so a public URL still serves a file but nobody can list the bucket.
- **`public.media_may_publish()`** is the one narrow wrapper the function uses to ask that question with the
  caller's credentials, rather than widening the `app` schema to PostgREST.

## 2026-12-26 — the four review findings on 0046

- **The public RPC the screen calls was gone.** The migration dropped `public.create_media_publication` with the old
  signature and only created the `app` one, so an upload would succeed and saving the draft would fail. The public
  function exists again with the 14 parameters, and the check that proves it now creates a row **through that
  call**, not with an `INSERT`.
- **The staff list did not carry the original or the size**, so a reopened draft looked like it had no original and
  publishing it would be refused. `list_media_publications` returns `private_path` and `byte_size`.
- **Withdrawal order.** The row was marked withdrawn before its file was deleted; a failed delete left a withdrawn
  row still serving a public URL. The file is removed first, with three attempts, and the row is marked only once
  it is really gone. A copy that will not delete is recorded in `media_orphan_objects` rather than swallowed.
- **A row with no recorded original cannot be withdrawn** (`22023`): deleting the only copy would leave nothing to
  publish again. The five rows written before 0046 are in that state until their originals are copied in.
- **One place decides the public path.** `app.media_public_target(id)` is used by the database when it publishes and
  by the screen when it copies, and a pre-0046 row keeps its existing path, so the URLs already on the site never
  change. The temporary key is random rather than the row id, and the trade-off (a public bucket has no private
  area) is written down in `ARCHITECTURE.md` §11a instead of being implied.

## 2026-12-26 — uploads go to a private bucket, and only an approved copy becomes public (0046)

- **The hole:** the screen uploaded straight into `media-public`, a public bucket, before the row was a draft
  and before anyone approved publishing. Nothing had leaked — no unpublished rows, no orphan files — but any
  uploaded file was readable at a public path whether or not it was ever published.
- **Two buckets now.** `media-private` (private) holds the original; `media-public` (still public, because the
  page reads it without a session) holds only approved copies, and only `media.approve` can write there. The
  uploader's permission no longer reaches the public bucket at all.
- **The copy is written atomically.** `storage.copy` works within one bucket, so publishing signs a short URL
  for the original, writes the bytes to a temporary key inside the public bucket, then moves it to the final
  path. A move is atomic: a partial upload is never at the path the page would read.
- **The database verifies before it believes.** `publish_media` refuses with `23514` unless the copy exists,
  and refuses again if the copy's size differs from the size recorded at upload. A row is only marked published
  after both pass; if the update fails, the copy that attempt made is removed.
- **Retrying is safe.** A copy already at the final path is not written again, and publishing a row that is
  already published with the same path returns quietly. The checks run before that return, so a retry cannot
  skip them.
- **A row whose file is missing reads as not published.** The public read policy requires the copy to exist, so
  a broken image cannot reach the page: the row simply is not shown.
- **The original is never deleted** — not on publish, not on unpublish, not on retry. Withdrawing marks the row
  first (the page drops it) and only then deletes the public copy.
- **Uploads are downscaled as well as stripped.** Re-encoding at full resolution was the real storage lever: a
  12-megapixel phone photo stays megabytes at any quality. The long edge is now 1600 at quality 0.82, which
  takes a 3 MB photo to roughly 300 KB with no visible difference at the size the page shows it.

## 2026-12-26 — whitespace is checked, not hand-fixed

- `scripts/check-whitespace.mjs` runs inside `npm run verify` and refuses trailing whitespace, more than one
  newline at the end of a file, and CRLF. It reads `git ls-files`, and falls back to walking the tree when
  there is no `.git` — a build copy must not pass this step by having nothing to check. Two issues had already
  been fixed by hand at deploy time and came back: a blank line at the end of `TEST_REPORT.md` and one trailing
  space in `verify-schema.mjs`. It also caught a second trailing newline in `0004b_helpers.sql`.

## 2026-12-26 — an unlinked reason is shown exactly as stored

- `reasonOf()` stripped the old `rollback to revision N:` prefix from **any** reason that matched it, before
  checking whether the row was actually linked to a restore. A reason that merely started with those words, or
  a row the backfill deliberately left unlinked, was then displayed with part of its text missing — which
  changes what it says, where an English prefix only looks wrong. The prefix is now removed only when
  `restored_from_version_id` is set.

## 2026-12-26 — a rollback says where it came from, in the reader's language; and a deploy stops serving yesterday's HTML

- **`0045`**: `configuration_versions.restored_from_version_id` records the origin of a restored revision, and
  `change_reason` holds only what the person typed. `0043` had written `rollback to revision 1: …` as English
  prose into the reason, which is a sentence shown inside an Arabic table; the interface now builds that
  sentence from the fact, in Arabic or English. Rows written before this keep their text — history is not
  rewritten — and `app.backfill_rollback_origin()` reads the origin out of the old prefix once, idempotently.
- **The history counter counts what is true now**: "الإصدارات: 3 · المنشور حاليًا: 1", not "3 منهم اتنشروا",
  which counted every version that had ever been published and read as if three were live.
- **A deploy no longer shows the previous bundle, and nothing new sits between the browser and the page.**
  GitHub Pages sends `index.html` with `cache-control: max-age=600` and ignores `_headers`, so after a deploy the
  browser could keep the old HTML, and with it the old bundle's file names: the new route read as "not found"
  and the navigation was missing entries. The build now emits `version.json` with the id of the build it just
  made, and the page fetches it with `cache: 'no-store'` on load and reloads once if the ids differ. No service
  worker, no cache storage: there is no layer that could serve an old build, and the worst case is one extra
  reload. A first attempt used a service worker and was rejected in review for exactly that risk.

## 2026-12-26 — the form reads the configuration, and the configuration has a screen

- **The activity form reads `config_value('activity', 'activity_types')`** instead of a constant in the
  component, and says which list it is showing. `not_published`, `error` and `not_configured` are three
  different sentences above the list, because they are three different situations with three different next
  steps; `published` shows nothing, since there is nothing to explain.
- **A kind already stored on a draft is never hidden.** The published list governs what a *new* activity may
  choose from; a draft holding a kind the organisation has since disabled or dropped still shows it. Hiding it
  would rewrite the record on the next save, which is the opposite of what a configuration change should do.
  `withStoredKind` is that rule, and it is tested for the disabled case and the removed case separately.
- **`/admin/configuration` is the screen that changes it.** It shows the version in effect with its revision,
  publication time and reason, the list in the order people see it, the full history with what each revision
  changed against the one before it, and two actions: propose a version and publish one. Publishing is a
  button only for a holder of `configuration.publish`; a propose-only user sees the same screen with no
  publish button at all rather than a button that always fails. Rolling back is presented as what it is: a
  new revision carrying the old payload, published, with the versions after it left in the history.
- **The change summary is computed from the two payloads**, not stored: added, removed, renamed, reordered,
  shown or hidden. A revision that changed nothing says so.
- **No author name is shown.** The version rows carry `author_id` and `approved_by`, and there is no profiles
  read wired to turn those into names; printing a UUID, or a name guessed from it, would both be worse than
  leaving it out. That is the one thing this screen is missing.

## 2026-12-26 — activity types become configuration (0044)

- **The six types are a published configuration**, same codes and order as the array that was in the form.
  `0044` seeds them when an organisation exists; `supabase/seed.sql` carries the same payload for a database
  whose organisation is created later. Both are guarded and idempotent: an existing definition is never
  overwritten, and a version waiting for an approver is published on a later run rather than duplicated.
- **No activity row is read or written.** An activity whose stored `kind` is not in the list keeps its own
  text — checked by storing one (`jamboree`) and reading it back.
- **The approver is decided in the same statement, and it is a real one.** `config_published_needs_approver`
  is checked at insert time, not deferred, so the row is inserted either as `published` with the actual holder
  of `configuration.publish` and `published_at`, or as `validated` with no approver at all — never published
  with a placeholder, and never fixed by a second statement that would not run.
- **The three branches are tested as three cases**, on the path production takes rather than the one the
  harness finds easy: no organisation → nothing is created; organisation and a configuration administrator →
  published with that administrator as approver and readable through `config_value`; no holder of
  `configuration.publish` → stored as validated, not served, waiting for an administrator to publish it.

## 2026-12-26 — the configuration store (0043)

- **`configuration_definitions` / `configuration_versions`**: a definition per (organisation, domain, key) and
  a series of versions with a status, a reason, an author and an approver. Publishing moves
  `active_version_id`, supersedes the previous version and writes the audit row in one transaction, behind a
  row lock — the second of two simultaneous publishes is refused because the version it holds has already
  been superseded.
- **Propose and publish are separate permissions** (`configuration.propose`, `configuration.publish`), held by
  a new `config_admin` role **only**. No leadership role carries them, `admin` included: the current
  administrator receives `config_admin` as an explicit assignment — a data row that is visible in the roles
  screen and can be revoked without touching the rest of their authority. `requires_approval` on a definition adds a
  four-eyes rule per domain as data: with it on, the author cannot publish their own change.
- **Rollback is a publish**, not a delete: the earlier payload becomes a new revision that supersedes the
  current one, and the reason is recorded.
- **Payload validation is explicit code** (`app.validate_config_payload`) keyed by `value_type`, so a
  configuration cannot gain a dependency to validate itself. A payload that does not match is refused before
  it is stored as valid.
- `app.config_value(domain, key)` returns the published payload only — never a draft — and is the runtime
  read every screen will use.
- **The shape of a list item is enforced**, and every type test is written so a NULL means *refused*: a
  missing `items` key, `items` that is not an array, an empty list, a duplicate `code`, a code that is not
  lowercase letters/digits/underscores (checked on the raw value that gets stored, so `' trip '` fails), a
  `code` or `label_ar` that is not JSON text, a `sort` that is not a number, an `enabled` that is not a
  boolean, and a payload that is not an object are each refused with `22023`. `sort` and `enabled` are
  optional — absent is fine, an explicit `null` is not.
- **A payload is judged by the definition's registered `value_type`**, not by the type the caller claims: a
  proposal that declares a different type is refused, so a `list` can never be validated as plain `json`.
- **The separation test proves separation.** The proposer fixture holds `configuration.propose` and not
  `configuration.publish`; a genuinely different draft is proposed by that account; the refusal is checked for
  SQLSTATE `42501` specifically; and `active_version_id` is compared before and after, with the status of both
  versions read back — a refused publish leaves the draft a draft and the active version published.

## 2026-12-26 — scoped permissions (phase A), and two permission defects (migrations 0041, 0042)

- **`my_permission_scopes()` (0042)** returns `(permission_code, scope_type, scope_id, source)`; the old
  `my_permissions()` keeps its signature and is marked deprecated. `app.has_permission_anywhere()` gives the
  explicit "held anywhere" answer. `app.scope_type` gains `activity`, the scope an activity lead is
  appointed to.
- **`src/core/permissions`**: one `can(code, scope)`, one `canAnywhere(code)`, one `scopeFor(code)`, cached
  per session. A scoped question with no scope answers **false** — the flat check never wears a scope's
  clothes. The three repositories now ask through it with **no condition changed**; a database without 0042
  falls back to the flat list, so no screen loses a button before the migration lands.
- **Ending an appointment now revokes it the same day (0042).** `ends_on = greatest(cairo_today()-1,
  starts_on)` kept today's date for a post that began today, so the holder kept the permission until
  tomorrow. `leadership_positions.ended_at` records the instant, and both permission paths ignore ended rows.
  A post that began earlier still ends yesterday; a same-day post ends on its start date.
- **`my_permissions()` saw nothing from an appointment (0042).** It projected `effective_permissions`, which
  predates appointments: the server allowed `attendance.manage` while the screen was handed an empty list.
  The scoped read is now derived from `has_permission` itself, so the list cannot disagree with the server.
## 2026-12-26 — media publications, and the provider return

- **Media is a record, not a file.** `0036_media_publications.sql` adds `media_publications`: storage path,
  kind, bilingual title and description, alt text, display order, status, and the consent that allows
  publishing (basis, who gave it, when). Publishing is refused by a check constraint until a consent is
  recorded; withdrawing keeps the row and requires a reason. Row level security gives an anonymous visitor
  published rows only, through a column-by-column grant that never exposes the approver.
- `app.publish_media` / `app.unpublish_media` / `app.create_media_publication` / `app.list_media_publications`
  with public wrappers, revoke-then-grant, and audit events (`media.created`, `media.published`,
  `media.unpublished`). `media.approve` is granted to the admin template, because making a picture public
  is an administrative act.
- The public bucket `media-public` is created where a storage schema exists; the four storage policies bind
  writes to `media.create`.
- `db/scripts/seed-media.mjs` uploads the five seed images with a service key and verifies each public
  object's byte size afterwards. `db/seed-media/` holds them stripped of every metadata block.
- The public page reads published rows: a feature card for the poster and a gallery for the photographs.
  No image path is written in the code, and `public/media/bazaar-alpha.jpg` is gone.
- Admin screen `/admin/media`: list with thumbnails, consent and status, upload, publish, unpublish with a
  reason. Every upload is re-encoded through a canvas in the browser, which drops EXIF and GPS before the
  bytes leave the machine.
- **The provider return was broken on the live site.** Google returns to the site root with `?code=…`;
  the root is the public page, which never asked the auth provider for anything, so the code was never
  exchanged and a signed-in visitor stayed a stranger. `AuthReturn` now runs on that return: it builds the
  provider (which exchanges the code), waits for the session through the subscription and a bounded poll,
  then goes to the remembered route or `/admin`. A provider error or an unexchanged code is shown on the
  page. `Login` no longer remembers `#/login` as the intended route, and the public page says
  «الدخول للنظام» when a session already exists.

## 2026-12-26 — appointments, and permissions that end with them

- **`0034` makes an appointment mean something.** A post is a person, a role, a place and a period, held
  in `leadership_positions` — the table that already existed. Three rules now live in the database:
  no appointment in an archived section or unit; no two overlapping holders of the same post in the same
  scope (the same post in a *different* scope is allowed, which is how a unit leader works); and a post
  with no role grants nothing, so the role is required before anyone can be appointed to it.
- **The permission is derived, not copied.** `app.has_permission` now also reads active appointments, so
  ending one withdraws the permission on the next check rather than after a sweep. Ending sets the end
  date to yesterday in Cairo, which is what "ends now" means when the rule is `ends_on >= today`.
- **The day boundary is Cairo, not UTC.** `app.cairo_today()` is used for every appointment comparison: an
  appointment that ends today still holds today, and one that ended yesterday does not, whatever the
  server clock says.
- **`/admin/appointments`** lists appointments with their person, post, scope and period, filters by role,
  can include ended ones, and creates and ends them. Every creation and ending is audited with the actor's
  role and the reason. The database's own refusals — archived, already held, no role — are shown as it
  words them, because those sentences say what the operator has to change.
- **The chart hands off to it:** a section or unit node carries «تعيين», which opens the form with that
  scope already chosen, and only appears for a user holding `organization.assign`.
- **Dates are typed, not native pickers.** A native date input renders in the browser's locale, which put
  `12/26/2026` in an Arabic screen; the field now states `YYYY-MM-DD` and the example is wrapped so it does
  not reorder inside the Arabic sentence.
- 5 screen tests and 12 database checks cover the rules, the Cairo boundary, the immediate revocation and
  the audit columns. (80 unit tests, 305 DB checks.)

## 2026-12-26 — the organisation is drawn, and only the actions the database allows are offered

- **`/admin/organization` is the chart, not a table.** Sections across, their units beneath, connectors in
  CSS so the same structure stacks into one column on a phone instead of being a wide picture squeezed
  into 390px. Zoom and pan on a pointer device; on a phone the drawing is one column and the zoom
  controls disappear, because there is nothing to zoom into.
- **Each node states what it is and what is under it:** section or unit, the stage, the leader, and the
  members against capacity with a bar that turns amber at full. A unit with no leader says «من غير قائد»
  in the node, and a section with no units says so instead of drawing an empty box.
- **Actions come from the database, not from the screen.** `0033` adds `public.my_permissions()`, and the
  chart offers create, archive, move and restore only for the permissions the caller actually holds —
  `organization.create`, `organization.archive`, `organization.assign`, `organization.update`. Someone
  without them sees the same tree with a plain «عرض فقط» line and no controls.
- **`0033` also gives `org_chart` the unit's leader**, so a gap is visible rather than hidden.
- Archived sections and units leave the tree and stay in a separate list with a restore control, which is
  the archive-not-delete rule made visible.
- 10 screen tests cover the states: no backend, no session, a failed read, a unit with no leader, a section
  with no units, an organisation with no sections, a viewer with no controls, and a user who holds archive
  but not assign. (75 unit tests, 293 DB checks.)

## 2026-12-26 — the edge functions are type-checked from now on

- **`supabase/functions` was never type-checked.** `tsconfig.json` includes `src` only, so a missing import
  in an edge function survived every `npm run verify` and shipped: `activation-generate` called
  `hashCode` without importing it, which would have thrown on the first generation request. Fixed, and the
  gate that would have caught it is now part of verify: `tsconfig.functions.json` (with a narrow Deno
  declaration and a remote-module stub) runs `tsc` over `supabase/functions/**/*.ts` before the tests.
  Proved by removing the import again: the check fails with `TS2304: Cannot find name 'hashCode'`.
- `derive()` copies the salt into an ArrayBuffer-backed view, because `crypto.subtle.deriveBits` takes a
  `BufferSource` and a `Uint8Array` over a possibly-shared buffer is not one under strict typing.

## 2026-12-26 — activation hashing without a native dependency, and the audit columns that were empty

- **PBKDF2-HMAC-SHA256 replaces bcrypt in both activation functions.** `deno.land/x/bcrypt` calls
  `new Worker`, which the Supabase Edge Runtime does not provide, so every call threw
  `ReferenceError: Worker is not defined` and activation could not work at all. Web Crypto is part of the
  runtime: no dependency, no Workers. 210,000 iterations, 16-byte random salt, constant-time comparison,
  and the parameters stored with the hash so raising them later does not invalidate printed codes.
  Recorded in `docs/adr/0001-activation-code-hashing.md`.
- **`activation-generate` calls the database as the caller, not as the service role.** The service role
  has no `sub`, so `is_admin()` is false and the permission check inside `issue_activation_code` refused
  it — correctly. The service client now only resolves the caller's identity; every write runs on the
  caller's own token.
- **No swallowed errors in the comparison path.** The placeholder path derives against a value that
  cannot match, so a member with no live code costs the same as a wrong code, and a real failure
  surfaces instead of being caught and turned into a refusal.
- **`0032`:** `service_role` may read `activation_codes` (it was granted by hand on the remote), and
  `app.audit_write` now fills `actor_role`, `actor_scope` and `reason` — three columns the specification
  asks for that were empty on every row. The reason falls back to `summary->>'reason'` so a caller does
  not have to pass it twice.
- Unit tests cover the stored format, the round trip, a wrong code, two salts for the same value, a
  malformed stored value, and the placeholder that can never match. (71 unit tests, 292 DB checks.)

## 2026-12-26 — activation codes: issued from a screen, printed once, activated from one public path

- **The activation functions are two, not one.** `activation-generate` runs with `verify_jwt` enabled:
  the gateway refuses an anonymous caller before the code runs, and the permission check inside is the
  second layer. `activation-activate` is the only path in the product reachable without a session, so it
  is hardened instead: a per-membership-number limit first (5 per 10 minutes), a far higher per-address
  ceiling second (200 per 10 minutes) because a scout group often shares one network, and one message
  for every failure.
- **Every refusal in `activate` costs the same work as a success (`placeholderHash`).** A response that
  is merely worded the same is not enough: the member lookup always runs, the code lookup always runs
  against a placeholder id, and a real bcrypt compare always runs. Activation builds three rows that must
  agree — profile, account, and the link on the member — instead of an auth user with no profile.
- **`0030_activation_candidates.sql` decides eligibility once.** The screen lists what the database will
  accept: stage age floor, no existing account, an applicant or active status, each with its reason. The
  function is invoker, so row level security on `members` still decides who is visible.
- **`/admin/activation`** issues in bulk: scope by stage or unit, see who is eligible and why the rest are
  not, confirm the number, then print. The sheet is one card per member, readable in black and white, and
  the codes exist only on that sheet — not in storage, not in a log. A per-member "new code" control
  replaces a member's live code through the same path.
- **Codes are tested for what actually breaks.** 100 generated codes must all differ and be well formed,
  and 2,000 characters must reach every symbol of the alphabet, so a counter or a seeded constant fails
  the build. (65 unit tests, 262 DB checks.)
- `import * as bcrypt` in both functions: `deno.land/x/bcrypt` has no default export, which is the class
  of bug that passes Vitest and fails on Deno.

## 2026-12-26 — the dashboard becomes the real screen, and the records it shows get their name and their bands

- **The dashboard at `/admin` is now the real dashboard.** It reads the organisation tree, the
  members, the activities and the pending applications on load, and every figure states where it
  came from. The synthetic executive mock and the `/design/*` comparison routes are deleted; the
  old links redirect to `/admin`. Nothing on the page is a number nobody can trace.
- **The activity calendar no longer disappears when a month is empty.** The month grid always
  draws, and an empty month says so inside the panel; month navigation keeps working. The empty
  state is only used by the list and card views, where it belongs.
- **Execute grants locked down (`0023`).** `app.list_activities`, `app.create_activity` and
  `app.update_activity_draft` had kept the default `PUBLIC` execute that `0021` and `0022` granted
  on top of. They are now `authenticated` only, and the revoke-first rule is written into the
  migration and SECURITY.md.
- **The organisation carries its registered name (`0024`):** «مجموعات ألفا الكشفية والإرشادية» in
  the seed, the database, the sidebar brand, the page title and the dashboard. The code
  `alpha-scouts` is unchanged.
- **Rover age band corrected to 18-24 (`0024`),** and the verification now fails if a later edit
  leaves a gap or an overlap between stages, or changes the band.
- `verify-schema.mjs` loads `supabase/seed.sql` on top of the migrations, so the reference
  configuration is proven to apply and its values are asserted (200 checks, was 187).

Format follows Keep a Changelog. Versions are stages; the project is pre-release and has no application code yet.

---

## [Stage 12] — 2026-12-26 — the executive dashboard, built to a written number system

### Added
- `docs/design/DASHBOARD-SPEC.md`: the numbers and why each one - five type sizes (12/14/20/28/40),
  three weights (400/500/600), the 4-based space scale, three named elevation levels with the shadow
  value and the elements each one applies to, hairline widths and colours, row heights (44/36), and
  the colour discipline (canvas is not paper; teal is action and data; gold is one accent).
  Sourced from the public documentation of Carbon (productive type set, base 14), Primer (spacing
  scale) and Material 3 (elevation levels 0-5); the design skills the owner fetched are not in the
  repository yet, so nothing is claimed as read from them.
- `src/design/ExecDashboard.tsx` + `src/design/exec.css` at `/design/exec`: one screen, the
  executive dashboard. Four KPI tiles with sparklines, a real attendance chart (axis with ticks, a
  dashed target line, week labels, a highlighted current value), stage distribution bars, a
  teams-attendance table with meters, and a decision queue. The period control switches between two
  real datasets; nothing else pretends to be interactive, and the footer labels the data synthetic.
- `design-system/tokens.json` + generated `tokens.css`: `--as-canvas`, `--as-canvas-2`,
  `--as-hairline`, `--as-hairline-strong`, `--as-elev-1..3`, light and dark.
- `index.html`: IBM Plex Sans Arabic 400/500/600 from Google Fonts. This is the first external
  runtime dependency the interface has; the alternative was a fallback that is not the font the
  tokens name.

### Verified
- Captured at 1440, 1024 and 390 in light and dark, and inspected: bars and meters render (they were
  inline spans with no box until fixed), the axis labels no longer collide with the target label or
  clip at the edges, the value chip stays legible in dark, and the chart keeps a legible scale on a
  phone by scrolling rather than shrinking to five-pixel type.
- `npx tsc -p tsconfig.json --noEmit` 0 errors; `npx vite build` clean.

### Review pass (owner's four notes)
- The active sidebar item is marked with a 3px inline-start border inside the row instead of a pseudo-element outside it, so no letter is clipped.
- The decision queue's actions are buttons with their word on them (راجع / اعتمد / افتح / عيّن), not an icon with the word elsewhere.
- Space above the page title 32 to 24, and the footer is a rule-aligned row instead of centred text.
- No 12px in the reading flow: the smallest in-flow text is 14. 12 survives only inside the chart SVG, where it scales with the viewBox to about 14 at 1440. Still five sizes (12/14/20/28/40).

### Known gaps in this screen
- No mobile navigation: the sidebar is hidden below 760px and there is no replacement bar yet.
- The chart scrolls horizontally on a phone instead of re-rendering a narrower axis.
- The three rejected directions remain at `/design/:direction/:screen` as reference only.

---

## [Stage 11] — 2026-12-26 — the five public RPC wrappers, and the route that would not stay

### Added
- `supabase/migrations/0020_public_rpc_wrappers.sql`: `public.org_tree`, `public.search_members`,
  `public.pending_applications`, `public.submit_application`, `public.decide_application`. PostgREST
  exposes only `public`, so every administrative screen failed at the call layer. All five are
  **SECURITY INVOKER**, execute is revoked from PUBLIC/anon/service_role and granted to
  `authenticated` only, and enum columns are returned as text so the exposed schema has no
  dependency on the unexposed `app` types. `search_members` and `pending_applications` rely on RLS;
  a definer wrapper would have let a unit leader read the whole organisation.
- Fourteen new checks in `db/scripts/verify-schema.mjs` covering the wrappers: existence, invoker
  (no `prosecdef`), grants, leader/guardian/member/admin scope through `public.search_members`,
  org_tree parity with the implementation, all five refused to `anon`, and the full submit → queue →
  decide path through `public`.

### Fixed
- `db/scripts/bootstrap-synthetic-member.mjs`: the session now sets
  `request.jwt.claims = '{}'` after connecting, so the first audited write no longer fails with
  22P02, and the synthetic member gets a `profiles` row before `members.user_id` points at it.
- `src/app/RequireSession.tsx`: the gate checked the session once per pathname change, so after it
  restored the remembered route the destination mounted a fresh gate, asked again, and dropped the
  visitor back to the sign-in wall. It now checks once on mount and lets the session subscription
  carry the rest. This was the "return to the same place" defect still biting after the first fix.
- `tests/unit/app.test.tsx` follows the same branch the page does instead of hardcoding one
  environment's answer; `tests/unit/session-gate.test.tsx` models a provider that keeps the session
  it delivered.

### Verified
- `node db/scripts/verify-schema.mjs` — **161 passed, 0 failed**.
- `npx tsc -p tsconfig.json --noEmit` — 0 errors. `npx vitest run` — **56/56**. Build, postbuild and
  the bundle credential guard clean. `npx playwright test` — **28/28** (on a build without the live
  env, which is what the suite and CI use).

---

## [Stage 10] — 2026-12-26 — digits policy: 0123 everywhere, from one switch

### Added
- `src/core/format`: the only place a number, date or money value is formatted. The locale is pinned
  to Latin digits, so Arabic screens show `1,028` and never Arabic-Indic numerals. `formatCode`
  normalises an identifier that arrives with Arabic-Indic digits.
- `font-variant-numeric: tabular-nums` on tables, metrics and badges, so columns of figures align in
  both directions.
- Two guards: a unit test fails if any Arabic-Indic digit appears in `src/` or `design-system/`, and
  another asserts the formatters emit Latin digits.

### Changed
- The one Arabic-Indic numeral in the UI copy became "8" in "8 أحرف".
- Organisation, members, applications and the dashboard render through the formatters, with `<bdi>`
  around mixed values so RTL cannot reorder them.

### Verified
- Unit **53/53**, typecheck clean. Visual check: `digits-org-desktop.png` shows 1,028 members,
  987/1,024 capacity and aligned numeric columns in an RTL table.

---

## [Stage 9] — 2026-12-26 — public wrappers for the sign-in path; provisioning over a direct connection

### Fixed
- **`.schema('app')` was not enough.** PostgREST sees only the exposed schemas, so a request naming
  an unexposed schema fails the same way the original call did. `0019_authn_wrappers.sql` publishes
  exactly two wrappers in `public` — `resolve_membership_login` and `record_login_attempt` — each
  SECURITY DEFINER with `set search_path = app, public`, with execute revoked from PUBLIC, `anon`
  and `authenticated` and granted to `service_role` alone. `app` stays unexposed. The Edge Function
  now calls the wrappers.

### Changed
- `db/scripts/bootstrap-synthetic-member.mjs` connects to Postgres directly (`pg`) instead of going
  through PostgREST. It calls `app.*` as they are, so no general wrapper exists for a script that
  runs once. The connection string, the project URL and the service role key are read from the
  environment, never printed, and the script refuses to run without them. Auth users are still
  created through GoTrue's own admin API, which owns password hashing.

### Verified
- Database **141/141** (migration 0019 applies). `node --check` passes; the script exits 2 without
  its environment variables.

---

## [Stage 8] — 2026-12-26 — service_role grants as a migration; the seed holds reference data only

### Added
- `supabase/migrations/0018_service_role_grants.sql`: the provisioning script's privileges, written
  down instead of applied by hand. Deliberately narrow, because `service_role` bypasses row level
  security and every granted table is fully open to it: usage on `public` and `app`; select/insert/
  update on `profiles`, `user_roles`, `accounts`, `applications`, `members`; select-only on the
  reference tables the script reads; usage/select on the two sequences it consumes; execute on the
  seven functions it calls. No attendance, no finance, no health, no documents, no audit log.
- `db/scripts/seed.mjs` now fails if `supabase/seed.sql` ever gains an operational row: applications,
  attendance, money, guardians or units must all be zero after the reference seed.

### Verified
- Database **140/140** (migration 0018 applies; grants do not disturb the RLS suite) and seed
  **16/16**, including the five new reference-only guards.

---

## [Stage 7] — 2026-12-26 — membership-signin: schema-qualified calls and uniform 401

### Fixed
- **The deployed function failed on its first database call.** `admin.rpc('resolve_membership_login')`
  resolves against the exposed `public` schema, but the helper lives in `app`, so every request fell
  into the error branch and returned 500. Both calls (and the two attempt-recording calls) now name
  the schema: `.schema('app').rpc(...)`. Exposing `app` in PostgREST was rejected: it would publish
  the whole helper surface for no benefit.
- **Every credential failure now returns 401 with the identical body** (`{"error":"invalid_credentials"}`),
  including a malformed request and a short input. A 500 now means the infrastructure failed, and that
  path logs the reason server-side; the caller is told only `server_error`.

### Added
- `db/scripts/bootstrap-synthetic-member.mjs`: creates exactly one synthetic member in the hosted
  project through the legitimate path - a bootstrap administrator, an application recorded by that
  administrator, then approval through `app.decide_application`, which issues the number and writes
  the decision record. The service role key is read from the environment, never printed, and the
  script refuses to run without it.

### Not done here, and why
- The synthetic member was **not** created in this repository: it needs the service role key, which is not
  held here and was not requested. Whoever holds the key runs the script.

---

## [Stage 6] — 2026-12-26 — two live-site defects fixed

### Fixed
- **A protected route opened without a session answered "page not found".** A visitor following
  a link from outside read that as a broken site, and a real 404 lost its meaning. Added
  `RequireSession`: a protected route without a session now says "sign-in required" and offers
  the way in. Short paths (`#/members`, `#/organization`, `#/applications`) redirect to the real
  route instead of falling through. When no provider is configured at all (a preview build) the
  gate opens, so each screen reports its own honest state instead of a wall.
- **The admin dashboard printed permanent status cards** ("backend not connected", "database
  unverified") whatever the real state was. A card that always says FAIL teaches people to
  distrust every number beside it. The dashboard now measures at load: connection state, session
  state, and the counts the signed-in user is allowed to read. No backend means one honest state
  card and no figures.

### Verified
- Typecheck 0, unit **40/40**, end-to-end **28/28** (4 new), build and secret guard clean,
  database 139/139 unchanged.

---

## [Stage 5] — 2026-12-26 — public application window, server side (owner decision on B-28)

The owner chose: keep counter entry **and** open a public form. Built as instructed, database first.

### Added
- `supabase/migrations/0017_public_application.sql`:
  - `application_windows`: open and close dates set from administration, **closed by default**.
  - `app.public_window_state(org)`: open, `window_closed`, or `verification_not_configured`.
  - `app.request_application_otp` / `app.verify_application_otp`: a six-digit code, stored as a
    hash (never in clear), ten-minute expiry, five attempts, single use.
  - `app.submit_public_application(org, payload, network)`: refuses an unverified phone, counts
    the per-phone and per-network hourly limits, and marks the row `public_form`.
  - `application_attempts`: every request, verification and submission recorded with its outcome.
  - RLS: `anon` can call the three public functions and cannot read a single table.

### Decision recorded
- **The public form is closed until verification delivery is configured.** `otp_delivery` is
  `none` by default, and while it is, the window reports `verification_not_configured` and refuses
  to issue a code. The form is never half-verified.
- No document upload in the public form (per the owner's instruction).
- A child's application data is readable only with `applications.view` (review permission).

### Verified
- Database **139/139** (16 new): closed by default, closed while delivery is unconfigured, opens
  when configured, hashed code, wrong code refused, right code accepted, submission without
  verification refused, per-phone limit stops the third request, anonymous reads refused,
  every attempt recorded.

---

## [Stage 4] — 2026-12-26 — enrolment server side (M03, first half)

### Added
- `supabase/migrations/0016_enrollment.sql`:
  - `applications` + `application_decisions` (append-only: the table refuses update and delete
    even for the database owner). An approval is a record of who decided, when and why, not a
    status column that can be overwritten.
  - `app.submit_application(org, jsonb)` - permission-checked, generates the reference.
  - `app.decide_application(application, decision, reason)` - locks the application row so two
    approvers cannot both decide, requires a reason, issues the membership number, creates the
    member and the guardian link, and writes the decision row in one transaction.
  - `app.guard_member_insert()` - a client cannot insert a member with a number it chose: the
    number must have been issued by the allocator in the same transaction. `app.import_member`
    is the only other path, and it records an external number deliberately.
  - `app.pending_applications(org, status)` read model; RLS with no insert policy on
    `applications` and no write policy at all on `application_decisions`.
- No public self-registration path. Opening one is an owner security decision (B-28).

### Verified
- Database **123/123** (15 new). Typecheck, unit, build and end-to-end suites unchanged and green.

### Not yet built
- The applications screen and the counter form. They are the next increment; the server side is
  complete and tested, so the screen has a real function to call rather than a table to write.

---

## [Stage 3] — 2026-12-26 — members registry (read side)

### Added
- `supabase/migrations/0015_members_registry.sql`: `app.next_membership_number(org)` (a
  sequence, so numbers are never reused; the prefix is configuration), a trigger that
  refuses to rewrite an issued membership number, `app.search_members(...)` and
  `app.member_card(member)` - both invoker-rights, so row level security still decides.
- The member card deliberately carries no health field: a registry row is not a medical record.
- `src/core/members/` repository (Supabase implementation + refusing stub + test seam).
- `/admin/members`: search, status filters, real total, example labels, and honest
  not-connected / sign-in / empty states. No "add member" control until enrolment exists.
- Four unit tests and one end-to-end test.

### Verified
- Typecheck 0 errors, unit **35/35**, database **108/108** (11 new), build and secret guard
  clean, end-to-end **22/22**.

---

## [Stage 2] — 2026-12-26 — organisational module + deployable repository

### Changed
- **Migrations moved to `supabase/migrations/`** (were `db/migrations/`). The Supabase CLI
  reads only that path, so `db push` and the local stack now see them; a second copy was
  the alternative and would have drifted.
- **Test fixture moved to `tests/db/support/00-auth-shim.sql`** (was `db/test-support/`).
  A fixture in the migration tree is how a fixture eventually runs against production.
- `0012_permission_catalog.sql`: `safeguarding.manage` is now excluded in the template's
  filter instead of being inserted and deleted. Re-running the file can no longer remove a
  hand-granted row.
- Vite `base` comes from `VITE_BASE_PATH` (default `/`) so the same source serves the site
  root locally and `/alpha-scouts-os/` on GitHub Pages.
- Brand images use `import.meta.env.BASE_URL`; an absolute `/branding/...` path 404s under
  a sub-path deployment.
- Supabase client uses the PKCE flow: the implicit flow's `#access_token` collides with the
  hash router.
- `package-lock.json` is now a real lockfile (408 packages), so `npm ci` works in CI.
  `pnpm-workspace.yaml` removed: one package manager.

### Added — organisational module (M01)
- `supabase/migrations/0014_organization_module.sql`: seasons, group types, groups,
  position catalogue, unit gender, section/unit synthetic flags, and the rules below.
- Database rules, not application checks: unit capacity (with the unit row locked, so two
  concurrent enrollments cannot take the same last place), stage/gender eligibility, unit
  hierarchy (same section, no cycles), one current holder per catalogued post, and an
  undefined position code that cannot carry a title, a level or a reporting line.
- `app.org_tree(org)` (invoker rights, so RLS still decides), `app.unit_capacity_left(unit)`,
  `app.import_units(org, jsonb)` (per-row subtransactions, permission-checked).
- `supabase/seed.sql`: the nine confirmed stages (البراعم shared; four male, four female),
  the three group types, the fifteen position codes with no definition, one season.
- `supabase/seed/dev-synthetic.sql`: development examples only, every row `is_synthetic`.
- `db/scripts/seed.mjs`: applies migrations + seed to PGlite and asserts the reference data.
- `src/core/org/`: repository interface, Supabase implementation, refusing stub, test seam.
- `src/app/pages/Organization.tsx` + `/admin/organization` route and navigation: renders the
  structure the database holds, labels synthetic rows, and states "no backend", "sign-in
  required", "no organisation" or "no units yet" instead of drawing a chart.

### Added — deployment readiness (GitHub Pages)
- `docs/DEPLOYMENT.md`: build command, output directory, required variables, PKCE and
  Supabase redirect configuration, rollback, and the header limitation of GitHub Pages.
- `.nvmrc` (22), `.nojekyll`, `404.html` written post-build, `build:pages` script.
- `scripts/check-bundle.mjs`: fails the build if a secret-shaped value or a non-anon JWT
  reaches `dist`, and requires the host files to be present.

### Fixed in this stage
- Mobile: the organisational table dropped its status column off-screen at 390 px; the
  optional column is now hidden below 640 px and capacity reads `18/24` under `bdi` instead
  of being reordered by the RTL context.
- Unit test: a portal link assertion assumed one navigation element; the sidebar and the
  mobile bar both hold it by design.

---

## [Stage 1] — 2026-12-26 — IN PROGRESS, not delivered

### Added
- `package.json` with the owner's requested stack pinned to registry-verified versions, plus scripts for dev, build, typecheck, lint, unit, database and end-to-end tests.
- `db/migrations/0001..0010`: organization, identity and access, units and stages, members and guardians, programme, finance, operations, audit log, row level security, grants.
- `db/test-support/00-auth-shim.sql`: a test-only stand-in for Supabase's `auth.users` and the `authenticated`/`anon` roles.
- `db/scripts/verify-schema.mjs`: applies every migration to an in-process PostgreSQL (PGlite) and asserts structure, constraints and RLS behaviour.
- `.env.example` — no secrets, names only.

### Fixed
- `create extension pgcrypto` removed: PGlite does not provide it and `gen_random_uuid()` is core since PostgreSQL 13.

### Fixed in this stage
- Dependency install: root cause is the project filesystem (24x slower per file), not the tree or the network; workaround in ADR-023.
- Migrations: all 11 apply; 39 schema, constraint and RLS checks pass.
- Design system built on the confirmed palette (#0C5158 / #FBC854 / #E5DDD5) in one token file.
- React shell: Arabic-first RTL, English LTR, light/dark, i18next, Lucide icons; typecheck clean, build passing, render verified by screenshot.
- Unit tests: 14 passing (i18n key parity and direction, WCAG contrast of the palette, shell render and honest-state assertions).

### Added — authorization layer
- `0011_authorization.sql`: `permission_overrides`, `delegations`, `app.has_permission(permission, scope)` with explicit-deny precedence over every role including administration, and `app.can_read_sensitive()`.
- Ten authorization checks added to the database verifier; the suite is now 40/40 green.

### Added — permission catalogue and effective permissions
- `0012_permission_catalog.sql`: 244 permissions (22 modules x 11 actions), six system roles seeded, narrow role templates, and `app.effective_permissions(user)` returning each permission with its source.
- `safeguarding.manage` deliberately excluded from the safeguarding role template: case assignment must be an explicit, recorded override.
- Verifier grown to **55 checks, 0 failed**.

### Added - authentication stage
- `0013_authn.sql`: accounts (suspension requires a reason), identities, sessions, mfa_factors, invitations, password_resets, guardian_recovery_requests, emergency_access_grants (24-hour cap), login_attempts.
- `app.resolve_membership_login(code, ip)`: server-side resolution with a per-identifier attempt budget and one identical answer for every failure.
- `app.has_emergency_access(permission)`: time-boxed and reasoned.
- Auth provider interface with UnconfiguredAuthProvider, which refuses rather than fabricating a session.
- Membership-number sign-in screen: Arabic RTL, validation before any provider call, generic failure, Google button disabled.
- Verifier grown to 69 checks; unit tests to 23.

### Added - live authentication provider
- `SupabaseAuthProvider`: Google via signInWithOAuth (the client secret never reaches the app), membership sign-in via the Edge Function, session read, sign-out.
- `supabase/functions/membership-signin`: server-side resolution with the service role, GoTrue password grant, one generic error, attempt recording.
- Provider selection by environment; the refusing stub retained for offline tests.
- `.env.example` carries the project URL and the publishable anon key only.
- `docs/AUTH-ACTIVATION.md` records what is verified live and what remains.

### Added - end-to-end coverage
- Playwright 1.66.1 with the system Chrome, desktop and mobile projects, 8 journeys each: 16 passing.
- Fixed a real defect the tests found: the mobile viewport had no navigation (sidebar hidden below 1024 px, mobile bar missing from the React layout).

### Still open
- Playwright not installed; no end-to-end tests executed.
- Four portals exist as design-system shells, not as application routes.
- Supabase, hosting, domain, repository remote: blocked on the owner.

### Not done
- Application source, i18n, UI shell, auth screens, ERD and data dictionary documents, CI workflow, synthetic dataset, backup runbook.

---

## [Stage 0] — 2026-12-26

**Scope:** persistent workspace, project constitution, documentation baseline, honest capability inspection. **No application code, no database, no deployment.**

### Added
- Persistent project workspace at `/workspace/alpha-scouts-os` with a local git repository (no remote yet — pending authorization, see `BLOCKERS.md` B-01).
- `AGENTS.md` — permanent constitution: the eighteen execution rules verbatim, how each rule is enforced in practice, the definition of done, the persistent-file map, the nine roles and their deliverables, language/currency/time rules, data and secret rules, the no-AI rule, change discipline, the stage report format, and hard prohibitions.
- `REQUIREMENTS.md` — product scope, four portals and personas, organization model, the 24 modules (M01–M24) with acceptance criteria for each, 14 non-functional requirements, out-of-scope list, and six critical questions for the owner.
- `ARCHITECTURE.md` — modular-monolith design, stack table, runtime topology, module boundary rules, baseline data model (identity, organization, people, programme, money, operations) with indexes and database-level integrity rules, three-layer authorization design, localisation and direction rules, money and time rules, PWA and offline stance, three deployment options with cost trade-offs, backup/restore, scaling path to 5,000 members, testing strategy, and five architectural risks.
- `DECISIONS.md` — twenty ADRs covering stack, database, ORM, authentication, module boundaries, localisation, numerals, money units, time handling, payment scope, storage, repository route, the 24-module interpretation, the no-AI constraint, testing, the local database workaround, invitations, portals, notification scope, and documentation language. Every one is marked **assumed** and open for review.
- `SECURITY.md` — asset inventory, threat model, authentication and authorization controls, data protection for minors' records (field-level encryption, read logging, retention), transport hardening, secret management, backups, development-time data rules, incident response, and a ten-item pre-production security gate list.
- `BLOCKERS.md` — capability inspection with evidence (what is available, what is not), twelve blockers (B-01 to B-12), each with what was checked, what the owner must decide, and the impact; plus an eleven-item decision summary.
- `IMPLEMENTATION_STATUS.md` — module-by-module truth table (all 24 modules not started) and the capability matrix.
- `TEST_REPORT.md` — the stage-0 verification actually performed, with environment, commands and results.
- `README.md` — one-page index and orientation for the repository.
- `scripts/check-docs.py` — dependency-free documentation gate: asserts the nine files, the eighteen rules verbatim, M01–M24 coverage, no fabricated repository links, no secret patterns, UTF-8 integrity. Runnable in CI from stage 1.
- `.gitignore` — excludes build output, environment files and local database data from the repository.

### Verified (not assumed)
- Build environment: Node v22.24.0, npm 10.9.9, git 2.34.1, Python 3.10.12, sqlite3 3.37.2.
- Outbound network from the development environment: HTTP 200 from npm, GitHub and PyPI.
- GitHub read access works against the connected account (`mostafaatteef-eng`).
- No repository-creation or code-push capability exists in the connected GitHub tools.
- No hosting, database or object-storage integration is connected.
- No PostgreSQL server binary exists in the development environment (client only).

### Not done (explicitly)
- No application, no framework initialisation, no dependency installation.
- No database, no schema, no migrations.
- No deployment, no domain, no repository remote.
- No module started. No UI exists.

### Open
- Eleven decisions and authorizations listed in `BLOCKERS.md` §C.

### Same day — the mobile shell, second pass (320)

- **The inventory card stopped cutting its values at 320.** In the stacked layout the label and the value share one row,
  so a value that could not break pushed the row past the card's edge and the value was drawn outside it. The row wraps
  now, values break, and the figures no longer hold their column open.
- **The announcement counter read backwards**: `{{live}} ظاهر دلوقتي من {{total}}` became «ظاهر {{live}} من
  {{total}}» / "Showing {{live}} of {{total}} now".
- **The dashboard harness reports numbers.** `setDashboardSummarySource` is the same seam the other repositories expose;
  the preview passes fixed data that satisfies the schema's own arithmetic, so the screen is reviewed as a dashboard
  rather than as "not connected".
- **`e2e/layout.spec.ts` gained two assertions**: a value must not be cut inside its own box, and nothing may be drawn
  outside the card that holds it. **Honest status: neither is proven to catch the inventory defect.** They pass on the
  fixed CSS and on the reverted CSS alike, because the harness no longer reproduces the overflow with the current
  fixtures. The assertion is in place; the negative reproduction is not, and that is the next step, not a claim.

## 2026-12-27 — M05/M06: the curriculum's stages, ranks, badges and journey

- **Database.** `0080` loads the curriculum: the four stages' age ladder and content onto `scout_stages`, the sixteen
  ranks with their durations, badge counts and journey steps, the rovers' three tracks, the 233 hobby badges with their
  conditions and page references, the twelve badge rules, and `app.programme_state` — the one answer a screen reads to
  say what a scout has and what the next rank still asks for. `0081` adds the scout's own read (`app.my_programme`) and
  the `progression` area to `my_capabilities` (extending the function, not replacing it).
- **Screens.** `/leader/awards` — the unit's roster with each member's rank and what is missing, the conditions as
  numbers, and the three records that move a scout on. `/member/progress` — the scout's own rank, what is missing, and
  the stage's badges in a section of their own, beside (not instead of) the four derived badges on the home page.
- **Superseded.** The rover band 18–24 (BLOCKERS B-22) is now 17–26, as the curricula state; `verify-schema.mjs` asserts
  the new band.
- **Fixed before delivery.** The progress bars filled from the left in Arabic; the track is now a flex row, and a
  test fails if a stylesheet names a physical side. The stage cards lost their source line — the references sit once
  under the ladder instead of inside every card a leader reads.
- **Fixed after the first review.** A requirement's chip now derives its shortfall from the bar's own numbers (a bar
  reading «2 / 1» once sat beside «ناقصك شهران»), with a database check that `missing = need - have`; the leader's page
  is capped at 1180px and the scout's at 820px, and a bar stops at 600px.
- **Fixed after the second review.** The shortfall chip read «ناقصتان شارتان» on one screen and «ناقصك شهران» on the
  other. It is now «متبقي: …» plus one counted phrase from `countedUnit`, with the six Arabic forms in the locales and
  a test at 1, 2, 3, 5 and 11.
- **Not touched.** The four derived badges (`app.my_badges`, 0065) are unchanged, and no attendance or service number is
  read by any promotion rule.
- **Merged (2026-12-27).** Applied onto the tree carrying `M12` (`0078`/`0079`) and `0084`: `0084` was reshaped to add
  the messaging keys to whatever `my_capabilities` already answers, so `0081`'s `progression` key survives; the bundle's
  own `ADR-040` became `ADR-041` because `ADR-040` here is the capability-wrapper decision. Merged gate: 847 database
  checks, 352 unit tests in 46 files, layout suite 45/45 at 320, 390 and 1440.

## 2026-12-27 — 0085: the capability keys are appended at the door

- **What was wrong.** The shell reads one map, `public.my_capabilities()` → `app.my_capabilities()`. The messaging keys
  had been appended to a base function; three migrations renamed parts of that chain, and on the live database the
  door's answer was nineteen keys with no `messaging.*` at all — the pre-0084 answer, reproduced here by applying
  `0001`–`0083` and reading the wrapper.
- **Fix.** `0085` renames the body the door answered with to `my_capabilities_door_0085` and rebuilds the door as that
  body minus `applications` plus the four `messaging.*` keys. Nothing is replaced, so no key any migration appended can
  be dropped, and the keys arrive where the shell reads them.
- **Also.** `0084`'s bare `drop type app.application_source` moved to `0085`, last and guarded: a cleanup statement that
  meets one dependant used to abort the migration and take the capability answer with it.
- **Checks.** The database gate now reads `public.my_capabilities()` itself, asserts the whole map by name (19 areas,
  `progression`, 4 messaging keys, no `applications`, every value boolean), and calls every `my_capabilities*` function
  in the schema — five — failing if any answers a key the door does not. 852 checks, 0 failed.
- **Decision.** `ADR-041` records the rule: a key the shell must read is appended at the door, not only at a base.
  `ADR-040`'s "a new key goes into the base" is corrected there.

## 2026-12-27 — M16, the library and the equipment store

- **Database** `0112` adds `library_items` (one row per physical copy, unique code per organisation) and `library_loans`
  (item, member, lent day, due day, return moment, return condition), with the rule the module exists for enforced by
  the database: a partial unique index refuses a second open loan on one copy.
- **Server** `0113` adds the reads (shelf, loans by state, member picker, lendable items) and the writes (item save,
  archive, lend, return), each asking its permission in the function, each refusal a code with its parameters.
- **Capabilities** `0114` adds `app.library_capabilities()`, named for the actions a person takes (`lend`, `return`),
  and adds **no key** to `app.my_capabilities()`: the menu entry reads the store's existing `inventory` area.
- **Screens** the shelf, the lending desk, the returns desk and the overdue list, under one menu entry with a tab bar,
  with previews at `/dev/preview/library*`.
- **Overdue** is derived from `due_on` in one function; there is no stored flag to go stale.
## 2026-12-27 — M14: expenses, suppliers and budgets (0100–0103)

- **Where it lives.** `/admin/expenses` with three screens behind one menu entry — expenses, suppliers, budget against
  actual — beside the fees area (`/admin/finance`, M13) and not inside it. Money in and money out are two subjects, done
  by two people, and they read the same `finance` capability key that `0099` owns.
- **What was added.** `expense_categories` (the headings an expense is filed under, as data with a stable code),
  `suppliers` (optional on an expense), `expenses` (one purchase: amount, date, heading, shop, who paid, description), and
  `budgets` reshaped into a planned amount per heading per calendar month.
- **Money.** `amount_minor bigint` — EGP piastres, the convention `0006_finance.sql`, `ARCHITECTURE.md` and
  `REQUIREMENTS.md` set. No decimal, no float, at any layer: the screen turns pounds into piastres with string arithmetic
  and formats piastres with `formatMoneyMinor`.
- **No payments, no revenue.** Nothing here collects money and nothing here counts income; that is M13's.
- **Soft delete.** A removed purchase leaves every list and every total and stays a row (`deleted_at`), and restoring it
  puts it back in the same sum.
- **`budgets` was reshaped, not duplicated.** 0006's table was never written by any screen or function (M14 was "schema
  only"); `0102` adds `category_id` and a real `period_start`/`period_end`, keeps `amount_minor`, and drops `category`
  text, `fiscal_year`, `status`, `approved_by`, `approved_at` and `activity_id`. It stops rather than drop columns if the
  table holds any row.
- **The total says which way.** A month's variance reads «وفر EGP …» or «زيادة EGP …», from the sign of the number the
  server computed; a bare figure does not say whether the month came in under its plan or over it.
- **Capability keys.** None added: `0103` adds the module's own answer (`app.finance_capabilities`) and nothing else, and
  the menu entry reads the `finance` key M13 owns.
- **Receipt attachments are not in this module.** Private document storage is B-04 and is not provisioned.
- **Checks.** Database gate **986 passed, 0 failed** (+28 for M14); `expenses.test.tsx` 4 tests; the nine layout
  measurements at 320, 390 and 1440 are shipped as `e2e/m14-layout.spec.ts`.

## 2026-12-29 — the member portal's link, the fixture that could not make one, and the badge rings

Two portal findings from the Phase 04 audit, worked from the record rather than from the finding.

- **`#/parent/consents` is not a gap.** The consent system was withdrawn by the owner on 2026-12-27 (`DECISIONS.md`),
  and `0189` took the gate, the screens and the published text out on 2026-12-28; `0239`/`0240` removed the last two
  places that asked for a consent. The route's absence is the decision. `IMPLEMENTATION_STATUS.md` still described M09
  as built with a `Consents` screen, which is what made the audit read a withdrawn module as a missing one; the row and
  the route table are corrected, and the two orphaned stylesheets (`consents.css`, `consent-form.css`) are deleted.
- **`#/member` refusing with «الحساب ده مش مربوط بعضو» is a missing link, not a broken portal.** Measured in the
  in-process database with every migration applied: a member row with `members.user_id` set answers `my_portal()` =
  `member` and `my_member_home()` with that member's own record; the same account without the link is still routed to
  the member portal and the read raises `42501` — the console 403. The portal code is right; the account was never
  linked.
- **`db/scripts/bootstrap-synthetic-member.mjs` could not create a linked account.** Commit `906cca3` (messaging,
  0078–0084) restored a copy of the script from before `0077`: it sends a two-part name that `0124` refuses, reads
  `members_save`'s single jsonb as a row, and links the member to the removed `decision` variable. The script now sends
  the four-part name, reads the jsonb, writes the role row activation writes, and — before it prints anything — reads
  `members.user_id` back, asks `my_portal()` and opens `my_member_home()` as that account. A fixture whose link did not
  land now fails loudly instead of handing over a password for an account that leads nowhere.
- **`app.admin_create_account` no longer creates the `member` role** (`0265`). The accounts screen stopped offering it
  on 2026-12-28 after measuring that such an account could do nothing, but the routine still accepted it, and a screen
  is not an authorization boundary (rule 14). The refusal is `member_role_needs_activation` (22023), raised beside
  `role_unknown` before any row is written; a scout's account is made by activation, which writes the link.
- **The badge rings printed database codes.** The scout's own page showed «regular_attendance», «hours_100» and
  «hours_50» under the rings while the cards above them said «حضور منتظم», «مائة ساعة» and «خمسين ساعة». The ring now
  names the badge in the reader's language, falling back to the code only when no text exists yet, and a unit test
  holds both halves (the name appears, the code does not).

**Checks.** `tsc -b` clean; `node db/scripts/verify-schema.mjs` **1642 passed, 0 failed** (+6 for `0265`);
`member-portal.test.tsx` 11 tests (one added for the ring names); the member page read at 390 and 1280 from the
development harness — no sideways scroll, no console error, rings named.
