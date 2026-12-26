# Phase 01 — Initial Audit (Sprint 0)

**Date:** 2026-12-26
**Commit audited:** `85bd681`
**Method:** every status below was decided from the repository itself — the migration SQL, the
application source, the test files, and the output of `npm run verify` (tsc, Vitest, the PGlite
schema verification with 203 checks, the seed check, the production build, the bundle guard).
Existing documentation was **not** accepted as evidence. Where a document claims something the code
does not do, the code wins and the document is listed as a defect.

**Revision note (same day).** The first pass worked from a truncated projection of the
specification. The owner supplied the complete text afterwards (`phase-01-spec.md`, 28 sections), so
sections 01.0, 01.1, 01.2, 01.3, 01.16 and 01.19 — which the first pass could not see — are audited
in §5 below, and the summary counts include them. Nothing in the first pass changed on re-reading
the full text.

---

## 1. Executive summary

| Status | Count | Meaning |
| --- | --- | --- |
| PASS | 10 | Built and verified by a check that runs in this repository |
| PARTIAL | 16 | Part of the requirement exists and works; the rest does not |
| FAIL | 1 | Something exists that contradicts the requirement |
| NOT IMPLEMENTED | 22 | No code, no table, no screen |
| BLOCKED | 3 | Cannot be completed here: owner decision, provider limit, or paid service |
| NOT VERIFIED | 2 | Code may exist but nothing in this repository proves it works |
| NOT MET | 1 | The acceptance gate itself |

The foundation is real: 26 migrations, 62 tables, row level security on every public table enforced
by a check that fails the build, a permission catalogue with scopes, overrides and delegations, an
authentication schema with sessions, MFA factors, invitations and password resets, a membership
registry, an enrolment module with a public window, and an activities module. What is missing is the
*Phase 01 layer itself*: the organisational role catalogue is not populated, there is no department
or access-scope table, no RACI engine, no workflow engine, no data classification, no storage policy,
no security centre, and none of the Phase 01 documents exist.

Two gaps are structural rather than cosmetic:

1. **`audit_log` is an eight-column table** (`0008_audit.sql`): actor, action, entity, before/after,
   ip, time. The specified event needs `event_type`, `result`, `correlation_id`, `request_id`,
   `reason`, `redacted_change_summary` and `security_classification`, and it must cover
   authentication, authorisation changes, exports and sensitive reads. Nothing writes to it today
   except the tables' own triggers.
2. **No workflow engine and no RACI engine exist at all.** The activity approval chain in the
   specification (PQC → SFH → USC/LOC → FIN → DGSL → GSL) cannot be expressed by this schema.

---

## 2. Findings by requirement area

### 01.4 — Organizational role foundation — PARTIAL (P0)

| Requirement | Status | Evidence |
| --- | --- | --- |
| Configurable role catalogue in the database, no named individuals | PARTIAL | `position_definitions` exists (`0014_organization_module.sql:84`) with `code`, `level`, `title_ar`, `title_en`, `is_defined`, `reports_to_code`, `sort_order`. The fifteen codes are inserted **undefined**, so every screen reports them as undefined |
| The fifteen titles (GSL…UL) | NOT IMPLEMENTED | Owner supplied them on 2026-12-26; not yet in `supabase/seed.sql` or a migration |
| Technical administration roles separated from leadership roles | NOT IMPLEMENTED | No such distinction; `roles` is one flat catalogue |
| A technical administrator must not automatically reach safeguarding or medical records | NOT IMPLEMENTED | No department, no classification, no per-module denial for technical roles |
| Four organisational departments | NOT IMPLEMENTED | No `departments` table |
| Nine organisational scopes | PARTIAL | `user_roles.scope_type` covers organisation/section/unit; there is no scope registry and no nine named scopes |

Priority P0: every later phase (RACI, workflows, the permission UI) keys on this.

### 01.5 — Permission matrix and simulator — PARTIAL (P0)

| Requirement | Status | Evidence |
| --- | --- | --- |
| Default deny, least privilege, explicit assignment | PASS | `app.has_permission` (`0011_authorization.sql:56`) evaluates role grants, overrides and delegations and denies by default; `verify-schema.mjs` asserts refusals for members and for anonymous callers |
| Expired appointments and revoked permissions cease to be effective | PARTIAL | Delegations honour `starts_at`/`ends_at`/`revoked_at`; `leadership_positions` has no expiry check in the permission path |
| Explicit deny wins over allow | PASS | The `denied` CTE is evaluated before `allowed_override`; asserted |
| No self-approval of restricted transactions | PARTIAL | `decide_application` refuses self-approval; the rule is not generalised |
| No wildcard permissions for ordinary accounts | PASS | Permission codes are explicit rows; no wildcard grant exists for non-admin roles |
| Permission matrix administration interface | NOT IMPLEMENTED | No screen; `/admin/permissions` renders the portal placeholder |
| Effective permission viewer, change history, access simulation, decision explanation | NOT IMPLEMENTED | None of the four exists |

### 01.6 — RACI engine — NOT IMPLEMENTED (P1, blocked on data)

`app.raci` is an enum (`0001_core.sql:21`) and `task_assignments.raci` uses it
(`0007_operations.sql:58`). There is no process/task/version/assignment model, no validation (one
accountable per task), no import or export, no versioning, no substitution. The RACI matrix itself
has not been supplied, so this is **NOT IMPLEMENTED — data missing**, not FAIL.

### 01.7 — Workflow and approval engine — NOT IMPLEMENTED (P0)

No `workflow_definitions`, `workflow_versions`, `workflow_steps`, `workflow_instances`,
`workflow_actions` or `approval_requests` exist anywhere in `supabase/migrations`. The activity
lifecycle is a status enum (`draft/approved/open/closed/cancelled`) with no transitions table, no
review steps, no segregation of duties and no safeguarding bypass path.

### 01.8 — Database security and integrity — PARTIAL (P0)

| Requirement | Status | Evidence |
| --- | --- | --- |
| RLS on every exposed table | PASS | `verify-schema.mjs` fails the build if any public table lacks RLS or a policy |
| Execute grants closed to PUBLIC and anon | PASS | `0023`, `0025`; asserted for eight functions, with `submit_application` the single deliberate anon exception |
| `departments`, `access_scopes`, `data_classifications`, `security_events`, `notification_events` | NOT IMPLEMENTED | No such tables |
| `audit_logs` in the shape the specification defines | FAIL | `audit_log` has eight columns and none of the required event fields |
| Existing tables reused rather than duplicated | PARTIAL | Organisation, members, enrolment and activities are reused; the Phase 01 layer is not started |

### 01.9 — Data protection and privacy — NOT IMPLEMENTED (P0)

No classification levels and no classification-driven access, export, retention or redaction.
`member_health` exists with RLS but carries no classification marking. Media consent is not modelled
separately from membership consent (`consents.kind` is an enum, with no media-specific grant path).
Egyptian data-protection obligations are not documented anywhere.

### 01.10 — Audit trail engine — PARTIAL / FAIL (P0)

The table exists, is append-only by grant (no `update`/`delete` to `authenticated`) and is indexed by
entity and actor. It is not centralised, has no event taxonomy, no correlation or request id, no
result, no classification, no redaction, and no coverage of authentication events, exports or
sensitive reads.

### 01.11 — Security and file storage — NOT IMPLEMENTED (P1)

`documents.storage_path` exists. There is no bucket, no storage policy, no signed-URL flow, no file
type or size validation, no quarantine, and no upload path in the application. Nothing in `src/`
touches storage.

### 01.12 — Security monitoring and incident management — NOT IMPLEMENTED (P2)

`login_attempts` records attempts and is used by the sign-in path. There is no security centre, no
severity/status/reviewer model, no incident timeline, and no `INCIDENT_RESPONSE_RUNBOOK.md`.

### 01.13 — Backup and disaster recovery — BLOCKED (P0 for launch, not for build)

The Supabase free plan provides no daily backup. No backup job, monitoring or restore runbook exists
in the repository. Recorded as a gap with a manual export plus restore runbook as the interim
measure. The decision is the owner's; this agent buys no plan.

### 01.14 — Environments and deployment — PARTIAL / BLOCKED (P1)

| Requirement | Status | Evidence |
| --- | --- | --- |
| `.env.example` with placeholders only | PASS | Present at the repository root |
| Separate development, staging and production examples | NOT IMPLEMENTED | One example file only |
| Independent database, auth and storage per environment | BLOCKED | One Supabase project exists; creating more is an owner action |
| Never copy real children's data into a preview | PARTIAL | Development harnesses use invented fixtures; the remote project holds structure only, and the seed contains no members |
| Security headers, CSP and SPA routing on GitHub Pages | BLOCKED | Pages cannot set response headers; CSP can only be a meta tag and HSTS and `frame-ancestors` are impossible. Documented with a Cloudflare Pages / Vercel comparison for the owner |
| CI enforcement before deploy | NOT VERIFIED | No `.github` directory in this repository copy; the workflows exist only on the remote, so their content cannot be audited here |

### 01.15 — Web application security (ASVS L2) — PARTIAL (P1)

Server-side authorisation is real: RLS plus SECURITY DEFINER functions that check permission as their
first statement. SQL injection is not reachable through the application, because every call is a
parameter-bound RPC. Errors reach the browser as typed states rather than database text. Not
started: CSP, HSTS, Referrer-Policy, Permissions-Policy, dependency audit, CSRF review of the public
window, and rate-limit review beyond `application_attempts`.

### 01.16 — Bilingual, responsive administration interface — PARTIAL (P1)

Arabic RTL is the default with an English switch, Western digits throughout (`src/core/format`), and
the design tokens carry the brand. The administration surface today covers the dashboard, the
members registry, the activities list with its calendar and six-step form, the enrolment screen and
the organigramme. The permission matrix, roles, RACI, workflows, audit, security centre, privacy and
backup screens do **not** exist, and their routes render the portal placeholder.

### 01.17 — System administration centre — NOT IMPLEMENTED (P1)

None of the seventeen navigation entries exists as a working screen. Most of the required overview
metrics (MFA compliance, appointments, delegations, approvals, alerts, backup status) have no source.

### 01.18 — Testing and QA — PARTIAL (P0)

| Requirement | Status | Evidence |
| --- | --- | --- |
| Unit tests | PASS | 56 tests in 10 files (`tests/unit`), all passing |
| Database, RLS and RPC tests | PASS | 203 assertions in `db/scripts/verify-schema.mjs` against a real PostgreSQL (PGlite): RLS on every table, refusals for members and anon, grants, constraints |
| End-to-end tests | PARTIAL | 10 Playwright specs covering the shell, the registry's honest empty state, the session gate and the routes — not the twenty flows the specification lists |
| Mandatory negative security tests | PARTIAL | Cross-role refusals are asserted at the database level; cross-family and cross-unit isolation are not exercised end to end |
| MFA, workflow, appointment-expiry and RACI tests | NOT IMPLEMENTED | The features do not exist |

### Parts 19 and 22 — specification text not received

These were not delivered, and 01.16/01.17 were partly cut. Not audited rather than assumed absent.

### 23 — Acceptance criteria — NOT MET (P0)

Only *RLS*, *Sessions* (schema and expiry exist; revocation verified at schema level only) and
*Testing* (partial) have any evidence. Phase 01 cannot be declared complete.

### 24 — Required deliverables — NOT IMPLEMENTED (P0)

`docs/phase-01/` did not exist before this audit. Of the seventeen documents it requires, three are
created in this sprint: `INITIAL_AUDIT.md`, `IMPLEMENTATION_PLAN.md`,
`REQUIREMENTS_TRACEABILITY_MATRIX.md`. `docs/security/` does not exist and none of its four
documents is written.

---

## 3. Cross-cutting defects found while auditing

1. **`position_definitions.is_defined` is false for all fifteen codes**, so the organisation screen
   correctly reports them undefined. The owner's titles resolve this; the seed must carry them.
2. **The audit table cannot record an authorisation change.** Writes to `user_roles`,
   `permission_overrides` and `delegations` have no trigger and no function writing an audit row.
3. **No `.github` in the repository copy**, so the CI claims cannot be verified from here.
4. **The PWA is absent**: no manifest, no service worker, no cache policy. The PWA requirements in
   01.15 cannot be met until one exists.
5. **`README.md` and `IMPLEMENTATION_STATUS.md` must be reconciled line by line** against this
   audit in Sprint 1, because both predate the Phase 01 scope.

## 4. What is genuinely strong

- The permission model is one server-side authority (`app.has_permission`) used by RLS policies and
  by every write function; the browser never decides.
- The verification harness runs a real PostgreSQL and fails the build on a missing RLS policy, a
  widened grant or a broken age-band tiling.
- Nothing on the screens is invented: every figure is read, and a screen with no data says so.

---

## 5. Sections audited from the complete specification

### 01.0 — Existing system audit — PARTIAL (P0)

This document is that deliverable, and it covers the code, the migrations, the RLS policies, the RBAC
implementation, the routing, environment handling, the PWA state and the automated tests. Two listed
inputs could not be audited: **GitHub Actions workflows** (no `.github` directory in this repository
copy) and **dependency vulnerabilities** (no audit tool configured; `package.json` carries ESLint as
a dependency but there is no `lint` script, so even linting is not wired). Both are Sprint 7 work.

### 01.1 — Core software architecture — PARTIAL (P1)

| Requirement | Status | Evidence |
| --- | --- | --- |
| Domain boundaries, no duplicate modules | PARTIAL | `src/core/<domain>` holds one repository per domain (auth, org, members, enrollment, activities); `src/app/pages` holds screens. There is no `features/` split and screens import `core` directly |
| Repository and service layers | PASS | Each domain exposes an interface, a Supabase implementation and a labelled unconfigured implementation, with a test seam (`setXRepository`) |
| Centralised error handling | PARTIAL | Each repository returns a typed failure (`not_configured`/`no_session`/`error`); there is no error boundary component |
| Strict TypeScript | PASS | `strict` on; `tsc --noEmit` runs in `verify` |
| Runtime input validation | PARTIAL | `zod` is used in the sign-in form only; other forms validate by hand |
| Database-generated types | NOT IMPLEMENTED | Row types are hand-written per domain |
| Loading, empty and error states | PASS | Every screen has all three, and an empty state never pretends to be data |
| Retry, structured logging, feature flags | NOT IMPLEMENTED | None exists |
| ADRs | NOT IMPLEMENTED | `DECISIONS.md` is a log, not ADRs; no `docs/architecture/` |

### 01.2 — Authentication engine — PARTIAL (P0)

| Requirement | Status | Evidence |
| --- | --- | --- |
| Membership number + password sign-in | PARTIAL | `AuthProvider` (`src/core/auth/provider.ts`); the sign-in path works and is tested |
| Email + password, Google OAuth | PARTIAL | Google is in the provider; the email + password path exists in the schema, not in the provider |
| Activation, password reset, email verification, invitations | PARTIAL | Tables exist (`invitations`, `password_resets`, `accounts`, `identities`); `docs/AUTH-ACTIVATION.md` describes the flow; only the sign-in screen exists |
| Account states | PARTIAL | `accounts` carries a status, separate from membership status in the schema |
| MFA (TOTP) with server-side assurance | NOT IMPLEMENTED | `mfa_factors` table only; no enrolment, verification or enforcement |
| Rate limiting, brute force, enumeration protection, generic errors | PASS | `login_attempts` + `resolve_membership_login` with lockout; one message for every failure |
| Session management, revocation, suspension blocking live sessions | PARTIAL | `sessions` table and revocation fields exist; no screen, and suspension does not invalidate a live token in the application path |
| No default password derived from membership number, birth date or phone | PASS | A password is always required |
| Twelve required screens | NOT IMPLEMENTED | Only `Login.tsx` |

### 01.3 — Identity and account management — PARTIAL (P0)

| Requirement | Status | Evidence |
| --- | --- | --- |
| Account, person, member, volunteer, guardian, appointment, role, permission and scope kept distinct | PASS | Separate tables: `accounts`, `profiles`, `members`, `guardians`, `leadership_positions`, `roles`, `permissions`, `user_roles.scope_type` |
| Multiple, temporary and historical appointments with dates | PARTIAL | `leadership_positions` has `starts_on`/`ends_on`; expiry is **not** consulted by `app.has_permission` |
| Acting positions and delegated responsibilities | PARTIAL | `delegations` with dates and revocation; no acting-position flag |
| Suspension without deleting membership history | PASS | Status fields; no deletes |
| Administration screens for accounts, invitations, roles, scopes, appointments, MFA, sessions, activity | NOT IMPLEMENTED | `/admin/permissions` and `/admin/settings` are placeholders |
| Role never determined by editable profile metadata | PASS | Authorisation reads `user_roles`, overrides and delegations only |

### 01.16 — UI/UX and design system — PARTIAL (P1)

Tokens are centralised (`design-system/tokens.css`, built by `scripts/build-tokens.mjs`, asserted by
`tests/unit/tokens.test.ts`); Arabic RTL is the default with an English switch; focus states exist;
every screen has loading, empty and error states; the official logo is used unaltered.

Two deliberate deviations, both recorded: the tokens carry the **measured** brand values
(`#0C5158`, `#FBC854`, `#E5DDD5`) rather than the prompt's `#0D505A`, `#F8C756`, `#E8E4DA`, and the
type stack is the platform UI font rather than IBM Plex Sans Arabic / Inter, which are not bundled.
Not implemented: skeleton screens, confirmation dialogs on every sensitive action, permission-aware
navigation (the sidebar is static), and a WCAG 2.2 AA audit.

### 01.19 — CI/CD and release quality gates — NOT VERIFIED (P0)

No `.github` directory exists in this repository copy, so none of the required checks can be
confirmed from here: dependency install, ESLint, formatting, type check, unit tests, database
security tests, integration tests, e2e, build, dependency scanning, secret scanning, static analysis,
migration validation. Locally `npm run verify` runs the type check, unit tests, database checks, the
seed, the build and the bundle guard — a start, not the gate the specification requires. There is no
staging deployment, protected branch, release-notes process or rollback strategy in this repository.
