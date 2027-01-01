# 2027-01-01 — the consent system is removed, including the camp answer

**Decision (owner):** remove the digital consent system from the product entirely, and remove the camp per-participant
guardian answer with it. Migration `0361_consent_removal.sql` carries it out.

**His words:** «شيلها خالص» (28 December 2026, on the consent system), and on 1 January 2027, asked whether the camp-trip
guardian answer goes with it, «الاثنين» — both.

## What this removes

- The legal consent system: `consent_texts`, `guardian_consents`, `consent_requests`, `consent_withdrawals`,
  `consent_verification_codes`, `consent_settings`, and the 51 functions that served them.
- The camp per-participant guardian answer: the `consents` table (0005), `app.camp_consents` / `app.camp_consent_record`
  (0320), and the guardian's own camp answer `app.guardian_camp_consents` / `app.guardian_camp_consent_answer` (0353).
- The screens: `/parent/consents`, the parent consent register, the preview entry, the camp screen's guardian-consent
  section, and the bulk consent surface (withdrawn in 0189, its copy removed here).

## What stays

- Activity registration, unchanged except that it no longer carries a consent column: activity open, member active, in
  scope, in unit, not already registered, waitlist when full.
- The two archive tables `consent_texts_archive_20261228` and `consent_settings_archive_20261228` (0189) — the record of
  the seeded legal text and the settings row. They are the only consent data that ever existed: every other consent
  table held zero rows on production.
- Media publication's own consent fields (`consent_basis`, `consent_given_by`, `consent_recorded_on`) and the admission
  document kind `guardian_consent`. Neither is part of this system: one is who allowed a picture to be published, the
  other is a paper a family hands in.

## What is now missing, and that it was chosen

**A camp runs with no guardian answer recorded anywhere.** Nothing in the product now asks a guardian to agree to a
camp trip, and nothing stores the answer if one is given on paper. This was put to the owner as a recommendation to
keep the camp answer while dropping the legal consent system, because the camp answer is an operational fact a leader
needs on the day, not a legal instrument. He chose to remove both. The gap is his decision, not an oversight, and a
future reader should not "restore" it without asking him first.

## Left deliberately in place

The `consent.*` permission rows and the `consents` capability key stay. `app.my_capabilities` derives that key from
`consent.view`, and `db/scripts/verify-schema.mjs` compares the application's key list against the database's exactly;
removing it on one side only fails the gate, and removing it on both means rewriting the capability chain that several
later migrations assert. It now opens nothing: no function and no screen checks it. Removing it is a separate, tidy-up
change.
