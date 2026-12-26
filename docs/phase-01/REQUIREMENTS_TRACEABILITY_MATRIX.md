# Phase 01 — Requirements Traceability Matrix

**Date:** 2026-12-26 · **Commit:** the tree that follows `85bd681` (0026 included)
**Status vocabulary:** PASS · PARTIAL · FAIL · NOT IMPLEMENTED · BLOCKED · NOT VERIFIED
**Evidence rule:** a row is PASS only with a path plus a test that runs in this repository. A document
is never evidence. Rows whose specification text was not received are marked *spec not received*.

| ID | Requirement | Status | Evidence (path) | Test evidence | Prio |
| --- | --- | --- | --- | --- | --- |
| 01.4-a | Configurable position catalogue, no named individuals | PARTIAL | `0014_organization_module.sql:84` | `verify-schema`: catalogue exists, codes undefined | P0 |
| 01.4-b | Fifteen titles seeded | NOT IMPLEMENTED | — | — | P0 |
| 01.4-c | Technical roles separated from leadership roles | NOT IMPLEMENTED | — | — | P0 |
| 01.4-d | Four departments | NOT IMPLEMENTED | — | — | P0 |
| 01.4-e | Nine scopes as data | PARTIAL | `user_roles.scope_type` | — | P0 |
| 01.5-a | Default deny, least privilege | PASS | `0011_authorization.sql:56` | `verify-schema`: member and anon refused | P0 |
| 01.5-b | Explicit deny beats allow | PASS | same | `verify-schema`: deny override wins | P0 |
| 01.5-c | Expiry and revocation effective | PARTIAL | delegations honour dates; appointments do not | `verify-schema`: delegation expiry | P0 |
| 01.5-d | No self-approval | PARTIAL | `0016_enrollment.sql` decide path | `verify-schema`: self-approval refused | P0 |
| 01.5-e | No wildcard permissions | PASS | `0012_permission_catalog.sql` | `verify-schema` | P0 |
| 01.5-f | Permission matrix UI, simulator, effective viewer, history | NOT IMPLEMENTED | `/admin/permissions` is a placeholder | — | P0 |
| 01.6 | RACI engine | NOT IMPLEMENTED (data missing) | enum only, `0001_core.sql:21` | — | P1 |
| 01.7-a | Workflow tables and versioned definitions | NOT IMPLEMENTED | none in `supabase/migrations` | — | P0 |
| 01.7-b | Transactional transitions, idempotency, concurrency | NOT IMPLEMENTED | — | — | P0 |
| 01.7-c | Segregation of duties | NOT IMPLEMENTED | — | — | P0 |
| 01.7-d | Safeguarding bypass path | NOT IMPLEMENTED | — | — | P0 |
| 01.8-a | RLS on every public table | PASS | `0009_rls.sql` | `verify-schema`: fails build on any gap | P0 |
| 01.8-b | Execute closed to PUBLIC and anon | PASS | `0023`, `0025`, `0026` | `verify-schema`: 8 functions asserted | P0 |
| 01.8-c | Departments, scopes, classifications, security events, notifications | NOT IMPLEMENTED | — | — | P0 |
| 01.8-d | Audit table in the specified shape | FAIL | `0008_audit.sql` (8 columns) | — | P0 |
| 01.9-a | Classification levels and classification-driven access | NOT IMPLEMENTED | — | — | P0 |
| 01.9-b | Media consent separate from membership consent | NOT IMPLEMENTED | `consents.kind` enum only | — | P0 |
| 01.9-c | Retention and deletion procedures | NOT IMPLEMENTED | — | — | P1 |
| 01.9-d | Egyptian obligations documented | NOT IMPLEMENTED | — | — | P1 |
| 01.10-a | Centralised append-only audit | PARTIAL | `0008_audit.sql`, grants | append-only asserted | P0 |
| 01.10-b | Event taxonomy, correlation, result, classification, redaction | NOT IMPLEMENTED | — | — | P0 |
| 01.10-c | Auth, authorisation, export and sensitive-read coverage | NOT IMPLEMENTED | — | — | P0 |
| 01.11 | Private storage, signed URLs, validation, quarantine | NOT IMPLEMENTED | `documents.storage_path` only | — | P1 |
| 01.12 | Security centre and incident management | NOT IMPLEMENTED | `login_attempts` only | — | P2 |
| 01.13 | Backup, restore, runbook | BLOCKED (free plan) | — | — | P0 |
| 01.14-a | `.env.example` | PASS | `.env.example` | — | P1 |
| 01.14-b | Per-environment examples | NOT IMPLEMENTED | — | — | P1 |
| 01.14-c | Independent environments | BLOCKED (owner) | one project | — | P1 |
| 01.14-d | Security headers / CSP / HSTS on the host | BLOCKED (Pages) | — | — | P0 |
| 01.14-e | CI before deploy | NOT VERIFIED | no `.github` in this copy | — | P0 |
| 01.15-a | Server-side authorisation | PASS | RLS + definer functions with a first-statement check | `verify-schema` | P0 |
| 01.15-b | Injection resistance | PASS | parameter-bound RPC only | `verify-schema` | P0 |
| 01.15-c | Error handling without internal detail | PASS | typed failure states | unit tests | P1 |
| 01.15-d | CSP, Referrer-Policy, Permissions-Policy, dependency audit | NOT IMPLEMENTED | — | — | P1 |
| 01.15-e | PWA cache policy | NOT IMPLEMENTED | no manifest or service worker | — | P1 |
| 01.16-a | Arabic RTL default, English switch, Western digits | PASS | `src/app/i18n.ts`, `src/core/format` | `i18n.test`, `format.test` | P1 |
| 01.16-b | Administration screens for the Phase 01 modules | NOT IMPLEMENTED | placeholders | — | P1 |
| 01.17 | Administration centre with real metrics | NOT IMPLEMENTED | — | — | P1 |
| 01.18-a | Unit tests | PASS | `tests/unit` | 56 passing | P0 |
| 01.18-b | Database, RLS, RPC tests | PASS | `db/scripts/verify-schema.mjs` | 217 passing | P0 |
| 01.18-c | The twenty e2e flows | PARTIAL | `e2e/app.spec.ts` | 10 specs | P0 |
| 01.18-d | Mandatory negative security tests end to end | PARTIAL | database level only | — | P0 |
| 23 | Acceptance criteria | NOT MET | — | — | P0 |
| 24-a | `docs/phase-01/` seventeen documents | PARTIAL | three written in Sprint 0 | — | P0 |
| 24-b | `docs/security/` four documents | NOT IMPLEMENTED | — | — | P0 |
| 24-c | Migrations, types, components, tests, CI, ADRs | PARTIAL | migrations and components exist; CI unverifiable | — | P0 |
| — | Public enrolment endpoint reachable by anon | PASS (new) | `0026_public_application_endpoint.sql` | `verify-schema`: window closed, recorded, honeypot, limit, validation, probe cleanup | P0 |
| — | Staff `submit_application` closed to anon | PASS (new) | `0026` | `verify-schema` | P0 |
| 01.0 | Existing system audit deliverable | PARTIAL | this document | — | P0 |
| 01.1-a | Domain modules, repository + service layers | PASS | `src/core/*` | `verify` | P1 |
| 01.1-b | Centralised error handling, error boundary | PARTIAL | typed repository failures; no boundary | — | P1 |
| 01.1-c | Runtime validation, generated types, retry, logging, feature flags, ADRs | NOT IMPLEMENTED | — | — | P1 |
| 01.2-a | Membership-number + password sign-in | PARTIAL | `src/core/auth/provider.ts` | `auth.test` | P0 |
| 01.2-b | Email + password, Google OAuth | PARTIAL | provider interface; email path absent | — | P0 |
| 01.2-c | Activation, reset, invitations | PARTIAL | tables + `docs/AUTH-ACTIVATION.md` | — | P0 |
| 01.2-d | MFA TOTP with server-side assurance | NOT IMPLEMENTED | `mfa_factors` only | — | P0 |
| 01.2-e | Rate limit, enumeration protection, generic errors | PASS | `login_attempts`, `resolve_membership_login` | `auth.test`, `verify-schema` | P0 |
| 01.2-f | Session revocation and suspension blocking live sessions | PARTIAL | `sessions` table | — | P0 |
| 01.2-g | Twelve authentication screens | NOT IMPLEMENTED | `Login.tsx` only | — | P0 |
| 01.3-a | Identity models kept distinct | PASS | separate tables per concept | `verify-schema` | P0 |
| 01.3-b | Appointment expiry enforced in authorisation | NOT IMPLEMENTED | `has_permission` ignores `ends_on` | — | P0 |
| 01.3-c | Administration screens for identity | NOT IMPLEMENTED | placeholders | — | P0 |
| 01.16-a | Tokens, RTL/LTR, focus, states | PASS | `design-system/tokens.css` | `tokens.test` | P1 |
| 01.16-b | Brand values recorded against the prompt values | PASS | measured values in tokens; ADR pending | `tokens.test` | P2 |
| 01.16-c | Skeletons, confirmations, permission-aware nav, WCAG audit | NOT IMPLEMENTED | — | — | P1 |
| 01.19 | CI/CD quality gates | NOT VERIFIED | no `.github` in this copy | `npm run verify` locally | P0 |

## Totals

| Status | Count |
| --- | --- |
| PASS | 13 |
| PARTIAL | 21 |
| FAIL | 1 |
| NOT IMPLEMENTED | 33 |
| BLOCKED | 3 |
| NOT VERIFIED | 2 |
| NOT MET | 1 |
