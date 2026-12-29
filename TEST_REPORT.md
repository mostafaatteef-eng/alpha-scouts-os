# Release verification update — 2026-12-29 (notifications and the audit read, 0277)

## 2026-12-29 — the notification path and the audit log's reader

**Result: every gate below was run on this tree. The two runs that did not finish inside the command ceiling are named as
not finished, and each failing file was re-run alone.**

| Gate | Result |
|---|---|
| TypeScript (`tsc -b`) | PASS — exit 0, no diagnostics |
| Database / schema harness (`db/scripts/verify-schema.mjs`) | **1679 passed, 0 failed** — 208 migrations applied, 23 of the checks are `0277`'s |
| Vitest, whole suite under `--pool=vmThreads` (fits the ceiling) | **629 passed, 5 failed (634)** — all five are environment, none is this change: four in `activation.test.ts` (`crypto.subtle` is absent in that pool's jsdom) and one in `counter-plurals.test.ts` (its file scan times out at 5s on a one-core box) |
| The five files that failed in that run, re-run alone with default isolation | PASS — `activation` 14/14, `counter-plurals` 4/4, plus `i18n`, `nav-groups`, `date-inputs` and `dashboard-units` green |
| Vitest, whole suite with default isolation | **NOT COMPLETED** — cut by the command ceiling three times (sharded, threaded, plain); no final count exists, so it is not reported as a pass |
| Vitest, whole suite `--no-isolate` | **633 passed, 1 failed (634)** — `appointments.test.tsx`, which passes alone (6/6); the failure is one file's fixture repository leaking into the next through a module singleton, which is the artefact that flag is known for here |
| Production build (`npm run build`) | PASS — `tsc -b`, `vite build`, `postbuild-pages`, `check-bundle` |
| Bundle guard (`scripts/check-bundle.mjs`) | PASS — 202 files in `dist`; no privileged credential, no development preview, host files present |
| Whitespace (`scripts/check-whitespace.mjs`) | PASS — 828 files clean |
| Documentation consistency (`scripts/check-docs.py`) | PASS — 77 checks (migration count moved 206 → 207) |
| Screens read at 390 and 1280 | PASS — `notifications` and `audit-log` previews: `scrollWidth === clientWidth` at both widths, `dir=rtl`, screenshots `/downloads/{notifications,audit-log}-{390,1280}.png` |
| Browser suite (`playwright test`) | **NOT RUN** — it needs a backend and accounts; the two new screens were read from the development preview |
| Applied to production | **NO** — `0277` is on disk only. This environment has no Supabase connection; the merge queue applies migrations. |

**What the 23 new database checks assert.** Recording a badge writes one `badge_pending` row for the account that may
approve it and none for the account that recorded it; editing a pending award does not write a second row; a meeting that
finished with no register reaches the leader who takes registers, once, and taking the register does not duplicate it; a
person can clear one row and the count falls by one; a cleared row stays cleared after the next sweep; clearing all
leaves zero unread; an overdue invoice with a balance reaches the finance officer with the right balance and days late
and does not reach a guardian; another account's notifications are out of reach under RLS; an administrator reads the
log, a row names the actor and the fields that differ, the module filter keeps only that module, the module list comes
from the log, a Cairo date finds that day's changes and a day with none returns none, a leader is refused with 42501, and
the log is still append-only through the new read.

**Three defects found by reading the screens, and fixed.** A notification card printed the meeting's own time and the
moment the row was written as two unlabelled dates; each is labelled now, and one is drawn when both fall in the same
minute (asserted in `notifications.test.tsx`). The audit log printed «مش معروف» for a row with no account, which is now
«النظام» — with a hint — and «حساب محذوف» where the account is gone. The field column printed raw identifiers; the
columns of the audited tables now have Arabic labels with the identifier as the fallback.

**What the 16 new unit tests assert.** Facts cross the boundary without a stray key and a sentence is a locale key, not
a payload string; each known kind maps to a screen that exists and an unknown kind maps to none; the screen lists what is
waiting with a count the rows agree with, links to the acting screen, clears one row and everything, and reports a
failure instead of an empty list; the CSV quotes every cell, keeps a comma inside its cell, guards a formula and starts
with a byte order mark; the audit screen lists who/what/when, narrows by module, offers both ends of a date range through
`DateField`, applies the day at both ends in Cairo time, exports and says how many rows it wrote, and draws a refusal as
a refusal.

# Release verification update — 2026-12-28 (leader portal, 0254–0255)

## 2026-12-28 — the leader enters the leader portal

**Result: every gate below was run on this tree. Two gates were not run and are named as not run, not as passed.**

| Gate | Result |
|---|---|
| TypeScript, application (`tsc -p tsconfig.json --noEmit`) | PASS — exit 0 |
| TypeScript, edge functions (`tsc -p tsconfig.functions.json`) | PASS — exit 0 |
| Vitest, default isolation | **NOT COMPLETED** — the run was cut by the 120-second command ceiling twice, at the same point. What ran passed; no failure was seen and no final count exists, so this is not a pass |
| Vitest, `--no-isolate` (whole suite, one environment) | **570 passed, 0 failed (77 files)** |
| The two files that failed under `--no-isolate` before the fix, re-run with default isolation | PASS — `app.test.tsx` 10/10, `nav-primary.test.ts` 6/6 |
| Database / schema harness (`db/scripts/verify-schema.mjs`) | **1518 passed, 0 failed** |
| Production build (`vite build`) | PASS — built in 3.96s |
| Bundle guard (`scripts/check-bundle.mjs`) | PASS — 184 files in `dist`, no privileged credential, no development preview |
| Whitespace (`scripts/check-whitespace.mjs`) | PASS — 705 files clean |
| Browser suite (`playwright test`) | **NOT RUN** — the screenshots on real accounts are the next step and they need the accounts first |

**Why `--no-isolate` is reported as a second number and not as the answer.** Sharing one jsdom across files is faster and
is how the whole suite fits inside the command ceiling, but it lets one file's DOM leak into the next: `app.test.tsx`
failed under it on a sheet that the previous file had unmounted, and passed alone. Both numbers are here so the next
reader knows exactly which run produced which count.

**What the new database checks assert** (17 of them): `app.my_portal()` answers `leader` for `gsl`, `dgsl`,
`unit_leader` and the deprecated `leader`, `admin` for an administrator and `parent` for a guardian;
`app.portal_access()` gives a group leader `["admin","leader"]` and a unit leader `["leader"]`; the GSL post carries no
role yet (recorded, not assumed); the deprecated role was not widened; a unit leader's badge door answers
`approve:false` while `grant:true`, and `app.approve_badge` refuses the same account with 42501 while the group leader
gets past the permission gate.

# Release verification update — 2026-12-27 (main e0c53b8)


## 2026-12-28 — the owner's wording batch (branch `fix/owner-batch-2026-12-28`, base `b78a7ac`)

**Result: PASS on every gate that runs without a backend or a browser; the browser suite and the live check are owed.**

| Gate | Result |
|---|---|
| TypeScript (`tsc -b`) | PASS — 0 errors |
| Vitest | 588 passed, 0 failed (78 files) |
| Database / schema harness (`db/scripts/verify-schema.mjs`) | 1477 passed, 0 failed — including `0251` applied, and three checks that the two badge reads still carry `required_count` |
| Production build and bundle guard | recorded in the hand-off below |
| Browser suite (`playwright test`) | not run in this environment: no browser binaries installed here |

**What the new tests assert, by item** (`tests/unit/owner-batch-2026-12-28.test.tsx`, 13 checks, plus the files that own
each screen):

1. Camps — `ar.nav.transport` is «المعسكرات», the tab bar and the screen title are camps, no «النقل والرحلات» or
   «Transport and trips» string survives in the menu or the area, and the vehicles and routes screens are still there.
2. Money — `fees.tabs` has no `plans` key, `fees.plans` is gone from both locales, and the types keep the fee, the
   instalments and the due date inside the subscriptions screen (`fees.test.tsx`: 11 tests, 5 of them new).
3. Access — one menu entry on the `roles` capability, both screens drawn as tabs on their own paths.
4. Catalogue — every module the 0012 catalogue seeds has an Arabic name, and every module×action pair composes to a
   sentence with no Latin letter in it.
5. Template — the CSV's headers equal `IMPORT_COLUMNS` in order, `toRows(parseCsv(...))` reports nothing missing and
   nothing unknown, and the screen offers it as a download.
6. Badge count — the scout's screen prints «المطلوب 5 من 8» for a counted badge and «المطلوب 2 من 2» for a null one
   (`member-requirements.test.tsx`), and the leader's screen prints «5 من 8 مطلوبين» and falls back to the line count
   (`badges.test.tsx`).
7. Naming — `nav.myProgressRanks` and `progression.portal.title` are «الشارات والأوسمة»; `nav.progression` stays
   «الشارات والترقيات» on purpose.

## 2026-12-27 — M05 stage advancement (0125–0126)

**Result: PASS — every gate below was measured on this tree; nothing here is carried over from the author**

| Gate | Result |
|---|---|
| TypeScript, application (`tsc -p tsconfig.json --noEmit`) | PASS — 0 errors |
| TypeScript, edge functions (`tsc -p tsconfig.functions.json`) | PASS — 0 errors |
| Vitest | 499 passed, 0 failed (65 files) |
| Database / schema harness (`db/scripts/verify-schema.mjs`) | 1284 passed, 0 failed |
| Seed (`db/scripts/seed.mjs`) | all checks passed |
| Production build and bundle guard | PASS — 175 files in `dist`, no privileged credential, no development preview |
| Whitespace and documentation checks | check-whitespace: 588 files clean · check-docs: 68 passed, 0 failed |
| Browser suite (`playwright test`) | 40 passed, 2 skipped, 0 failed (desktop 20 + 1 skipped, mobile 20 + 1 skipped) |
| Layout suite at 320 / 390 / 1440 (`playwright test -c playwright.layout.config.ts`) | 138 passed, 6 skipped, 0 failed (320: 48 · 390: 48 · 1440: 42 + 6 skipped) |

**What the new database checks assert** (21 of them, inside the progression block of `verify-schema.mjs`): the target is
the age ladder's stage; the panel's units are the target stage's, with their numbers; a leader holding
`progression.update` may move a scout and another unit's leader is refused 42501; a move with no reason, a future date
and a unit of the wrong stage are each refused with their own code; the placement and the unit change together; the
record carries the day, the reason and the recorder; the audit row exists; the second press is `stage_not_due` and the
database refuses a second live row; a reversal restores the previous stage and unit, keeps the row, and allows the move
again; the history has no direct read; `award_rank` has exactly one signature and refuses a future date.

**What the layout tests assert** (4 tests × 3 viewports): no two fact cells overlap, no two history rows overlap, every
cell stays inside the card that holds it, the page does not scroll sideways, no value is cut inside its own box, the
submit button is inside the viewport and is the element at its own centre, and a refusal is printed as a sentence with
the server's numbers rather than as a code.
## 2026-12-27 — M19 member profile / external document links (0121–0122)


**Last confirmed production release:** main e0c53b8, run 52113898901 — SUCCESS. The run passed 445 Vitest tests across 60 files, 1,116 PGlite schema/RLS/business-rule checks, 40 application E2E, 90 responsive-layout E2E and four production smoke tests.

**Privileged MFA:** PR #27 is under CI review. It adds TOTP enrollment/challenge/verification and a server-side AAL2 gate for administrator and finance permissions. Migration 0153 is not merged or applied to production yet.

**Hosted staging:** not run. A separate staging project and six GitHub environment secrets remain an owner-provisioned dependency. The staging script now tests real TOTP enrollment for synthetic administrator and finance identities.

---

# 2026-12-27 — Production smoke and release gate verification (Run 52111616200)

**Verified main HEAD:** `0ff356c9eb5c70746dfece3f8e8c5a860ed2b5c5`. The earlier handoff SHA `8ffefa1665535a885dae1d63f7cc7cef7498914f` is not the current `main` head; GitHub reports the deployment run and current branch at `0ff356c`.

**Result: GitHub Pages deployment and production smoke PASS. Hosted Supabase staging remains unverified. No production database operation was performed.**

| Gate | Verified result |
|---|---:|
| Run #185 overall | SUCCESS |
| Build job | SUCCESS |
| `npm run verify` Vitest | 59 files, 441 tests passed |
| PGlite schema / RLS / business-rule harness | 1,088 passed, 0 failed |
| Application browser E2E | 40 passed |
| Responsive/layout E2E | 81 passed |
| GitHub Pages deployment job | SUCCESS |
| Production smoke job | SUCCESS |
| Production smoke — desktop + mobile | 4 passed, 0 failed |
| Hosted Supabase staging migration history | NOT VERIFIED in this run |
| Hosted Supabase six-role (seven-identity incl. admin) RLS/auth matrix | NOT RUN in this run |
| Production Supabase migration state | NOT READ OR CHANGED |

Production smoke evidence is in artifact `production-pages-smoke-evidence` (artifact ID `17977222450`). The test opened the published Pages URL and checked the Arabic landing/sign-in layout plus anonymous session gating on protected portal routes at desktop and mobile viewports. This establishes public delivery and anonymous route guarding; it does **not** establish successful real-user authentication or hosted RLS isolation.

## Repository and deployment identity

- Current branch: `main`
- Current HEAD: `0ff356c9eb5c70746dfece3f8e8c5a860ed2b5c5`
- Run: [52111616200](run 52111616200 (Actions)
- Published site: https://mostafaatteef-eng.github.io/alpha-scouts-os/
- The deployment workflow checks all three frontend Supabase build secrets are present before building. This is not evidence that an authenticated user can complete sign-in against the hosted backend.

## Supabase staging — outstanding activation gate

The repository contains a manually gated workflow `.github/workflows/supabase-staging-integration.yml` and the staging test script `db/scripts/verify-supabase-staging.mjs`. The workflow requires the `supabase-staging` GitHub Environment and six secrets: staging project ref, URL, anon key, service-role key, direct DB URL, and Supabase access token. It rejects the known production project ref `stuqksfglmttcgidjbhs` and validates that the database URL identifies the configured staging project.

The workflow's safe sequence is:

1. Dispatch with `confirm_staging=yes`, `apply_migrations=no` for a read-only migration-history listing and dry-run preview.
2. Review the uploaded migration-preview artifact.
3. Dispatch again with `apply_migrations=yes`, supplying the successful preview run ID for the exact same commit.
4. Run the synthetic auth/RLS matrix and inspect final migration history.

The script exercises seven temporary identities: administrator, two unit leaders, section leader, member, guardian, and finance. This is six role categories if the two unit-leader accounts are counted as one category, plus two anonymous-denial assertions. Synthetic rows and identities are tagged and cleaned up by the script. **This workflow was not executed as part of Run #185**, so no hosted staging migration or role-isolation claim is made here.

## Security review notes

- Migration `0151_effective_permissions_scope.sql` documents and restricts arbitrary reads through `app.effective_permissions(uuid)`, but its own comments explicitly identify a related unresolved authorization surface: `app.has_permission_for(uuid, text, uuid)`. The migration also defers the matching `app.person_access(uuid)` screen-side change until the M23 migration that defines its dependencies. These must be checked against the complete migration chain and exercised in hosted staging before the security gate is signed off.
- PGlite tests are valuable isolated checks; they are not a substitute for querying the actual Supabase remote migration history or testing JWT-backed RLS with the deployed Auth/Edge Function stack.
- Production migration workflow `.github/workflows/supabase-migrations.yml` is separately gated by a preview-only run for the exact same commit. It was not invoked.

## Next release gate

Do not mark production readiness complete until the owner-configured staging environment has completed the preview, migration apply, synthetic role matrix, cleanup verification, and final remote migration-history comparison. Keep production migration workflow untouched until a separate explicit review and approval of its preview artifact.

---

# Release verification — 2026-12-27 (PR #18, main 3684284)

**Result: SUCCESS — Pages deployed and production smoke checks passed.**

| Gate | Result |
|---|---:|
| TypeScript, application build and bundle guard | PASS |
| Vitest | 59 test files passed |
| PostgreSQL/PGlite schema, RLS and business-rule checks | **1,088 passed, 0 failed** |
| Application browser E2E | **40 passed** |
| Responsive/layout E2E | **81 passed** |
| Production Pages smoke — desktop and mobile | **4 passed, 0 failed** |
| GitHub Pages deployment | SUCCESS |
| Staging integration script syntax | PASS |
| Supabase staging role-matrix execution | **Not run — staging project and environment secrets must be configured first** |

The production smoke tests opened the deployed Pages URL, checked Arabic RTL and the login page, verified no horizontal overflow at desktop/mobile viewports, and confirmed the anonymous session gate on the administration, leader, member and parent route groups.

PR #18 adds `db/scripts/verify-supabase-staging.mjs` and the manually gated workflow `.github/workflows/supabase-staging-integration.yml`. That workflow is designed to create six temporary synthetic Auth identities and two synthetic members on a separate Supabase staging project, verify RLS isolation and membership-number sign-in, then remove its generated records and users. It was not run in this release because the connected workspace cannot create Supabase projects or manage GitHub environment secrets.

**Important distinction:** the successful PGlite RLS checks and public-site smoke tests do not certify authenticated role isolation against the hosted Supabase database. Production Supabase migrations and the membership-sign-in Edge Function remain a separate activation gate. The staging workflow blocks the known production project ref and never falls back to production.

CI/deployment run: run 52109885996 (Actions)
Staging setup: [docs/STAGING-TESTS.md](docs/STAGING-TESTS.md)

---

# TEST_REPORT.md — ALPHA SCOUTS OS (ASOS)

## 2026-12-27 — M19 member profile / external document links (0121–0123)

**Result: CI AND PAGES DEPLOYMENT SUCCESS; LIVE SUPABASE DATABASE ACTIVATION PENDING.** The upload-based draft was superseded by owner decision B-04. The revised implementation uses HTTPS-only external links, member-scoped RLS, redacted audit events, a development preview, schema assertions and a scope guard on the SECURITY DEFINER profile RPC.

| Check | Result |
|---|---:|
| TypeScript and application build | Passed |
| Vitest | 410 passed, 54 files |
| Database schema/security checks | 1,063 passed, 0 failed |
| Seed verification | Passed |
| Application E2E | 40 passed |
| Responsive/layout E2E | 66 passed |
| Bundle secret scan | Passed |
| GitHub Pages deployment | Succeeded |

Additional M19 assertions passed: direct members.view override reads only its unit's member profile and document link; members.update override can add a link within its unit but is denied for another unit.

**Not performed:** migrations 0121–0123 were not applied to the live Supabase project, and live authenticated role-scope tests were not run. CI uses the repository's isolated PGlite database. The manual workflow .github/workflows/supabase-migrations.yml requires SUPABASE_DB_URL. Run it first with confirm_production=no for a preview-only result; review the exact pending migration list, then run it again with confirm_production=yes only if the preview is correct.


## 2026-12-27 — Executive Dashboard Analytics on current main (PR #7, CI run 52095102912)

**Result: SUCCESS.** This run includes the latest finance migrations 0096–0099 and dashboard migration 0100.

| Gate | Result |
|---|---|
| TypeScript, unit tests and production bundle (`npm run verify`) | PASS |
| Vitest | **395 passed, 0 failed — 51 files** |
| Database/schema integration harness | **1,003 passed, 0 failed** |
| Dashboard database assertions | PASS — organisation scope, capacity-scoped registrations, started-meeting denominator with unrecorded rows, privacy-preserving weekly stage/unit aggregates, overdue tasks excluding completed tasks |
| Application browser E2E | **34 passed** |
| Responsive layout E2E | **55 passed** across 320px, 390px and 1440px |

Migration 0100 is present in the repository and passed the isolated database harness. It has **not yet been applied to the production Supabase project**. The frontend remains compatible with the existing RPC payload and displays an explicit pending-migration notice until 0100 is applied.

CI: run 52095102912 (this repository's workflow)
PR: #7 (this repository)

---

## 2026-12-27 — Executive Dashboard Analytics, original feature-branch CI

The original implementation branch passed CI on run 52093740338 before synchronization with the newer `main` branch:

- TypeScript and production bundle: PASS.
- Unit tests: 385 passed across 50 files.
- Database/schema verification: 963 passed, 0 failed.
- Browser application E2E: 30 passed.
- Responsive layout E2E: 55 passed across 320px, 390px and 1440px.
- Dashboard database assertions covered organisation-scoped totals, capacity-scoped registrations, started-meeting attendance with unrecorded rows in the denominator, privacy-preserving weekly stage/unit aggregates and overdue-task counts.

This run was against the earlier 95-migration branch and is **not** evidence for the synchronized branch. A new full CI run is required after porting the dashboard onto current `main`, which contains migrations 0096–0099.


## 2026-12-27 — M13 corrections (0120), branch `m13-display` cut from `a25626a`

| Command | Result |
|---|---|
| `node db/scripts/verify-schema.mjs` | **1001 passed, 0 failed** — 998 before 0120, three added: the migration applies, a promotion does not move last term's arrears to the new stage, and a plan with subscribers cannot be moved to another year |
| `npx tsc -p tsconfig.json --noEmit` | clean |
| `npx vitest run` (two halves) | **390 passed, 0 failed**, 51 files |
| `npm run build` + `check-bundle` | clean, 125 files, no development preview |
| `node scripts/check-whitespace.mjs` | clean |
| `python3 scripts/check-docs.py` | 68 passed, 0 failed |
| Playwright (bundle and layout, 320/390/1440) | 30 passed; 55 passed, 5 skipped |
| The invoices screen at 390, over the harness | the credit-settled invoice reads «مسددة بإشعار»; the two paid ones still read «مسددة» |

## 2026-12-27 — M02 unit distribution (0094), run on the branch `m02-unit-distribution`

**What was executed, and what it returned.**

| Command | Result |
|---|---|
| `node db/scripts/verify-schema.mjs` | **833 passed, 0 failed** — 811 before this change, 22 added for 0094 |
| `npx vitest run tests/unit/unit-distribution.test.tsx` | 7 passed |
| `npx vitest run tests/unit/members.test.tsx` | 5 passed |
| `npx vitest run tests/unit/capabilities.test.tsx tests/unit/app.test.tsx tests/unit/preview.test.tsx tests/unit/locale-keys.test.ts tests/unit/counter-plurals.test.ts tests/unit/page-css-scope.test.ts tests/unit/format.test.ts` | 63 passed (the two tab-bar tests were updated for the seventh members tab) |
| `npx tsc -p tsconfig.json --noEmit` | clean |
| `npm run build` | clean; `check-bundle` scanned 107 files, no development preview and no credential in `dist` |
| `node scripts/check-whitespace.mjs` | 376 files clean |
| `node shots.mjs` (Playwright 1.66.1, chromium headless shell 161) against `vite` at `#/dev/preview/distribution` | five screenshots at 320, 390 and 1440, plus the confirmation at 390 and the move log at 1440; each inspected before the run was called done |
| `npx vitest run` split in two halves (25 + 18 files) | **340 passed, 0 failed** — the whole suite, as one number, in two commands |

The suite is split only because a single command here is capped at 110 seconds and jsdom is created 43 times; the two
halves are every test file, none skipped (`ls tests/unit/*.test.*` in two groups). `--pool=vmThreads` finishes the whole
suite in 18 seconds but leaves `crypto.subtle` undefined, so `activation.test.ts` fails for the pool, not for the code —
that is not a way to run it.

The layout measurement, as numbers rather than an impression (`e2e/distribution-layout.spec.ts`):

| Viewport | `scrollWidth` | Stage panel | Member row | Checkbox → name |
|---|---|---|---|---|
| 320 | 320 | 288 | 262 | 10 px |
| 390 | 390 | 358 | 332 | 10 px |
| 1440 | 1440 | **880** | 846 | 14 px |

No element's box lies outside the viewport at any of the three widths, and the confirmation dialog's box is inside the
viewport at all three. The 880 is the cap: before it, the panel was 1260 at 1440 and the checkbox and the member's name
were a screen apart.

**One failure found and fixed during the run.** The full suite reported 339 of 340: `format.test.ts`'s digit policy found eight Arabic-Indic digits (١, ٢, ٣) in the unit names of the two preview fixtures I added. They are Western digits now, and the four affected files were re-run green.

**One wording changed after the review.** The move log's actor column read «اللي نقل»; in the Cairo font the opening
lam-lam shapes with a lam-alef ligature and the column reads «الالي نقل» on screen. The label is «نقله» now — the
shortest form that means the same thing and has no ligature in it. The header was read back from the DOM
(`['الوقت','نقله','العضو','من','إلى']`) as well as from the screenshot.

**Not run here, and why.** `npm run verify:full` in one command: the unit suite alone takes 86–120 seconds because jsdom
is created 43 times, and this agent's command budget is 110 seconds. Its parts were run separately — the whole suite green
apart from the digit-policy failure above (fixed and re-run on the files it touched), the build, the bundle guard, the
whitespace check and the layout spec — and the merge manager should still run `npm run verify:full` before merging, which
is the rule for a push in any case.

**Stage 0 · Run date:** 2026-12-26, Africa/Cairo
**Scope:** documentation integrity and capability verification. **No application exists, so there are no application tests.**

Rule 6 applies: this report records what was actually executed and what it returned, including the failures.

---

## 1. Environment under test

| Item | Value | How it was obtained |
|---|---|---|
| Node.js | v22.24.0 | `node -v` |
| npm | 10.9.9 | `npm -v` |
| git | 2.34.1 | `git --version` |
| Python | 3.10.12 | `python3 -V` |
| SQLite CLI | 3.37.2 | `sqlite3 --version` |
| PostgreSQL | 14 **client only** | `psql` present; `/usr/lib/postgresql/14/bin/initdb` absent |
| Network to npm | HTTP 200 | `curl registry.npmjs.org/next` |
| Network to GitHub | HTTP 200 | `curl github.com` |
| Network to PyPI | HTTP 200 | `curl pypi.org/simple/` |
| Workspace | `/workspace/alpha-scouts-os` | created, persistent, git-initialised |

---

## 2. Test 1 — Documentation integrity (`scripts/check-docs.py`)

A dependency-free Python check that asserts: the nine required files exist and are substantive; the eighteen execution rules appear verbatim in `AGENTS.md`; modules M01–M24 are enumerated in `REQUIREMENTS.md` and tracked in `IMPLEMENTATION_STATUS.md`; the status file states 0 of 24 complete and no application code; README relative links resolve; no repository or deployment URL is claimed that does not exist; no secret pattern is present; every document has a title and at least three sections; every file is valid UTF-8 with no CRLF.

**Command:** `python3 scripts/check-docs.py`

**Run 1 — 59 passed, 3 failed, 62 checks.** The three failures were:

| Failure | Cause | Resolution |
|---|---|---|
| `TEST_REPORT.md exists` | This file did not exist yet — the check was written before the report | Report written; re-run below |
| `DECISIONS.md: has at least 3 sections (1)` | Checker counted only level-2 headings; the file uses level-3 headings for its twenty ADRs | Checker corrected to count level 2 and 3 — a defect in the test, not the document |
| `CHANGELOG.md: has at least 3 sections (1)` | Same checker defect; the changelog uses level-3 headings per release | Checker corrected |

**Run 2 — result:** see §3.

---

## 3. Test 1 — final result

**Command:** `python3 scripts/check-docs.py`

```
68 passed, 0 failed, 68 checks
EXIT=0
```

(Full output reproduced verbatim in §6.)

---

## 4. Test 2 — GitHub capability (live API)

**What was tested:** whether the connected GitHub account can read a repository, and whether the tool surface can create a repository or write code.

| Call | Result |
|---|---|
| `github list-accounts` | 1 account, handle `mostafaatteef-eng`, default |
| `github get-repo --owner mostafaatteef-eng --repo NTSS` | Returned repository metadata successfully (read access confirmed) |
| Tool discovery for repository creation / file write | No such actions exist. Available: get-repo, search-code, list-issues, create-issue, list-pull-requests, create-pull-request, disconnect-account |

**Conclusion:** read access to GitHub works. Creating a private repository and pushing code do **not** work through the connected tools. Recorded as `BLOCKERS.md` B-01. No repository was created, and no claim is made that one exists.

---

## 5. Test 3 — Deployment, database and storage capability

| Capability | Method | Result |
|---|---|---|
| Hosting / deployment | Tool discovery for deploy/hosting/vercel | No matching action |
| Managed database | Tool discovery for database/postgres/supabase/neon | Only Notion database actions — no database integration |
| Object storage | Tool discovery for storage/s3 | Only Google Drive (the owner's personal Drive) — not application storage |
| Local PostgreSQL server | `initdb` on the PostgreSQL 14 install | Not found — server binaries absent |

**Conclusion:** nothing can be deployed or connected to a database or bucket today. Recorded as B-02, B-03, B-04 and B-12. No deployment was attempted and none is claimed.

---

## 6. Full output of the final documentation check

```
$ python3 scripts/check-docs.py
PASS  AGENTS.md exists and is substantive
PASS  REQUIREMENTS.md exists and is substantive
PASS  ARCHITECTURE.md exists and is substantive
PASS  DECISIONS.md exists and is substantive
PASS  SECURITY.md exists and is substantive
PASS  BLOCKERS.md exists and is substantive
PASS  CHANGELOG.md exists and is substantive
PASS  IMPLEMENTATION_STATUS.md exists and is substantive
PASS  TEST_REPORT.md exists and is substantive
PASS  AGENTS.md contains all 18 execution rules  (18/18 present)
PASS  REQUIREMENTS.md covers M01-M24  (24/24 present)
PASS  IMPLEMENTATION_STATUS.md covers M01-M24  (24/24 present)
PASS  status file states 0 of 24 modules complete
PASS  status file states no application code
PASS  AGENTS.md: no repository URL claimed
PASS  REQUIREMENTS.md: no repository URL claimed
PASS  ARCHITECTURE.md: no repository URL claimed
PASS  DECISIONS.md: no repository URL claimed
PASS  SECURITY.md: no repository URL claimed
PASS  BLOCKERS.md: no repository URL claimed
PASS  CHANGELOG.md: no repository URL claimed
PASS  IMPLEMENTATION_STATUS.md: no repository URL claimed
PASS  TEST_REPORT.md: no repository URL claimed
PASS  AGENTS.md: no secret pattern
PASS  REQUIREMENTS.md: no secret pattern
PASS  ARCHITECTURE.md: no secret pattern
PASS  DECISIONS.md: no secret pattern
PASS  SECURITY.md: no secret pattern
PASS  BLOCKERS.md: no secret pattern
PASS  CHANGELOG.md: no secret pattern
PASS  IMPLEMENTATION_STATUS.md: no secret pattern
PASS  TEST_REPORT.md: no secret pattern
PASS  AGENTS.md: has an H1 title
PASS  AGENTS.md: has at least 3 sections  (13 sections)
PASS  REQUIREMENTS.md: has an H1 title
PASS  REQUIREMENTS.md: has at least 3 sections  (32 sections)
PASS  ARCHITECTURE.md: has an H1 title
PASS  ARCHITECTURE.md: has at least 3 sections  (14 sections)
PASS  DECISIONS.md: has an H1 title
PASS  DECISIONS.md: has at least 3 sections  (21 sections)
PASS  SECURITY.md: has an H1 title
PASS  SECURITY.md: has at least 3 sections  (11 sections)
PASS  BLOCKERS.md: has an H1 title
PASS  BLOCKERS.md: has at least 3 sections  (14 sections)
PASS  CHANGELOG.md: has an H1 title
PASS  CHANGELOG.md: has at least 3 sections  (5 sections)
PASS  IMPLEMENTATION_STATUS.md: has an H1 title
PASS  IMPLEMENTATION_STATUS.md: has at least 3 sections  (5 sections)
PASS  TEST_REPORT.md: has an H1 title
PASS  TEST_REPORT.md: has at least 3 sections  (8 sections)
PASS  AGENTS.md: UTF-8 decodes cleanly
PASS  AGENTS.md: no CRLF
PASS  REQUIREMENTS.md: UTF-8 decodes cleanly
PASS  REQUIREMENTS.md: no CRLF
PASS  ARCHITECTURE.md: UTF-8 decodes cleanly
PASS  ARCHITECTURE.md: no CRLF
PASS  DECISIONS.md: UTF-8 decodes cleanly
PASS  DECISIONS.md: no CRLF
PASS  SECURITY.md: UTF-8 decodes cleanly
PASS  SECURITY.md: no CRLF
PASS  BLOCKERS.md: UTF-8 decodes cleanly
PASS  BLOCKERS.md: no CRLF
PASS  CHANGELOG.md: UTF-8 decodes cleanly
PASS  CHANGELOG.md: no CRLF
PASS  IMPLEMENTATION_STATUS.md: UTF-8 decodes cleanly
PASS  IMPLEMENTATION_STATUS.md: no CRLF
PASS  TEST_REPORT.md: UTF-8 decodes cleanly
PASS  TEST_REPORT.md: no CRLF

68 passed, 0 failed, 68 checks
```

---

## 7. What was NOT tested (and cannot be, yet)

- No application behaviour: there is no application.
- No database migrations: there is no schema.
- No authentication or permission tests: there is no auth layer.
- No Arabic RTL visual check: there is no UI to render.
- No load test: nothing to load.
- No backup/restore drill: nothing to back up.
- No deployment verification: no deployment exists.

Any future claim of a working module must be accompanied here by the test name, the environment, and the output.

---

## 8. Defects found and their status

| ID | Defect | Severity | Status |
|---|---|---|---|
| D-01 | Documentation checker counted only level-2 headings, failing files that use level-3 headings | Test defect | **Fixed** (checker corrected, re-run green) |
| D-02 | `TEST_REPORT.md` was missing when the check first ran | Process | **Fixed** (written, check green) |

No product defects exist because no product exists.


---

## 9. Stage 1 — verification actually executed (2026-12-26)

Environment: Node v22.24.0, pnpm 12.31.0, TypeScript 5.9.3, Vite 8.4.6, Vitest 5.1.2, PGlite 0.6.4 (PostgreSQL 19). Dependencies and build ran from a fast filesystem (ADR-023); the source is the repository.

| # | Check | Command | Result |
|---|---|---|---|
| 1 | TypeScript, strict | `tsc -p tsconfig.json --noEmit` | **PASS** — 0 errors |
| 2 | Unit tests | `vitest run` | **PASS** — 3 files, 16 tests, 0 failed (includes the four portal routes and the not-found route) |
| 3 | Migrations + constraints + RLS | `node db/scripts/verify-schema.mjs` | **PASS** — 39 checks, 0 failed |
| 4 | Production build | `vite build` | **PASS** — 2269 modules, 288.78 kB JS (91.60 kB gzip), 19.02 kB CSS, 363 ms |
| 5 | Render check | headless Chrome at 1440x900 and 390x844 against the built output | **PASS** — Arabic RTL shell renders; screenshots captured |

### What the 39 database checks assert

11 migrations applied in order; 39 public tables; RLS enabled on every table; every table has at least one policy; 73 foreign keys; 78 indexes; unique scout code rejected; duplicate attendance rejected; negative money rejected; future birth date rejected; malformed stage age band rejected; audit log append-only; audit trigger records member inserts (7 rows).

RLS behaviour, executed as the `authenticated` role with a real JWT claim per user: admin sees all members (2); leader of unit A sees only unit A; leader of unit A cannot read unit B's member by id (0 rows); leader of unit A cannot update unit B's member; guardian sees only their own child; member sees only their own record; leader cannot read the ledger (0); finance role reads the ledger (1); member sees only their own transaction; plain leader cannot read health records (0); audit log cannot be written directly; anonymous role cannot read members.

### Defects found and fixed during this stage
1. `create extension pgcrypto` — PGlite does not ship it; `gen_random_uuid()` is core since PostgreSQL 13. Removed.
2. `0001_core.sql` created SQL functions referencing tables created later; PostgreSQL validates SQL function bodies at creation time, so the chain failed. Scope helpers moved to `0004b_helpers.sql`.
3. Test shim `auth.users.id` had no default; Supabase generates it. Added `default gen_random_uuid()`.
4. Testing Library cleanup was not registered with `globals: false`. Registered in `tests/setup.ts`.
5. `import.meta.url` is an http URL under jsdom, so the token test could not read the CSS file. Resolved from the project root instead.

### Not executed (and therefore not claimed)
- Playwright end-to-end tests: **not installed**, not run.
- Any test against a real Supabase project: no project exists.
- Load, accessibility and cross-browser tests: not run.


---

## 10. Authorization layer (migration 0011) — executed 2026-12-26

`node db/scripts/verify-schema.mjs` now runs **40 checks, 40 passed, 0 failed**, including eight that exercise the permission model as the `authenticated` role:

| Check | Result |
|---|---|
| leader holds `members.read` through their role | PASS |
| leader does not hold `safeguarding.read` | PASS |
| admin holds `safeguarding.read` through the admin role | PASS |
| **explicit deny override beats the admin role** | PASS |
| an unrelated permission is unaffected by that deny | PASS |
| an expired allow override grants nothing | PASS |
| a live allow override grants the permission | PASS |
| an expired delegation grants nothing | PASS |
| a live delegation grants the delegated role permission | PASS |
| a user with no permission is refused | PASS |

Precedence implemented in `app.has_permission(permission, scope)`: explicit deny > explicit allow override > active delegation > role permission. Deny outranks the administration role, which is how "technical administrators get no default access to medical or safeguarding records" is a rule in the database rather than a convention.

Defect found and fixed while building this: the role CTE joined `role_permissions` to the one-row `me` CTE instead of `user_roles`, so PostgreSQL rejected the function ("invalid reference to FROM-clause entry for table ur"). Fixed with an explicit join plus `cross join me`.

### Still not executed
- The permission model is exercised at the database layer only. No server action calls it yet, because no module code exists.
- No test runs against a real Supabase project.


---

## 11. Permissions stage acceptance audit — 2026-12-26

Independent re-run of the whole verification chain against the repository as committed.

| Check | Command | Result |
|---|---|---|
| TypeScript strict | `tsc -p tsconfig.json --noEmit` | PASS — 0 errors |
| Unit tests | `vitest run` | PASS — 3 files, 16 tests |
| Database, RLS and authorization | `node db/scripts/verify-schema.mjs` | PASS — **55 checks, 0 failed** |
| Production build | `vite build` | PASS |
| Rendered pages | headless Chrome, 1440 and 390 | PASS — four portals render |

New evidence from this stage: the permission catalogue holds **244 permissions** (22 modules x 11 actions, plus the two used by the earlier tests); a leader resolves **26 effective permissions** with their source; a delegated role is attributed as `delegation`; a denied permission disappears from the resolved set (26 to 25).

Two test defects found by the constraints themselves, both fixed in the test, not by weakening the schema:
1. A second `allow` override for the same user, permission and scope violated `permission_overrides_unique` — the test now extends the existing row, which is the real-world action.
2. An "expired" delegation with `ends_at` before the default `starts_at` violated `delegations_window_ck` — the test now sets a genuine past window. The constraint was right; the fixture was wrong.

### Requirements of the permissions stage, with status

| Requirement | Status | Evidence |
|---|---|---|
| RBAC roles and role permissions | PASS | `roles`, `role_permissions`, six seeded roles, 244 permissions; verifier checks role-derived permission |
| PostgreSQL RLS as the enforcement layer | PASS | RLS on 39 tables; 12 executed RLS checks including cross-unit denial and anonymous denial |
| Organizational resource scoping | PASS | `user_roles.scope_type/scope_id`, `app.can_access_unit`, `app.can_access_member`; scoped reads verified |
| Individual permission overrides (allow and deny) | PASS | `permission_overrides`; expired allow grants nothing; live allow grants; deny removes from resolved set |
| Explicit deny outranks administration | PASS | deny override on `safeguarding.read` stops the admin role; unrelated permission unaffected |
| Temporary delegation | PASS | `delegations`; expired delegation grants nothing, live delegation grants and is attributed |
| Guardian-member relationships drive access | PASS | guardian sees only own child; member sees only own record |
| Sensitive-data restriction (health, safeguarding) | PASS | plain leader reads 0 health rows; `safeguarding.manage` deliberately excluded from the safety template |
| Effective permission resolver | PASS | `app.effective_permissions(user)` returns permission, module, source and scope |
| Permission management interface | NOT IMPLEMENTED | no UI exists |
| Role templates UI, per-user and per-unit permission screens | NOT IMPLEMENTED | data model only |
| Effective-permission preview and access history screens | NOT IMPLEMENTED | resolver exists, no screen |
| Google OAuth, membership-number login, activation, invitation registration, account linking, password recovery, suspension, session management, MFA | NOT IMPLEMENTED | no auth provider configured; no Supabase project |
| Guardian-assisted recovery for minor accounts | NOT IMPLEMENTED | depends on the above |
| Server actions calling the permission guard | NOT IMPLEMENTED | no module code yet; the guard is a database function today |
| Playwright end-to-end and API-level unauthorized-access tests | NOT IMPLEMENTED | Playwright not installed |
| Tests against a real Supabase project | BLOCKED | no project, no authorization |


---

## 12. Authentication stage — executed evidence (2026-12-26)

| Check | Command | Result |
|---|---|---|
| TypeScript strict | `tsc --noEmit` | PASS - 0 errors |
| Unit tests | `vitest run` | PASS - 4 files, **23 tests** |
| Database, RLS, authorization, authentication | `verify-schema.mjs` | PASS - **69 checks, 0 failed** |
| Production build | `vite build` | PASS - 467.20 kB JS (146.41 kB gzip) |
| Rendered login page | headless Chrome, 1440 and 390 | PASS - Arabic RTL, honest unavailable notice |

### Authentication checks that executed
Active member number resolves to its account; suspended account does not resolve; unknown membership number resolves to nothing (identical answer); a suspended account requires a recorded reason; five failed attempts in 15 minutes stop resolution **even for a valid number**; the attempt budget is per identifier; failed attempts are recorded; one identity per provider subject; a live emergency grant is effective; an emergency grant does not extend to other permissions; emergency access is capped at 24 hours; an expired emergency grant is no longer effective; a session can be revoked.

### Unit tests added
The provider refuses every sign-in when unconfigured and never invents a session; missing environment values mean unconfigured; a URL plus anon key means configured; the empty environment selects the unconfigured provider; the form validates before any provider call; a valid submission states that sign-in is unavailable rather than appearing to succeed; the Google button is disabled while no provider exists.

### Defect found and fixed
`digest()` needs pgcrypto, which this PostgreSQL build does not ship. Replaced with `sha256(convert_to(text, 'UTF8'))`, built in since PostgreSQL 11.

### Not executed
- No sign-in has ever succeeded: **no Google OAuth flow, no password verification, no session issuance**.
- No test against a real Supabase project. No Playwright test.


---

## 13. Live provider verification - 2026-12-26

Supabase project `alpha-scouts-os` (eu-central-1). Evidence obtained without any secret:

| Check | Result |
|---|---|
| `GET /auth/v1/health` with the anon key | 200 - GoTrue v2.200.0 |
| `GET /auth/v1/authorize?provider=google` | **302 to accounts.google.com** with the correct client_id, redirect_uri and scope - the Google provider is genuinely enabled |
| `POST /rest/v1/rpc/resolve_membership_login` | 404 - migrations not on the remote (deliberate) |
| `POST /functions/v1/membership-signin` | 404 - not deployed |
| TypeScript strict | PASS - 0 errors |
| Unit tests | PASS - 4 files, **25 tests** |
| Database, RLS, authorization, authentication model | PASS - 69 checks (local PostgreSQL/PGlite) |
| Production build with the real project URL | PASS |
| Rendered login page | PASS - Google button enabled |

### Honest status of Google sign-in
Configured and reachable, but **no sign-in has completed**: that needs a human to approve the Google consent screen, and the redirect allow-list names `http://localhost:5173` while this environment serves from another port. FAIL for end-to-end verification; PASS for configuration and reachability.

### Membership-number sign-in
Code path complete (client -> Edge Function -> server-side resolution -> GoTrue password grant -> generic error). BLOCKED: function not deployed, database functions not on the remote.


---

## 14. End-to-end tests (Playwright) - executed 2026-12-26

Playwright 1.66.1, system Chrome 159 (channel chrome), desktop 1440x900 and mobile 390x844 projects. The built dist is served by a static server.

**Result: 16 passed, 0 failed (9.7 s).**

| Journey | Assertion |
|---|---|
| Login screen | html[dir=rtl], lang=ar, Arabic heading, both fields, Google button enabled |
| Empty sign-in | Refused by client validation before any network call |
| Admin / leader / member / parent portals | Correct heading, visible navigation landmark, honest backend-not-connected card |
| Unknown route | Not-found page renders |
| Language and theme switches | dir flips to ltr; data-theme flips to dark |

### Defect found by E2E and fixed
On the mobile viewport the shell had **no navigation at all**: the sidebar is hidden below 1024 px and the mobile bar existed only in the static design-system preview, not in the React layout. All four mobile portal tests failed on a missing navigation landmark. Fixed by rendering the mobile bar from the same portal configuration; the suite then passed 16/16.

### Not covered by E2E, and why
Sign-in, unauthorized-access rejection, cross-unit isolation, guardian-sees-only-their-child and the safeguarding boundary are **not** exercised in the browser: they need a completed session and a migrated remote database. They are covered at the database layer today (69 checks), which is the layer that enforces them.


---

## 15. Organisational module (migration 0014) — executed 2026-12-26

Run with `node db/scripts/verify-schema.mjs` on an in-process PostgreSQL (PGlite) that
applies all fourteen migrations in filename order.

**Result: 97 passed, 0 failed** (69 carried from the previous stages, 28 new).

| Group | Checks | Result |
|---|---|---|
| Capacity | first member fits the last place; second is refused; an applicant does not take a place | 3/3 |
| Gender and stage | female member in a male stage refused; member in a unit of another stage refused; a unit contradicting its stage gender refused | 3/3 |
| Hierarchy | nesting under the same section allowed; a loop refused; a parent from another section refused | 3/3 |
| Seasons | a season can be current; a second current season refused | 2/2 |
| Position catalogue | an undefined code exists with no title; it cannot take a title; a defined position must name its source; an undefined position cannot be appointed; a defined one can; an organisation-level post cannot be tied to a unit; one current holder per post; a free-form titled appointment is allowed | 8/8 |
| Import | valid rows created and the bad row reported (2 created, 1 rejected); imported rows labelled synthetic; import refused without the permission | 3/3 |
| Read model | `app.org_tree` returns rows with counts | 1/1 |
| RLS on new tables | a unit leader sees their own groups; a guardian sees none; the position catalogue is readable by any signed-in user | 3/3 |

**Defect found and fixed during this stage:** `app.import_units` returned
`column reference "code" is ambiguous` for every row — the OUT parameters of a `RETURNS
TABLE` function are in scope inside the body, so `code` collided with the table columns.
The parameters were renamed and every table reference qualified; the check that caught it
was the import test, which asserts outcomes rather than "no exception".

## 16. Reference data and seed — executed 2026-12-26

`node db/scripts/seed.mjs --with-synthetic` applies the migrations, `supabase/seed.sql` and
the development examples to PGlite, then asserts the content.

| Check | Result |
|---|---|
| Nine scout stages | 9 rows |
| البراعم is one shared stage | 1 mixed stage |
| Four male and four female stages | 4 + 4 |
| Fifteen position codes, none defined | 15 rows, all `is_defined = false` |
| Three group types (patrol, six, raht) | present |
| Exactly one current season | 1 |
| No member data seeded | 0 members |
| Example units load and are flagged | 5 units, all `is_synthetic` |
| The organisation tree reads back | 5 rows |
| No unit is left unflagged | 0 unflagged |

**11 checks, 0 failed.**

## 17. Deployment readiness — executed 2026-12-26

| Check | How | Result |
|---|---|---|
| Lockfile installs | `package-lock.json` generated from `package.json` | 408 packages locked |
| Typecheck | `tsc -p tsconfig.json --noEmit` | 0 errors |
| Unit suite | `vitest run` | **31/31** (25 carried, 6 new for the organisational screen) |
| Build (root base) | `vite build` | OK, 702 kB JS / 207 kB gzipped |
| Post-build | `node scripts/postbuild-pages.mjs` | `404.html` written, asset base `/` |
| Secret guard | `node scripts/check-bundle.mjs` | no privileged credential; host files present |
| Secret guard, negative control | a planted `sb_secret_...` value in a copy of `dist` | **detected** and the build fails |
| Sub-path build | `VITE_BASE_PATH=/alpha-scouts-os/ vite build` | assets referenced as `/alpha-scouts-os/assets/...` |
| Sub-path runtime | served at `http://127.0.0.1:4175/alpha-scouts-os/` in Chrome | RTL shell, logo resolved to `/alpha-scouts-os/branding/...` (natural width 1056), `/#/admin/organization` rendered, **hard refresh kept working**, zero 4xx responses |
| End-to-end | `playwright test` (desktop 1440 + mobile 390) | **20/20** (16 carried, 4 new) |

### Defects found in this stage and fixed
1. `import.meta.env.BASE_URL` was not used for the brand image: `/branding/...` is an
   absolute path and would 404 on a sub-path deployment. Found by inspecting the code
   before the sub-path test, then confirmed fixed by the runtime check above.
2. The organisational table pushed its status column off-screen at 390 px. The optional
   column is hidden below 640 px and the capacity reads `18/24` inside `<bdi dir="ltr">`;
   without that the RTL context reorders the two numbers (seen in the first screenshot).
3. A portal unit test assumed one navigation element per link; the sidebar and the mobile
   bar both hold it by design. The assertion now states that.

### Visual verification
Screenshots reviewed at 1440 px (Arabic), 1440 px (English) and 390 px (Arabic) before the
layout was accepted: `/downloads/asos-shots/org-desktop.png`, `org-desktop-en.png`,
`org-mobile.png`. The screenshots show a fixed snapshot injected by a temporary harness
outside the repository, because no real structure exists yet; every row in them is
labelled as an example, exactly as the screen does with real synthetic rows.


---

## 18. Members registry (migration 0015) — executed 2026-12-26

**Database: 108 passed, 0 failed** (97 carried, 11 new).

| Check | Result |
|---|---|
| Membership numbers allocate in sequence and differ (`AS-0001`, `AS-0002`) | pass |
| Allocating a number needs the members permission | refused for a member without it |
| An issued membership number cannot be rewritten | refused |
| An administrator reads the whole registry with a matching total | 4 rows, total 4 |
| A unit leader reads only their unit | 1 row (`S-001`) |
| The status filter narrows the result | only applicants |
| Search matches an Arabic name | `S-001` |
| The member card carries unit, stage and guardians | 1 guardian, correct unit and stage |
| The member card carries no health field | no matching key |
| A leader cannot read a card outside their unit | 0 rows |

**Application: unit 35/35** (4 new for the registry screen), **end-to-end 22/22** (1 new:
the registry states its real condition and shows no invented names).

**Screenshots reviewed:** `/downloads/asos-shots/members-desktop.png` and
`members-mobile.png`, both in the honest not-connected state (no backend in the test build).
One styling defect was found and fixed during that review: a configuration state was
rendered with the red error styling on both the registry and the organisation screens.


---

## 19. Enrolment server side (migration 0016) — executed 2026-12-26

**Database: 123 passed, 0 failed** (108 carried, 15 new).

| Check | Result |
|---|---|
| A client cannot insert a member with a number it chose | refused |
| An application is recorded with a reference (`APP-2026-0001`) | pass |
| Recording an application needs the permission | refused for a guardian |
| A unit leader cannot decide an application | refused |
| A decision needs a reason | refused on a blank reason |
| Approval creates a member with an issued number (`AS-...`) | pass |
| The approval is its own record: decision, reason, who, membership number, application status | pass |
| The approved applicant becomes an active member with a guardian link | pass |
| An application cannot be decided twice | refused |
| A decision record cannot be edited | refused |
| A decision record cannot be deleted | refused |
| A rejection records the decision and creates no member | member count unchanged |
| The list shows both applications with their decision and decider | pass |
| A member cannot read the applications list | 0 rows |

The two rules set for this module are therefore enforced in the database: creation runs through a
function, and approval is its own record.


---

## 20. Public application window (migration 0017) — executed 2026-12-26

**Database: 139 passed, 0 failed** (123 carried, 16 new).

| Check | Result |
|---|---|
| The window is closed by default with no row | `window_closed` |
| A code cannot be requested while the window is closed | `window_closed` |
| An open window stays closed while delivery is not configured | `verification_not_configured` |
| With delivery configured the window opens | `open` |
| A code is issued and stored as a 64-character hash | pass |
| A wrong code is refused | `false` |
| The right code confirms the guardian phone | `true` |
| A verified request is recorded with a reference and marked `public_form` | pass |
| A submission without a confirmed phone is refused | `verification_required` |
| The per-phone hourly limit stops the third request | recorded, then `rate_limited` |
| An anonymous visitor cannot read the applications table | refused |
| An anonymous visitor cannot read the one-time codes | refused |
| Every attempt is recorded for review | 6+ rows |

**Application: unit 40/40** (5 new for the applications screen), **end-to-end 24/24**.


---

## 21. Live-site defects (2026-12-26, reported from the deployed URL)

| Defect | Cause | Fix | Check |
|---|---|---|---|
| `#/members` showed the not-found page | the short path matched nothing, and there was no session gate, so a protected route could only fall through to 404 | `RequireSession` answers "sign-in required" with a link; short paths redirect to the real route | e2e: the short path shows no not-found page |
| The dashboard showed a permanent "database unverified" FAIL card | the cards were hard-coded strings | the dashboard measures connection, session and the readable counts at load; no backend means one honest state card | e2e: the FAIL card is gone; unit: the measured state is shown |

**Result: unit 40/40, end-to-end 28/28, typecheck 0, build and secret guard clean.**


---

## 22. membership-signin repair (2026-12-26)

| Item | Before | After |
|---|---|---|
| `resolve_membership_login` | called on the exposed schema; every request 500 | `.schema('app').rpc(...)` |
| `record_login_attempt` | same defect, so the attempt budget never ran | same fix, success and failure paths |
| Wrong password / unknown number / suspended account / short input / malformed body | 400 or 500 depending on the path | **401** with one identical body |
| Database failure | 500 with the same body as a wrong password | 500 with `server_error`, reason logged server-side |

**Verified here:** the source is fixed, `node --check` passes, and the bootstrap script refuses to run
without the service role key (`exit 2`). **Not verified here:** the deployed behaviour, because the
function must be redeployed and then called twice; that belongs to the provider-side agent.


---

## 23. service_role grants and a reference-only seed (2026-12-26)

| Check | Result |
|---|---|
| Migration 0018 applies on a database without the `service_role` role | created if missing, then granted |
| The RLS suite is unaffected by the new grants | 140/140 |
| `supabase/seed.sql` contains no applications | 0 rows |
| ... no attendance | 0 rows |
| ... no money rows | 0 rows |
| ... no guardians | 0 rows |
| ... no units | 0 rows |
| The reference seed still lands | 9 stages, 3 group types, 15 position codes, 1 season, 1 organisation |

`supabase/seed.sql` already held reference data only; the guards now make that a property the
build checks rather than a claim. Development examples stay in `supabase/seed/dev-synthetic.sql`,
which no automatic step loads.

## 24. Public RPC wrappers (migration 0020) — executed 2026-12-26

The five functions the admin screens call now have `public` wrappers. The run below is
`node db/scripts/verify-schema.mjs` on the full migration set plus the fixtures.

| Check | Result |
|---|---|
| All five wrappers exist in `public` | PASS |
| Every wrapper is `SECURITY INVOKER` (no `prosecdef`) | PASS |
| `authenticated` may execute all five | PASS |
| `anon` may execute none | PASS |
| The implicit PUBLIC grant holds none | PASS |
| Leader sees exactly their unit through `public.search_members`, row for row | PASS (2 rows = unit A) |
| The leader's `total_count` is their real count, not the organisation total | PASS (2 vs 5) |
| Guardian sees only their own children | PASS |
| An ordinary member does not get the registry | PASS (own record only) |
| Administrator sees every member in the organisation | PASS (5 of 5) |
| `public.org_tree` returns exactly what `app.org_tree` returns | PASS (7 rows) |
| A leader can read the tree | PASS |
| The anonymous key is refused by all five | PASS (5/5) |
| Admin submits an application through `public.submit_application` | PASS (APP-2026-0005) |
| The queue shows the new application | PASS |
| A leader cannot record an application | PASS (refused) |
| Admin approves through `public.decide_application` and a number is issued | PASS (AS-0004) |
| A leader cannot approve an application | PASS (refused) |
| The approved member appears in the registry | PASS |

Totals: **161 passed, 0 failed** (was 147 before this batch). Type check 0 errors, Vitest 56/56,
build and the bundle credential guard clean. Playwright: **28/28** (`npx playwright test --workers=4`).

One environmental note, because it cost a run: the suite is written for a build with no backend
configured, which is what CI builds. A `dist` built with the live `.env.local` puts every portal
behind the session gate, so twenty specs fail with "element not found" even though the app is
correct. Build without the env before running e2e.

## 25. Configuration: the form and the admin screen (2026-12-26)

Executed in a build with no backend: `npx tsc -p tsconfig.json --noEmit` (0 errors), `npx vitest run`
(**110 passed, 0 failed**; 95 before this batch, +15 in `tests/unit/config.test.ts`), and
`npm run verify` (**396 DB checks passed, 0 failed**; Vitest 110/110; tsc app and functions 0 errors; seed checks passed; build and the bundle credential guard clean).

What the unit tests cover, as behaviour rather than as lines:

| Check | Result |
|---|---|
| A published payload keeps the order the organisation set, not the order rows arrived in | PASS |
| A disabled item survives the read: disabled is a decision, not a malformed row | PASS |
| A row with no code, no Arabic label, or not an object is dropped instead of rendered | PASS |
| A non-list payload is read as no list | PASS |
| `config_value` returning null is `not_published`, not an error | PASS |
| A failed call is `error`, its own state with its own sentence | PASS |
| A published payload with nothing usable in it is not offered as a list | PASS |
| The fallback is the six types the product ships with, in one order, all labelled | PASS |
| A disabled kind is hidden from a new choice | PASS |
| A disabled kind already stored on the draft is kept | PASS |
| A kind dropped from the list entirely is kept, as itself | PASS |
| A build with no database answers `not_configured` instead of pretending the list is the organisation's | PASS |
| A build with no database refuses to propose rather than queueing it nowhere | PASS |

The screen itself, driven in the browser (Playwright, Chrome, dev harness with fixed versions):

| Check | Observed |
|---|---|
| Saving a version with no reason is refused before anything is sent | "اكتب سبب التغيير." |
| Saving with a reason proposes and closes the editor | "الإصدار اتحفظ ومستني النشر." |
| The form lists the six types from the configuration, in order | رحلة، معسكر، اجتماع، خدمة، تدريب، أخرى |
| A propose-only user gets no publish button and no rollback button | actions column empty, note shown instead |
| The history explains revision 2 against revision 1 | "اتضاف: workshop · اتغيّر اسمه: camp، service · اتغيّر ظهوره: other مخفي" |
| Mobile 390: the history keeps its labels per value | PASS (see screenshot) |
| Mobile 390: the editor stacks each type into its own block | PASS (see screenshot) |

**Not verified, and it is the important gap:** the screen has never run against the remote project. Its
reads (`configuration_definitions`, `configuration_versions`) and its writes (`propose_configuration`,
`publish_configuration`, `rollback_configuration`) are wired to the deployed function names and are
exercised only through the harness fixture. The database side of those calls is covered by the 0043/0044 checks in
`db/scripts/verify-schema.mjs`; the browser side is not. The first real publish from
this screen is a thing to watch, not a thing already seen.

Screenshots: `/downloads/asos-shots/config/` — `configuration-1440.png`, `configuration-390.png`,
`configuration-editor-1440.png`, `configuration-editor-390-view1.png`,
`configuration-proposeonly-1440.png`, `form-kind-1440.png`, `form-kind-390.png`,
`form-kind-notpublished-1440.png`. Every one is the real component with a fixed repository: **a harness,
not live data.**

## 26. Two fixes found by the live acceptance test (2026-12-26)

The provisioning agent ran the live check on the deployed site: a temporary type was published from the live
screen, it appeared as a seventh option in the activity form after a reload, and a rollback restored the six.
Final state: 3 versions, 1 published, 0 activities touched. Two defects came out of that run, plus one in the
deploy itself.

| Defect | Fix | Test |
|---|---|---|
| The rollback reason was English prose inside an Arabic table: `rollback to revision 1: …` | `0045` stores the origin in `restored_from_version_id` and keeps only the person's words in `change_reason`; the screen builds the sentence from the fact in the reader's language | The rollback stores the reason exactly as typed, with no generated prefix; the origin column points at the source version; the backfill reads the origin out of a pre-0045 reason and is idempotent |
| The history counter said "3 منهم اتنشروا", which counted every version ever published | The counter reports the versions total and how many are live now: "الإصدارات: 3 · المنشور حاليًا: 1" | Read from the rendered screen, both widths |
| After the deploy the site served the previous bundle for up to ten minutes: the new route read as "not found" and the navigation was short | The build emits `version.json` with its own id; the page fetches it with `cache: 'no-store'` and reloads once when the id differs, guarded by a session flag so a persistent mismatch cannot loop. No service worker and no cache storage — an earlier worker-based attempt was rejected in review because it could keep serving an old build | `version.json` is in the build output with the id the bundle carries; the reload path itself is **not** covered by an automated test — the first deploy that carries it is the check |

Numbers after this batch: **405 DB checks passed, 0 failed** (396 before, +6 for 0045 and +3 for the backfill's refusals); Vitest **110/110**;
tsc 0 errors; build and bundle guard clean; `sw.js` stamped with the build hash; doc checks **68/68**.

The stale-HTML window is still open on the live site until a deploy carries the version check. After that
deploy a browser holding old HTML reloads itself once, on the first load where the ids differ.

## 27. The private bucket and the approved copy (0046) — 2026-12-26

| Check | Result |
|---|---|
| Uploads land in a bucket that is not public | PASS (`media-private`, public = false) |
| The public bucket stays public, because the page reads it without a session | PASS (`media-public`, public = true) |
| Publishing without the copy in the public bucket is refused | PASS (`23514`) |
| Publishing sets the approved copy path and the row becomes published | PASS |
| Publishing twice is not an error and does not duplicate the copy | PASS |
| A copy whose size does not match the upload is refused | PASS (`23514`) |
| A published row whose file is missing reads as not published to a visitor | PASS |
| The storage policies on the private bucket and the public bucket are created | PASS (they run in the harness now: it has a `storage` schema) |
| A draft is created through `public.create_media_publication` with the 14 arguments the screen sends | PASS |
| `public.list_media_publications` returns the original path and the size the screen needs | PASS |
| `public.media_public_target` answers where the copy belongs, and a pre-0046 row keeps its existing path | PASS |
| Withdrawing a row with no recorded original is refused | PASS (`22023`) |
| Withdrawing while the public copy still exists is refused | PASS (`55000`) |
| A public copy that will not delete after a refused publish is recorded, and the answer says so | PASS (`record_media_orphan`, then `copy_left_behind` rather than a generic failure) |
| A visitor cannot read the original path or the file size | PASS (`has_column_privilege` false for both) |

Totals: **417 DB checks passed, 0 failed**; Vitest **117/117** (7 of them the publish and withdraw orchestration,
driven through the same calls the screen makes); tsc 0 errors; build and bundle guard clean; whitespace clean.

**The client half is one call**, and the tests (`tests/unit/media-publish.test.ts`, 7) assert that: publishing
invokes `media-publish` with `{action:'publish', id}` and touches no storage at all; withdrawing sends the reason;
a 409 with `no_original` reads as a refusal a person can act on, a 403 as forbidden; a row with no recorded
original is refused before any call. The sequence itself — copy, verify, update, undo — now lives in the function,
where a failure can be reversed before the caller is answered. What no test here can prove is that a real bucket
behaves the way the function assumes; that is the live run. The production run is therefore ordered: one test row first, its public path checked, and
only then the five existing pictures, with the current state kept if any step fails.

The five pictures that exist today are 107–165 KB each (702 KB in total), because they were prepared small.
The 5 MB per-file ceiling is not what decides the storage bill; the resolution of what is uploaded does, which
is why the re-encode now caps the long edge at 1600 pixels.

## 28. Runbook for applying 0046 to the live project (2026-12-26)

For the provisioning agent. Every step names what to check and what counts as failure. The rule above all of
them: the public page must never be broken, and the original of a picture is never deleted.

### Before applying anything

| Check | Query | Failure means |
|---|---|---|
| Five publications are live | `select count(*) from media_publications where status='published'` = 5 | do not continue |
| Every published row has its file | `select m.id, m.storage_path from media_publications m where m.status='published' and not exists (select 1 from storage.objects o where o.bucket_id='media-public' and o.name = m.storage_path)` → **0 rows** | that row is already a broken picture on the page today; report it before changing anything |
| The public bucket holds them | `select count(*) from storage.objects where bucket_id='media-public'` ≥ 5 | as above |

### The one question before applying: do the five survive the new read policy?

The new policy is `status='published' and storage_path is not null and app.media_public_copy_exists(storage_path)`.
For the five, the first two hold today; the third holds exactly when the object is in `media-public` at the path
the row records — which is the same condition the page depends on now. **So no row disappears unless its file is
already missing**, which the pre-flight query above rules out.

That is also what the test harness shows: with the five rows and their objects present, an `anon` read returns
**5** (`media: an anonymous visitor reads published rows only — saw 5`), and the same read returns **0** for a
published row whose object was removed (`media: a published row whose file is missing reads as not published to a
visitor`). If the pre-flight query returns 0 rows, applying 0046 does not change what the page shows.

### Applying

1. Apply `0046`. Then:
   - `select id, public from storage.buckets where id in ('media-private','media-public')` → `media-private` false, `media-public` true.
   - `select column_name from information_schema.columns where table_name='media_publications' and column_name in ('private_path','byte_size','content_sha256')` → 3 rows.
   - `select qual from pg_policies where schemaname='public' and policyname='media_publications_public_read'` → mentions `media_public_copy_exists`.
   - **Load the public page and count the pictures: 5, each rendered.** A number on the page is not enough.
2. Upload one neutral test picture (not a child, not an activity) through the media screen.
   - `select status, private_path, storage_path, byte_size from media_publications where title_ar = '<test title>'` → `draft`, `private_path` set, `storage_path` null.
   - the object is in `media-private`; **no** object exists at `published/<private_path>` yet.
3. Publish it from the screen.
   - object at `published/<private_path>`, `metadata->>'size'` equal to the row's `byte_size`.
   - row `published`, `storage_path = 'published/<private_path>'`.
   - open the public URL in a browser and **look at the picture**.
   - a refusal with `23514` means the copy or its size is wrong: do not force it, report it.
4. Publish it again straight away (the retry case, before anything is withdrawn).
   - it succeeds, exactly one object at the final path, and the page shows the picture once, not twice.
5. Withdraw it with a reason.
   - row `unpublished` with the reason; the public object is gone; **the private object is still there**.
6. Only after the test row has been published, republished and withdrawn, the five: copy each file into
   `media-private` under its own name and set `private_path = storage_path`. Check the public page after each one:
   5 pictures, all rendered.
7. Withdraw the test row from the page — it must stop appearing — and **leave its original in the private
   bucket**. No deletion of an original, not even a test one: the rule has no exception, and an exception written
   into a runbook is the one that gets copied later. The page shows exactly 5 again.

Any failure: stop at that step. Nothing has been deleted, the public bucket is untouched, and the state is
recoverable by withdrawing the test row.

## 29. A cached page and a deploy that removed its bundle (2026-12-26)

The failure, as it happened: a browser holding the previous `index.html` asked for bundle files the new deploy had
removed, received 404, and showed a blank page with no styling. The version check added earlier could not help — it
lives inside the bundle that failed to load.

| Check | Result |
|---|---|
| A page whose main module answers 404 reloads itself once | PASS (`e2e/asset-guard.spec.ts`, built `dist`, real Chrome) |
| The recovery navigation carries `?r=<timestamp>` | PASS |
| There is exactly one recovery navigation, not a loop | PASS (one distinct URL with the parameter; total navigations bounded) |
| The marker is cleared after the application mounts, so a later deploy can recover again | PASS |
| A page where everything loads does not reload | PASS |

Run: `npx playwright test e2e/asset-guard.spec.ts` against `dist`, 4 passing (desktop and mobile).

The guard is an inline script in `index.html` and not in the bundle, because the HTML is the file that is cached. It
listens in the capture phase — resource errors do not bubble — and only a failed `<script>` or a module-load
rejection triggers it, so an ordinary runtime error in the application never causes a reload.

## CI run 52008240702 — 2026-12-26

Commit `0431c34daf2ca2a1ddd9d8fd41f47ab05967acb1`. Actions evidence for that run: Verify passed; 16 Vitest files passed; schema verification 417/417; seed checks passed; isolated Playwright 32/32 in 12.0 seconds; Pages build and deployment succeeded. These are actual CI results for that commit, not tests run on the strategy documentation. Live authentication, production role isolation, backup restoration, performance measurements and full BUG-001–074 verification are not established by this run.

---

## 33. Activity custom fields: the server contract (0051) — 2026-12-27

| Check | Result |
|---|---|
| An unknown field type is refused (`22023`) | PASS |
| A select field without options is refused (`22023`) | PASS |
| A valid field list is stored as a validated version, not yet published | PASS |
| An unpublished field list is invisible to the form | PASS |
| The published list is what the form reads | PASS |
| Every type is stored as its own JSON type, not as text | PASS |
| A number field given text is refused (`22023`) | PASS |
| A text field given a number is refused (`22023`) | PASS |
| A boolean field given text is refused (`22023`) | PASS |
| A date field given something that is not a date is refused (`22023`) | PASS |
| A select value outside its options is refused (`22023`) | PASS |
| A file field given an empty path is refused (`22023`) | PASS |
| A key nobody defined is refused (`22023`) | PASS |
| A required field left out is refused (`22023`) | PASS |
| A required field explicitly null is refused (`22023`) | PASS |
| A disabled field leaves the form and the enabled set | PASS |
| A value whose field was removed survives a later save, unchanged | PASS |
| A removed field cannot be rewritten through the same path (`22023`) | PASS |
| A field that became required does not fail an edit that leaves the values alone | PASS |
| A leader cannot propose a field list (`42501`) | PASS |
| The reader refuses a caller with no permission (`42501`) | PASS |
| The reader answers with the enabled definitions and every stored value | PASS |

Totals: **472 DB checks passed, 0 failed**; Vitest 142/142; tsc 0 errors; build clean; bundle guard clean;
whitespace 224 files.

Not done in this round: the screen that edits the field list (the propose/publish path exists and is tested, the
admin screen for it does not), the form that renders the fields, and the file upload path for a `file` field (the
definition and the stored path are checked; the bucket and the picker are the media work).

Two pre-existing `check-docs` failures came in with the export and are **not** from this round: `IMPLEMENTATION_STATUS.md`
and `TEST_REPORT.md` each contain a GitHub Actions run URL, which the check forbids. The text is left as it arrived;
whether to keep a CI link is the owner's call.

---

## 34. The field screen and the form (0051 unchanged) — 2026-12-27

| What | How it was checked | Result |
|---|---|---|
| Only the six types are accepted, a bad one is dropped not guessed | `isFieldType`, `toFields` with a `colour` field and a label-less field | PASS |
| A code the server will refuse is named before the round trip | `isFieldCode` over `Bus`, `2bus`, `bus-1` | PASS |
| Options travel only with a select | `toPayload` on a text and a select field | PASS |
| A disabled field stays in the payload | `toPayload` keeps `enabled: false` | PASS |
| The editor names code, duplicate, label and options problems | `problems()` on five rows | PASS |
| A control value becomes the declared type, trimmed | `coerce` over number, boolean, text, empty | PASS |
| The screen renders the published list, the editor and the versions | harness: 6 published rows, 6 editor rows, 3 versions, propose disabled until dirty | PASS (screenshot) |

Vitest **149/149** in 19 files; DB checks **472/472** (unchanged: no schema change in this round); tsc 0 errors; build
clean; bundle guard clean; whitespace 231 files.

Screenshots: `/downloads/asos-shots/fields/` at 1440 and 390. **Harness captures** (`ActivityFieldsPreview` over a
fixed repository), not live data.

Not done: uploading a file for a `file` field (the definition and the stored path are checked; the bucket and the
picker are the media work), and the member/leader-facing read of the values beyond the activity form.

---

## 35. The activity workflow (0052) — 2026-12-27

| Check | Result |
|---|---|
| With nothing published, no activity can change status (`22023`) | PASS |
| An edge from an unknown status is refused (`22023`) | PASS |
| An edge with no permission is refused (`22023`) | PASS |
| An edge to itself is refused (`22023`) | PASS |
| A duplicate edge is refused (`22023`) | PASS |
| A switch that is not true or false is refused (`22023`) | PASS |
| A valid workflow is published and readable | PASS |
| A move the workflow does not contain is refused (`22023`) | PASS |
| With self-approval off, approving your own activity is refused (`42501`) | PASS |
| Another person holding the edge permission can make the move | PASS |
| The transition is written to the audit | PASS |
| The same move twice is not an error and not a second audit entry | PASS |
| A move whose edge names a permission the caller lacks is refused (`42501`) | PASS |
| With self-approval on, the same person may approve their own activity | PASS |
| The screen is told only the moves this person may actually make | PASS |

Totals: **488 DB checks passed, 0 failed**; Vitest 149/149; tsc 0 errors; build clean; bundle guard clean;
whitespace 230 files.

Not done in this round: the settings screen for the workflow (propose/publish/rollback exists and is tested; the
screen does not), the transition buttons in the activity screen, and the automatic close itself (the switch and its
`days_after_end` are validated and published, but nothing runs on a schedule yet — a scheduled job is its own
decision, because it spends server time and writes without a person).

---

## 36. The workflow screen and the transition buttons — 2026-12-27

| What | How it was checked | Result |
|---|---|---|
| The screen shows every edge as one row, with its permission and label | harness: 4 rows in the table, permissions `configuration.publish` / `activities.create` | PASS (screenshot) |
| The self-approval switch reflects the published setting | harness: unchecked, matching `self_approval_allowed: false` | PASS |
| The automatic close is marked as recorded but not running | harness: the sentence is rendered next to the days field | PASS (screenshot) |
| Proposing is refused until something changed | harness: the propose button is disabled with `dirty = false` | PASS |
| Versions are listed with the live one marked | harness: 2 versions, revision 2 marked live | PASS (screenshot) |
| A transition refusal reaches the person unchanged | `ActivityTransitions` renders `result.message` from the server | PASS (code) |

Vitest 149/149; DB checks 488/488 (no schema change in this round); tsc 0 errors; build clean; bundle guard clean.

Screenshots: `/downloads/asos-shots/workflow/` at 1440 and 390. **Harness captures** (`WorkflowPreview` over a fixed
repository), not live data.

Not done: the automatic close itself (recorded as a setting; nothing runs on a schedule — its own decision, because it
spends server time and writes without a person).

---

## 37. `public.has_permission`, and the workflow table on a phone (0053) — 2026-12-27

| Check | Result |
|---|---|
| The owner is told they hold `configuration.publish` through the public wrapper | PASS (`true`) |
| A member without the permission is told `false`, not refused | PASS (`false`) |
| The wrapper runs with invoker rights and delegates to `app.has_permission` | PASS (`prosecdef = false`) |
| The wrapper takes no user parameter, so it cannot be asked about somebody else | PASS |
| Every `rpc` name used in `src/` exists as a `public` function in the migrations | PASS (0 missing) |
| The table is never turned into a block (the cause of the collapsed columns) | PASS (stylesheet test) |
| The table is wide enough for six columns, with a minimum width on every text column | PASS (stylesheet test) |
| Below 700px the table is replaced by cards | PASS (stylesheet test) |
| No control overflows its box at 1440 or 390 | PASS (measured in the browser: 16 controls, 0 overflowing at each width) |

Totals: **493 DB checks passed, 0 failed**; Vitest **154/154** in 20 files; tsc 0 errors; build clean; bundle guard
clean; whitespace 236 files.

---

## 38. The attendance centre: the server half (0054) — 2026-12-27

| Check | Result |
|---|---|
| A meeting is created with a title and a start | PASS |
| A register cannot be recorded before the meeting starts (`22023`) | PASS |
| A register is recorded after the meeting starts | PASS |
| The row says who recorded it, and nothing says it was corrected yet | PASS |
| A correction keeps who recorded and adds who corrected | PASS |
| A member from another unit is refused (`22023`) | PASS |
| Somebody without `attendance.update` on this unit is refused (`42501`) | PASS |
| The register lists the unit members with their recorded state | PASS |
| The meeting list says what is recorded and whether recording is open | PASS |

Totals: **503 DB checks passed, 0 failed**; Vitest 169/169; tsc 0 errors; build clean; bundle guard clean.

**Not done in this round: the leader screen.** The server half is complete and tested; the screen that draws the
meeting list, the register and the save button is not built, so the leader portal entry stays closed
(`screen: false`) rather than opening onto a screen that does not exist.

---

## 39. The date field's separators, tested on the rendered text — 2026-12-27

The field draws five boxes with a separator between them, and the separator was chosen by the position of the box it
followed (`index === 2 ? '' : '/'`). That is right for the three date boxes and wrong for the fourth: the hour and the
minute were drawn as `16/37`. The unit tests passed, because they tested the value the field produces (`fromParts`),
not the text a person reads.

| Check | Result |
|---|---|
| The rendered field reads `05/03/2027 16:37` at 1440 | PASS |
| The rendered field reads `05/03/2027 16:37` at 390 | PASS |
| Each box holds the digits that belong to it | PASS |
| Editing one box recomposes `2027-04-05T16:37` for the form | PASS |
| The year box carries the class the stylesheet widens (`df__input--year`) | PASS |
| The stylesheet has no selector for an id or a placeholder the component does not render | PASS |
| The hint reads as two balanced lines at 390, with no orphaned word | PASS (measured on the screenshot) |

Totals: **503 DB checks passed, 0 failed**; Vitest 169/169, 23 files; tsc 0 errors; build clean; bundle guard clean;
whitespace check clean (249 files).

The separator is now one table keyed by position (`{0:'/', 1:'/', 2:' ', 3:':'}`), so a box added later cannot
inherit the separator of the box before it. The placeholders (`YYYY`, `DD`, `MM`) are gone: they were Latin letters in
an Arabic field, and the label and the hint already say what each box holds.

---

## 40. The attendance register screen (leader centre, slice B) — 2026-12-27

The screen's own tests run against a repository that answers with known numbers, so what is asserted is what a person
reads. Save safety is the subject: the screen must never say a register was saved without the server saying so.

| Check | Result |
|---|---|
| Only the rows whose state changed are sent, and the server's `written`/`corrected` are what the screen prints | PASS |
| The register is read back from the server after a save (two reads: before and after) | PASS |
| A refused save shows the refusal and keeps the edit on the screen, with no success line | PASS |
| A save that came back with no answer says the outcome is unknown, not saved | PASS |
| Before the meeting starts, the states and the save button are disabled and the reason is written out | PASS |
| The counters use Arabic's plural forms: `3 أعضاء`, `اتنين مسجّلين`, `باقي واحد`, `تغيير واحد لسه متحفظش` | PASS |
| A row the server marked corrected shows its mark after being read back | PASS |
| A reason box appears for absent, excused and late, and never for present (and disappears again when present is chosen) | PASS |
| The save bar holds the save button, the mark-all button and the register's state, on the screen | PASS |
| The save bar is `position: sticky` at the viewport edge: 838–900 at 1440, and above the shell's bar at 390 | PASS |
| At 390 the save button measures 250×40, inside the viewport, not overlapping the navigation bar (nav 784–844, button 729–769) | PASS |
| At 390 the element at the save button's centre point is the save button itself, so it is visible and not covered | PASS |
| The bar holds exactly two children — the two actions — and the explaining sentence is above the register | PASS |
| The navigation entry exists twice in the DOM and is visible once — the shell's desktop sidebar plus its mobile bar, not a duplicated render | PASS |
| The leader menu's register entry points at `/leader/attendance` (and the two unbuilt entries stay out) | PASS |
| No horizontal overflow at 1440 (`scrollWidth 1440 = clientWidth 1440`) | PASS |
| No horizontal overflow at 390 (`scrollWidth 390 = clientWidth 390`) | PASS |

Totals: **503 DB checks passed, 0 failed**; Vitest 191/191, 25 files (the register's eleven tests included); tsc 0
errors; build clean; bundle guard clean; whitespace check clean (255 files).

**Not done in this round:** who corrected a row is not shown by name. `meeting_register` returns a `corrected` flag
and nothing more, so naming the person needs the function to return `corrected_by` with a display name — a schema
change, which needs its own migration number. The correction is attributed in the database (`corrected_by`,
`corrected_at`); the screen says a row was corrected, not by whom.

---

## 41. The browser suite, run before a push — 2026-12-27

`npm run verify` ran the type check, the unit tests, the database checks, the build and the bundle guard. It did not
run Playwright, so a green `verify` had never loaded a page. `e2e/app.spec.ts` was failing on `main` while every one
of those gates was green: the test still expected `/#/leader` to be an empty landing page, and it has been the leader
centre since slice A.

| Check | Result |
|---|---|
| `npm run verify` on this tree | 169 unit tests, 503 DB checks, tsc 0, build clean, bundle guard clean, whitespace 248 files |
| `npx playwright test` (desktop 1440 + mobile 390) | **32 passed, 0 failed** (16 tests × 2 viewports) |
| `/#/leader` is asserted as the leader centre: its own title, a visible navigation link, its own state | PASS |
| The landing-page notice («لم يتم توصيل الخادم بعد») is asserted absent on `/#/leader` | PASS |
| `/#/member` and `/#/parent` still asserted as landing pages: own heading, no navigation links, honest notice | PASS |
| `verify:full` exists and runs `verify` then Playwright | PASS |

**What changed and why it could fail locally:** nothing ran the browser suite, so nothing caught it. `verify:full` is
now the gate `AGENTS.md` names for a push, and the portal guard is a list of real screens plus a list of landing
pages, so the next portal that becomes real moves one line instead of deleting the guard.

**Not done in this round:** the end-to-end suite still runs on a build with no backend. Sign-in, cross-unit isolation
and the safeguarding boundary remain uncovered there (they need a configured test backend and synthetic sessions),
which is why the register's save path is covered by unit tests against a fake repository rather than in the browser.

---

## 42. One version row, and the refused revert — 2026-12-27

| Check | Result |
|---|---|
| Exactly one row in a list says «منشور» — the live one — with a replaced row stored as `published` in the same list | PASS |
| A replaced row reads «متجاوَز» whether the store calls it `superseded` or still calls it `published` | PASS |
| «ارجع للإصدار ده» appears on the replaced rows only, and never on the live one | PASS |
| Every status renders in Arabic on the shared row: validated, published, superseded, rolled_back | PASS |
| The raw status word never appears as text in the row | PASS |
| A status the vocabulary does not know reads «حالة غير معروفة», not the machine value | PASS |
| The row carries the actions the screen gives it, and marks the live version | PASS |
| Rebuilding a stored payload round-trips exactly (`auto_close` with no days) | PASS |
| A payload with `auto_close.days_after_end` as a JSON null is no longer produced | PASS |
| `days_after_end` is still sent when it is a number | PASS |

Totals: **503 DB checks passed, 0 failed**; Vitest 185/185, 25 files; tsc 0 errors; build clean; bundle guard clean;
whitespace check clean (255 files); `npx playwright test` **32 passed, 0 failed**.

**The body, before and after** (this is the whole of the refused revert):

```
before: {"edges":[…],"self_approval_allowed":true,"auto_close":{"enabled":false,"days_after_end":null}}
after:  {"edges":[…],"self_approval_allowed":true,"auto_close":{"enabled":false}}
```

`app.validate_activity_workflow` raises `22023` for any `auto_close` key it finds whose type is not the one it expects
(`jsonb_typeof(p_payload -> 'auto_close' -> 'days_after_end') <> 'number'`), and a JSON null is type `null`. The call
made by hand left the key out and was accepted; the screen always sent it. Nothing was wrong with the permission, the
edges, or the reason.

**Not done in this round:** the end-to-end suite still cannot exercise a revert, because it runs on a build with no
backend and no session. The proof that both screens produce an acceptable body is the round-trip unit test plus the
validator's rule, not a browser run against the real server.

---

## 43. The structure can be started, and a preview route to see it — 2026-12-27

| Check | Result |
|---|---|
| An administrator creates a section through `public.create_section` (0057) | PASS |
| The section is stored with its code and both names | PASS |
| Creating a section writes `organization.section_created` in `audit_events` | PASS |
| The same code twice is refused (`22023`) | PASS |
| A code with spaces or capitals is refused (`22023`) | PASS |
| An anonymous caller cannot create a section (`42501`) | PASS |
| Every reference table returns every row to an administrator and to a unit leader: `scout_stages` (12), `organizational_sections` (5), `subunit_types` (4), `position_definitions` (17), `configuration` (2) | PASS |
| The unit form offers the nine stages from `scout_stages` with no unit in the organisation | PASS |
| The unit form offers the sections that exist | PASS |
| The organisation screen shows a form that creates a section | PASS |
| The preview registry covers every `*Preview.tsx` page, keys are unique, and the screen draws under a strip that says the data is fixed | PASS |
| The preview routes are registered only under `import.meta.env.DEV` | PASS |
| `check-bundle` refuses the sentinel and any chunk named after a preview; the real build has none (`scanned 65 files`) | PASS |
| At `/dev/preview/organization` the unit form offers 9 stages and 3 sections at 1440 and at 390 | PASS (measured: 10 and 4 options including the empty choice) |

Totals: **520 DB checks passed, 0 failed**; Vitest 200/200, 26 files; tsc 0 errors; build clean; bundle guard clean;
whitespace check clean (261 files); `npx playwright test` 32 passed, 0 failed.

**What the diagnosis changed:** the owner's report read as a missing RLS policy. The policies were there
(`stages_read`, `sections_read`, both `using (true)`). The stage list was built from the stages of existing units, and
no function created a section — so the screen was asking a question only the catalogue could answer, and the structure
had no way to begin. Both are fixed; the rule check above is what stops the "a table with rows reads as zero" family
from returning a third time.

---

## 44. The preview, outside the shell and with the register in it — 2026-12-27

| Check | Result |
|---|---|
| The preview routes are root routes, not children of the application shell | PASS |
| Measured in the browser at `/dev/preview/register`: no shell element, the preview strip present | PASS |
| The register draws twelve members across the four states, a corrected row, and the counters | PASS |
| The save button is disabled with nothing to save, and enabled after one state is chosen | PASS (unit test and browser) |
| At 390 the save button is 194×40, inside the viewport, and the element at its centre is the button | PASS |
| At 1440 the save button is 1244×40, same checks | PASS |
| A real path maps to the preview that draws it, keeping the query (`/leader/attendance?meeting=m-2` → `/dev/preview/register?meeting=m-2`) | PASS |
| A path with no preview is left alone, so a real link still works | PASS |
| Clicking the screen's own link inside the preview stays on the preview route | PASS |

Totals: **520 DB checks passed, 0 failed**; Vitest 204/204, 26 files; tsc 0 errors; build clean; bundle guard clean
(`no development preview`); whitespace check clean (262 files); `npx playwright test` 32 passed, 0 failed.

**Coverage of the preview registry:** the seventeen entries cover every routed screen that needs data to be judged.
The two portal landings (`/member`, `/parent`) draw no data of their own, so they have no fixture.

---

## 45. A section with no units is a section (0056) — 2026-12-27

| Check | Result |
|---|---|
| `org_chart` returns a section with no units, with its unit columns empty | PASS |
| `org_tree` returns it too | PASS |
| A unit created inside that section is returned with its stage | PASS |
| Every section in the database appears in the chart (5 of 5) | PASS |
| Every section in the database appears in the tree (5 of 5) | PASS |
| The unit form creates the unit and the tree is read again after the write, with the new unit on the screen | PASS |

Totals: **526 DB checks passed, 0 failed**; Vitest 205/205, 26 files; tsc 0 errors; build clean; bundle guard clean;
whitespace check clean (262 files); `npx playwright test` 32 passed, 0 failed.

**The family, for the record:** `has_permission` missing from the exposed schema; the stage list built from existing
units; the tree built from existing units. Three defects in one day with one shape — a read that answers only for
things that already exist. The harness now asks the question directly: for each reference table, every row must be
readable; for the structure, every section in the database must appear.

---

## 46. Importing a roster from a spreadsheet (0055) — 2026-12-27

| Check | Result |
|---|---|
| The same file in both modes: `status` in the file wins over the choice, and a file without it takes the choice | PASS |
| A row whose `unit_code` does not exist in its section is refused, and the code is named | PASS |
| A row whose `stage_code` does not exist is refused | PASS |
| A member whose gender does not match the stage's gender is refused | PASS |
| The same person twice in one file is refused («الصف مكرر داخل الملف») | PASS |
| A phone written `01012345678` and the same number written `+201012345678` are one person, not two | PASS |
| Arabic-Indic digits in the phone column are translated before the check | PASS |
| Two children with one phone share one guardian row | PASS |
| A file with no phone column is accepted | PASS |
| A refused row means the commit writes nothing (0 members, 0 guardians) | PASS |
| Undoing a batch removes exactly what it wrote (2 members, 1 guardian) | PASS |
| Undo refuses when a member of the batch already has a record (`22023`) | PASS |
| The dry run and the write agree because both call `app.members_import_validate` | PASS |
| The screen reads a `.csv`, previews it, and keeps the write button disabled while a row is refused | PASS |
| The screen reads a `.xlsx` (lazy parser), same path as the CSV | PASS |

Totals: **541 DB checks passed, 0 failed**; Vitest 216/216, 27 files; tsc 0 errors (application and functions);
build clean; seed checks pass; bundle guard clean, with the spreadsheet parser in its own **53,894-byte** chunk that a
CSV import never loads; whitespace check clean (268 files); `npx playwright test` 32 passed, 0 failed.

**Not done in this slice:** no "who corrected a row" (needs a migration number, B-31), the `activities.update` Arabic
tooltip, and editing one member from the screen (the next module). The import creates no structure by design.

---

## 47. A refusal is a code, not a sentence — 2026-12-27

| Check | Result |
|---|---|
| A refused row answers `{code, params}` and nothing else | PASS (`unit_not_in_section`, `{unit: NOPE-9, section: s1}`) |
| Every code the validator returns is ASCII snake_case (11 codes collected from one wrong file) | PASS |
| Nothing but the person's own values is written in Arabic by the server | PASS |
| A sentence exists for every code in `PROBLEM_CODES`, in both locales | PASS (unit) |
| No Arabic sentence carries a Latin letter of ours | PASS (unit) |
| The screen writes the sentence from the code: «كود الفرقة «B-9» مش موجود في القسم «north-1»» | PASS (unit) |
| A permission code shows its Arabic sentence: `activities.update` → «تعديل الأنشطة» | PASS (unit) |
| A code the catalogue does not hold says so rather than guessing | PASS (unit) |
| `check-docs` | PASS, 68 of 68 |

Totals: **544 DB checks passed, 0 failed**; Vitest 222/222, 28 files; tsc 0 errors; build clean; seed checks pass;
bundle guard clean (spreadsheet parser still 53,894 bytes in its own chunk); whitespace clean (268 files);
`npx playwright test` 32 passed, 0 failed.

---

## 48. The applied migration, and the split (0058) — 2026-12-27

| Check | Result |
|---|---|
| `0055_member_import.sql` is byte-identical to the applied file | PASS — sha256 `bddcfa85…a500ff95` |
| `0058` re-creates the validator and the three functions that call it | PASS |
| The database (built from the tree) ends with the code-shaped refusals | PASS |
| Every import check still passes against the split | PASS (11 of 11) |
| Full schema harness after the split | PASS, **547 checks, 0 failed** |

Vitest 222/222 (28 files); tsc 0 errors; build clean; seed checks pass; bundle guard clean; whitespace clean;
`npx playwright test` 32 passed, 0 failed.

---

## 49. Adding and editing a member (0059) — 2026-12-27

| Check | Result |
|---|---|
| A member is created from the form and gets the registry's own number | PASS |
| The new member is in the unit and stage the form sent | PASS |
| A unit from another stage is refused as `unit_not_in_stage` | PASS |
| The refusal carries parameters, not a sentence (no Arabic in `detail`) | PASS |
| A member with no first name is refused as `first_name_required` | PASS |
| Editing a member that does not exist is refused as `member_not_found` | PASS |
| An edit changes the name and leaves the membership number alone | PASS |
| The guardian phone is stored as `+20…` | PASS |
| Two children with one phone share one guardian | PASS |
| An active member into a full unit is refused as `unit_full`, naming the unit | PASS |
| `member_for_edit` returns the names, placement, status and guardian the form shows | PASS |
| Creating and editing are both audited | PASS |
| A refused write leaves the registry as it was | PASS |
| The form sends what the person typed (unit test) | PASS |
| The unit list offers only the units of the chosen stage (unit test) | PASS |
| A refusal is written under the field the code names (unit test) | PASS |
| An edit starts from the member as they are, with the number shown (unit test) | PASS |

Totals: **562 DB checks passed, 0 failed**; Vitest 226/226, 29 files; tsc 0 errors; build clean; seed checks pass;
bundle guard clean; whitespace clean; `npx playwright test` 32 passed, 0 failed.

---

## 50. One date field, and a way into the registry — 2026-12-27

| Check | Result |
|---|---|
| No screen in `src/` draws `input type="date"`, `datetime-local`, `time`, `month` or `week` | PASS (`tests/unit/date-inputs.test.ts`) |
| The member form's birth date is typed into the product's boxes and saved as `YYYY-MM-DD` | PASS (unit) |
| `DateField` in `date` mode reads and writes `YYYY-MM-DD` | PASS |
| «عضو جديد» appears in the registry header and links to the form | PASS |
| Five fields carry the required marker without changing their accessible name | PASS |

Totals: **562 DB checks passed, 0 failed**; Vitest 227/227, 30 files; tsc 0 errors; build clean; seed checks pass;
bundle guard clean; whitespace clean (280 files); `npx playwright test` 32 passed, 0 failed; `check-docs` 68/68.

---

## 51. Attendance rate and corrections (0060) — 2026-12-27

| Check | Result |
|---|---|
| The register names who recorded a row and who corrected it, with the time | PASS |
| A second started meeting raises the member's meeting count by one | PASS |
| The rate is the share of started meetings the member attended | PASS |
| A meeting that has not started is not counted against anybody | PASS |
| `attendance_rates` gives the same numbers as the register for the same member | PASS |
| A range that ends before it starts is refused (`22023`) | PASS |
| A unit of two takes two members and refuses the third as `unit_full`, naming the unit | PASS |
| Editing a member in a full unit is allowed | PASS |
| The form refuses before drawing when the person may not create a member | PASS (unit) |
| Every counter sentence carries the six Arabic plural forms | PASS for the new one; 26 older listed as debt |
| No page stylesheet ends a selector in a bare element | PASS for new rules; 26 legacy listed as debt |

Totals: **571 DB checks passed, 0 failed**; Vitest 231/231, 32 files; tsc 0 errors; build clean; seed checks pass;
bundle guard clean; `check-docs` 68/68.

---

## 52. Announcements merged (0061), and attendance units by scope (0064) — 2026-12-27

| Check | Result |
|---|---|
| Every announcement check in the M11 bundle passes in the merged tree | PASS (35 checks) |
| The state is computed by the server, never by the screen comparing dates | PASS |
| A guardian reads the announcements of their child's stage and unit | PASS |
| `my_attendance_units`: an organisation-wide holder sees every active unit | PASS (16 of 16) |
| A unit-scoped holder sees that unit only | PASS |
| A section-scoped holder sees the units of that section | PASS (14 of 14) |
| Somebody with no attendance permission gets an empty list, not an error | PASS |
| The M11 stylesheet passes the page-scope test (no new bare-element selectors) | PASS |

Totals: **613 DB checks passed, 0 failed**; Vitest 242/242, 33 files; tsc 0 errors; build clean; bundle guard clean;
whitespace clean (291 files); `npx playwright test` 32 passed, 0 failed; `check-docs` 68/68.

**Not merged, and why:** the M15 inventory bundle (0063) is refused at the harness — `app.inventory_move` requires
`inventory.manage`, which the catalogue holds but no role is granted, so the fixture's administrator gets `42501` and the
script stops. Sent back to the module's owner with the diagnosis.

---

## 53. Service hours merged (0062) — 2026-12-27

| Check | Result |
|---|---|
| Every service-hours check in the M20 bundle passes in the merged tree | PASS (33 checks) |
| The hours counter carries the six Arabic forms and the English ones | PASS |
| The module's stylesheets pass the page-scope test after the merge | PASS (11 selectors moved to classes) |
| The preview fixtures build their totals from the same rows the list shows | PASS |
| The totals test no longer races the fetch | PASS (`findByText`) |

Totals: **646 DB checks passed, 0 failed**; Vitest 258/258, 34 files; tsc 0 errors; build clean; bundle guard clean;
whitespace clean (301 files); `npx playwright test` 32 passed, 0 failed; `check-docs` 68/68.

**M15 (0063) is not in this tree.** Two blockers, reported to its owner: `app.inventory_move` refuses the fixture's
administrator (`inventory.manage` is in the catalogue but granted to no role — fixed in the last bundle by adding
`is_admin()`), and `app.inventory_reconcile` has no `execute` grant, so the harness's own check fails with
`permission denied for function inventory_reconcile`.

---

## 54. Inventory merged (0063) — 2026-12-27

| Check | Result |
|---|---|
| Every inventory check in the M15 bundle passes in the merged tree | PASS (31 checks) |
| The opening balance is a movement, never a number on the item | PASS |
| The derived cache equals the sum of the movements (`inventory_reconcile` returns nothing) | PASS |
| An issue larger than the shelf is refused as `insufficient_stock` with both quantities | PASS |
| The unit of measure is locked after the first movement | PASS |
| A role without `inventory.view` is refused the store (42501) | PASS |
| The three screens render at 1440 and 390 over the shared fixture | PASS (screenshots) |

| The five members screens answer on their old paths, and one tab bar moves between them | PASS (`tests/unit/app.test.tsx`) |
| The active tab carries `aria-current="page"`; the tab bar has an accessible name | PASS |

| A scout's page returns only the caller's row; member A, B and C never see each other | PASS (0065 harness) |
| No portal function takes a member id, so it cannot be asked about someone else | PASS (no `uuid` argument) |
| The badges are derived: one corrected attendance row removes the badge, 45 approved hours earn the hundred | PASS |
| Pending service hours are counted apart from approved ones | PASS |
| A draft activity and another unit's activity never reach the member's list | PASS |
| A permission held for the whole organisation, a section or one unit expands to those units (0066) | PASS (5 checks) |
| A role-held `members.view` opens the registry for its scope; a **delegated** one does not | PASS |
| A direct grant (`permission_overrides`) on the member's unit opens it; on another unit it does not | PASS (0074) |
| An account with no grant and no appointment reads nothing | PASS |
| No guardian role and no member role grants `members.view` — nothing opens the registry by accident | PASS |
| A guardian with no administrative grant holds no `members.view` and sees only their own child | PASS |
| An organisation-wide grant opens every unit: the scope it was given, on purpose | PASS |
| An administrator holds every capability; a store reader holds the store and not the movement | PASS (0075) |
| A guardian holds no administrative area at all; a visitor with no session is refused | PASS |
| A tab whose area the account lacks is absent from the document, not hidden | PASS (7 unit tests) |
| A count handed to the plural function is a number, never a string (`counters.test.ts`) | PASS (9 sites fixed) |
| A meeting reaches the calendar as one projected row; moving it moves the row; deleting it removes the row | PASS (0070) |
| A clash is found before the save, and the week starts on the day the settings say | PASS |
| The clocks changing in Cairo does not move a stored moment's local clock | PASS |
| The member portal's three screens and their empty, refused and unknown-rate states | PASS (10 unit tests) |
| The store answers what the caller may do; `update` without `manage` is enough to move stock | PASS (0067) |
| A quantity placeholder other than `{{count}}` fails the i18n guard | PASS (`counter-plurals`) |

Totals: **778 DB checks passed, 0 failed**; Vitest 320/320, 41 files; tsc 0 errors (application and functions); build
clean; bundle guard clean; seed checks pass; whitespace clean (331 files); `npx playwright test` 32 passed, 0 failed;
`check-docs` 68/68.

---

## Layout of the shell at 320, 390 and 1440 — measured 2026-12-27

The account bar wrapped onto two lines at 390 on the published site and the bottom bar cut its last item. Neither was
caught, because no check measured a bar. `e2e/layout.spec.ts` does now, on the development harness (the real `Layout`,
the real screens, fixed fixtures, an identity supplied in the URL) — the shipped build has no backend and draws no
identity, so it cannot answer the question.

| Width | Header height | Children on one row | Page horizontal scroll | Bottom-bar labels cut | Identity |
|---|---|---|---|---|---|
| 320 | 60px | yes (centre spread ≤ 1px) | none (`scrollWidth` 320 of 320) | 0 of 10 | out of the bar by rule |
| 390 | 60px | yes | none (390 of 390) | 0 of 10 | shown, 112px wide, ellipsis at 146px of text |
| 1440 | 60px | yes | none | not rendered (sidebar shows) | shown in full |

`npx playwright test -c playwright.layout.config.ts` → **45 passed, 0 failed** (3 assertions × 5 screens × 3 widths).
Five screens measured: the structure, members, inventory, announcements and dashboard, all inside the shell.
The bottom bar overflows at both phone widths (`scrollWidth` 740 against 390 and 320), which is the intended behaviour:
every destination stays, the bar scrolls, and the test proves the last item can be brought fully into view.

Unit suite after the change: **321 passed, 0 failed** (41 files), including the new `locale-keys.test.ts`.
Database checks: **734 passed, 0 failed**.

## 2026-12-27 — M05/M06 gate (merged tree)

Run on the merged tree: `0080` and `0081` applied onto `M12` (`0078`/`0079`) and `0084` — 82 migrations.

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `vitest run` | **352 passed, 0 failed** — 46 files, one pass, 50s |
| `node db/scripts/verify-schema.mjs` | **847 passed, 0 failed** (811 before this module: +36 checks on the curriculum and the capability keys) |
| `vite build` + `postbuild-pages` + `check-bundle` | clean — 107 files scanned in `dist`, no privileged credential, no development preview |
| `node db/scripts/seed.mjs` | all checks passed |
| `check-whitespace` | 389 files clean |
| `check-docs` | 68/68 |
| `playwright test -c playwright.layout.config.ts` | **45 passed, 0 failed** across 320, 390 and 1440 |
| Screenshots | `/leader/awards` and `/member/progress` at 320, 390 and 1440: `document.scrollWidth == clientWidth` at every width, no page errors, no element scrolls wider than its own box |
| Progress bars in Arabic | measured in the browser at 320: on a 33% bar the fill leaves `gapRight = 1px`, `gapLeft = 170px`, so it starts at the right edge; guarded by `tests/unit/progress-direction.test.ts` |
| A chip agrees with its bar | `openBlockers` recomputes the shortfall from the bar's own `have`/`need`; `tests/unit/programme.test.ts` and `tests/unit/progression-screen.test.tsx` (the eligible member shows no chip, the short one shows one) |
| A counted phrase, in Arabic's own rules | `tests/unit/progression-counters.test.ts`: months and badges at 1, 2, 3, 5 and 11, steps, the zero form, and the chip text — «متبقي: شهران», «متبقي: 3 شارات», «متبقي: 11 شهرًا» |

The bundle's own report for this module read 813 database checks, 340 tests in 45 files; those were its tree's numbers.
This table is the merged tree's, which also carries `M12` and `0084`.

## 2026-12-27 — 0085 gate (the door)

| Check | Result |
|---|---|
| `node db/scripts/verify-schema.mjs` | **852 passed, 0 failed** |
| The shell's own answer | `public.my_capabilities()` for an administrator returns all 24 keys by name — 19 areas, `progression`, `messaging.view/send/broadcast/read` — with no `applications` and every value a boolean |
| No key in an unreachable function | every `my_capabilities*` function in the schema (5: `my_capabilities`, `my_capabilities_areas`, `my_capabilities_door_0085`, `my_capabilities_pre0082`, `my_capabilities_pre0084`) is called for real, and none answers a key the door lacks |
| The defect, reproduced | applying `0001`–`0083` only and reading `public.my_capabilities()` gives 19 keys and zero messaging keys — the live answer; adding `0080`/`0081` gives 20 keys (plus `progression`) and still zero messaging keys |
| `tsc --noEmit`, `vitest run`, build, bundle guard, seed, whitespace, `check-docs` | clean (see the numbers in `IMPLEMENTATION_STATUS.md`) |

## 2026-12-27 — M16 (library and equipment store)

**Environment:** tree at `a66e61c` plus `0112`–`0114`; in-process PostgreSQL (PGlite) for the database gate, the built
bundle and the development harness for the browser gates. Node 22, Chromium 161.

| Gate | Result |
|---|---|
| `tsc -p tsconfig.json --noEmit` | **0 errors** |
| `tsc -p tsconfig.functions.json` | **0 errors** |
| `vitest run` | **392 passed, 0 failed** in 51 files — `tests/unit/library.test.tsx` contributes 11 |
| `node db/scripts/verify-schema.mjs` | **998 passed, 0 failed** — 961 from the tree before this module, plus 37 for M16 |
| `vite build` + `scripts/postbuild-pages.mjs` | clean |
| `scripts/check-bundle.mjs` | clean — 125 files scanned, no privileged credential, no development preview |
| `scripts/check-whitespace.mjs` | **437 files clean** |
| `scripts/check-docs.py` | **68 passed, 0 failed** |
| `playwright test` (built bundle, 1440 + 390) | **30 passed** |
| `playwright test -c playwright.layout.config.ts` (320 / 390 / 1440) | **55 passed, 5 skipped**; the library screen alone: **11 passed, 1 skipped** |
| Live verification on the deployed project | **not done** — the publisher's step, after the merge |

Two defects the gate found, both fixed before this report was written: the `library` namespace was missing the six
Arabic plural forms its counters ask for (`counter-plurals.test.ts`), and one Arabic sentence carried Arabic-Indic
digits, which `format.test.ts` forbids everywhere.

What the 37 database checks prove: the code is normalised and unique; a code that is not a code is refused; a second
open loan is refused by the function **and** by the index; a due day before today, a missing due day and a member who is
not in the organisation are refused; an item that is out cannot be retired; a loan's member cannot be rewritten and a
loan cannot be deleted, and a client cannot write the loan table at all; lateness is counted in days from `due_on` and
a returned loan leaves the overdue list while keeping the lateness it came back with; a second return is refused; the
administrator and the finance officer hold the shelf, a unit leader does not, and row level security hides it from them;
every write leaves an audit row.
