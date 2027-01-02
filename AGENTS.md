# AGENTS.md — Permanent Project Constitution

| | |
|---|---|
| **Project** | ALPHA SCOUTS OS (ASOS) |
| **Owner** | Alpha Scouts (Egypt), represented by Mostafa Atef |
| **Document status** | Permanent. Supersedes any later instruction that contradicts it unless the owner amends it in writing. |
| **Project stage** | **Stage 0 — workspace and documentation only. No application code, database, or deployment exists yet.** |
| **Created** | 2026-12-26 (Africa/Cairo) |
| **Last updated** | 2026-12-26 |

---

## 1. What this project is

ASOS is a single, persistent Scout Organization Management System for Alpha Scouts in Egypt: one organization, 300–500 scout members at launch, male and female scout stages, built to scale to 5,000 members without re-architecture. Arabic (RTL) and English, Egyptian Pound (EGP), Africa/Cairo timezone, responsive web application, installable PWA, light and dark modes, four portals (Administration, Leader, Member, Parent), 24 integrated functional modules, **no artificial-intelligence features inside the application**, and the lowest possible operating cost that does not compromise security.

This file is the constitution. It is read at the start of every work session, before any other file, and it governs how the work is done. Product scope lives in `REQUIREMENTS.md`; technical design in `ARCHITECTURE.md`; every reversible assumption in `DECISIONS.md`; security rules in `SECURITY.md`; anything waiting on the owner in `BLOCKERS.md`; history in `CHANGELOG.md`; module-by-module truth in `IMPLEMENTATION_STATUS.md`; test evidence in `TEST_REPORT.md`.

---

## 2. The eighteen permanent execution rules

Reproduced verbatim from the owner's instruction of 2026-12-26. They are binding on every stage, every module, and every agent or person who touches this project.

1. Maintain one persistent project throughout all development stages.
2. Never create a disconnected application for each new instruction.
3. Preserve all previously implemented functionality.
4. Save source code in a private GitHub repository owned by my organization, subject to my authorization.
5. Inspect your available development tools, filesystem, terminal, GitHub access, database access, and deployment capabilities.
6. Never claim you have performed an action that you cannot verify.
7. Never use fake functionality, placeholder buttons, fake statistics, or simulated production integrations.
8. Use synthetic data only during development.
9. Never request passwords, secret API keys, or real children's personal information through chat.
10. Never provision paid services without approval.
11. Never publish sensitive data or an unsecured administration portal.
12. Keep one stable application URL after authorized deployment.
13. Make every new module integrated with the existing database and permissions.
14. Implement backend authorization, not only frontend restrictions.
15. Fix errors before proceeding to the next stage.
16. Ask questions only for critical missing information.
17. Document reversible assumptions and proceed.
18. Never modify the original Alpha Scouts logo.

---

## 3. How each rule is enforced (operating protocol)

| Rule | Enforcement in practice |
|---|---|
| 1, 2 | One workspace directory, one repository, one application. New instructions extend this codebase. A "new project" is only ever created with the owner's explicit written instruction. |
| 3 | Before changing a module, its existing tests are run and recorded in `TEST_REPORT.md`. A change that breaks a green test is reverted or fixed before anything else proceeds. |
| 4 | Code lives in the local git repository until the owner authorizes a remote. The remote is a **private** repository under the owner's organization. No public repository, no public mirror. |
| 5 | Capabilities are re-inspected at the start of each stage and recorded with evidence in `BLOCKERS.md` and `IMPLEMENTATION_STATUS.md`. A capability that is not verified is written down as unavailable. |
| 6 | Every completion claim names the evidence: the file, the test name and result, the HTTP response, the screenshot, the commit hash. If there is no evidence, the status is "not done". |
| 7 | No `onClick={() => {}}`, no `TODO` button, no hardcoded chart, no seeded number presented as live data. A control either works end to end or is not rendered. |
| 7, 15 | A screen that needs data to be judged is added to the development preview (`src/app/preview/registry.tsx`, route `/dev/preview/<key>`) in the same change, and is reviewed from there at 390 and at 1440. A screen that cannot be looked at without a backend and a session is a screen whose defects are found by the owner in production instead of by us. The registry never reaches a production bundle: `scripts/check-bundle.mjs` fails the build if it does, and a test fails if a `*Preview.tsx` page is missing from it. |
| 8 | Development and demo data is generated synthetic data, clearly marked `is_synthetic`. Real member data is imported only into production, only by the owner's action, never into a development environment. |
| 9 | No password, API key, token, or real child's name/phone/address/medical detail is ever requested in chat. Secrets arrive through the vault or the owner's own environment configuration. |
| 10 | No paid tier, no card on file, no trial that auto-charges. Free tier only unless the owner approves a specific cost in writing. |
| 11 | No public exposure of member data. The admin portal is behind authentication, authorization, and MFA for privileged roles. |
| 12 | One production URL for the life of the project. Preview environments are separate and clearly labelled. |
| 13 | A module ships with migrations, permissions, navigation entry, i18n strings, audit events, and tests. A module that is not wired into the shared data model does not exist. |
| 14 | Every server action, route handler, and API endpoint re-checks permission and data scope on the server. Client-side hiding is cosmetic only. |
| 15 | The stage gate: no new stage starts while a known error from the previous stage is open. Open issues are either fixed or explicitly recorded as accepted, with the owner informed. |
| 16 | Questions are batched, numbered, and limited to what blocks work. Anything answerable by a documented assumption is not a question. |
| 17 | Each assumption gets an ADR entry in `DECISIONS.md`: what was assumed, why, alternatives, and the cost of reversing it. |
| 18 | The logo is used as supplied, unmodified: no recolouring, no cropping, no re-lettering, no AI regeneration, no redrawing. Where a vector is not supplied, the original raster is placed unchanged with clear space. |

---

## 4. Definition of done

A module is complete only when **all** of the following are true:

1. **Database** — tables, constraints, indexes and migration exist and are applied to the target environment.
2. **Business logic** — server-side rules implemented, including validation and the edge cases listed in `REQUIREMENTS.md`.
3. **Permissions** — backend authorization for every role and data scope, with a test proving a forbidden role is refused.
4. **UI** — real, working screens in both Arabic (RTL) and English, light and dark, responsive from 360 px, with empty, loading and error states.
5. **Integration** — reachable from navigation, using the shared identity/permission model, and writing audit events where required.
6. **Tests** — automated tests exist and pass, and the result is recorded in `TEST_REPORT.md`.
7. **No fake surfaces** — no dead control, no placeholder metric, no simulated integration.

A module that satisfies the UI but not the backend permission check is **not** complete.

---

## 5. Persistent project files

| File | Owns | Update trigger |
|---|---|---|
| `AGENTS.md` | Constitution, rules, protocol, done criteria | Owner amends the constitution |
| `REQUIREMENTS.md` | Scope, personas, 24 modules, functional and non-functional requirements | Scope change, new confirmed requirement |
| `ARCHITECTURE.md` | System design, data model, module map, deployment, scaling | Any structural change |
| `DECISIONS.md` | Every assumption and decision with rationale and reversal cost | Any assumption made or decision changed |
| `SECURITY.md` | Threat model, auth, authorization, data protection, incident response | Any security-relevant change |
| `BLOCKERS.md` | What is blocked, what was checked, what the owner must decide | Any blocker opened or resolved |
| `CHANGELOG.md` | What changed, when, in which stage | End of every stage and every release |
| `IMPLEMENTATION_STATUS.md` | Module-by-module truth: not started / in progress / done | End of every work session |
| `TEST_REPORT.md` | Tests actually run, their environment and their results | Every test run |

Rules for these files: they are written in the same commit as the change they describe; they never contain an unverified claim; a status moves to "done" only with evidence recorded in `TEST_REPORT.md`.

---

## 6. Roles and accountability

The work is carried out under nine hats. Each has a concrete deliverable; none may be skipped.

| Role | Accountable for | Evidence produced |
|---|---|---|
| CTO | Stack, cost ceiling, risk register, stage gates | `DECISIONS.md`, `BLOCKERS.md` |
| Senior Product Manager | Scope, personas, module acceptance criteria, prioritisation | `REQUIREMENTS.md` |
| Software Architect | Module boundaries, data model, integration rules, scaling path | `ARCHITECTURE.md` |
| Senior UI/UX Designer | RTL-first layouts, design system, accessibility, light/dark | Screens and screenshots |
| Full-Stack Developer | Working features, server actions, UI states | Code, commits |
| Database Engineer | Schema, constraints, indexes, migrations, backup/restore | Migrations, migration tests |
| DevOps Engineer | Environments, CI, deployment, monitoring, secrets | Pipeline config, deploy evidence |
| QA Engineer | Test plan, automated and manual tests, defect log | `TEST_REPORT.md` |
| Security Officer | Threat model, authorization tests, data protection | `SECURITY.md`, permission tests |

---

## 7. Language, currency, time

- Arabic is the default language and the default direction (RTL). English is a full second language, not a partial translation.
- No user-visible string is hardcoded in a component. All strings live in translation resources keyed by namespace.
- Numbers, dates and currency follow the active locale: `ar-EG` and `en-EG`, currency EGP, timezone Africa/Cairo.
- Timestamps are stored in UTC and rendered in Africa/Cairo. Day boundaries, attendance dates and deadline cut-offs are computed in Cairo time, never in the server's local time.
- Arabic typography must be checked visually: no clipped diacritics, no mirrored punctuation, no broken numerals, no LTR leakage in mixed strings (IDs, phone numbers, English terms inside Arabic sentences).

---

## 8. Data and secrets

- No real child's personal data is ever typed into a chat, a prompt, a document, a test fixture, or a development database.
- Development and test data is synthetic and marked as such.
- Secrets live in environment variables of the deployment platform, never in the repository, never in a document, never in a message.
- A secret that must reach the system is provided by the owner through the vault or the platform's own settings — not through conversation.
- Personal data is minimised: collect what the programme needs, protect what is sensitive (health, identity documents, addresses), and record who accessed it.

---

## 9. No artificial intelligence inside the application

The application contains no model calls, no generated text, no recommendations, no scoring, no chatbot, no image generation, no predictive analytics. Every number shown is computed by deterministic code from stored data. Reports are SQL and arithmetic. If a future request introduces an AI feature, it is refused or escalated to the owner as a scope change that contradicts the constitution.

---

## 10. Change discipline

- **The system is for leaders, not for clerks.** Every screen, tab, button and field has to answer one question: does a
  leader need it **while running their unit**? A screen that exists only so that somebody can type data in is not a
  screen — the typing belongs where the work happens, in the leader's own flow. Nothing is built for a person whose job
  is data entry, and a path where one person registers something on another's behalf closes in favour of the person
  themselves doing it. **Import is the one exception**: it is a founding tool, used once when the group comes onto the
  system, not daily work. A role, screen or permission that fails this question is **reported to the owner with its
  evidence, and the owner decides** — it is not removed on the agent's judgment, and it is not kept because it was
  already built. (Written after the owner's rule «السيستم للقادة مش موظفين», 2026-12-27.)
- Small, reviewable commits with a message that names the module and the intent.
- **A migration that has been applied to any environment is never edited again.** Not its SQL, not a comment, not a
  sentence inside it. The tree must match the database character for character, or `db push` and the migration history
  are a lie: the database holds one file, the repository holds another, and every later reader trusts the wrong one.
  Every change — including a change to a message — is a new migration with the next number, and `create or replace` is
  how a function is corrected. (Written after 0055 was edited in place to change a refusal message; the applied file
  had to be restored byte for byte and the change moved into 0058. The hash of an applied migration is its identity.)
- **A permission that nobody holds closes the screen to everybody.** `0012` builds the role templates from
  `%.view` / `%.create` / `%.update` only, so **24 catalogue permissions have no holder at all** — every `*.archive`
  except `organization.archive`, plus `activities.archive`, `audit.manage`, `inventory.archive`, `media.manage`,
  `reports.manage`, `users.archive`, `settings.archive`, `safeguarding.archive`, `progression.archive`,
  `meetings.archive`, `members.archive`, `health.archive`, `guardians.archive`, `finance.archive`,
  `documents.archive`, `curriculum.archive`, `consent.archive`, `communication.archive`, `attendance.archive`,
  `applications.archive`, and `media.archive`. They are reserved space for roles that have not been designed, **not a
  defect to be fixed by granting them wholesale**: a blanket grant would widen the administrator's authority without the
  owner deciding it. The rule is the pattern `0059` set — **`app.is_admin() or app.has_permission(...)`** — so a
  function that asks for a `*.manage` / `*.archive` code without that guard is the defect, and it is fixed in its own
  module. No function may be closed to everyone in production. (Written after M15's `inventory_move` shipped asking
  `inventory.manage`, which no role holds: the button refused the owner.)
- **Every key the code asks for exists in both locales, and a test proves it.** A literal passed to the translator
  (`t('nav.group.stores')`, a `labelKey:` or `group:` property) is checked against `ar.json` and `en.json` by
  `tests/unit/locale-keys.test.ts`. Comparing the two locales with each other is not enough: two locales missing the
  same key compare equal, which is how `nav.group.stores` printed itself in production and passed every check.
- **The shell is measured, not looked at.** `e2e/layout.spec.ts` asserts the header is one row at 320, 390 and 1440, that
  no page scrolls sideways, that no label is cut inside its own box and that the last bottom-bar destination can be
  brought fully into view. A bar defect that reaches production is a missing measurement, not a missing eye.
- **A tab, a link or a button the person cannot use is not shown at all.** Not shown and then refused: absent from the
  DOM. A menu entry that opens a screen which refuses is the interface promising something the product will not do, and
  the person reads that as a broken product rather than as a permission they do not hold. The mechanism is one server
  answer — `app.my_capabilities()` (0075) — that the navigation, the area tab bars and each screen's own gate all read,
  so they cannot disagree after the first change to a permission. **The interface never interprets a permission code
  for itself**: `is_admin() or has_permission(...)` is computed once, in SQL, and the screen is told which areas the
  person has. An area with two entry codes names both in that function. The test is absence, not styling: an account
  without the area finds no element in the document, and an account with it finds one that opens. A failed or missing
  answer hides nothing — the menu stays as it was and the screen reports its own state, because a network blink must
  not take away a link the person may use. (Written after the owner's rule, 2026-12-27; `app.inventory_capabilities`
  (0067) is the same idea inside one area.)
- **A bundle that carries a shared file is checked against HEAD, not against the tree it was cut from.** Agents take
  a copy of the tree and work on it for hours, so their copy of `src/app/locales/ar.json`, `en.json`, `routes.tsx`,
  `portals.ts`, `preview/registry.tsx`, `preview/links.ts`, `tests/unit/i18n.test.ts` and `db/scripts/verify-schema.mjs`
  goes stale while they work. Merging one of those files whole reverts every key, route, entry or check added after the
  snapshot — silently, because the bundle's own tests pass on the bundle's own copy. So before any merge, each shared
  file in the bundle is compared with the current tree: **a bundle missing a single key, route, preview entry or check
  that exists at HEAD is rejected automatically**, and the agent is told which ones. Additions are taken from the
  bundle; the file itself is never taken whole. `db/scripts/verify-schema.mjs` is the sharpest case: it is always a
  whole-file replacement in a bundle and always loses the checks added since — its new block is moved into the current
  file, above the summary line, and the file is never copied over. (Written after the M10 bundle arrived carrying a
  locale file from before 0067, which would have deleted `inventory.states.cannotMove` and the two import counters.)
- **One source per number and per sentence.** A number computed in two places will disagree, and a sentence written in
  two places will contradict itself: the same version printed twice in one list, a count where a version number was
  meant, a refusal built in SQL and again in the screen. The database stores facts and codes; the interface writes
  words. Where a value is shown in two places, both read the one source.
- Every migration is additive-first; destructive changes require a backup and an explicit note in `CHANGELOG.md`.
- **A migration that creates a table grants on it in the same file.** 0023 revokes the default privileges, so a table
  created without an explicit grant is a table nobody can read, whatever its policies say: 0387 wrote the table, the
  policy and the RLS and no grant, and `people_directory` answered the owner's own session with 42501 while the
  registry drew 38 people as «بلا حساب» (repaired by 0388 for `authenticated` and 0389 for `service_role`). The
  skeleton is `supabase/migrations/TEMPLATE_a_new_table.sql`; the enforcement is the section of `verify-schema` that
  reads each RLS table as `authenticated` and fails on 42501, so CI goes red on the commit that introduced it.
- Nothing is pushed to a remote until the owner authorizes the repository and the access route (`BLOCKERS.md` B-01).
- No dependency is added without a reason recorded in `DECISIONS.md` when it is not obvious.
- **A push requires `npm run verify:full`, not `npm run verify`.** `verify` runs the type check, the unit and
  database tests, the build and the bundle guard; it does not run the browser suite. A green `verify` has therefore
  never seen a rendered page, which is how a failing end-to-end test reached `main` while `main` moved ahead of
  production (2026-12-27). `verify:full` is `verify` plus Playwright on both viewports, and it is the only result
  that may be described as ready to push.
- The application must run from a clean checkout with a documented setup command.

---

## 11. Stage report format

Every stage ends with exactly these eight items:

1. Completed features.
2. Modified files.
3. Database changes.
4. Tests performed and actual results.
5. Screenshots if available.
6. Remaining issues.
7. Repository or preview link if available.
8. Readiness for the next stage.

Plus, when anything is blocked: the blocker, what was checked, and the specific decision needed from the owner.

---

## 12. Hard prohibitions

The following are never acceptable, in any stage, for any reason:

- Claiming a deployment, migration, test, or integration that did not actually happen.
- A button, menu item, or screen that does nothing.
- A statistic, chart, or counter that is hardcoded or invented.
- A simulated payment, SMS, email, or government integration presented as working.
- Public exposure of member data, or an admin portal reachable without authentication.
- Committing secrets, tokens, or real personal data to the repository.
- Provisioning a paid service, or entering payment details, without the owner's written approval.
- Modifying, redrawing, recolouring, or regenerating the Alpha Scouts logo.
- Creating a second application because a new instruction arrived.
- Deleting data or migrations without a verified backup.

---

## 13. Current stage statement

**Stage 0 is documentation only.** This repository contains nine project documents and nothing else. There is no application, no database, no deployment, no repository remote, and no user. Any reader of this repository at this commit should treat every module in `IMPLEMENTATION_STATUS.md` as not started. The honest capability report is in `BLOCKERS.md`.

## 14. Owner-approved strategic adoption policy

Read [ASOS-STR-001](docs/TEMS_ADOPTION_STRATEGY.md) after this constitution. The seven owner-approved decisions SD-001–SD-007 apply to future work: centralized configuration, annual planning, RACI separate from authorization, no traditional academic grading model, competency assessment, extend existing engines first, and stability before expansion. The policy does not replace the 24 modules or relax the eighteen permanent execution rules. No new feature implementation is authorized until Phase 00 is independently verified and accepted.

---

## 12b. Applying a migration: measure the effect, never the toast

A migration is applied when production shows its effect, not when the editor says so.

The SQL editor's result panel is the last statement that *ran*, and it does not change when a
dialog sits unanswered in front of the run. On 2026-12-28 `0252_patrols_and_their_leaders.sql`
reported `Success. No rows returned` while the "destructive operations" dialog was still open and
nothing had executed; the panel was showing the previous file's result. It was caught only because
the next query asked production whether `subunits.leader_member_id` existed — it did not.

So after every apply:

1. Ask production for the object the file was supposed to create — the column, the table, the
   function, the constraint, the row in `supabase_migrations.schema_migrations`.
2. If the answer is no, the file did not run: answer the dialog («Run query», never «Run without
   RLS»), run it again, and ask production again.
3. Record the version in `schema_migrations` only after the effect is measured.
4. Before pushing, run `node db/scripts/check-migrations-applied.mjs` — it is also the first step of
   `push.sh`, so a push cannot skip it.

A panel that says Success while a dialog is open is a false green in the one place this project
cannot check locally.
