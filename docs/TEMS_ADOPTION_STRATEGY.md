# ASOS-STR-001 — Approved TEMS Strategic Adoption Framework

Version 1.0 | Owner approval: 2026-12-26 (Africa/Cairo).
Status: approved strategic policy; not an implementation or production acceptance certificate.
Authority: AGENTS.md remains the constitution. This document adds owner-approved operating policy without relaxing any constitutional rule.

## Binding decisions

| ID | Policy | Acceptance evidence |
|---|---|---|
| SD-001 | One central, versioned configuration engine; extend Alpha Control Center. | Authorized no-code editing of supported settings, validation, impact review, publish, audit and rollback; security invariants cannot be edited arbitrarily. |
| SD-002 | Annual operational plan is the primary operating reference. | Trace objectives to programmes, initiatives, meetings, tasks, budget, RACI, KPI and completion evidence; approved exceptions are recorded. |
| SD-003 | RACI defines accountability, not authorization. | Exactly one A and at least one R for each governed task; independently enforce RBAC, scopes, RLS and separation of duties. |
| SD-004 | Reject traditional academic exams and grading as the principal scouting assessment model. | No academic ranking or school-style grading engine; limited knowledge checks may support competencies. |
| SD-005 | Competency-based scout assessment. | Approved stage-specific criteria, qualified assessors, practical evidence, progression and badges; no automatic promotion or public child rankings. |
| SD-006 | Extend existing engines before building new ones. | Inventory actual capabilities and document reuse, integration or extension; new engine requires architectural justification and approval. |
| SD-007 | Stability before expansion. | Phase 00 evidence and explicit owner acceptance of verified scope before feature expansion; no passing claims for unexecuted tests. |

## Adoption and maturity

TEMS is an operational benchmark, not an architectural template, dependency or permission model. Do not copy code without rights, branding, real data or client-only security. Preserve existing 24-module requirements, one application, four portals, stable URL, original logo, Arabic RTL and English LTR, EGP and Cairo time; no AI inside app and no paid service without approval.

Decisions: ADOPT (concept), ADAPT (scout context), EXTEND (existing foundation), KEEP (verified implementation), NEW (independent scout requirement), DEFER, REJECT.
Record maturity independently: L0 absent, L1 designed, L2 schema, L3 partial, L4 functionally complete, L5 tested, L6 production verified. Never infer completion from a route or table.

## Capability matrix (grouped; no new modules authorized)

| Domain | ADOPT / ADAPT | EXTEND / KEEP candidates | NEW / DEFER / REJECT |
|---|---|---|---|
| Governance & CRM | annual plan, objectives, alumni, unit scope | organization, membership, appointments, RACI, identity, permissions, audit, approvals | reject RACI-based automatic grants |
| Planning & scheduling | meetings, conflict checks, resource booking, volunteer workload, qualified substitutes, supervision | existing meetings/activities/tasks | reject school timetable assumptions |
| Adults & programme | practical assessments, meeting plans, compliance, life skills, knowledge checks | curricula, skills, badges, progression, leadership evaluations | succession planning; reject academic grades/exams |
| Quality | visits, observation, monitoring, evaluation | KPI and reporting foundations | CAPA |
| Safeguarding & activities | age-appropriate field practice | consents, safeguarding incidents, media consent, activities, community service | risk assessment, emergency plans, restricted medical records, qualified supervision, transport, youth councils |
| Finance & logistics | reporting/export, fee workflows | accounts, budgets, transactions, inventory, equipment | uniform tracking; defer school payroll |
| Shared services | nested navigation, import/export, PDF/Word templates, unsaved changes protection, monitoring | config, permissions, audit, notifications, versioning, user preferences | defer offline sync pending safety design |

These are design directions, not assertions that each TEMS feature is fully verified. The original row-level adoption matrix was not available; this is an approved policy derived from the reconstructed review. Detailed classification, dependencies, owners and acceptance criteria must be validated before implementation.

## Architecture alignment

Group capabilities into twelve domains: Organization & CRM; Operational Planning; Scheduling & Resources; Adults in Scouting; Scout Programme; Activities & Camps; Quality Management; Safe from Harm; Finance; Logistics; Communications; Business Intelligence. These are logical groupings of the existing 24 modules, not replacement modules or independent applications.

Current evidence: migrations 0005 (programme), 0006 (finance), 0007 (operations), 0028 (RACI), 0043–0045 (configuration), and src/app/portals.ts. Configuration.tsx currently targets activity/activity_types. Leader/member/parent menus do not yet provide completed operational features. Schema foundations do not establish production readiness.

## Roadmap and gates

0 Stability: verify BUG-001–074 individually and record status/evidence; run unit, integration, E2E, RLS, auth, data integrity, performance, backup/restore and production verification.
1 Governance and Control Center.
2 Safeguarding and Membership.
3 Annual Operational Planning and RACI.
4 Scheduling and Resources.
5 Scout Programme and Competencies.
6 Activities and Camps.
7 Finance and Logistics.
8 Quality and Evaluation.
9 Integrated Reporting and Portals.

Every phase requires dependencies, scope, acceptance criteria, regression evidence and owner acceptance. Safety controls must precede any activity involving real children.

## Phase 00 evidence and blockers

GitHub Actions run 52008240702, commit 0431c34daf2ca2a1ddd9d8fd41f47ab05967acb1: successful Verify, 16 Vitest files, 417 database checks passed, 32 Playwright cases passed, Pages build and deploy succeeded. E2E suite is isolated and unconfigured; it does not demonstrate real-account sign-in or live RLS isolation. Owner's manual checklist is not independent evidence. BUG-001–074 traceability, live auth and role isolation, MFA, backup restore, measured performance and authenticated smoke checks remain unverified in this review. No new feature work until the gate is satisfied. Public repository versus constitution's private repository requirement remains a governance issue to verify/resolve; do not change hosting or visibility without explicit authorization.

## References

- https://github.com/elmnshawywork-glitch/TEMS_system/blob/main/index.html
- https://github.com/mostafaatteef-eng/alpha-scouts-os/actions/runs/52008240702
- https://www.scout.org/
- https://owasp.org/projects/asvs/
- https://supabase.com/docs/guides/database/postgres/row-level-security

No application code, database schema, data, permissions, secrets or deployment settings are changed by this policy.
