# Phase 01 — Implementation Plan

**Date:** 2026-12-26 · **Basis:** `INITIAL_AUDIT.md` (commit `85bd681`) · **Status:** Sprint 0 complete

Decisions already taken by the owner and treated as fixed inputs below:

1. The fifteen position codes and their Arabic/English titles are official (2026-12-26).
2. The RACI matrix itself has not been supplied. The engine is built; no assignment is invented.
3. Brand colours are the measured values from the brand files (`#0C5158`, `#FBC854`, `#E5DDD5`),
   not the values in the prompt. Recorded as an ADR.
4. Hosting does not move. The GitHub Pages header gap is documented with a Cloudflare Pages /
   Vercel comparison and the decision is the owner's.
5. No paid service is bought by this agent. The free-plan backup gap gets a manual export and a
   restore runbook.
6. Sign-in design: username = membership number; a one-time activation code (7-day default, hashed
   at rest, revocable, re-issuable) that is **not** a password; the member sets their own password at
   activation; no accounts for ages 4–10 (the guardian holds the account, the age floor derives from
   the stage, not a constant); email + password for administrators; Google for adults.
7. Activation code delivery is `printed_slip` — a batch generation screen producing a one-time PDF
   that is never stored; raw codes exist only in memory at generation; `issued`/`used`/`expired`/
   `revoked` states; a "new code" control per member with an audit entry.

---

## Sprint order

Each sprint ends with: `npm run verify` green (tsc, unit, database checks, seed, build, bundle
guard), the documents it changes updated, and a report in the owner's format with evidence per
requirement.

### Sprint 1 — The Phase 01 layer (P0)

| # | Work | Depends on | Evidence of done |
| --- | --- | --- | --- |
| 1.1 | Seed the fifteen position codes with both titles, `is_defined = true`, level and reporting line; four departments; nine scopes as data | — | Migration + seed + a database check asserting 15 defined codes and 4 departments |
| 1.2 | `departments`, `access_scopes`, `data_classifications` tables with RLS and policies | 1.1 | Checks: RLS on, classification required on restricted tables |
| 1.3 | Separate technical administration roles from leadership roles; no automatic reach into safeguarding or medical records | 1.2 | Check: a technical admin is refused on `safeguarding_incidents` and `member_health` |
| 1.4 | Rebuild `audit_log` into the specified event shape (additive migration; keep the old columns) | 1.2 | Checks: event fields present, append-only, authorisation changes write a row |
| 1.5 | Audit triggers for role, permission, delegation and appointment changes | 1.4 | Checks: each write produces exactly one audit row |

### Sprint 2 — Authentication and activation (P0)

| # | Work | Depends on | Evidence of done |
| --- | --- | --- | --- |
| 2.1 | Activation codes: table with `hash`, `delivery_method`, `state`, `expires_at`, `issued_by`; hashing with a slow KDF and constant-time comparison | 1.4 | Checks: plaintext never stored, reuse refused, expired refused, revoked refused, re-issue revokes the previous |
| 2.2 | `/activate` public screen: membership number + code + own password | 2.1 | e2e: activation succeeds once, fails the second time, fails after expiry |
| 2.3 | Batch code generation screen and the one-time print sheet (PDF, RTL, legible in black and white) | 2.1 | Screenshot + e2e asserting the PDF is offered once and the codes are not retrievable afterwards |
| 2.4 | Age floor derived from the stage band: no member account under 10 | 2.1 | Check: creating a member account for a stage whose `min_age` < 10 is refused |
| 2.5 | Sign-in hardening: rate limit, temporary lock, every attempt logged, byte-identical failure messages | 2.1 | Checks + e2e |

### Sprint 3 — Workflow and approval engine (P0)

| # | Work | Depends on | Evidence of done |
| --- | --- | --- | --- |
| 3.1 | `workflow_definitions` / `workflow_versions` / `workflow_steps` with versioned publication | 1.4 | Checks: one published version per definition, immutability of a published version |
| 3.2 | `workflow_instances` / `workflow_actions` with transactional transitions, idempotency keys and concurrent-approval protection | 3.1 | Checks: double submit is idempotent, two simultaneous approvals cannot both succeed |
| 3.3 | The activity approval chain as data (PQC → SFH → USC/LOC → FIN → DGSL → GSL), final authority configurable | 3.2 | A test drives one activity through the chain and refuses a skip |
| 3.4 | Segregation of duties: requester ≠ approver ≠ executor for sensitive transactions | 3.2 | Checks: self-approval refused at every step |
| 3.5 | Safeguarding exception: an independent reporting path that no approval can block | 3.2 | Check: a safeguarding report is recorded with every workflow step bypassed |

### Sprint 4 — RACI engine (P1, data-blocked)

Build the engine, validation (exactly one accountable per task), versions, effective dates,
substitution, conflict detection, CSV/Excel import and export, and the dashboards. Status stays
**NOT IMPLEMENTED — data missing** until the owner supplies the matrix; nothing is seeded.

### Sprint 5 — Privacy, storage, monitoring (P1)

Classification-driven access, export and retention; media consent separate from membership consent;
private buckets with signed URLs, type and size validation, quarantine; the security centre with
severity, status, reviewer and timeline; `docs/security/*` (threat model, incident runbook, backup
runbook, retention policy).

### Sprint 6 — Administration centre and the permission UI (P1)

The seventeen-entry navigation with working screens: role management, permission catalogue,
role-permission matrix, user-level assignment, scope assignment, delegation, effective permission
viewer, change history, access simulation and decision explanation. Overview metrics come only from
real sources; a metric with no source is not drawn.

### Sprint 7 — Quality, environments, release gate (P0)

The twenty e2e flows and the mandatory negative tests; environment examples for development,
staging and production; the ASVS L2 checklist with a status per control; the traceability matrix
completed with test evidence; the final GO / CONDITIONAL GO / NO GO review.

---

## Open decisions that block work

| # | Decision | Blocks |
| --- | --- | --- |
| D1 | The RACI matrix content | Sprint 4 (engine builds without it) |
| D2 | Hosting: stay on Pages with the header gap, or move to Cloudflare Pages / Vercel | CSP, HSTS, `frame-ancestors` (Sprint 7) |
| D3 | Backup: manual export only, or a paid plan | 01.13 acceptance |
| D4 | Egyptian data-protection retention periods (legal review) | 01.9 retention rules |
| D5 | Whether the safeguarding exception path needs an external reporting address | 3.5 |
