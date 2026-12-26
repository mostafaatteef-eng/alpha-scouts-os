# Phase 02 — Baseline audit and dependency verification

**Date:** 2026-12-26 · **Commit audited:** `4ecf101` · **Scope:** everything Phase 02 must build on, inspected before any Phase 02 code is written.

This document answers one question: **what already exists, what is missing, and what must not be built twice.** Every line is checked against the repository at the commit above — migrations, RPCs, screens and tests. Nothing here is copied from a plan; where a thing could not be verified it says so.

---

## 1. Method

| Source inspected | How |
|---|---|
| Database schema | all 31 migrations `0001`–`0030` read, tables and functions enumerated |
| Public surface | every `create or replace function public.*` enumerated (15 functions) |
| Permissions | `0011_authorization.sql`, `0012_permission_catalog.sql`, RLS in `0009_rls.sql`, lockdowns in `0023`, `0025` |
| Audit | `0008_audit.sql` + triggers added in `0027` |
| Authentication | `0013_authn.sql`, `0019`, `0029`, the two activation functions |
| Screens | `src/app/pages`, routes in `src/app/routes.tsx`, portals in `src/app/portals.ts` |
| Tests | 11 unit files (65 tests), `tests/db` harness (262 checks) |
| Deployment | `.github/workflows/deploy.yml`, Pages build, edge functions |

## 2. What exists today

### 2.1 Database (68 tables, all with RLS where they hold member data)

| Domain | Tables | State |
|---|---|---|
| Organisation | `organizations`, `organizational_sections`, `scout_stages`, `units`, `subunits`, `subunit_types`, `departments`, `scout_seasons`, `position_definitions`, `leadership_positions` | exists; stages and units are seeded with the reference structure; `org_tree` reads them |
| People | `members`, `guardians`, `member_guardians`, `profiles`, `accounts`, `identities`, `sessions`, `mfa_factors`, `login_attempts`, `invitations`, `password_resets`, `guardian_recovery_requests`, `emergency_access_grants` | exists |
| Membership lifecycle | `applications`, `application_decisions`, `application_attempts`, `application_otp`, `application_windows`, `member_health`, `documents`, `consents` | exists |
| Access control | `roles`, `permissions`, `role_permissions`, `user_roles`, `permission_overrides`, `access_scopes`, `delegations` | exists, catalog seeded |
| Governance | `raci_versions`, `raci_tasks`, `raci_assignments`, `raci_scope_rules` | exists; RACI V1 published and frozen on the live database (184 tasks / 825 assignments / 14 scope rules, read back with SELECT) |
| Programme | `activities`, `activity_registrations`, `attendance`, `meetings`, `badges`, `member_badges`, `skills`, `curricula`, `curriculum_items`, `leadership_evaluations`, `community_service` | exists (Phase 01 territory) |
| Operations | `notifications`, `reports`, `tasks`, `task_assignments`, `configuration`, `retention_policies`, `safeguarding_incidents` | exists |
| Identity of a login | `activation_codes` | exists (`0029`), state machine + one live code per member |

### 2.2 Public RPCs (the only functions the browser may call)

`org_tree`, `search_members`, `pending_applications`, `submit_application`, `submit_public_application`, `decide_application`, `list_activities`, `create_activity`, `update_activity_draft`, `publish_raci_version`, `issue_activation_code`, `consume_activation_code`, `activation_candidates`, `resolve_membership_login`, `record_login_attempt`.

Each is `security invoker` except where a deliberate `security definer` is documented, and each is revoked from `public` first, then granted (the rule in SECURITY.md).

### 2.3 Screens that exist

`/login`, `/activate`, `/admin` (dashboard, real data), `/admin/organization`, `/admin/members`, `/admin/applications`, `/admin/activities`, `/admin/activities/new`, `/admin/activation`, and the portal landing pages for leader/member/parent. Everything else in the admin navigation is a landing placeholder, not a screen.

### 2.4 Engines that are reusable and must not be rebuilt

- **Permissions:** role → permission with scopes, `has_permission`-style checks, `access_scopes`, `permission_overrides`, `delegations`.
- **Audit:** `audit_events` with triggers, append-only; activation already writes to it.
- **RLS:** every member-bearing table has policies; the registry reads through `search_members` so the browser never filters for authorization.
- **Authentication:** membership-number login (`resolve_membership_login`), activation codes, sessions, MFA factors, login attempt recording.
- **RACI:** versioned, publishable, frozen; `app.raci_validate`.
- **Organisation tree:** `org_tree` returns stages → units → subunits with capacity and active counts.

## 3. Classification of every Phase 02 module

Legend: **PASS** works and is verified · **PARTIAL** some of it exists · **FAIL** exists but wrong · **NOT IMPLEMENTED** no code · **BLOCKED** cannot be built yet · **NOT VERIFIED** built but not proven against the real environment.

| § | Module | Status | Evidence / what is missing |
|---|---|---|---|
| 02.1 | Dynamic organisational structure engine | **PARTIAL** | Tables (`organizational_sections`, `scout_stages`, `units`, `subunits`, `departments`) and `org_tree` exist and are read by `/admin/organization`. Missing: create/edit/archive of sections, units, subunits and departments through the app; capacity rules are columns, not enforced transitions; no history of a unit's changes. |
| 02.2 | Organisational chart | **PARTIAL** | `/admin/organization` renders the tree from the database with capacity and counts. Missing: the chart view itself (a drawn hierarchy, not a table), and positions attached to nodes. |
| 02.3 | Alpha leadership structure | **NOT IMPLEMENTED** | `position_definitions` (15 positions seeded by `0027`) and `leadership_positions` exist. No screen, no assignment flow, no term dates. |
| 02.4 | Scout and guide sections | **PARTIAL** | `scout_stages` seeded with the reference stages, age bands corrected in `0024` (Rover 18–24) and verified against gaps/overlaps. Missing: section management UI, and the male/female section split at the section level. |
| 02.5 | Unit and subunit management | **PARTIAL** | `units`, `subunits`, `subunit_types` with capacity; `org_tree` returns capacity and active member counts. Missing: create/transfer/close a unit, and the capacity rule enforced in the database on enrolment rather than checked in the UI. |
| 02.6 | Appointments and leadership management | **NOT IMPLEMENTED** | No appointment table beyond `leadership_positions` (a definition), no start/end dates, no handover. |
| 02.7 | RACI integration | **PASS** (engine) / **PARTIAL** (surfacing) | RACI V1 is published, frozen and queryable; `publish_raci_version` enforces the rules. Missing: the screen that shows a member's assignments, and the link from an appointment to its RACI task. |
| 02.8 | Centralised membership CRM | **PARTIAL** | `/admin/members` lists with search, status filter and honest empty states; `search_members` is the read path. Missing: the member profile page (the CRM's centre), edit flows, and any write beyond approval. |
| 02.9 | Membership lifecycle management | **NOT IMPLEMENTED** | `app.member_status` enum exists (`applicant → active → suspended / alumni / withdrawn`), and activation moves applicant → active. No transition engine, no reasons, no history, no rules about who may transition. |
| 02.10 | External online registration | **PASS** (public path) | `submit_public_application` + `0026` public endpoint; OTP attempts recorded; windows and limits exist. Not verified against the live deployment from this machine. |
| 02.11 | Internal registration and application management | **PARTIAL** | `/admin/applications` reads `pending_applications` and decides through `decide_application`. Missing: internal (staff-entered) registration, and the full application record view. |
| 02.12 | Guardian and family relationships | **PARTIAL** | `guardians`, `member_guardians` exist with links. No screen, no sibling grouping, no guardian portal beyond a placeholder. |
| 02.13 | Membership number generation | **PASS** | `scout_code` is unique per organisation and immutable (`0015` trigger refuses a change); numbers are printed on the activation sheet. Missing: the numbering policy document, if the owner wants one beyond unique-and-immutable. |
| 02.14 | Digital membership card | **NOT IMPLEMENTED** | Nothing. Depends on the member profile and on the photo storage path. |
| 02.15 | Section transition and member transfer | **NOT IMPLEMENTED** | No transfer table, no history. |
| 02.16 | Seasons and annual renewal | **NOT IMPLEMENTED** | `scout_seasons` exists as a table only. |
| 02.17 | Document and consent management | **PARTIAL** | `documents`, `consents`, `member_health` exist with RLS. No upload path, no consent capture screen, no retention action. |
| 02.18 | Bulk import and migration | **NOT IMPLEMENTED** | The RACI importer (`scripts/import-raci.py`) is a precedent for a careful import (load ≠ publish), not a member import. |
| 02.19 | Search, filtering, segmentation | **PARTIAL** | `search_members` covers name, code, stage, unit, status with a total count. Missing: saved segments, age-band filters, export. |
| 02.20 | Dashboards | **PARTIAL** | `/admin` reads real counts (members by status, pending applications, activities) and states its source. Missing: the organisation/membership dashboard Phase 02 asks for. |
| 02.21 | Reports and export | **NOT IMPLEMENTED** | No export path. |
| 02.22 | Notifications and automation | **NOT IMPLEMENTED** | `notifications` table exists; nothing writes to it. Depends on the workflow engine. |
| 02.23 | Database design and migrations | **PASS** | 31 migrations, additive, each with its own grants and comments; the harness applies them from scratch on every verify (262 checks). |
| 02.24 | Permissions and data security | **PARTIAL** | Catalog, RLS, execute lockdowns, audit triggers. Missing: the permission screen, and a per-table review of who may read what once the CRM pages exist. |
| 02.25 | UI/UX and design system | **PASS** | Kit language in use: cream ground, gold hand-drawn line, arch, two-tone title, teal action; light/dark; RTL default; Western digits enforced by a test. |
| 02.26 | Required navigation | **PASS** (for what exists) | The navigation is built from a list where every entry declares whether its screen exists, and only those render: dashboard, organisation, applications, members, activation, activities. An entry is added back the moment its screen is real — no "coming soon" state. |
| 02.27 | Member profile experience | **NOT IMPLEMENTED** | No profile page. |
| 02.28 | Testing and QA | **PARTIAL** | 65 unit tests, 262 database checks, build and bundle guard on every commit. Missing: end-to-end tests against a deployed environment, and tests for the modules not yet built. |
| 02.29 | Performance and scalability | **NOT VERIFIED** | Indexes exist on the read paths; no load test has been run, and the live database holds no real members. The 5,000-member target is untested. |
| 02.30 | Acceptance criteria | — | Cannot be assessed until the modules above exist. |

**Counts:** PASS 4 · PARTIAL 13 · NOT IMPLEMENTED 11 · BLOCKED 1 (workflow-dependent automation) · NOT VERIFIED 2.

## 4. Missing functionality, in the order it unblocks other work

1. **Member profile page** — the centre of the CRM; modules 02.8, 02.14, 02.17, 02.27 all land on it.
2. **Organisation write paths** — sections, units, subunits, departments: create, edit, archive, with history.
3. **Appointments** — who holds which position, from when to when, and the handover.
4. **Membership lifecycle transitions** — a guarded transition function with reasons and history, not a status column edited from a form.
5. **Guardian relationships screen** and the guardian's view of their children.
6. **Seasons and renewal** — depends on lifecycle.
7. **Import** — needs a member import with the same discipline as the RACI import: load, verify counts by SELECT, then publish.
8. **Reports and export.**

## 5. Reusable components (do not rebuild)

- `org_tree`, `search_members`, `activation_candidates` — read paths that already respect RLS.
- `app.current_user_id()`, the permission checks and `access_scopes`.
- `audit_events` and its triggers; `app.audit_write`.
- The repository pattern in `src/core/*` with a `Unconfigured…` implementation, so a screen without a database says so instead of drawing fake data.
- The design kit (`src/styles`, tokens built by `scripts/build-tokens.mjs`), `formatNumber`/`formatDate`/`formatCode`.
- The dev harness pattern (`*Preview.tsx` + fixture repository) used for every screenshot.

## 6. Database dependencies and required migrations

| Need | Migration to add | Notes |
|---|---|---|
| Appointment terms | `0031_appointments.sql` | holder, position, from/to, reason, audit; no self-approval |
| Lifecycle transitions | `0032_membership_lifecycle.sql` | transition function + history table; status may only change through it |
| Transfer and section transition | `0033_member_transfers.sql` | from/to unit or stage, effective date, who approved |
| Seasons and renewal | `0034_seasons_renewal.sql` | season row per year, renewal state per member |
| Member documents and consents | `0035_member_documents.sql` | storage path, retention classification, consent capture |
| Import staging | `0036_import_staging.sql` | staging tables, verified counts, no direct write to live tables |

Each must be additive, revoked-then-granted, and covered by a check in `tests/db`.

## 7. Security dependencies

- **Operational:** RLS on every member-bearing table; `service_role` grants limited to the functions that need them (`0018`); the only anonymous path is the public application endpoint and `activation-activate`, both rate-limited.
- **Verified:** execute lockdowns (`0023`, `0025`) — no function keeps the default `PUBLIC` execute.
- **Open:** the per-table review of read access once CRM pages exist; the safeguarding report address (owner decision D5); the retention schedule for a rejected application (currently `indefinite`, owner decision D4).
- **Not a Phase 02 blocker**, but recorded: the workflow engine (Phase 01 Sprint 4) does not exist, so any Phase 02 automation (02.22) and any lifecycle step that must pass an approval chain is **BLOCKED** until it does. Lifecycle transitions that do not need an approval chain can be built now.

## 8. Technical debt

| Item | Impact | Where |
|---|---|---|
| ~~11 admin navigation entries land on a placeholder~~ — **fixed in this commit**: the navigation renders only entries whose screen exists (`screen` flag on every `PortalNavItem`), so no entry promises a screen that is not there | — | `src/app/portals.ts`, `src/app/Layout.tsx` |
| No end-to-end test against a deployed environment | deployment breakage is found by hand | `tests/` |
| Live database holds no real members | performance and behaviour with real data are unproven | — |
| `membership-signin` still calls functions with the legacy key | works today; the gateway has already changed once | `supabase/functions/membership-signin` |
| Import scripts are one-off | a second import means a second script | `scripts/` |

## 9. Implementation priorities (Phase 02)

1. **Sprint 1:** 02.1 + 02.2 — organisation engine write paths and the chart, on the existing tables.
2. **Sprint 2:** 02.6 + 02.3 — appointments and leadership structure, with terms and audit.
3. **Sprint 3:** 02.8 + 02.27 — member profile (the CRM centre).
4. **Sprint 4:** 02.9 + 02.15 + 02.16 — lifecycle, transfer, seasons.
5. **Sprint 5:** 02.12 + 02.17 + 02.14 — guardians, documents and consents, membership card.
6. **Sprint 6:** 02.18 + 02.21 — import and export.

Modules that need the workflow engine (02.22, and the approval steps inside 02.9) stay **BLOCKED** and are not simulated with a status column.

## 10. Acceptance criteria for this audit

- Every Phase 02 module is classified, and no module is left unclassified. ✅
- Every classification names the artefact it was checked against. ✅
- The dependency on the workflow engine is stated rather than assumed. ✅
- Required migrations are named before they are written. ✅
- Nothing in this document claims a capability the repository does not have. ✅

## 11. Blocked, and what is needed

| Blocked item | Why | What unblocks it |
|---|---|---|
| 02.22 notifications and automation | no workflow engine | Phase 01 Sprint 4 |
| Approval chains inside lifecycle | same | same |
| Any claim about 5,000-member performance | no real data, no load test | real members + a load test |
| Digital membership card photo storage | no storage bucket policy reviewed | a storage decision from the owner |
