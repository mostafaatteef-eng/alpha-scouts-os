# Capability update — 2026-12-27 (main e0c53b8; PR #27 under review)

| Capability | Verified state | Remaining gate |
|---|---|---|
| GitHub Pages | Current main e0c53b8 deployed; build, deployment and production smoke all passed | Run 52113898901 |
| Staging role matrix | Seven identities, three synthetic members across two sectors; real TOTP flow added to script | Separate staging project + six GitHub environment secrets |
| Production migration workflow | Main-only, preview-first, exact-commit preview run ID required before apply | Owner review and explicit approval |
| Privileged MFA | PR #27 implements TOTP UI and AAL2 database enforcement | CI pass, merge, staging verification, reviewed production apply of 0153 |
| Backup/restore | No successful rehearsal evidence | Create isolated backup and prove restore |
| Audit log UI/export | Database audit foundation exists; no searchable screen | Implement scoped reader, filters, pagination and export |
| Parent portal | Core routes exist; hosted authenticated E2E not verified | Staging guardian/parent tests |
| 5,000-member performance | Architecture target documented; no load test evidence | Synthetic load and query profiling |

The live production database remains untouched by this work. Do not point staging credentials at production.

---

# BLOCKERS.md — ALPHA SCOUTS OS (ASOS)

**Stage:** 0 · **Checked:** 2026-12-26, Africa/Cairo

Rule 5 requires an honest inspection of what can actually be executed. This file records that inspection with evidence, and every point where the project needs a decision or an authorization from the owner. Nothing here is a guess: each line states what was checked and what the check returned.

---

## A. Capability inspection — what was actually verified today

| Capability | Status | Evidence (2026-12-26) |
|---|---|---|
| Local workspace, persistent | **Available** | Project directory `alpha-scouts-os` created in persistent storage, with a local git repository initialised. It survives between sessions. |
| Terminal, git, Node, Python | **Available** | Node v22.24.0, npm 10.9.9, git 2.34.1, Python 3.10.12, sqlite3 3.37.2 |
| Outbound internet from the development environment | **Available** | HTTP 200 from `registry.npmjs.org`, `github.com`, `pypi.org` |
| Local PostgreSQL server | **Unavailable** | PostgreSQL 14 **client** present (`psql`), but no server binaries: `initdb` not found, so a local database server cannot be started in this environment. Mitigation: ADR-016. |
| GitHub — read | **Available** | Connected account handle `mostafaatteef-eng`; `get-repo` returned `mostafaatteef-eng/NTSS` successfully |
| GitHub — create repository | **Unavailable** | The connected GitHub tools expose: get-repo, search-code, list-issues, create-issue, list-pull-requests, create-pull-request, disconnect-account. No repository creation, no file or commit write. |
| GitHub — push code / commits | **Unavailable** | Same tool surface: no contents API, no push. |
| GitHub via signed-in browser session | **Plausible, not authorised** | Browser guidance for github.com says repository edits and commits are generally reachable in an authenticated session; a saved sign-in on the default browser profile was last confirmed 2026-12-10. Not tested today, and not authorised by the owner. |
| Managed database (Postgres) | **Unavailable** | No database integration is connected; search for database/Postgres/Supabase/Neon returned only Notion database actions. |
| Hosting / deployment | **Unavailable** | No deployment or hosting integration exists in the tool surface (searches for deploy/hosting/vercel returned nothing). |
| Object storage | **Unavailable** | No storage integration. Google Drive is the owner's personal Drive (connected), which is not application storage. |
| Domain / DNS | **Unknown** | No domain information for Alpha Scouts was found. |
| File delivery to the owner | **Available** | Project files can be delivered to the owner as document attachments. |
| Screenshots / visual verification | **Available** | A headless browser can render local pages and capture screenshots for visual checks. |

---

## B-01 — GitHub repository: needs authorization and a route
**Blocked:** Source code cannot be saved to a private repository under the organization (rule 4).
**Checked:** Connected GitHub account is `mostafaatteef-eng` (personal account, not an organization). Tool surface cannot create a repository or push commits. A signed-in browser session is plausible but untested today.
**Needed from the owner (one message):**
1. The GitHub **organization or account** that must own the private repository, and its exact name.
2. Authorization for **one** of these routes:
   - **A.** The owner creates an empty **private** repository and grants write access to the account `mostafaatteef-eng`; the build pushes over HTTPS with a token held in the vault (never in chat).
   - **B.** The owner authorizes the build to create the private repository itself through the signed-in GitHub browser session.
**Impact if unresolved:** Work continues in the local repository; nothing is pushed. Rule 4 stays unfulfilled but nothing is lost — a local repository can be pushed later in one step.
**Not a blocker for:** Stage 1 (application skeleton, database schema, first modules).

---

## B-02 — Hosting provider: needs a choice and an account
**Blocked:** Deployment, and therefore the stable production URL (rule 12).
**Checked:** No hosting or deployment capability exists in the tool surface. Options and cost analysis are in `ARCHITECTURE.md` §10.
**Needed from the owner:** Which free-tier provider is authorized (the recommendation is a managed Next.js host with a free Postgres tier), and whether the build may sign in to that provider's dashboard through the browser session to create the project.
**Impact:** No deployment until decided. Local development and testing are unaffected.
**Note:** No paid tier will be provisioned (rule 10). If the chosen free tier proves unusable at meeting-time load, that comes back as a cost decision, not a silent upgrade.

---

## B-03 — Managed database: needs a provider
**Blocked:** A production database.
**Checked:** No database integration connected. Local PostgreSQL server unavailable in the build environment (client only).
**Needed:** Authorization for a free Postgres provider (or the hosting provider's own database). Until then, development and tests run against an embedded PostgreSQL-compatible engine (ADR-016) so the production dialect is preserved.
**Impact:** Blocks deployment, not development.

---

## B-04 — DECIDED 2026-12-27: external links only, no storage

**The owner chose links.** Documents and attachments are an external URL with a description and a date; nothing is
uploaded and no bucket is opened. The consequence, recorded here so nobody is surprised later: **a link works for
anyone who has it**, and the system cannot verify that the file still exists — a dead link is discovered by a person
opening it, not by the system.

## B-04 (original note) — Object storage: needs a provider
**Blocked:** Member documents, photos and generated PDFs in production.
**Checked:** No storage integration.
**Needed:** A free-tier S3-compatible bucket (the natural pairing with the chosen host), authorized by the owner.
**Impact:** Documents module (M19) and certificates (M21) cannot go live. They can be built and tested against a local storage adapter.

---

## B-05 — Domain and stable URL
**Blocked:** Rule 12 (one stable URL).
**Checked:** No domain information found for Alpha Scouts. (A separate domain, elwarsha.org, is on record as belonging to another project, with no registrar access — unrelated to this project.)
**Needed:** Does Alpha Scouts own a domain? If yes, who controls DNS? If no, the stable URL will be the hosting provider's subdomain, chosen once and never changed.

---

## B-06 — Official logo asset
**Blocked:** Applying rule 18 correctly (never modify the logo) and producing certificates with the organization's identity.
**Checked:** A Google Drive folder named `scout-posters-source` exists in the owner's Drive with `photos`, `fonts`, `src` subfolders — likely a poster generator, not confirmed to contain the official logo. No logo file has been supplied or confirmed.
**Needed:** The official, original logo file (highest-resolution original, ideally vector). It will be used exactly as supplied: no recolouring, cropping, re-lettering or regeneration.

---

## B-07 — Organization structure and stage definitions
**Blocked:** Correct seed data for stages, units and progression rules.
**Checked:** Not documented anywhere available. The Egyptian scouting stage names and age bands differ by gender and by federation practice.
**Needed:** The male and female stage names, age bands, and progression requirements used by Alpha Scouts. **No code hardcodes these** — they are configured data, so the build can proceed with clearly-labelled placeholder values (recorded in `DECISIONS.md`) until answered.

---

## B-08 — Outbound messaging (email / SMS / WhatsApp)
**Blocked:** Nothing in v1 — this is a scope decision.
**Checked:** No messaging provider is connected; every channel costs money or requires a third-party account (rule 10).
**Needed:** At launch, must announcements reach parents outside the application (email/SMS/WhatsApp), or is in-app notification enough? Default in ADR-019 is in-app only.
**Impact:** If outbound is required, it is a cost decision and a new module surface.

---

## B-09 — Existing data: the Scout Data spreadsheets
**Blocked:** A real data migration, if one is wanted at launch.
**Checked:** The owner's Drive contains `Scout Data` (Google Sheet), `Scout Data.xlsx`, and `Attendence Scout` (Google Sheet). Their contents were **not opened** — they may contain real children's data, which must not enter a development environment (rules 8 and 9).
**Needed:** Confirmation that these are the registers to migrate from, and permission to read their structure (columns only) in order to design the import. The import itself would run against production, once, with a dry-run report first.

---

## B-10 — DECIDED 2026-12-27: no consent collection, no wording written by us

The owner removed guardian consent from the product. No consent step, no consent screen, and **no legal text authored
by the implementation**. The `consents` table remains in the schema, unused.

## B-10 (original note) — Consent and data-protection wording
**Blocked:** The guardian consent flow (M09) and the privacy notice.
**Checked:** No legal or policy text exists for the organization.
**Needed:** The consent text the organization is willing to stand behind for a child's participation, photography and health data, or authorization for the build to draft one for review. This is a legal document, not a technical one — it will be drafted for the owner's approval, never invented and presented as approved.

---

## B-11 — Offline attendance at camps
**Status:** Server side closed by `0130`; the screen side is open.
**Done:** `app.record_attendance_batch` accepts a register taken offline with the identifier the device made and the time it was taken. A retry with the same identifier writes nothing and answers with the first answer; the duplicate is recorded in the audit log as `attendance.offline_duplicate`. The attendance row carries `captured_at`, not the arrival time. A capture dated before the meeting started, or more than five minutes ahead of the server, is refused (`22023`).
**Device side (this bundle):** a register whose save request comes back with no answer goes into an IndexedDB queue (`src/core/attendance/queue.ts`) with the time it was taken and a device-made batch id, and the screen says it is waiting — it never says saved. The queue syncs on `online` and on demand through `public.record_attendance_batch`; a `duplicate` answer is treated as confirmation; a refusal stays on the device and is counted apart.
**Still open:** the shell does not load with no signal. `vite.config.ts` deliberately has **no service worker** ("nothing that could keep serving an old build") and the build-id reload depends on that. Caching the shell would contradict that decision, so it is **not** added here: it is the owner's call between (a) a service worker that caches the shell but always asks the network for the HTML and `version.json` first, (b) no offline cold start, documented as a limitation, or (c) a separate installable offline shell for the register only.

---

## B-12 — Local PostgreSQL server in the build environment (internal)
**Status:** Mitigated, not blocking.
**Detail:** The development environment has the PostgreSQL 14 client but no server binaries. ADR-016 sets the mitigation: an embedded PostgreSQL-compatible engine for local development and tests, with production on PostgreSQL. This must be validated at the first code stage; if the embedded engine diverges in any way that matters, the fallback is a free managed database for development too (which needs B-03 resolved).

---

## C. Summary of what the owner needs to decide

| # | Decision | Blocks |
|---|---|---|
| 1 | GitHub organization name + which access route (A or B) | Rule 4, repository |
| 2 | Hosting provider authorization | Deployment, stable URL |
| 3 | Database provider | Deployment |
| 4 | Object storage provider | Documents, certificates in production |
| 5 | Domain, if one exists | Stable URL |
| 6 | Official logo file | Branding, certificates |
| 7 | Stage names and progression rules | Correct seed data |
| 8 | Outbound messaging at launch (yes/no) | Scope, cost |
| 9 | Migration from `Scout Data` / `Attendence Scout` | Launch data |
| 10 | Consent text ownership | M09, privacy notice |
| 11 | Offline attendance required in v1? | Scope of M07 |

Items 1–5 are the ones that gate a deployment. Items 6–11 do not stop stage 1 from starting.


---

## D. Stage 1 (in progress) — findings and blockers opened 2026-12-26

### B-13 — RESOLVED (root cause found): the project filesystem, not the dependency tree
**Status:** RESOLVED 2026-12-26 · workaround in ADR-023
**What actually kills the install (measured, not guessed):**
- Package managers: npm 10.9.9 and pnpm 12.31.0, Node v22.24.0.
- Failure mode: the process is **killed by the environment's per-command execution limit** (120 s), exit code -1, message "command timed out after 1m55s and was killed". npm and pnpm themselves print no error: they die mid-install.
- It is **not the network**: the identical `package.json` installs in **2 seconds** (36 packages) on `/tmp`; `react` + `react-dom` in 1 s; `vite@8.4.6` in 0 s.
- It is **not the dependency tree**: the whole minimal stack (React 19, Vite 8, TypeScript 5.9, i18next, zod, lucide, Tailwind packages) installs cleanly.
- It is the **project filesystem**: writing 300 small files takes 219 ms there versus 9 ms on `/tmp` (~24×). The tree cannot fit inside the command window.
- Largest dependency set that installs cleanly: the 36-package stack above, in 2 s.
**Workaround in force:** dependencies install on `/tmp` and the build runs from a fast directory; source, config and lockfile stay in the project (ADR-023).

**Original entry retained for the record:**
**Checked:** `npm install` with the pinned stack (React 19, Vite 8, Radix, Playwright, Vitest, Recharts) was attempted repeatedly with a clean cache and a single process. Each attempt was killed by the environment's per-command limit (~100 s) with **0 packages written**. A single package (`@electric-sql/pglite`) installs in under a second, so the registry and network are fine: the cost is the size of the dependency graph (several hundred packages, including platform binaries for Rolldown, lightningcss and the Playwright driver).
**Impact:** no `node_modules`, therefore no typecheck, no build, no Vitest, no Playwright, no dev server. The application source cannot be verified until this completes.
**What is needed:** either a longer-running install window, or installing in stages (production dependencies first, then dev dependencies), or a leaner dependency set agreed with the owner. Not a decision for the owner yet — it is an environment constraint to work around.

### B-14 — Migrations do not yet apply cleanly
**Status:** RESOLVED 2026-12-26 — all 11 migrations apply; 39 schema, constraint and RLS checks pass (`TEST_REPORT.md` section 9). Root cause: SQL function bodies are validated at creation time, so helpers referencing later tables moved to `0004b_helpers.sql`.
**Checked:** the harness `db/scripts/verify-schema.mjs` applies the ten migrations to PGlite. Current result: `0009_rls.sql` and `0010_grants.sql` fail because the objects created earlier are absent (`relation "public.organizations" does not exist`, `schema "app" does not exist`), which means an earlier migration is failing first. One real defect was already found and fixed: PGlite does not ship the `pgcrypto` extension, so `create extension pgcrypto` was removed — `gen_random_uuid()` is core since PostgreSQL 13.
**Impact:** the schema, the constraints and the RLS policies are **not yet verified**. No claim of a working database is made.
**Next step:** apply migrations one at a time with the failing statement surfaced, fix, and re-run to green.

### B-15 — Supabase project, Cloudflare Pages project and GitHub repository need the owner's authorization
**Status:** OPEN (carried from B-01, B-02, B-03).
**Detail:** the requested stack (Supabase Auth/Database/Storage/Edge Functions, Cloudflare Pages, GitHub) requires accounts the owner controls. Nothing has been created, provisioned or connected. The exact authorization needed is listed in §C and in the stage report.


---

## E. Open blockers after the permissions stage (2026-12-26)

| # | Blocker | Impact |
|---|---|---|
| B-16 | No Supabase project; authentication cannot be built or tested | Google OAuth, membership-number login, invitations, MFA, sessions, suspension all blocked |
| B-17 | Playwright not installed in this environment | no end-to-end or browser-level unauthorized-access test can be executed |
| B-18 | Official organizational chart and RACI V1.0 file never supplied | position definitions, reporting lines and the 162 responsibilities stay unverified; import interface and synthetic examples only |
| B-19 | Official curricula never supplied | curriculum content stays synthetic and labelled |
| B-20 | Logo available only as 766 px PNG, no vector | app icons and print-quality output are derivatives, not the original asset |


---

## F. Open blockers after the organisational stage (2026-12-26)

| # | Blocker | Impact | What would clear it |
|---|---|---|---|
| B-21 | **RESOLVED 2026-12-26 — the owner gave the registered name: «مجموعات ألفا الكشفية والإرشادية».** Applied in `supabase/seed.sql`, in migration `0024`, in the sidebar brand, in the page title and in the dashboard eyebrow; the code `alpha-scouts` stays as the internal identifier. `verify-schema.mjs` asserts the name | — | — |
| B-22 | **SUPERSEDED 2026-12-27 — the curricula's band is 17-26 (منهج الجوالة ص9) and the owner let the curriculum win; المتقدم stored as 15-16 so the bands still tile. The 2026-12-26 record below is kept for the history.** **RESOLVED 2026-12-26 — the owner corrected the rover band to 18-24 and confirmed the rest** (البراعم 4-6, الأشبال/الزهرات 7-10, الكشافة/المرشدات 11-14, المتقدم/المتقدمات 15-17, الجوالة/الجوالات 18-24). Applied in the seed and in migration `0024`. `verify-schema.mjs` asserts the exact band and that the bands tile with no gap and no overlap inside each gender | — | the one thing still unasked: whether the age is taken at season start |
| B-23 | **RESOLVED 2026-12-31 — the fifteen codes have been defined since 2026-12-26.** The owner's definitions went into `supabase/seed.sql` (lines 68-95) that day and were never recorded here: every code has an Arabic and an English title, a sort order, a level (`organization` for the fourteen, `unit` for `UL`) and a source. Measured on production on 2026-12-31: `position_definitions` holds **16 rows, 16 defined, 1 contextual (`ACT`)**, and **0 rows are missing a title, a level or a source**. This row stayed open because the table was never re-read after the seed landed | — (the module row below was corrected the same day) | — |
| B-24 | GitHub Pages cannot set response headers | the live URL runs without CSP/HSTS/`X-Content-Type-Options` | a host with header support, or acceptance of the gap |
| B-25 | The JavaScript bundle is 702 kB (207 kB gzipped) in one chunk | slower first load on a phone network | route-level code splitting, planned with the dashboard stage |
| B-26 | The remote database is at 0011; 0012-0014 are applied by the provider-side agent | the organisational screen cannot read real rows until 0014 lands, and the seed is not applied remotely | confirmation that 0012-0014 applied, then the owner applying `supabase/seed.sql` when he wants the nine stages |
| B-28 | **RESOLVED 2026-12-26 — the owner asked for both: counter entry and a public window.** The window, the verification and the limits are built in `0017`. What remains open is the delivery of the one-time code: see B-30 | — | — |
| B-30 | **DECIDED 2026-12-27 — there is no public form.** The owner closed it: applications are entered at the office, not by families online. `otp_delivery` stays `none`, the public window stays closed, and nothing sends a code. The enrolment screen (queue, review, approval) is the route that serves counter entry | — (no longer blocks anything) | — |
| B-31 | **DECIDED 2026-12-27 — no public form, so no public endpoint and no anonymous registration.** Recorded as decided, not built | — | — |
| B-29 | **DECIDED 2026-12-27 — consents are out of the product.** The owner removed guardian consent: no consent step in enrolment, no consent step in event registration, no consent screen, and no legal wording written by us. The `consents` table stays where it is, unused and undeleted; deleting it would be a database change with no reason | — | — |
| B-27 | Group type sizes are defaults (طليعة 4-8, سداسية 4-6, رهط 4-8) | a group can be created outside the organisation's own rule | the real group sizes |

## G. Public RPC wrappers (2026-12-26) — closed

### B-32 — RESOLVED: every administrative screen failed at the call layer
**Was:** the interface called five functions in the `app` schema, which PostgREST does not expose;
only two of the five had public wrappers (the sign-in pair in 0019).
**Fix:** migration `0020_public_rpc_wrappers.sql`, all five invoker, granted to `authenticated` only.
**Proof:** fourteen checks in `db/scripts/verify-schema.mjs` (§24 of `TEST_REPORT.md`), including
the scope of a leader, a guardian, a member and an administrator, and `anon` refused 5/5.
**Still needed:** `supabase db push` from the owner's machine, then one live pass through the five
screens. The remote is never touched from here.

## B-26 — Uploading a file for a `file` custom field (deferred by decision, 2026-12-27)

**What works:** the field type exists in the published definition, and the database refuses anything that is not a
non-empty stored path (`app.validate_activity_custom_fields`, 0051). A value that names a path is stored and read
back like any other.

**What does not exist:** the upload itself. There is no picker in the activity form, no bucket for activity files, and
no rule about who may read a file once it is stored. Today a `file` field can only be filled by something that already
has a path — which, in practice, means it cannot be filled from the form.

**Why it is not done here:** the bucket, the private/public copy and the signed-read rules are the media work
(0046 and the `media-publish` edge function). Building a second upload path inside the activity form would be a second
way to store files, which is exactly what the architecture avoids.

**What it needs, when it is picked up:** a decision on the bucket (one for activity files, or the existing media bucket
with a prefix), the same private-by-default rule, and a picker in the form that calls the existing publish function
rather than a new one.

## Open security item — `app.has_permission_for` answers about anybody (M23, deferred 2026-12-27)

**What is wrong:** `app.has_permission_for(p_user_id uuid, p_permission text, p_scope uuid)` (0049) takes a person as
an argument and is granted to `authenticated` with no guard. Any signed-in account can therefore ask whether any other
account holds a given permission, on a given scope. It is the same shape of hole as `app.effective_permissions` had
(closed in `0151`), one step narrower: one answer per call instead of the whole list.

**Why it was not closed with 0151:** two shipped screens use it legitimately — `app.explain_permission` (the roles
simulator) and anything that asks "why is this refused" for somebody else — and a leader checking a deputy's access is
a real use, not an abuse. Narrowing it to `is_admin()` / `audit.view` would break the roles screen for a role manager
who is not an administrator, so the guard has to be designed against who actually calls it, not guessed.

**Decided by:** the owner's routing agent, 2026-12-27 13:51 (+0200) — *«سيبها دلوقتي، ومسجّلة زي ما عملت… لما M23 تدخل
وتشتغل على داتا حقيقية نعرف مين بيناديها فعلًا، وساعتها نضيّقها بقاعدة حقيقية مش بتخمين.»*

**What it needs when it is picked up:** a log or a read of the call sites on a live database, then one of: a guard on
the function (admin / `audit.view` / self), or a narrow wrapper per screen with its own guard, keeping the general one
revoked. Reversal cost: one `create or replace` and its grants — no data.


## B-41 — Is withdrawing an approved badge a decision or a correction?

**Open, 2026-12-28.** `app.revoke_badge` (`0155`) and the badge screen's `revoke` key (`0156`, `0255`) both ask
`progression.manage`, which `unit_leader` holds. Approving and rejecting a badge now ask `progression.approve`
(`0255`), because approval is a decision and the owner said so on 2026-12-27. Withdrawal is the same class of act on
paper — it takes back something the group already told a scout they earned — but it is also the correction a unit leader
makes when a badge was recorded against the wrong scout.

**What is needed.** One sentence from the owner: a decision (then `revoke` moves to `progression.approve`, and a unit
leader loses it) or a correction (then it stays on `progression.manage`, and the reason field is the control).

**What was checked.** `0155`'s guard, `0156`'s door, `0255`'s replacement, and the harness: no check asserts either way
today, so this is a decision and not a defect.

## B-42 — A test account and a real account are separated only by the name somebody typed

**Open, 2026-12-28.** `is_synthetic` exists on members, units and sections, and on no account table: `profiles`,
`staff_accounts` and `user_roles` have no marker. The three test accounts created for the leadership roles
(2026-12-28) carry the word «اختبار» in their name, and that word is the only thing separating them from a real person
in a list of accounts, in an audit trail and in a report.

**What is needed.** A decision on whether accounts get an `is_synthetic` flag (and what reads it), before the system
holds real staff accounts beside test ones.
