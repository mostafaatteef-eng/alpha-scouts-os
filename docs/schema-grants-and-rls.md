# Two schema facts that will cost someone a day

Written 2026-12-28, after both were found the hard way while backing up production and applying
0230-0235. They belong together because the same person hits both: anyone building an admin tool or a
migration helper that talks to the database the obvious way.

Project: `stuqksfglmttcgidjbhs` (alpha-scouts-os, production).

## 1. RLS off is invisible until something reads the table

`member_field_policy` was created by `0232_member_profile_changes.sql` without
`alter table ... enable row level security`. It existed on production from 15:07:46Z until
`0235_member_field_policy_rls.sql` at 15:11:19Z: **3 minutes 33 seconds**, measured from
`supabase_migrations.schema_migrations`, not from a clock.

What it exposed was small and, in this case, unreachable: 12 rows of reference data (which profile
field a scout may edit themselves), and neither `anon` nor `authenticated` holds a `SELECT` grant on
the table, so PostgREST could not serve it to anyone. That was luck, not design. A table with member
data and a grant would have been readable.

Two guards now exist, and they are the point of this note:

- `db/scripts/verify-schema.mjs` fails if any table in `public` has `relrowsecurity = false`. Its
  allowlist is empty; adding a name to it is a decision to argue in review.
- The same script fails if a migration numbered 0236 or later creates a table without enabling RLS on
  it in the same file, so the table and its RLS cannot be separated by a run. The two earlier shapes
  are exempt by number and named in the comment: 0001-0008 create tables and `0009_rls.sql` switches
  RLS on for all of them, and 0232/0235 is the case that produced the rule.

## 2. `service_role` cannot read 73 of the tables

PostgREST with the project's service key returns `permission denied for table <t>` (SQLSTATE 42501)
for 73 tables, with the hint `GRANT SELECT ON public.<t> TO service_role`. This schema revokes the
grants Supabase sets by default; `service_role` bypasses RLS but still needs a table grant.

Consequence: a backup script, an admin tool, or any script that assumes "service key means everything"
fails on those tables, and the failure looks like a bug in the tool rather than a grant that was
removed on purpose.

The tables, as measured on 2026-12-28 by `has_table_privilege('service_role', ..., 'SELECT')`
(73 of them; it was 71 before 0232 added `member_field_changes` and `member_field_policy`):

```
access_scopes, activity_fee_charges, announcements, attendance_batches, audit_events,
calendar_entries, calendar_kinds, certificate_batches, certificate_serials,
certificate_template_fields, certificate_templates, certificates, configuration_definitions,
configuration_versions, consent_requests, consent_settings, consent_settings_archive_20261228,
consent_texts, consent_texts_archive_20261228, consent_verification_codes, consent_withdrawals,
conversation_participants, conversations, departments, expense_categories, expenses,
guardian_consents, health_incident_kinds, health_incidents, invoice_credits, invoice_lines,
invoice_sequences, invoices, library_items, library_loans, media_orphan_objects,
media_publications, member_badge_events, member_document_links, member_field_changes,
member_field_policy, member_guardian_exemptions, member_health, member_import_rows,
member_imports, member_journey_step_requests, member_journey_steps, member_rank_history,
member_stage_history, member_subscriptions, membership_years, message_reads, messages,
payments, programme_badge_rules, programme_ranks, programme_tracks, raci_assignments,
raci_scope_rules, raci_tasks, raci_versions, receipt_sequences, receipts, retention_policies,
staff_accounts, subscription_plans, suppliers, transport_drivers, transport_participants,
transport_route_stops, transport_routes, transport_trips, transport_vehicles
```

What to do about it is a decision, not a chore. A read-only backup path needs a grant or a different
route; giving `service_role` blanket access to everything re-opens the question this schema closed.
Until someone decides, the working route for a full export is the SQL editor (the `postgres` role),
one query per table.
