# REQUIREMENTS.md — ALPHA SCOUTS OS (ASOS)

**Stage:** 0 (requirements baseline, not yet validated against Alpha Scouts' own operating rules)
**Version:** 0.1 — 2026-12-26
**Source:** owner's project constitution (Telegram, 2026-12-26). Everything below marked *(assumed)* is a reversible assumption recorded in `DECISIONS.md` and awaiting the owner's confirmation.

---

## 1. Product summary

One scout organization runs its entire operation in one bilingual system: membership records, units and stages, advancement and badges, meetings and attendance, activities and camps, guardians and consents, subscriptions and expenses, equipment, health and safety records, reports and certificates. Administrators run the organization, leaders run their units, members see their own progress, parents see their own children.

Launch scale: 300–500 members, one organization, a handful of administrators, roughly 20–60 leaders, 300–500 member accounts, 300–500 parent accounts. Design ceiling: 5,000 members without re-architecture.

---

## 2. Personas and portals

| Portal | Who | Primary jobs |
|---|---|---|
| **Administration** | Organization admins, finance officer, registrar | Configure the organization, manage members and units, run finance, publish announcements, produce reports, manage accounts and permissions, audit activity |
| **Leader** | Unit leaders, assistant leaders, activity leaders | Take attendance, plan activities, award badges, message their unit, track advancement, record incidents |
| **Member** | Scouts (male and female stages) | Own profile, attendance record, badges, upcoming activities, service hours, announcements |
| **Parent / Guardian** | Parents and guardians | Own children's progress, attendance, fees and receipts, activity consents, contact details, announcements to parents |

Portal access is a *role set*, not a separate application. One codebase, one database, one login, role-scoped navigation.

*(assumed)* A person may hold more than one role — a leader who is also a parent uses one account with both roles and can switch context. Accounts are created by invitation, not self-registration, except the public enrollment application form (M03).

---

## 3. Organization model *(assumed — needs confirmation)*

- **Organization** → **Sectors/Groups (قطاعات/مجموعات)** → **Units (فرق)** → **Patrols (طلايع)** where used.
- **Scout stages** are gender-specific, as Egyptian scouting practice separates male and female stages. Stage names, age bands and progression rules are **not** assumed; they are configured data (`stage` table), seeded with placeholders that the owner confirms before production. Nothing in the code hardcodes "Cub/Scout/Rover".
- Each member belongs to exactly one unit at a time, has a stage, and has a membership status (`applicant`, `active`, `suspended`, `alumni`, `withdrawn`).
- A membership year (academic/scout year) scopes subscriptions, advancement and reports.

---

## 4. The 24 modules

Each module lists its purpose, the core capability, and the acceptance criteria that must hold before it is called complete (per `AGENTS.md` §4). Module IDs are stable and are used everywhere: status file, changelog, tests, permissions.

### M01 — Organization & Units Structure
Purpose: the skeleton every other module hangs from.
Capability: organization profile; sectors/groups; units with stage, gender, capacity and leader assignment; patrols; unit history across years.
Acceptance: an admin can create, edit, archive and re-assign a unit; a unit cannot be deleted while members are attached (archive instead); capacity is enforced with a clear message; the structure renders as a tree in both languages.

### M02 — Members Registry
Purpose: the single source of truth for who is in the organization.
Capability: member record (scout code, name in Arabic and English, gender, birth date, stage, unit, join date, status, photo, contact, school *(assumed)*, national ID **optional and encrypted**); search, filter, bulk view, export.
Acceptance: unique scout code; duplicate detection on name + birth date + guardian phone; every field has a validation rule; a member record cannot be deleted, only withdrawn with reason; search returns results in under one second for 5,000 members.

### M03 — Enrollment & Applications
Purpose: replace paper registration with a controlled pipeline.
Capability: public (unauthenticated) application form, bilingual, rate-limited and bot-protected; application queue; review, request-more-info, accept, reject; acceptance creates a member and invites the guardian.
Acceptance: an application cannot become a member without a recorded decision, decider and timestamp; the public form stores nothing beyond the fields declared; the form is disabled outside the enrollment window.

### M04 — Guardians & Family Links
Purpose: connect families to members correctly.
Capability: guardian records; many-to-many guardian↔member links with a relationship type; primary contact flag; guardian portal access derived from links; siblings visible to the guardian only.
Acceptance: a guardian sees exactly their linked children and nothing else (proved by test); removing a link removes access immediately; at least one guardian per active member is enforced at the unit level with a visible exception list.

### M05 — Stages & Advancement Path
Purpose: model the scouting progression, not hardcode it.
Capability: stage definitions per gender with age bands; progression requirements (badges, service hours, attendance, tenure); automatic eligibility calculation; promotion action with effective date; advancement history.
Acceptance: eligibility is computed by deterministic rules from stored data; a promotion is reversible with an audit entry; changing a rule never retroactively rewrites history.

### M06 — Badges & Awards
Purpose: recognise achievement with evidence.
Capability: badge catalogue (bilingual, per stage, with requirements); awarding to a member with evidence note, date and approver; pending/approved states; badge progress per member; printable certificate link to M21.
Acceptance: a badge cannot be self-awarded by a member; every award has an approver and a date; revocation is possible with reason and audit; member portal shows only approved awards.

### M07 — Attendance & Meetings
Purpose: the most-used daily operation.
Capability: meeting sessions per unit with date, time, place, topic; fast roster check-in; absence reasons (excused/unexcused); per-member and per-unit attendance rates; correction window with audit.
Acceptance: check-in for a 40-member unit is usable on a phone in under a minute; attendance cannot be recorded for a future date without an explicit override; rates are computed from records, never stored as a number that can drift; corrections keep the previous value in the audit log.

### M08 — Activities & Events
Purpose: plan and run camps, trips, competitions and service days.
Capability: activity record with type, dates, location, capacity, cost per participant, responsible leader, itinerary, attachments; approval state; roster; post-activity report.
Acceptance: an activity with cost cannot open registration until its budget is approved (M14); capacity is enforced; a cancelled activity notifies registrants and releases fees per policy.

### M09 — Event Registration & Consents
Purpose: safe participation, legally recorded.
Capability: member registration for an activity; guardian consent per event (digital, timestamped, with the exact consent text version); medical declaration; pickup authorisation (M18); fee settlement link to M13.
Acceptance: a minor cannot be registered on a guardian-required activity without a recorded consent of the current text version; consent is immutable once given (new version = new consent); the consent text version is stored with the consent.

### M10 — Calendar & Scheduling
Purpose: one calendar everyone trusts.
Capability: organization, unit and personal calendars; meeting and activity events; recurring meetings; conflict detection; month/week/list views; Cairo timezone with correct DST handling; export to ICS.
Acceptance: an event created in Cairo shows the same wall-clock time for every user; recurrence exceptions (a cancelled week) are supported; the calendar never renders a date computed in server-local time.

### M11 — Announcements
Purpose: one-to-many communication that is actually read.
Capability: announcement with audience targeting (all / portal role / stage / unit / activity), bilingual body, optional attachment, publish now or schedule, read receipts, pin.
Acceptance: an announcement is visible only to its audience (tested per audience); scheduling uses Cairo time; read receipts are per user, not per device.

### M12 — Internal Messaging
Purpose: replace scattered WhatsApp groups for operational threads *(assumed scope)*.
Capability: scoped threads (leader↔unit, admin↔leader, guardian↔leader), no cross-unit leakage, attachments, read state, moderation and retention rules.
Acceptance: a member cannot open a thread with a member of another unit; every thread carries its scope; messages are retained per the retention policy in `SECURITY.md`; **no message is ever sent to an external phone number by this module** (that would be a paid integration — see B-08).

### M13 — Fees & Subscriptions
Purpose: money in, recorded.
Capability: annual subscription per membership year; per-member invoice; instalments; discounts/scholarships with reason and approver; receipts (numbered, sequential, printable); payment methods recorded (cash, transfer, wallet) — **no online payment gateway in v1** *(assumed)*; outstanding balance report.
Acceptance: EGP amounts stored as integer piastres, never floats; a receipt number is unique and gapless per year; a payment cannot exceed the invoice balance without an explicit credit note; deleting a payment is impossible — only reversal with reason and audit.

### M14 — Finance & Expenses
Purpose: the organization's books.
Capability: budgets per activity and per period; expense claims with receipts; approval chain; cash and bank accounts; ledger of income and expense; budget vs actual; period close.
Acceptance: every expense has a claimant, an approver, a category and evidence; the ledger balances (sum of entries equals reported totals) in a test; closed periods cannot be edited.

### M15 — Inventory & Uniform Store
Purpose: know what the organization owns and who has it.
Capability: item catalogue with variants (size, colour); stock levels per location; issue to member with signature; return; stock movements; low-stock alerts.
Acceptance: stock never goes negative; every movement has an actor and a timestamp; the on-hand count is derived from movements and reconciled by a test.

### M16 — Equipment & Library Lending
Purpose: camp equipment and books come back.
Capability: lendable items, loans with due dates, returns with condition, overdue list, damage/loss charges linked to M13.
Acceptance: an item cannot be lent twice; overdue items appear on a report; charges are posted to finance only after approval.

### M17 — Health & Safety Records
Purpose: protect children on activities; the most sensitive module.
Capability: medical notes, allergies, chronic conditions, medication, emergency contacts, insurance; per-member visibility restricted to designated safety roles; incident log with severity, action taken, guardian notification record.
Acceptance: health fields are encrypted at rest; access is logged per read for privileged roles; a leader without the safety permission sees only "medical flag: yes" and the emergency contact; incident records are immutable except by append.

### M18 — Transport & Trip Logistics
Purpose: move children safely.
Capability: transport plan per activity (vehicle, capacity, driver record), seat allocation per member, pickup authorisation list with guardian approval, manifest printable for the trip, check-in/check-out at departure and return.
Acceptance: a member cannot be seated without a guardian pickup authorisation where required; the manifest reflects the live roster at print time with a timestamp; departure check-out without return check-in produces an open-trip alert.

### M19 — Documents & Files
Purpose: the paper folder, digitised.
Capability: document records per member (ID copy, birth certificate, consent scans, photos); typed documents with expiry; private storage with signed, short-lived URLs; retention and deletion rules.
Acceptance: no document is publicly reachable; every download is authorised per member scope and logged; file type and size are validated on the server; a deleted document is removed from storage, not just the index.

### M20 — Volunteer & Service Hours
Purpose: service is a scouting requirement; make it countable.
Capability: service entries per member (activity, hours, supervisor, verification state); totals per period; feeding M05 eligibility.
Acceptance: hours require a verifier who is not the member; totals are derived; entries are immutable after verification except by reversal.

### M21 — Certificates & Printing
Purpose: the output people actually hold in their hands.
Capability: certificate templates (Arabic-first, correct RTL typography); batch generation for badges, participation, advancement, service; print-ready PDF with the organization's identity and an unmodified logo; serial numbers and a verification code.
Acceptance: generated Arabic PDFs render correctly with connected letters and correct shaping (verified visually); a certificate can be verified by its code; the logo is placed unmodified.

### M22 — Reports & Dashboards
Purpose: decisions from data, without AI.
Capability: standard reports — membership by unit/stage/status, attendance trends, advancement pipeline, fee collection and arrears, expenses by category, activity participation, inventory status; date-range and unit filters; CSV and PDF export; a role-scoped dashboard with real counts.
Acceptance: every number on a dashboard is a query result (no constant); each report is covered by a test asserting its total against fixture data; export matches the on-screen figures.

### M23 — Audit, Roles & Permissions
Purpose: rule 14, made real.
Capability: role catalogue (system roles + configurable), permission matrix per module and action, data scope (organization / sector / unit / own / own children), user accounts with invitation, session management, audit log of sensitive actions.
Acceptance: every server action asserts a permission and a scope; a matrix test proves each role is refused where it should be; the audit log records actor, action, entity, before/after where relevant, IP and time; privileged actions require MFA.

### M24 — Settings & Organization Configuration
Purpose: the parts that must be configurable, not coded.
Capability: organization profile and branding (logo uploaded as-is, never altered), languages enabled, default language and direction, timezone, currency, membership year, numbering formats, notification templates, backup/export and restore.
Acceptance: changing the default language changes the whole UI direction and strings; the logo is stored and rendered without transformation; an export produces a restorable archive (tested by restoring into a clean database).

---

## 5. Non-functional requirements

| ID | Requirement | Target |
|---|---|---|
| NFR-01 | Scale | 5,000 members, 5,000 user accounts, 10 years of attendance and finance history without redesign |
| NFR-02 | Performance | p95 server response < 400 ms for list pages at 5,000 members; check-in screen interactive < 1 s on a mid-range phone |
| NFR-03 | Availability | 99.5% monthly target on the chosen platform; graceful degradation of the PWA shell when offline |
| NFR-04 | Localisation | Full Arabic (RTL, default) and English (LTR); no hardcoded strings; correct Arabic shaping and numerals |
| NFR-05 | Accessibility | WCAG 2.1 AA intent: keyboard reachable, visible focus, contrast in light and dark, labelled controls |
| NFR-06 | Responsive | 360 px to 1440 px; check-in and member views designed for one-handed phone use |
| NFR-07 | PWA | Installable, offline shell, cached static assets; **no offline writes in v1** (documented limitation) |
| NFR-08 | Security | See `SECURITY.md`; backend authorization on every route; encrypted sensitive fields; audit log |
| NFR-09 | Privacy | Data minimisation for minors; no third-party analytics that receive personal data; no external AI |
| NFR-10 | Cost | Free tier at launch; a documented monthly ceiling; no card on file without owner approval |
| NFR-11 | Operability | One-command local setup; migrations versioned; backup and restore documented and tested |
| NFR-12 | Maintainability | Modular boundaries, typed end to end, tests for money, permissions and attendance |
| NFR-13 | Data portability | Full export of members, attendance, finance and documents in open formats |
| NFR-14 | No AI | No model inference, no generated content, no scoring, no chatbot anywhere in the product |

---

## 6. Out of scope for v1

- Native iOS/Android apps (the PWA covers installation).
- Online payment collection (card/wallet gateway) — recorded as a future decision, not a v1 feature.
- SMS and WhatsApp messaging from the system (cost; see B-08).
- Government or federation data exchange.
- Multi-organization tenancy (one organization, as stated).
- Any AI capability.
- Public member-facing website beyond the enrollment form.

---

## 7. Open questions for the owner (critical only)

Grouped and limited, per rule 16. Each is also in `BLOCKERS.md`.

1. **Stage definitions** — the exact male and female stage names, age bands, and progression requirements used by Alpha Scouts. (Placeholders are configured, not hardcoded, until answered.)
2. **Existing data** — Google Drive contains `Scout Data` and `Attendence Scout` spreadsheets. Are these the current member and attendance registers to migrate from? If yes, migration is a stage of its own and the data stays out of development environments.
3. **Fee structure** — annual subscription amount, instalments allowed, discounts policy.
4. **Repository** — the GitHub organization/account that must own the private repository, and the access route the owner authorizes.
5. **Hosting and database provider** — which free-tier provider the owner authorizes, and whether a domain exists for the stable URL.
6. **Logo file** — the official, original logo asset (used unmodified).

---

## 8. Requirement change control

A requirement is added, changed or dropped only by the owner's instruction. Each change is recorded in `CHANGELOG.md` and, where it alters scope or design, as an ADR in `DECISIONS.md`. The 24-module count is a fixed scope constraint from the constitution: a new need is either fitted into an existing module or the count changes by the owner's decision, not silently.
