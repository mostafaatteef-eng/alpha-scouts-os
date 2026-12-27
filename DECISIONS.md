# DECISIONS.md — ALPHA SCOUTS OS (ASOS)

## 2026-12-27 — health data is encrypted, and the key is not in the repository (0083)

**Decision (owner):** the four `_enc` columns on `member_health` hold ciphertext. Encryption is `pgcrypto`
(`pgp_sym_encrypt`), which ships with PostgreSQL and with Supabase.

**Where the key lives — and where it must not.** The first draft read it from `current_setting('app.enc_key')`. That is
a hole: a setting made at database or role level is readable by any session of that role, so
`select current_setting('app.enc_key')` would have handed the key to whoever asked. The key now sits in
`app.encryption_keys`, a table in the `app` schema with row level security enabled **and forced**, **no policy at all**,
and no grant to any client role. The only reader is `app.enc_key()`, a `security definer` function owned by the
migration's role. `authenticated` and `anon` hold no `select` on the table and no `execute` on the function, and the
application administrator is refused on the table as well.

**The deploy step:** one row, written once, **by the deploy agent** — not by the owner, not by the application, not by a
migration, and never in the repository. The agent generates 48 random bytes, runs
`insert into app.encryption_keys (id, key_material) values ('health', '<generated>');` once, and **does not print the
key in any report or log**. The row is verified with `node db/scripts/check-encryption-key.mjs`, which reads the
**length only** — never the value — and also proves no client role can reach the table or the function.

**What this protects against, and what it does not.** The key lives in the same database as the ciphertext, so this
encryption protects against **reading the rows through the interface** — an over-broad grant, a misconfigured policy, a
screen that should not have shown a field — and against anyone who gets a partial dump of `member_health` alone. It does
**not** protect against a **full database dump** taken together with the key row. That is accepted: the threat this
guards is a permission mistake in the product, not a total compromise of the database host. Saying it plainly here is
the point; a security claim that hides its boundary is worse than no claim.

**Reset and seed must not touch it.** `supabase db reset` drops and rebuilds the database, which destroys the key row
and with it every encrypted record — that is a property of a reset, not of this table, and it is why a reset is never
run against a project holding real records. `supabase/seed.sql` contains no `drop` and no `truncate`, and
`app.encryption_keys` is never seeded: a key that a seed file could recreate would be a key in the repository.

**Why not application-side encryption:** the product is a static site on GitHub Pages. Any key in the client is a
public key, so encryption in the browser protects nothing.

**Why it fails closed:** `app.enc_key()` raises when the setting is missing or shorter than 32 characters. There is no
`coalesce`, no `try/catch` that falls back to plain text, and no path that writes a row the database could never read
back. A column named `_enc` that holds plaintext is worse than an honest column, because the name tells every reader
the data is safe.

**The consequence that has to be said out loud:** **losing the key loses the data.** The ciphertext is not recoverable
without it, so any backup that holds these rows must be paired with a backup of the key kept somewhere else. A restore
without the key restores unreadable bytes.

**National ID:** not stored. The owner decided (same day) that no national ID is kept for now — no screen shows it and
no operation needs it. `members.national_id_enc` stays empty by policy; a future feature that needs it arrives with its
own permission (`members.view_national_id`) and its own migration.

**Verification:** the in-process database used by `db/scripts/verify-schema.mjs` loads pgcrypto as a contrib module, so
the checks read the stored bytes and prove they hold no plaintext, prove the round trip through the gated function, and
prove the fail-closed refusal. Nothing about the encryption is asserted only in production.


## 2026-12-27 — three product decisions that shape what is not built

| Decision | What it closes | What it means in the code |
|---|---|---|
| **Guardian consent is removed** | B-10, B-29 | No consent step in enrolment or event registration, no consent screen, no legal wording authored by us. `consents` stays in the schema, unused and undeleted. |
| **Documents are external links** | B-04 | An attachment is a URL with a description and a date. No bucket, no storage cost, no upload path. A link works for anyone holding it and the system cannot verify the file still exists. |
| **No public application form** | B-30, B-31 | Applications are entered at the office. `otp_delivery` stays `none`, the public window stays closed, and no verification code is sent. The queue, review and approval screens are the route that serves counter entry. |

The three were open blockers whose decision belonged to the owner, not to the implementation. Each one had a built part
that did not depend on it, and that part was kept.

Every reversible assumption made while building, per rule 17. Each entry: what was decided, why, what was rejected, what it costs to reverse, and whether the owner has confirmed it.

**Status legend:** `assumed` (made by the build team, awaiting review) · `confirmed` (owner agreed) · `superseded` (replaced by a later ADR).

Stage 0 decisions were all open. **ADR-021 to ADR-023 were made in stage 1**, and the palette is now confirmed by the owner.

---

### ADR-001 — Stack: Next.js + TypeScript
**Status:** assumed · 2026-12-26
**Decision:** Build the application as a Next.js (App Router) TypeScript monolith with React Server Components.
**Why:** One codebase covers server rendering, forms and PWA; it is the fastest path to a bilingual, RTL, mobile-first admin product with a small team; it deploys on the free tiers of several providers; and it can be built and tested entirely from a Linux environment without paid tooling.
**Rejected:** Laravel/PHP (excellent for CRUD, but a second language and a heavier hosting story on free tiers); Django (strong admin out of the box, but the four custom portals and RTL design would be hand-built anyway); separate React SPA + API (two deployables, more cost and more failure modes at this scale).
**Reversal cost:** Medium if changed before module M05; high after M10 (UI and services are already written). The data model survives any of these choices.

### ADR-002 — Database: PostgreSQL
**Status:** assumed · 2026-12-26
**Decision:** PostgreSQL as the only database, in production and in tests.
**Why:** Relational integrity for finance and membership, real transactions, row-level security as a defence in depth for rule 14, and free tiers that survive 5,000 members.
**Rejected:** MySQL (weaker constraint and JSON ergonomics here); SQLite for production (single-writer limits with concurrent leaders taking attendance); a serverless key-value store (finance needs joins and transactions).
**Reversal cost:** High after migrations exist. This is why it is decided before any schema is written.

### ADR-003 — ORM: Drizzle with SQL migrations
**Status:** assumed · 2026-12-26
**Decision:** Drizzle ORM, schema in TypeScript, migrations as reviewable SQL files.
**Why:** Typed queries without a black box; migrations are plain SQL that a database engineer can read and that survive an ORM change; better control of indexes and constraints, which this domain depends on.
**Rejected:** Prisma (heavier runtime, migration model less transparent for triggers and partial indexes); raw SQL everywhere (no type safety across 24 modules).
**Reversal cost:** Medium — confined to the data layer.

### ADR-004 — Authentication: first-party credential auth
**Status:** assumed · 2026-12-26
**Decision:** Own auth: Argon2id password hashing, server-side sessions stored in PostgreSQL, HTTP-only `Secure` `SameSite=Lax` cookies, TOTP MFA mandatory for administration and finance roles, invitation-based account creation.
**Why:** No per-user cost from an identity SaaS (the requirement is minimum operating cost); full control over the Arabic login experience; member and parent accounts are numerous and low-value to an attacker, while admin accounts are few and protected with MFA — a proportionate model.
**Rejected:** A hosted identity provider (free tiers cap monthly active users, which 1,000 accounts would approach); magic-link-only login (parents may not check email reliably; email sending also costs).
**Reversal cost:** Medium. Sessions and password hashes are isolated in `core/auth`, and a provider can be added later for social login without touching the domain.

### ADR-005 — Modular monolith, not microservices
**Status:** assumed · 2026-12-26
**Decision:** One deployable, 24 internal modules with enforced boundaries (see `ARCHITECTURE.md` §4).
**Why:** Minimum cost, minimum operational surface, single transaction boundary for money and attendance. Module boundaries keep the option to extract later.
**Rejected:** Microservices (cost and complexity with no benefit at 5,000 members); a single undifferentiated codebase (24 modules would become unmaintainable and permissions would leak).
**Reversal cost:** Low now, high later — which is why boundaries are enforced from the first module.

### ADR-006 — Localisation: locale in the URL, Arabic default, catalogue-based strings
**Status:** assumed · 2026-12-26
**Decision:** `/ar` and `/en` route prefixes; `/` redirects to `/ar`; every string in JSON catalogues; direction set on the server; CSS logical properties only.
**Why:** Shareable links per language, no flash of wrong direction, no missing-translation surprises in production, and a single place to audit Arabic copy.
**Rejected:** Client-only language switching (worse first paint, broken SSR for RTL); a translation SaaS (cost and another dependency).
**Reversal cost:** Low before UI work starts.

### ADR-007 — Arabic numerals in the interface
**Status:** assumed · 2026-12-26
**Decision:** Use Western digits (0–9) inside Arabic UI text and tables, formatted per `ar-EG` for separators; Arabic-Indic digits are not forced.
**Why:** Egyptian administrative and school software overwhelmingly uses Western digits; codes, phone numbers and amounts read correctly and consistently, and mixed-direction strings are far less error-prone.
**Rejected:** Arabic-Indic digits throughout (breaks code entry, confuses copy-paste into spreadsheets, and is not what the organization's existing sheets use).
**Reversal cost:** Very low — one formatting switch.

### ADR-008 — Money as integer piastres
**Status:** assumed · 2026-12-26
**Decision:** Store and compute money as integer minor units (piastres). Format at the edge with `Intl.NumberFormat('ar-EG', {currency:'EGP'})`.
**Why:** Floating point money produces wrong receipts; integer arithmetic is exact and testable.
**Rejected:** `decimal` in the database with float math in application code (mixed model invites bugs); storing strings (no arithmetic).
**Reversal cost:** Low if changed before M13; high afterwards.

### ADR-009 — Time: UTC storage, Cairo rendering, Cairo business dates
**Status:** assumed · 2026-12-26
**Decision:** `timestamptz` in UTC; all rendering in Africa/Cairo; business `date` fields interpreted in Cairo; one time helper module; DST transition tests.
**Why:** Leaders in Egypt, a server anywhere; dates must not shift across midnight; Egypt observes DST.
**Reversal cost:** Low.

### ADR-010 — v1 has no online payment gateway
**Status:** assumed · 2026-12-26
**Decision:** Record payments (cash, transfer, wallet) with receipts and a ledger; do not integrate a card gateway in v1.
**Why:** Payment gateways in Egypt require a commercial account, fees, and compliance work; the organization collects subscriptions in person. A gateway would also add a paid dependency, which rule 10 requires approval for.
**Rejected:** Stripe/Paymob integration now.
**Reversal cost:** Low — a gateway would be a new payment method writing to the same ledger. Owner decision needed if online collection is actually required.

### ADR-011 — File storage: S3-compatible object storage with signed URLs
**Status:** assumed · 2026-12-26
**Decision:** Documents, photos and generated PDFs live in object storage, private by default, accessed only through short-lived signed URLs issued after an authorization check.
**Why:** Documents of minors must never be publicly addressable; object storage is cheaper than database blobs and keeps backups small.
**Rejected:** Storing files in the database (bloat, slow restores); public buckets (rule 11 violation).
**Reversal cost:** Low — behind a `core/storage` abstraction. **Provider not yet chosen** (B-04).

### ADR-012 — Repository: private, organization-owned, created only after authorization
**Status:** assumed · 2026-12-26
**Decision:** Work in a local git repository now. The remote will be a private repository under the owner's organization, created or granted only after his explicit authorization (rule 4).
**Why:** The constitution makes the remote conditional on authorization; and my connected GitHub tools today cannot create a repository or push code (see B-01).
**Reversal cost:** None — a local repository can be pushed anywhere later.

### ADR-013 — The 24-module list
**Status:** assumed · 2026-12-26
**Decision:** The 24 modules enumerated in `REQUIREMENTS.md` §4 (M01–M24) are the interpretation of "24 integrated functional modules".
**Why:** The constitution fixes the count but not the list; this list covers the operational reality of a scout organization — membership, programme, safety, money, operations, and the platform functions that make the four portals work.
**Rejected:** Merging health records into the member profile (hides the most sensitive data inside a general table); dropping the audit module (rule 14 needs evidence of who did what).
**Reversal cost:** Medium — renaming or merging modules later touches permissions and navigation. **Owner confirmation requested.**

### ADR-014 — No AI, by construction
**Status:** assumed (constitution is explicit) · 2026-12-26
**Decision:** No model inference anywhere in the product: no generated text, no recommendations, no scoring, no chatbot. Reports are deterministic SQL; eligibility is a rule engine of explicit conditions.
**Why:** Stated requirement; also removes cost, privacy exposure of minors' data to third parties, and unexplainable outputs.
**Reversal cost:** N/A (constitutional).

### ADR-015 — Testing: real database, permission matrix tests
**Status:** assumed · 2026-12-26
**Decision:** Integration tests run against a real PostgreSQL instance; every module ships a role × action permission matrix test; Playwright covers the critical journeys in Arabic RTL.
**Why:** Money and permissions cannot be trusted to mocks; rule 14 needs proof, not intention.
**Reversal cost:** Low.

### ADR-016 — Local development database
**Status:** assumed · 2026-12-26
**Decision:** Use PostgreSQL semantics locally. Where a PostgreSQL server is unavailable in the development environment, use an embedded PostgreSQL-compatible engine (PGlite) for development and tests, and keep production on PostgreSQL.
**Why:** Verified on 2026-12-26 that this development environment has the PostgreSQL 14 **client** but no server binaries (`initdb` absent), so a local server cannot be started here. SQLite would silently diverge on constraints, JSON and concurrency, which is unacceptable for finance code.
**Rejected:** SQLite for dev (dialect divergence); requiring a paid cloud database just to run tests (rule 10).
**Reversal cost:** Low; must be validated at the first code stage.

### ADR-017 — Account creation by invitation, not open registration
**Status:** assumed · 2026-12-26
**Decision:** Only the enrollment application form (M03) is public. Member, leader and parent accounts are created by invitation from an administrator or by accepting an enrollment.
**Why:** A children's organization must not allow self-registration; it also keeps the account list trustworthy for permissions.
**Reversal cost:** Low.

### ADR-018 — Portals as role-scoped areas of one application
**Status:** assumed · 2026-12-26
**Decision:** Four portals are four route groups with distinct navigation and dashboards in one application, driven by roles, not four deployments.
**Why:** One login, one permission model, one deploy; a leader who is also a parent switches context instead of holding two accounts.
**Reversal cost:** Medium if separate deployments were later required.

### ADR-019 — In-app notifications only in v1
**Status:** assumed · 2026-12-26
**Decision:** Announcements and notifications are delivered inside the application (and via PWA install). No SMS, WhatsApp or email sending in v1.
**Why:** Every outbound channel costs money or requires a third-party account and approval (rule 10); the notification content also includes children's names, which should not leave the system without a decision.
**Reversal cost:** Low — a notification dispatcher can be added per channel. **Owner decision needed if email or SMS is required at launch** (B-08).

### ADR-020 — Stage-0 documentation language
**Status:** assumed · 2026-12-26
**Decision:** Project documents are written in English with Arabic product terminology; the product itself is Arabic-first.
**Why:** The constitution, the file names and the technical vocabulary are English; keeping the documents in one language avoids drift between two copies. Arabic remains the product's primary language and every user-facing string will be authored in Arabic first.
**Reversal cost:** Low.

---

## Decisions awaiting the owner

| ADR | Question for the owner |
|---|---|
| ADR-013 | Is the 24-module list the right interpretation? Rename, merge or replace any module now — it is cheapest before code exists. |
| ADR-001, 002, 003 | Any objection to Next.js + PostgreSQL + Drizzle? |
| ADR-010 | Must the system collect subscription payments online, or is recording in-person payments enough for v1? |
| ADR-019 | Do announcements need to reach parents by email/SMS, or is in-app enough at launch? |
| ADR-007 | Western digits in Arabic UI, or Arabic-Indic digits? |


---

### ADR-021 — Brand palette: measured values, confirmed by the owner
**Status:** confirmed · 2026-12-26
**Decision:** Primary `#0C5158`, gold accent `#FBC854`, paper background `#E5DDD5`. The provisional `#174C54` / `#F4F3EE` set is dropped.
**Why:** Measured from the supplied brand PNGs, and the owner chose these values on 2026-12-26 after seeing both sets.
**Rules:** gold is an accent only — one highlighted word or shape, never body text, never a large surface; `#FBC854` fails AA as small text on paper, so `--as-gold-ink` (#6D5309) is the only gold used as text.
**Implementation:** every value lives in `design-system/tokens.css`; components contain no literal colour, so a palette change is one edit.
**Reversal cost:** very low.

### ADR-022 — TypeScript pinned to 5.9.3, not 7.1
**Status:** assumed · 2026-12-26
**Decision:** TypeScript 5.9.3.
**Why:** `typescript-eslint@8.77` declares `typescript >=4.8.4 <6.1.0`; TypeScript 7.1 would break linting. Verified against the registry, not recalled.
**Reversal cost:** low, when the lint toolchain supports TS 7.

### ADR-023 — Install and build run on a fast filesystem, source stays in the project
**Status:** assumed · 2026-12-26
**Decision:** `node_modules` and the build directory live on `/tmp`; the project directory keeps source, config and lockfile only.
**Why:** the project filesystem writes ~24× slower than `/tmp` (measured: 300 small files in 219 ms vs 9 ms), which makes a dependency install exceed the environment's per-command limit. The identical `package.json` installs in 2 seconds on `/tmp`.
**Consequence:** `npm install`/`pnpm install` must run in a fast directory and be linked in; this is an environment workaround, not a product decision, and it disappears on a normal machine or CI runner.
**Reversal cost:** none.

### ADR-024 — Design system shipped as CSS tokens + components, not Tailwind utility soup
**Status:** assumed · 2026-12-26
**Decision:** the design system is authored as CSS custom properties (`tokens.css`) and semantic component classes (`app.css`) with logical properties, consumed by React components. Tailwind remains in the stack for application-level layout.
**Why:** the token file is the single switch the owner asked for; hand-written component CSS keeps RTL correct through logical properties and avoids utility duplication across four shells.
**Reversal cost:** low.

### ADR-025 — Migrations live where the Supabase CLI looks; fixtures live outside
**Status:** confirmed · 2026-12-26
**Decision:** schema changes live in `supabase/migrations/NNNN_name.sql`; test-only SQL lives in `tests/db/support/`.
**Why:** `supabase db push` and the local stack read `supabase/migrations` only, so any other location makes every deploy a manual paste. Keeping the auth shim in the same tree meant a test fixture could one day be applied to production.
**Consequence:** `db/scripts/verify-schema.mjs` and `db/scripts/seed.mjs` resolve both paths from the repository root (`ASOS_ROOT` overrides).
**Reversal cost:** low, but it breaks the standard tooling again.

### ADR-026 — The organisation is configuration with database-enforced rules
**Status:** assumed · 2026-12-26
**Decision:** sections, stages, units, groups and positions are rows, not enums; capacity, gender eligibility, hierarchy integrity and appointment scope are triggers and constraints.
**Why:** the official chart and RACI have not been supplied (B-18). Configuration lets the owner import the real structure without a migration, while the rules still hold for whatever he imports. Capacity is enforced by locking the unit row before counting, because two simultaneous enrollments into the last place must not both succeed.
**Consequence:** an undefined position code cannot carry a title, a level or a reporting line — the database refuses it, so "never invent a reporting line" is mechanical rather than a promise. A free-form appointment without a catalogue entry is allowed but must name its title, and is reported as unclassified.
**Reversal cost:** medium once real data is imported; the rules are additive.

### ADR-027 — Seasons are organisation-level periods; per-season placement comes with enrollment
**Status:** assumed · 2026-12-26
**Decision:** `scout_seasons` holds the scout year, one current per organisation. A member's placement stays on `members.unit_id`; per-season enrollment records arrive with M03.
**Why:** half-modelling season membership now would put capacity and placement rules in two places. The enrollment module is where a member joins a unit for a season, and it needs the membership number and application flow that do not exist yet.
**Reversal cost:** low.

### ADR-028 — GitHub Pages: environment-driven base path, hash router, PKCE
**Status:** confirmed · 2026-12-26 (owner chose GitHub Pages over Cloudflare)
**Decision:** deploy the built `dist` to `https://mostafaatteef-eng.github.io/alpha-scouts-os/`; base path from `VITE_BASE_PATH`; keep the hash router; use PKCE; write `404.html` and `.nojekyll` at build time.
**Why:** the base path differs between local work (`/`) and Pages (`/alpha-scouts-os/`), so it cannot be a constant. The hash router means Pages never sees a route, so no rewrite rule is needed and a refresh cannot 404 — `404.html` is insurance for a future move to the History API. PKCE is required because the implicit flow returns tokens in the fragment, which this router reads as a route.
**Consequence:** GitHub Pages cannot set custom response headers, so the CSP and HSTS prepared for a host with header support do not apply on the live URL. The workflow file is owned by the provider-side agent; the repository ships the build, not a second pipeline.
**Reversal cost:** low for the base path and the router; the header gap is a hosting decision.

### ADR-029 — tokens.json is the source of truth; tokens.css is generated
**Status:** confirmed · 2026-12-26 (the owner asked for exactly this)
**Decision:** every colour, type, space, radius and elevation value lives in `design-system/tokens.json`. `scripts/build-tokens.mjs` renders `design-system/tokens.css` from it, and `--check` fails the build when the two drift.
**Why:** the design prompt calls its own palette provisional while the owner confirmed the measured one (#0C5158 / #FBC854 / #E5DDD5). If he switches, that is one JSON edit and a regeneration, not a hunt through screens. A unit test asserts the stylesheet is exactly what the JSON generates.
**Consequence:** edit the JSON, run `node scripts/build-tokens.mjs`; never hand-edit the CSS.
**Reversal cost:** none.

### ADR-030 — measured contrast, not judgement, decides a text colour
**Status:** confirmed · 2026-12-26
**Decision:** `--as-ink-3` moved from `#6f7d7a` to `#556460`, and form controls use a new `--as-field-line` (`#847a6e` light, `#5d7476` dark).
**Why:** measured — `#6f7d7a` is 3.20:1 on paper and 4.29:1 on white, both under AA for small text, and it is used in eleven user-facing places. `#556460` measures 4.63 and 6.22. The old input border (`--as-line-strong`) was 1.50:1, under the 3:1 that WCAG 1.4.11 requires for a control boundary; `#847a6e` measures 3.13 on paper, 4.21 on white and 3.62 on the tinted surface.
**Reversal cost:** none.

### ADR-031 — Western digits (0123) everywhere, one switch
**Status:** confirmed · 2026-12-26 (the owner chose 0123 over ٠١٢٣)
**Decision:** every figure in the interface uses Latin digits - membership numbers, phones, dates, amounts, counters, page numbers, position codes. `src/core/format` is the only place that formats a number, a date or money, and it pins the locale to Latin digits. Tables, metrics and badges use `font-variant-numeric: tabular-nums` so columns of figures line up.
**Why:** one numeral system across Arabic and English reads as one product; mixing them is the most common defect in Arabic interfaces. Pinning it in one module means the printed reports can switch later by changing that file, not by editing screens.
**Enforcement:** a unit test fails the suite if any Arabic-Indic digit appears in `src/` or `design-system/`, and another asserts the formatters emit Latin digits.
**Reversal cost:** one file.

### ADR-032 — the public wrappers are invoker, and the two write functions keep their own definer
**Status:** confirmed · 2026-12-26 (the owner's instruction)
**Decision:** `public.org_tree`, `public.search_members`, `public.pending_applications`,
`public.submit_application` and `public.decide_application` are `SECURITY INVOKER`, execute is
granted to `authenticated` only, and every one is revoked from PUBLIC, `anon` and `service_role`.
`app.submit_application` and `app.decide_application` stay `SECURITY DEFINER` inside `app` because
they allocate membership numbers and write decisions in one transaction, and each checks the
caller's permission itself; the wrapper adds no privilege of its own.
**Why:** `app.search_members` and `app.pending_applications` are plain SQL functions that rely on
row level security to decide what the caller may see. A definer wrapper would run them as the owner,
skip RLS, and hand a unit leader the whole organisation - children's records in a system with
safeguarding obligations. The verification asserts `prosecdef = false` for all five and proves the
scope behaviourally for a leader, a guardian, a member and an administrator.
**Reversal cost:** one migration; the behaviour is pinned by fourteen checks.

## ASOS-STR-001 — TEMS operational adoption (owner confirmed, 2026-12-26)

The seven decisions SD-001–SD-007 in [the approved strategy](docs/TEMS_ADOPTION_STRATEGY.md) are binding. Reject direct code copying, academic grading as the primary model, duplicate engines and unverified expansion. Rationale: operational alignment, reduced duplication, safeguarding and maintainability. Reversal cost: roadmap and configuration changes may require redesign; change only by explicit owner approval. Detailed maturity and feature acceptance remain subject to evidence.
