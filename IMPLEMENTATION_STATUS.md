# IMPLEMENTATION_STATUS.md — ALPHA SCOUTS OS (ASOS)

**As of:** 2026-12-26, Africa/Cairo · **Stage:** 1 complete, stage 2 (organisational module) complete in code
**Application code:** React 19 + Vite shell, four portals, authentication layer, organisational screen.
**Database:** 14 migrations, verified in-process (97 checks); remote project migrated by the provider-side agent.
**Deployment:** repository prepared for GitHub Pages; not yet published.

Rule 6 applies here more than anywhere else in the project: a module is marked done only with the evidence listed in `AGENTS.md` §4. Nothing is done.

---

## 1. Stage progress

| Stage | Scope | Status |
|---|---|---|
| **0** | Workspace, constitution, nine project files, capability report | **Done** (2026-12-26) |
| 1 | Application skeleton: framework, i18n/RTL, design tokens, auth, RBAC core, database schema + migrations, first vertical slice | **In progress** — see §6 |
| 2 | Core membership: M01, M02, M03, M04 | Not started |
| 3 | Programme: M05, M06, M07, M10 | Not started |
| 4 | Activities and safety: M08, M09, M17, M18 | Not started |
| 5 | Money: M13, M14 (+ M15, M16 inventory and lending) | Not started |
| 6 | Communication: M11, M12 | Not started |
| 7 | Records and output: M19, M20, M21 | Not started |
| 8 | Platform: M22, M23, M24, PWA, dark mode, hardening | Not started |
| 9 | Data migration, UAT with the organization, production launch | Not started |

---

## 2. The 24 modules

| ID | Module | Status | Database | Backend logic | Permissions | UI (ar/en) | Tests | Notes |
|---|---|---|---|---|---|---|---|---|
| M01 | Organization & Units Structure | **Structure done; UI read-only** | `0014` | `app.org_tree`, `app.import_units`, capacity/gender/hierarchy triggers | `organization.*` + RLS | ar/en | 24 DB checks, 6 unit, 2 e2e | Official chart missing (B-18); 15 position codes opaque (B-23); import has no file picker yet |
| M02 | Members Registry | **Read side done; create/edit pending** | `0015` (+`0004`) | `app.search_members`, `app.member_card`, `app.next_membership_number` | `members.*` + RLS | ar/en | 11 DB checks, 4 unit, 1 e2e | Creating a member needs the enrolment module (M03); no import UI yet |
| M03 | Enrollment & Applications | **Server side done; counter screen done; public window blocked on SMS delivery (B-30)** | `0016`, `0017` | `app.submit_application`, `app.decide_application`, `app.import_member`, `app.pending_applications` | `applications.*` + RLS | ar/en | 31 DB checks, 5 unit, 1 e2e | Decision record is append-only; no public form (B-28); consent text still needed (B-10) |
| M04 | Guardians & Family Links | Not started | — | — | — | — | — | |
| M05 | Stages & Advancement Path | Not started | — | — | — | — | — | Needs real stage rules (B-07) |
| M06 | Badges & Awards | Not started | — | — | — | — | — | |
| M07 | Attendance & Meetings | Not started | — | — | — | — | — | Offline question (B-11) |
| M08 | Activities & Events | Not started | — | — | — | — | — | |
| M09 | Event Registration & Consents | Not started | — | — | — | — | — | Needs consent text (B-10) |
| M10 | Calendar & Scheduling | Not started | — | — | — | — | — | Cairo DST tests required |
| M11 | Announcements | Not started | — | — | — | — | — | In-app only in v1 (ADR-019) |
| M12 | Internal Messaging | Not started | — | — | — | — | — | |
| M13 | Fees & Subscriptions | Not started | — | — | — | — | — | Integer piastres (ADR-008) |
| M14 | Finance & Expenses | Not started | — | — | — | — | — | |
| M15 | Inventory & Uniform Store | Not started | — | — | — | — | — | |
| M16 | Equipment & Library Lending | Not started | — | — | — | — | — | |
| M17 | Health & Safety Records | Not started | — | — | — | — | — | Field-level encryption required |
| M18 | Transport & Trip Logistics | Not started | — | — | — | — | — | |
| M19 | Documents & Files | Not started | — | — | — | — | — | Needs storage provider (B-04) |
| M20 | Volunteer & Service Hours | Not started | — | — | — | — | — | |
| M21 | Certificates & Printing | Not started | — | — | — | — | — | Arabic PDF spike required |
| M22 | Reports & Dashboards | Not started | — | — | — | — | — | Deterministic only, no AI |
| M23 | Audit, Roles & Permissions | Not started | — | — | — | — | — | Foundation for rule 14 |
| M24 | Settings & Organization Configuration | Not started | — | — | — | — | — | Logo used unmodified (rule 18) |

**Completed modules: 0 of 24.**

---

## 3. Platform capabilities

| Capability | Status | Evidence |
|---|---|---|
| Local git repository | Done | `.git` in the workspace, stage-0 commit |
| Remote repository | **Blocked** | `BLOCKERS.md` B-01 |
| Production database | **Blocked** | B-03 |
| Object storage | **Blocked** | B-04 |
| Hosting and stable URL | **Blocked** | B-02, B-05 |
| Domain | Unknown | B-05 |
| Official logo asset | **Blocked** | B-06 |
| CI pipeline | Not started | Needs the remote repository |
| Local development database | Planned | ADR-016 mitigation, to validate in stage 1 |

---

## 4. What exists in the repository right now

Ten Markdown files, one documentation check script (`scripts/check-docs.py`), a `.gitignore`, and a git history. Nothing executable that serves a user. Anyone cloning this today gets documentation, not software.

---

## 5. Next stage (1) — proposed scope, awaiting go-ahead

1. Initialise the application (framework, TypeScript strict, lint, formatting) and make it run locally.
2. Locale routing with Arabic default, RTL, light/dark tokens, and the design system foundations.
3. Authentication: invitation, login, sessions, logout, password reset path, MFA scaffold for privileged roles.
4. RBAC core: roles, permissions, scopes, guard helpers, permission matrix test harness.
5. Database: connection, migration runner, and the schema for organization, people and access (M01, M02 skeleton) with real migrations.
6. One vertical slice end to end — create a unit, add a member, see it listed with correct permissions and Arabic RTL UI — with tests and a screenshot.
7. Establish the local database path (ADR-016) and prove migrations apply from empty.

Stage 1 does not require any of the deployment blockers to be resolved. It requires only the go-ahead and, ideally, answers to B-07 (stage names) so the seed data is real rather than placeholder.


---

## 6. Stage 1 progress (2026-12-26, in progress — not complete)

| Item | State | Evidence |
|---|---|---|
| Dependency versions verified against the registry | Done | `DECISIONS.md` ADR-021/ADR-022; TypeScript pinned to 5.9.3 because typescript-eslint requires `<6.1.0` |
| `package.json` with the owner's stack, pinned | Done | `package.json` |
| Database schema: 10 migrations, ~38 tables, FKs, constraints, indexes | Written, **not yet applied** | `db/migrations/0001..0010` |
| Row level security policies for every table | Written, **not yet verified** | `db/migrations/0009_rls.sql` |
| Schema/RLS verification harness | Written, currently **red** | `db/scripts/verify-schema.mjs`, `BLOCKERS.md` B-14 |
| PGlite (in-process PostgreSQL 19) available | Verified | `select version()` returned PostgreSQL 19.0 (PGlite 0.6.4) |
| Application source (React/Vite/i18n/UI) | **Not started** | blocked by B-13 |
| Tests executed | None yet for the app | `TEST_REPORT.md` §9 |


### Stage 1 verification snapshot (2026-12-26)

| Check | Result |
|---|---|
| TypeScript strict typecheck | PASS — 0 errors |
| Unit tests (Vitest) | PASS — 25/25 |
| Migrations + constraints + RLS + authorization + authentication model | PASS — 69/69 |
| Production build | PASS — 2269 modules, 363 ms |
| Render check (headless Chrome, 1440 and 390) | PASS |
| Playwright E2E | PASS — 16/16 (desktop + mobile) |
| Four portals as routes | DONE — hash router, 17 routes, four role-scoped navs |


### Queued module specifications (received 2026-12-26, NOT started)
Authentication and authorization; organizational management; membership CRM; membership cards and attendance with offline sync; activities and camps; finance with double-entry ledger; curriculum and progression; digital cards. **All gated** on the authorization model, which is itself gated on the organizational module. Build order: schema (done) -> authorization -> organization -> membership -> cards/attendance -> activities -> finance -> progression.


### Authorization layer (M23 foundation) — started 2026-12-26
`0011_authorization.sql` adds `permission_overrides` (allow/deny, scoped, expiring, with a reason), `delegations` (time-boxed, scoped, revocable) and `app.has_permission(permission, scope)` with the precedence: explicit deny > explicit allow > active delegation > role permission. Explicit deny outranks the administration role. Verified by 10 executed checks (see `TEST_REPORT.md` section 10).

Not built yet: the permission management interface, role templates, effective-permission preview, access history view, session management, MFA, Google OAuth, membership-number login, account activation and suspension flows. Those are UI and server-action work on top of the verified data model.


### Authentication stage - what exists (2026-12-26)

| Piece | State |
|---|---|
| Data model: accounts, identities, sessions, mfa_factors, invitations, password_resets, guardian_recovery_requests, emergency_access_grants, login_attempts | Built and verified |
| Server-side membership resolution with per-identifier attempt budget and identical answers | Built and verified |
| Emergency access with reason, 24-hour cap and per-permission scope | Built and verified |
| Auth provider interface + UnconfiguredAuthProvider (refuses, never fabricates a session) | Built and verified |
| Membership-number sign-in screen with generic failures | Built and verified |
| Supabase/Google OAuth implementation | Implemented; provider reachable and Google redirect verified; no completed sign-in yet |
| Password verification, session issuance, MFA enrolment, invitations, recovery, activation/suspension, device management | NOT IMPLEMENTED - tables only |
| Permissions management UI | NOT IMPLEMENTED |

### Call layer for the administrative screens (2026-12-26)

| Piece | State |
|---|---|
| `public.org_tree`, `public.search_members`, `public.pending_applications` (invoker, RLS applies) | Built and verified |
| `public.submit_application`, `public.decide_application` (invoker wrapper over permission-checked functions) | Built and verified |
| Grants: `authenticated` only; PUBLIC, `anon` and `service_role` revoked | Built and verified |
| The five administrative screens calling them from the interface | Wired; needs one live run against the deployed project after `db push` |
| Dashboard, reports and the remaining 19 modules | NOT IMPLEMENTED |

---

## Open decisions recorded by the implementation (not decided by it)

| # | Decision needed | What is true today | Where |
|---|---|---|---|
| OD-1 | **Who may archive a part of the organisation** (`organization.archive`) | Only the administrator holds it. Archiving is a separate permission from editing, and the database refuses a role that can edit but cannot archive — proven by a check in `db/scripts/verify-schema.mjs`. | `0031_org_structure_writes.sql` |
| OD-2 | **Who may move a unit between sections** (`organization.assign`) | Only the administrator. A move changes who can see which members, so it is not an ordinary edit; every move is audited with its reason and the number of members affected. | `0031_org_structure_writes.sql` |

Both are organisational questions, not technical ones: the mechanism is built and tested, and widening
either permission is a single grant once the owner decides who should have it.
