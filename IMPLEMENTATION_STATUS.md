# IMPLEMENTATION_STATUS.md — ALPHA SCOUTS OS (ASOS)

# Current release gate — 2026-12-27 (main 851ec90)

- Every number in section 1 is recomputed from the repository by `python3 scripts/check-docs.py`. That check fails
  when this file disagrees with the tree, so a stale sentence here breaks the gate instead of passing quietly.
- The last deployment recorded against a green gate is main `e0c53b8`, Pages run 52113898901: 60 Vitest files / 445
  tests, 1,116 PGlite schema/RLS checks, 40 application E2E, 90 responsive-layout E2E and four production smoke tests.
  **No gate has been recorded against `851ec90`.** Those figures describe that run, not this tree.
- Main has moved past that gate: M22's five reports read one read model (`0160`-`0161`), and `0162` removes the
  authenticator requirement, reversing the TOTP/AAL2 enforcement `0153` added. `0153` stays applied and unedited, as
  an applied migration must; the reversal is its own file.
- 143 migrations exist on disk and the highest is `0162`. `0143` and `0144` name no file in this tree and are never
  cited as evidence for anything; the same is true of `0136`-`0150`.
- Hosted staging remains unverified until a separate Supabase project and its GitHub environment secrets are
  provisioned. Backup/restore rehearsal, a searchable audit-log UI and export, authenticated live role tests and
  end-to-end parent portal verification remain open.

See docs/STAGING-TESTS.md, docs/AUTH-ACTIVATION.md and TEST_REPORT.md.

---

## M19 — member profile and external document links (0121–0123)

**Status: application code deployed; live Supabase database activation pending.** The member registry opens a profile with personal, guardian and placement details. Documents are HTTPS links only: URL, description and document date; no file bytes or storage bucket. Migration 0122 creates scoped, audited link records and uses SECURITY DEFINER helpers so RLS checks respect registry role/override scopes without being blocked by the members table's own RLS. Migration 0123 aligns the profile RPC with the same registry scope. CI on commit e66e6a98c830a6ac13b63d4ed1e1ffd70278feba passed 410 unit tests, 1,063 database/security checks, 40 application E2E tests and 66 layout E2E tests; the production build and GitHub Pages deployment succeeded. The live Supabase migrations have **not** been applied. The preview-first manual workflow .github/workflows/supabase-migrations.yml requires the repository secret SUPABASE_DB_URL. Run once with confirm_production=no to inspect pending migrations; only after confirming that the preview contains the expected migrations should it be run again with confirm_production=yes. Apply 0121–0123 in order, then verify authenticated scope behaviour on the live project before enabling member-document operations.


## Executive dashboard analytics — integration verification (0100)

Dashboard analytics and M13 corrections (0120) are being integrated. The prior dashboard CI run 52095476097 passed 395 unit tests, 1,003 database checks, 34 application E2E and 55 layout checks before the latest M13 integration. Combined CI and production verification remain required. Migration 0100 has not been independently verified on production.

## Live verification is a condition, not an extra

A green gate is not evidence that a screen works. On 2026-12-27 the unit distribution screen passed 927 database checks
and the Playwright suites on three widths, was deployed, and then answered «مالكش صلاحية» to the owner's own account on
the published site while every request it made returned 200 with the right data. The gate measured the harness, the
database and the built bundle; it never opened the screen with a real session against the real project. **A screen is
verified when it has been opened live, signed in, at 320, 390 and 1440, and read — the gate runs first, it does not
substitute for that.**

## Open items carried forward

| Item | What is wrong | Where it bites |
|---|---|---|
| `members.import` is not in the permission catalogue | The administrator holds `members.create/update/approve/manage/view` but not `members.import`, so `app.has_permission('members.import')` answers false for every role. | The import button in the members screen is gated by that permission, so an administrator cannot run an import from the app. The server function accepts the administrator through `is_admin()`, which is how the 2026-12-27 import of 38 members was applied. Fix with a small migration that grants the code to the roles that already hold `members.create`; not done yet, by the owner's decision to keep it separate from the current work. |

## Latest verified release and strategic gate

CI run 52008240702 succeeded for `0431c34`: 417 database checks, 16 Vitest files and 32 isolated E2E cases passed; Pages deployed. [ASOS-STR-001](docs/TEMS_ADOPTION_STRATEGY.md) is owner-approved policy. It changes no module completion status. Phase 00 remains open for full independent evidence, including live authentication, role isolation, backup restoration, measured performance and bug traceability. No expansion is authorized until that gate is met.

**As of:** 2026-12-26, Africa/Cairo
**Rule 6 of `AGENTS.md` applies here:** a module is marked done only with the evidence `AGENTS.md` §4 lists.
Nothing below is called done on the strength of "it looks right".

This file is current-state. Where an earlier version of it disagreed with the repository, the repository
won and this file was rewritten (2026-12-26, after the parent flagged that it still claimed 14 migrations
and 97 checks against a tree holding 45 and 396).

---

## 1. The numbers, as they are in the tree

| Fact | Value | Where it comes from |
|---|---|---|
| Migrations | **146** (`0001` … `0100`, `0104`–`0135`, `0151`–`0162`, `0281`–`0283`; 0048, 0072, 0073, `0101`–`0103`, `0119` and `0136`–`0150` free) | `ls supabase/migrations` |
| Migrations | **104** (`0001` … `0086`, `0090` … `0099`, `0100` … `0103` for M14, `0120`; 0072/0073 reserved for M16, 0087–0089 free) | `ls supabase/migrations` |
| Database checks | **958 passed, 0 failed** | `node db/scripts/verify-schema.mjs` |
| Unit tests (Vitest) | **381 passed, 0 failed**, 50 files | `npx vitest run` |
| Migrations | **209**, highest `0276` (`0048`, `0072`, `0073`, `0087`-`0089`, `0101`-`0103`, `0119` and `0136`-`0150` name no file; `0142` is a recorded no-op that closes a production version with no file) | `ls supabase/migrations` |
| Database checks | **958 passed, 0 failed** (last recorded run, `e0c53b8`) | `node db/scripts/verify-schema.mjs` |
| Unit tests (Vitest) | **381 passed, 0 failed**, 50 files (last recorded run, `e0c53b8`) | `npx vitest run` |
| Type check | **0 errors**, application and functions | `tsc -p tsconfig.json --noEmit`, `tsc -p tsconfig.functions.json` |
| Production build | clean; bundle credential guard clean | `npm run verify` |
| Routes | **124** `path:` entries | `grep -c "path: '" src/app/routes.tsx` |
| Edge functions | **4** (`membership-signin`, `activation-generate`, `activation-activate`, `_shared`) | `supabase/functions/` |
| End-to-end specs | **1** file in two projects (1440, 390) for the shipped build; **1** layout file in three (320, 390, 1440) against the dev harness | `e2e/app.spec.ts`, `e2e/layout.spec.ts`, both configs |
| Commits | **321** | `git rev-list --count HEAD` |

The last full gate in this repository (2026-12-27, the tree carrying `0094` + `0095` + the session recovery on the
distribution screen): **green** — 958 DB checks, 381 unit tests in 50 files, `tsc` 0 errors, build clean, bundle guard
clean, whitespace clean (416 files).

The unit distribution screen (0094) also brings the **unit filter to the members list**: the backend already accepted
`p_unit` through `app.members_search`, and the screen never offered it. The filter is the screen's addition; the query
was there.

0095 replaces 0094's rule that an intake unit is recognised only by its code. The live organisation names its own units
(`UN-ASHBAL`, `UN-MURSHIDAT`, …), so no row matched and every stage counted zero while 38 members waited. The waiting
room is now **data the owner designates** (`app.set_intake_unit`, stored in the configuration store), with the
`INTAKE-<stage>` code kept as the compatibility default. `app.unit_distribution` returns `intake_designated` beside
`is_intake`, and a stage with no waiting room says so instead of showing a zero.

---

## 2. The screens that exist

A screen is listed here because a route renders it, not because it was planned.

The five members screens (`/admin/members`, `/admin/members/new`, `/admin/members/import`, `/admin/appointments`,
`/admin/activation`) are one menu entry with a tab bar above them (`MembersTabs`, drawn by the pathless `MembersArea`
layout route). The paths are unchanged.

| Route | Screen | What it does | Gate |
|---|---|---|---|
| `/` | `PublicHome` | public page: organisation, published media | none (public) |
| `/login` | `Login` | membership-number sign-in with generic failures | none (public) |
| `/activate` | `Activate` | activation with a code, outside the session gate | none (public) |
| `/admin` | `Dashboard` | the administrator's home: what needs attention, from real queries | session |
| `/admin/organization` | `Organization` | the unit tree, with structure writes | session + `organization.update` / `.assign` / `.archive` |
| `/admin/members` | `Members` | the registry and search | session; rows are scoped by RLS |
| `/admin/members/new` | `MemberForm` | adding a member: names, placement, status and an optional guardian | session + `members.create` |
| `/admin/members/:id/edit` | `MemberForm` | editing one member, with the number fixed | session + `members.update` |
| `/admin/members/import` | `MemberImport` | importing a roster from `.csv` or `.xlsx`: a dry run that writes nothing, a write of the whole file or none of it, and an undo per batch | session + `members.create` |
| `/admin/activation` | `ActivationCodes` | activation codes: generate, hand out, revoke | session + `members.create` |
| `/admin/appointments` | `Appointments` | who holds which role where, with revocation | session + `organization.assign` |
| `/admin/guardians` | `Guardians` | guardians with their children, read by `app.can_read_guardians` and scoped row by row | session + `app.can_read_guardians` |
| `/admin/calendar`, `/leader/calendar` | `Calendar` | month, week and day; meetings and activities projected into one table; a clash is found before the save | session + `calendar.view` |
| `/admin/activities` | `Activities` | the activities list | session |
| `/admin/activities/new` | `ActivityForm` | creating an activity in six steps, draft saved as you go | session + `activities.create` |
| `/admin/media` | `Media` | pictures for the public page, with the consent that allows them | session + `media.create` / `.approve` |
| `/admin/activity-fields` | `ActivityFields` | the activity's custom fields as published configuration: the published list, the editor, the versions, and publish | session + `configuration.propose` / `.publish` |
| `/admin/configuration` | `Configuration` | the activity types as published configuration: propose, publish, roll back | session + `configuration.propose` / `.publish` |
| `/leader` | `LeaderCentre` | the leader's meetings for their unit, and creating one | session + `attendance.update` on the unit |
| `/leader/attendance` | `MeetingRegister` | the register of one meeting: a state per member, a reason when absent, one save that reports what the server wrote | session + `attendance.update` on the unit; reading needs `attendance.view` |
| `/member` | `MemberHome` | the scout's own page: their record, attendance, hours, badges, announcements, activities — one server read, own row only | session |
| `/member/profile` | `MemberProfile` | the scout's own file, read-only | session |
| `/member/activities` | `MemberActivities` | the unit's activities with the scout's own registration state, and every badge | session |
| `/leader/awards` | `Progression` | the unit's roster with each scout's rank and what the next rank still asks for, the conditions as numbers, and the three records that move a scout on | session + `progression.view` on the unit; the records need `progression.manage` |
| `/member/progress` | `MemberProgress` | the scout's own rank, what is missing, the stage's badges and the rovers' tracks — own row only, read by `app.my_programme` | session |
| `/parent` | `ParentHome` | the guardian's children, read by `app.my_children` (0180), each opening their attendance and their balance | session |
| `/parent/attendance` | `ParentAttendance` | the children's attendance, from a function that takes no member id (`0131`) | session |
| `/parent/announcements` | `AnnouncementFeed` | the guardians' feed | session |
| `/parent/fees` | `ParentFees` | what is owed per child, from `app.my_child_fees` (0180) | session |
| ~~`/parent/consents`~~ | — | **not a screen and not a missing one**: the consent system was withdrawn by the owner on 2026-12-27 and `0189` took the route out with it | — |
| `*` | `NotFound` | — | — |

Development harnesses (`/dev/*`, development builds only, never in a production bundle): activities,
activity form, dashboard, members, activation, organization, appointments, media, public page,
configuration, leader centre, register, import, member form, progression, member progress. Each is the real component over a fixed repository, and anything captured from one is a
harness, not live data.

---

## 3. The 24 modules

Status vocabulary: **built** = database + server logic + screen + tests exist; **partial** = some of those; **withdrawn** = the owner decided the module leaves the product, so what remains is kept unused and nothing publishes it
three exist; **schema only** = tables exist, nothing reads or writes them through the product; **not
started**.

| ID | Module | Status | Database | Screen | Missing |
|---|---|---|---|---|---|
| M01 | Organization & Units | **partial** — the structure and its writes work | `0014`, `0031`, `0033` | `Organization` | official chart (B-18); 15 position codes are opaque (B-23) |
| M02 | Members Registry | **partial** — read, search (name, status, unit), import, add, edit and distribute work | `0015`, `0055`, `0059`, `0094`, `0095` | `Members`, `MemberImport`, `MemberForm`, `UnitDistribution` | member photographs; `members.import` is not in the permission catalogue |
| M03 | Enrollment & Applications | **partial** — the server side remains; the queue left the product in `0077` | `0016`, `0017`, `0026` | — | no screen and no public form: nobody can apply |
| M04 | Guardians & Family Links | **built** — linking and the three reads work | `0004`, `0068`, `0069` | `Guardians` | the "no guardian" exception list |
| M05 | Stages & Advancement | **partial** — the sixteen ranks, the rovers' tracks and the derived journey are loaded and shown | `0005`, `0027`, `0028`, `0080a`–`0080f`, `0081`, `0086` | `MemberProgress`, `Progression` | the promotion action itself: the screen derives, it does not promote |
| M06 | Badges & Awards | **partial** — the catalogue, the rules and the three acts work: a leader records a badge, the administrator approves it, and an approved badge is revoked with its reason | `0005`, `0080a`–`0080f`, `0155`, `0156`, `0157` | `Badges` | the certificate itself belongs to M21; a badge after four of the same group is not implemented |
| M07 | Attendance & Meetings | **partial** — a register is recorded, corrected with names, rated, and opened by a permission held above the unit; a register taken offline arrives once and keeps the time it was taken (`0130`); a register whose save got no answer is queued on the device with the time it was taken and synced once (`0130` device side); a guardian reads their own children's attendance from a function that takes no member id (`0131`) | `0001`, `0005`, `0054`, `0060`, `0064`, `0130`, `0131` | `LeaderCentre`, `MeetingRegister`, `ParentAttendance` | an offline cold start (no service worker; the shell does not load with no signal) |
| M08 | Activities & Events | **partial** — create, list and register work | `0021`, `0022`, `0044`, `0092` | `Activities`, `ActivityForm`, `MemberActivities` | cancelling an activity and releasing its fees |
| M09 | Event Registration & Consents | **withdrawn** — by the owner (2026-12-27) — registration works and no longer asks for consent (`0189`); the consent screens are gone, the tables and the seeded text are kept unused, and nothing publishes a text. `app.my_child_consents` (0180) still answers a guardian's own children if a screen is ever authorised again | `0090`–`0093`, `0189`, `0239`, `0240` | `MemberActivities` | the owner's decision to bring consent back, which would also need an approved legal text |
| M10 | Calendar & Scheduling | **built** — one table, conflict detection, Cairo's day in one place | `0070`, `0071` | `Calendar` | ICS export |
| M11 | Announcements | **built** — audience targeting, scheduling and read receipts, in the application only | `0061` | `Announcements`, `AnnouncementFeed` | — |
| M12 | Internal Messaging | **built** — scoped threads, the walls around them and the reads the screen makes | `0078`, `0079`, `0084`, `0085` | `Messages`, `MessageThread` | — |
| M13 | Fees & Subscriptions | **built** — plans, subscriptions, invoices, receipts, payments and arrears work, on five screens that read the server's answer | `0006`, `0097`, `0098`, `0120` | `FeesPlans`, `FeesSubscriptions`, `FeesInvoices`, `FeesPayment`, `FeesArrears` | live verification of the five screens; the module's own browser gate was not run in this tree |
| M14 | Finance & Expenses | **built** — categories, suppliers, expenses, budgets and variance work, with the module's own capabilities; there is no approver step on an expense | `0132`, `0133`, `0134`, `0135` | `Expenses`, `ExpensesBudget` | an approval chain (0133 records no approver); live verification of the two screens |
| M15 | Inventory & Uniform Store | **partial** — items, movements, low stock and the store's capabilities work | `0007`, `0063`, `0067` | `Inventory`, `InventoryMove`, `InventoryLowStock` | stock counts by an external audit; labels and barcodes |
| M16 | Equipment & Library Lending | **partial** — items, loans, returns, the derived overdue list and the shelf's own capabilities work; the database gate is green (0112–0114, 37 checks) | `0112`, `0113`, `0114` | `Library`, `LibraryLoan`, `LibraryReturns`, `LibraryOverdue` | live verification of the four screens; damage/loss charges (they post to M13's ledger, which does not exist yet); the unit and browser gates were not run in the module's own sandbox |
| M17 | Health & Safety Records | **partial** — the record (blood type and the split emergency contact, ciphertext), the read that is audited, the incident register, the coverage alert and the member's record screen all work; the `health` capability key is owed to the combined migration (DECISIONS ADR-043) | `0083`, `0104`–`0107` | `HealthIncidents`, `HealthCoverage`, `MemberHealth` | live verification with a real session; the `health.create` grant to the unit leader (owner's decision) |
| M18 | Transport & Trip Logistics | **partial** — vehicles, drivers, routes with stops, trips and participants work end to end in the database and on four screens; pickup authorisation with a guardian consent is not built | `0116`, `0117`, `0118` | `Trips`, `TripParticipants`, `Vehicles`, `TransportRoutes` | pickup authorisation (needs M09 consent), printable manifest |
| M19 | Documents & Files | **partial** — public-page media only | `0036` | `Media` | member documents and storage (B-04) |
| M20 | Volunteer & Service Hours | **built** — entries, approval above the recorder, and totals per member, unit and period | `0062` | `ServiceHours`, `ServiceTotals` | — |
| M21 | Certificates & Printing | **built** — designs, issuing, the register, printing and public verification work | `0108`, `0109`, `0110`, `0111` | `Certificates`, `CertificateGenerate`, `CertificateTemplates`, `CertificatePrint`, `CertificateSheet` | live verification of the five screens; the batch print path has no screen of its own |
| M22 | Reports & Dashboards | **partial** — the admin dashboard is real, reports are not | `0014` | `Dashboard` | the reports themselves; deterministic only, no AI |
| M23 | Audit, Roles & Permissions | **partial** — the model, appointments, capability answers and leader grants work; there is no permission-management screen | `0011`, `0012`, `0013`, `0039`, `0041`, `0042`, `0075`, `0076`, `0082` | `Roles`, `Appointments` | permission management (`admin/permissions` is a placeholder), MFA, session management |
| M24 | Settings & Organization Configuration | **partial** — the configuration store, its screen, the workflow settings and the activity types work | `0043`, `0044` | `Configuration`, `WorkflowSettings` | every other configurable domain (`admin/settings` is a placeholder); the role-admin screen is deliberately held for the configuration engine |

| Status | Count | Modules |
|---|---|---|
| **built** | 8 | M04, M10, M11, M12, M13, M14, M20, M21 |
| **partial** | 15 | M01, M02, M03, M05, M06, M07, M08, M15, M16, M17, M18, M19, M22, M23, M24 |
| **not started** | 0 | — |
| **schema only** | 0 | — |

Measured on 2026-12-27 against the tree at `851ec90` — 143 migrations, 124 `path:` entries, and the screens above as
the routes list them, not as a plan describes them. The counts in this table are the table's own counts: the check
recomputes them from the module rows above and fails when they disagree.

---

## 4. What is deliberately not built

- **The role-admin screen.** Held by the owner: a configuration engine will replace it, and building a
  second one now means building it twice.
- **The dynamic part of the organisation entity types.** Held by the owner.
- **Anything that spends money or sends to an outside phone number.** No payment provider is connected and
  no module sends messages to external numbers.
- **Migrations applied from outside this repository.** The deployment side applies them; this repository
  writes and tests them.
- **A GitHub Actions workflow.** The deployment side owns the pipeline; two competing workflows on one
  repository is how a deploy becomes unpredictable.
- **A reader for the permission side of `configuration_definitions.domain`.** The column is free text, and no
  reader exists for `permissions`, `roles` or `fees`; a row with a domain nothing reads is stored and ignored
  rather than rejected. The hole is dormant, not closed: closing it is one check constraint or one reader.

---

## 5. Deployment state

| Piece | State |
|---|---|
| Repository | local git, 73 commits, no remote from here (the deployment side pushes) |
| Database | remote project migrated by the deployment side through `0044`; `config_value('activity','activity_types')` returns the six types in order; `activities` holds zero rows |
| Static site | GitHub Pages URL exists from an earlier deploy; **the configuration screen and the form change are not on it yet** |
| Live verification of the configuration screen | **DONE 2026-12-26, 10:05pm** on the deployed site: a temporary type was published from the live screen, appeared as a seventh option in the form after a reload, and a rollback restored the six. Final state: 3 versions, 1 published, 0 activities touched |
| Stale HTML after a deploy | **Fixed.** GitHub Pages serves `index.html` with `cache-control: max-age=600`, so after a deploy a browser can ask for bundle files that no longer exist: 404, and a blank page with no styling. An inline guard in `index.html` (not in the bundle, which is what fails to load) reloads once with `?r=<timestamp>`; a session marker makes a loop impossible and the application clears it on mount. Proven against the built `dist` in a real browser (`e2e/asset-guard.spec.ts`, 4 passing). |

---

## 6. Open decisions recorded by the implementation (not decided by it)

| # | Decision needed | What is true today | Where |
|---|---|---|---|
| OD-1 | **Who may archive a part of the organisation** (`organization.archive`) | Only the administrator holds it; archiving is separate from editing and the database refuses a role that can edit but cannot archive. | `0031_org_structure_writes.sql` |
| OD-2 | **Who may move a unit between sections** (`organization.assign`) | Only the administrator; every move is audited with its reason and the number of members affected. | `0031_org_structure_writes.sql` |
| OD-3 | **Who may publish configuration** (`configuration.publish`) | `config_admin` only, as an explicit assignment to the current administrator; no leadership role carries it, `admin` included. | `0043`, `0044` |

All three are organisational questions, not technical ones: the mechanism is built and tested, and widening
any of them is a single grant once the owner decides who should have it.

## M05/M06 — Progression: stages, ranks, badges and the individual journey (2026-12-27)

**Status: partial — the model, the server rules and both screens exist; the package awaits review.**

| Item | State | Evidence |
|---|---|---|
| Four stages by age, with unit, small group, slogan, colour and the leader's qualification | done | `0080`, `app.programme_ladder()`, 852 database checks |
| Sixteen ranks with the curriculum's durations, badge counts and step counts | done | `programme_ranks`, checks on every number |
| 233 hobby badges with condition, page and stage | done, 23 rows marked for review | `badges`, `review_state` |
| Individual journey: 20/19/18 steps, and the rovers' three tracks | done | `programme_ranks.steps_count`, `programme_tracks` |
| The evaluation function: stage, rank, and exactly what is missing | done | `app.programme_state`, `app.member_progression` |
| Leader screen | done | `/leader/awards`, preview `progression` |
| The scout's own section | done | `/member/progress`, preview `member-progress` |
| Attendance and service as indicators, never gates | done | no promotion rule reads them |

## M06 — Badges & Awards: منح، اعتماد، سحب (2026-12-27)

**Status: partial — the three acts exist, are gated on the server, and are proved in `verify-schema` (41 checks).
The module's own browser gate and its screenshots were not run in this environment.**

| Item | State | Evidence |
|---|---|---|
| منح — a leader records that a scout met a badge's requirements | done | `app.grant_badge` (0127), `progression.create` on the unit; the row lands `pending` |
| اعتماد — the second look that makes the badge count | done | `app.approve_badge` (0127), `progression.approve` or `is_admin()`; the rank counts `approved` only (0080f, unchanged) |
| سحب — an approved badge taken back, with its reason | done | `app.revoke_badge` (0127), `progression.manage` or `is_admin()`; the row is kept |
| رفض and تراجع | done | `app.reject_badge` keeps the refusal on the record; `app.withdraw_badge` removes an unapproved claim and keeps its event |
| The trail | done | `member_badge_events`, append-only by trigger; every act writes one row with its hand and its reason |
| The screen | done, not opened live | `/leader/badges`, `/admin/badges`, preview `badges` |
| The 12 rules, in the source's words with their page | done | `app.badge_rules()` (0128) |
| The certificate's due day (one month, `certificate_month`) | done, derived | `approved_at + interval '1 month'`, read in the ledger; M21 issues the certificate |
| Permissions | **no new key** | `progression.view/create/approve/manage` + `is_admin()`; `app.badge_capabilities()` (0128) answers view/grant/approve/revoke |
| Writing around the functions | closed | `member_badges` write policy narrowed to the administrator (0127), proved by a refused direct insert |
| What is **not** built, on purpose | — | the medal after four badges of one group (rule 9): the extraction carries no badge group, and inventing one would be a number the product cannot honour |

**Open decision (owner):** `progression.approve` has no holder by template, so today a leader records and the
administrator approves. Whether a unit leader should approve their own unit's badges is one role grant and is
recorded in `DECISIONS.md` (ADR-062) as an open question, not as a decision taken here.

## M16 — the library and the equipment store (2026-12-27)

**Status: partial — the database, the server rules and four screens exist; the module awaits the publisher's gate and
live verification.**

| Item | State | Evidence |
|---|---|---|
| One row per physical copy, separate from the store's consumables | done | `library_items` (0112) |
| A copy cannot be lent twice | done | partial unique index `library_loans_one_open_per_item`, plus the function's refusal; both proved in `verify-schema` |
| Overdue derived, never stored | done | `app.library_overdue_days`, one definition read by the shelf, the loan lists and the checks |
| A loan is history: its item, member, day and hand are written once, and it is never deleted | done | `library_loans_history` trigger, proved by two `expectError` checks |
| Four screens: the shelf, lending, returns, overdue | written, not yet opened live | `/admin/library`, `/lend`, `/returns`, `/overdue`, previews `library*` |
| Money | **not built on purpose** | A damage or loss charge belongs to M13's ledger and approval chain, and M13 has no screens yet. The condition (`good`/`damaged`/`lost`) is recorded; no amount is. |
| Permissions | done, on existing codes | `inventory.view/create/update(/archive/manage)` + `is_admin()`, and `app.library_capabilities()` answering view/create/update/archive/lend/return (0114). No new capability key, no new permission code. |
## M14 — Finance and expenses (2026-12-27)

**Status: partial — the schema, the server rules and the three screens exist; the package awaits review.**

| Item | State | Evidence |
|---|---|---|
| Expense headings, as data with a stable code | done | `expense_categories` (0100), `app.finance_categories` |
| Suppliers, optional on an expense | done | `suppliers` (0100), `app.finance_suppliers` |
| One purchase: amount, date, heading, shop, who paid, description | done | `expenses` (0101), `amount_minor bigint` |
| A removed purchase leaves the totals and stays a row | done | `expenses.deleted_at`, `app.finance_expense_delete` |
| A heading or a shop with history cannot be retired | done | `app.finance_category_archive`, `app.finance_supplier_archive` |
| A plan per heading per calendar month | done | `budgets` reshaped (0102), `app.finance_budget_save` |
| Plan against actual, with "not planned" kept apart from zero | done | `app.finance_budget_period` |
| Screens | done | `/admin/expenses`, `/admin/expenses/suppliers`, `/admin/expenses/budget`; previews `expenses`, `expenses-suppliers`, `expenses-budget`, `expenses-tabs` |
| The module's own capability answer | done | `app.finance_capabilities` (0103) |
| Menu entry | done | second entry in `nav.group.money`, on the `finance` key M13 owns (0099) |
| Receipt attachments | **blocked** | B-04: private document storage is not provisioned |
| Income | out of scope | M13 owns revenue; the budget screen shows spending only |
