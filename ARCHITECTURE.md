# ARCHITECTURE.md — ALPHA SCOUTS OS (ASOS)

**Stage:** 0 — design baseline, kept as the record of the choices it made. **The implementation does not follow
the stack below.** The application is a Vite + React single-page build with a hash router, and Supabase
(Postgres, Auth, Edge Functions) instead of Next.js; the server logic lives in PL/pgSQL migrations under
`supabase/migrations` (highest `0308` at the time of writing) instead of Drizzle, and the section numbers and
module directories below describe the design, not the tree. Read this file for the reasoning and `src/` with
`supabase/` for what is actually there.
**Version:** 0.1 — 2026-12-26
Every choice marked *(assumed)* has an ADR in `DECISIONS.md` and is reversible at low cost until the corresponding stage begins.

---

## 1. Design stance

One organization, one application, one database, one deploy. The system is a **modular monolith**: a single deployable web application whose code is divided into modules with explicit boundaries (each module owns its tables, its server services, its routes and its permissions), so a module can later be extracted if scale ever demands it, without ever being a separate application.

Why not microservices: at 5,000 members the entire dataset is small (single-digit gigabytes including documents), traffic is spiky but modest, and the organization has no operations team. Microservices would multiply cost, deployment complexity and failure modes for no gain — a direct violation of the minimum-cost requirement.

---

## 2. Stack

| Layer | Choice | Notes |
|---|---|---|
| Language | TypeScript (strict) | One language across server and client |
| Framework | Next.js (App Router, React Server Components) | SSR for fast first paint on phones, server actions for mutations, one deployable |
| Styling | Tailwind CSS with logical properties | RTL via `dir` + logical utilities (`ms-`, `me-`, `ps-`, `pe-`) |
| UI kit | Headless primitives (Radix-style) + project design tokens | No vendor lock-in; full control of RTL and dark mode |
| Database | PostgreSQL 16 | Relational integrity, transactions, row-level security available, generous free tiers |
| ORM / migrations | Drizzle ORM + SQL migrations | Typed schema, explicit SQL, no hidden queries |
| Auth | Own credential auth: Argon2id hashes, server-side sessions in the database, HTTP-only cookies | No third-party identity SaaS (cost, data residency) |
| Validation | Zod schemas shared between client and server | One source of truth for input rules |
| i18n | Message catalogues (JSON) + locale routing (`/ar`, `/en`) | Arabic default, RTL by default |
| PDF | Server-side HTML→PDF renderer with an Arabic-shaping-capable font | Certificates and reports |
| Files | S3-compatible object storage with signed URLs | Provider decision pending (`BLOCKERS.md` B-04) |
| Tests | Vitest (unit/integration), Playwright (end-to-end) | Real database, not mocks, for money and permissions |
| CI | GitHub Actions (once the repository exists) | Typecheck, lint, migrate, test, build |
| PWA | Web manifest + custom service worker | Offline shell, installable |

*(assumed)* Rationale for each choice is in `DECISIONS.md` ADR-001 through ADR-016.

---

## 3. Runtime topology

```
Browser (PWA, RTL/LTR)
   │  HTTPS
   ▼
Edge/CDN  ── static assets, cached pages
   │
   ▼
Next.js application (server components + server actions)
   │            │                 │
   │            │                 └── Object storage (documents, photos, generated PDFs) via signed URLs
   │            └── PostgreSQL (single primary, connection pooled)
   └── Session store (inside PostgreSQL: sessions table)
```

No background worker in v1. Scheduled work that is genuinely needed (subscription reminders, activity reminders) is implemented as a scheduled function on the hosting platform, or omitted until a provider is chosen. Anything that would need a paid queue is not part of v1.

---

## 4. Module map and boundaries

```
src/
  app/[locale]/            route segments per portal and module
    (admin)/               Administration portal
    (leader)/              Leader portal
    (member)/              Member portal
    (parent)/              Parent portal
    login/ apply/          public auth and enrollment
  modules/
    m01-org/               schema, service, permissions, ui, tests
    m02-members/
    ...                    one directory per module, same internal shape
  core/
    auth/                  sessions, password hashing, MFA, invitation
    rbac/                  roles, permissions, scopes, guards
    i18n/                  locale resolution, direction, formatting
    money/                 EGP minor units, arithmetic, formatting
    time/                  Cairo timezone helpers, day boundaries
    audit/                 audit writer
    storage/               signed URL abstraction
    db/                    connection, migrations runner
    ui/                    design tokens, primitives
```

**Module boundary rules**

1. A module reads another module's data only through that module's exported service functions, never by reaching into its tables.
2. Cross-module writes happen through the owning module (e.g. M09 asks M13 to create a fee; M13 owns the invoice).
3. Every module exports a `permissions.ts` describing its actions and the roles allowed.
4. Every module has an `events.ts` listing the audit events it emits.
5. Deleting a module must be possible without touching another module's schema.

---

## 5. Data model (baseline)

Naming: `snake_case`, plural tables, `id` as UUID v7 (time-ordered), `created_at`/`updated_at` timestamptz, soft delete only where the domain needs history (never for money).

**Identity & access**
- `users` (id, email/phone, password_hash, status, locale, last_login_at, mfa_secret_enc)
- `sessions` (id, user_id, token_hash, ip, user_agent, expires_at, revoked_at)
- `roles`, `permissions`, `role_permissions`, `user_roles` (with scope: org / sector / unit)
- `invitations` (token_hash, email/phone, role, expires_at, accepted_at)
- `audit_log` (actor_user_id, action, entity_type, entity_id, before jsonb, after jsonb, ip, created_at) — append-only

**Organization**
- `organizations` (name_ar, name_en, logo_asset_id, timezone, currency, default_locale)
- `sectors`, `units` (sector_id, stage_id, gender, capacity, leader_user_id, year_id)
- `patrols` (unit_id, name)
- `scout_years` (label, starts_on, ends_on, is_current)
- `stages` (gender, name_ar, name_en, min_age, max_age, sort_order)

**People**
- `members` (scout_code unique, first_name_ar/en, family_name_ar/en, gender, birth_date, stage_id, unit_id, status, joined_on, photo_asset_id, national_id_enc, school)
- `guardians` (user_id nullable, name, phone, email, relation)
- `member_guardians` (member_id, guardian_id, relation, is_primary)
- `member_status_history` (member_id, from_status, to_status, reason, actor, at)

**Programme**
- `badges` (stage_id, name_ar/en, requirements jsonb, sort_order)
- `member_badges` (member_id, badge_id, status, evidence, awarded_by, awarded_at, revoked_at, revoke_reason)
- `advancements` (member_id, from_stage, to_stage, effective_on, actor, reason)
- `meetings` (unit_id, date, starts_at, ends_at, place, topic)
- `attendance` (meeting_id, member_id, state, reason, recorded_by, recorded_at, corrected_from)
- `activities` (type, title_ar/en, starts_at, ends_at, place, capacity, cost_minor, status, responsible_user_id)
- `activity_registrations` (activity_id, member_id, state, consent_id, fee_invoice_id)
- `consents` (member_id, activity_id nullable, text_version, granted_by_guardian_id, granted_at, ip)
- `service_hours` (member_id, activity_id, hours, supervisor, verified_by, verified_at)

**Money (all amounts integer minor units, EGP piastres)**
- `invoices` (member_id, year_id, kind, amount_minor, status, due_on)
- `invoice_lines` (invoice_id, description, amount_minor, discount_reason, approved_by)
- `payments` (invoice_id, amount_minor, method, reference, received_by, received_at, receipt_no)
- `receipts` (year_id, serial, payment_id, issued_at) — serial unique per year
- `expense_claims` (activity_id nullable, claimant, category, amount_minor, evidence_asset_id, status, approved_by)
- `ledger_entries` (account, direction, amount_minor, source_type, source_id, period_id)
- `budgets` (activity_id nullable, period_id, category, amount_minor, approved_by)

**Operations**
- `inventory_items`, `inventory_movements` (item_id, delta, reason, actor, at)
- `equipment_loans` (item_id, member_id, due_on, returned_at, condition, charge_invoice_id)
- `health_records` (member_id, allergies_enc, conditions_enc, medication_enc, emergency_contact_enc, updated_by)
- `incidents` (member_id nullable, activity_id, severity, description, action_taken, guardian_notified_at, reported_by)
- `transport_plans`, `seat_assignments`, `pickup_authorisations`
- `assets` (storage_key, mime, bytes, sha256, uploaded_by, owner_type, owner_id)
- `documents` (member_id, kind, asset_id, expires_on, retention_until)
- `announcements`, `announcement_reads`
- `threads`, `messages` (scope_type, scope_id, body, author, read_by)
- `notifications` (user_id, kind, payload jsonb, read_at) — in-app only in v1

**Key indexes**: `members(unit_id, status)`, `members(scout_code)` unique, `attendance(meeting_id, member_id)` unique, `attendance(member_id, recorded_at)`, `invoices(member_id, status)`, `audit_log(entity_type, entity_id, created_at)`, trigram index on member name for search, `messages(thread_id, created_at)`.

**Integrity rules enforced in the database, not only in code**: unique scout code, unique attendance per member per meeting, receipt serial unique per year, non-negative stock (checked by trigger), `amount_minor >= 0` where the domain requires it, foreign keys everywhere, `CHECK` on enum-like statuses.

---

## 6. Authorization design (rule 14)

Three layers, all on the server:

1. **Authentication** — session cookie → `sessions` row → user; expired or revoked sessions are rejected at the edge of every request.
2. **Permission** — `can(user, permission, scope)` for every server action and route. A page that renders a button the user may not use is a bug even if the button is disabled; the action itself must refuse.
3. **Data scope** — the query is filtered by the actor's scope: organization, sector, unit, self, or own-children. Scope is applied in the data layer through a mandatory scope argument, so a forgotten filter fails closed rather than leaking data.

Enforcement pattern: every server action starts with `const ctx = await requirePermission('m07.attendance.record', { unitId })`, which throws a typed authorization error that the UI renders as a clear refusal (not a crash).

Privilege escalation paths are tested explicitly: leader→other unit, parent→other child, member→own finance, admin→audit deletion (must be impossible).

---

## 7. Localisation and direction

- Locale is part of the URL (`/ar/...`, `/en/...`); `/` redirects to `/ar`.
- `<html lang dir>` is set server-side; Arabic is `rtl` and is the default for every unauthenticated entry point.
- Layout uses CSS logical properties only. No `left`/`right` in layout code; directional icons are mirrored where the meaning is directional.
- Numbers: Arabic-Indic digits are *not* forced; the choice is a single formatting switch per locale so it can be changed in one place *(assumed: Western digits in Arabic UI, which is common in Egyptian administrative software — reversible)*.
- Dates: `ar-EG` formatting with Cairo timezone; Gregorian calendar as primary *(assumed)*; a Hijri secondary display is a possible later addition.
- All strings in `messages/ar.json` and `messages/en.json`; a missing key fails the build rather than rendering the key.
- Arabic visual QA is mandatory on every screen: letter joining, diacritics, mixed-direction strings (codes, phone numbers, English terms), and table alignment.

---

## 8. Money and time rules

- **Money**: integer minor units (piastres) everywhere — database, API, business logic. Formatting happens at the edge only. No floating point arithmetic on money, ever. Rounding rules are explicit and tested.
- **Time**: all timestamps `timestamptz` in UTC. Business dates (attendance date, due date, membership year boundary) are `date` values interpreted in Africa/Cairo. A helper module is the only place that converts; server-local time is never used.
- DST: Egypt observes DST; tests cover the transition dates.

---

## 9. PWA and offline behaviour

- Installable manifest with Arabic and English names, icons, theme colours for light and dark.
- Service worker caches the app shell and static assets; navigations fall back to an offline page.
- **No offline data writes in v1.** Attendance in a hall with no signal is a real risk and is recorded as a known limitation (B-11); a later stage may add a queued-draft mechanism with conflict resolution, but only with an explicit owner decision.
- No sensitive API responses are cached by the service worker.

---

## 10. Deployment options and cost

The provider is not yet chosen (`BLOCKERS.md` B-02, B-03). The three credible free-tier shapes, with the trade-offs that matter here:

| Option | Shape | Free-tier reality | Trade-off |
|---|---|---|---|
| **A. Managed platform + managed Postgres** (e.g. a Next.js host with a free Postgres tier) | App and DB separate | Free app tier sleeps or is rate-limited; free Postgres tiers are small and may expire | Simplest to operate; sleeping instances make check-in slow at the start of a meeting |
| **B. Edge platform with serverless SQL** (e.g. Cloudflare Pages/Workers + D1) | App and DB on the edge | Generous free request and storage quotas | Serverless SQL has fewer Postgres features (no full row-level security); ORM support differs; migration effort if changed later |
| **C. Single small VPS** | Everything on one box | Not free; ~$5–10/month | Full control and no cold starts, but it is a paid service requiring approval, plus patching responsibility |

**Recommendation** (to be decided by the owner): option A for launch — it keeps PostgreSQL, keeps the code portable, and costs nothing at 300–500 members. Option C becomes attractive only if cold-start latency at meeting times proves unacceptable. Option B is the cheapest at 5,000 members but constrains the database design now.

**Stable URL** (rule 12): the production URL is fixed before first deploy and never changes; preview environments use separate hostnames.

**Environments**: `local` (developer machine), `staging` (synthetic data only, password-protected), `production`. Production data never leaves production; staging never holds real member data (rule 8).

---

## 11. Backup, restore, and data protection

- Automated daily database backup retained 30 days (provider feature where available); a weekly logical dump stored in object storage with encryption.
- **Restore is tested**, not assumed: a restore drill into a clean database is part of the stage that first deploys.
- Documents are backed up by the storage provider's own redundancy plus a monthly mirror.
- Retention: withdrawn members' data is retained per policy, then anonymised; finance records are retained per Egyptian accounting practice *(assumed 5 years — needs confirmation)*.

---

### 11a. Media storage: two copies, and what that costs

Every published picture exists twice: the original in the private bucket and the approved copy in the public
bucket. That is deliberate — an unpublish must be able to take the public file down without destroying the
only copy the organisation has — but it doubles the space a picture occupies.

The free plan allows **1 GB of file storage and 5 GB of egress** (`supabase.com/pricing`, read 2026-12-26).
At the 5 MB per-file limit the screens enforce, that is roughly 200 pictures stored twice, or about 100
published pictures, before the plan is full. The five pictures the organisation has today use a negligible
part of it; the limit becomes real at a few hundred.

So, before the gallery grows past a couple of hundred pictures, one of these has to be decided:

| Option | What it costs | What it changes |
|---|---|---|
| Stay on the free plan and prune | nothing | withdrawn pictures must be deleted from both buckets after a retention window, which means a scheduled job and a decision about how long a withdrawn picture is kept |
| Move to the paid plan | $25/month, 100 GB | nothing in the product; the limit stops being the constraint |
| Serve the public copy from somewhere else | depends on the provider | a second storage provider, and the publish step writes to two places |

Until one is chosen, the rule is: **do not delete the original**, and keep the per-file limit where it is.

**Where publishing happens.** Publishing and withdrawing a picture run in one edge function, `media-publish`, not
in the browser. Copying a file between buckets and updating a row is a transaction across two systems, and a
browser cannot make one: every sequence it runs has a moment in the middle where a copy exists without a row or a
row without a copy, and each review of that design found another way to fail halfway. The function checks the
caller's permission with the caller's own token, reads the original, writes the copy straight to its final path,
and only then updates the row — undoing its own half if the row refuses. Withdrawing deletes the copy, confirms it
is gone, and marks the row; if the row update fails, the copy is written back from the original, which is the
reason the original is never deleted.

Two rules the server enforces, not the screen:

| Rule | How |
|---|---|
| A client may add to the private bucket and may not delete from it | no DELETE policy on `media-private` for any client role |
| Nobody may list the public bucket | no SELECT policy on `media-public` for `anon`; the bucket is public, so a URL still serves the file |

## 12. Scaling path to 5,000 members

- Data volume at 5,000 members: ~5,000 member rows, ~150,000 attendance rows per year, ~50,000 finance rows over five years, tens of gigabytes of documents. This is small for PostgreSQL.
- The bottlenecks will be query shape and PDF generation, not storage. Mitigations already in the design: indexed list queries with server-side pagination, no N+1 in list screens, generated PDFs cached as assets rather than regenerated on every view, and heavy reports run on demand with a progress state.
- Connection pooling is required from day one (serverless functions open many connections).
- If growth exceeds expectations: read replicas and a background worker for PDF/report generation are the first additions, both without changing the application architecture.

---

## 13. Testing strategy

| Layer | Tool | What must be covered |
|---|---|---|
| Unit | Vitest | Money arithmetic, date/Cairo boundaries, eligibility rules, permission predicates |
| Integration | Vitest + real PostgreSQL | Migrations apply cleanly, constraints reject bad data, service functions, invoice/payment invariants, scope filtering |
| Authorization | Vitest | A matrix test per module: every role × every action, expecting allow or deny |
| End-to-end | Playwright | Login in Arabic RTL, check-in flow on a phone viewport, guardian sees only own children, admin creates a member, certificate generation |
| Visual | Playwright screenshots | Arabic shaping, dark mode, 360 px layout |
| Accessibility | Automated audit + manual keyboard pass | Focus order, labels, contrast |

A module's status in `IMPLEMENTATION_STATUS.md` cites its test names.

---

## 14. Known architectural risks

1. **Provider choice is unresolved** and it constrains the database layer (option B would change the ORM and the SQL surface). Mitigation: keep database access behind module services so a provider swap touches one layer.
2. **Cold starts** on free tiers could make check-in slow exactly when a meeting starts. Mitigation: pre-warm policy, or a paid small instance if the owner accepts the cost.
3. **Arabic PDF generation** is the most likely source of visual defects. Mitigation: an early technical spike in the certificates stage, verified visually.
4. **Sensitive data of minors** raises the security bar above a typical internal tool. Mitigation: `SECURITY.md` controls, field-level encryption, strict scope tests.
5. **No offline writes** may collide with real camp conditions. Mitigation: documented limitation, explicit owner decision before building it.
