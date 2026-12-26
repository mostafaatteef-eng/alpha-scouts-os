-- 0040_migration_history.sql — record what is already applied, so "applied" stops being a guess.
--
-- The project never had supabase_migrations.schema_migrations, so every question about which
-- migrations are on the remote had to be answered by testing whether the objects exist. This
-- migration creates the table the Supabase CLI reads and records the migrations that are provably
-- applied.
--
-- This is a record, not a re-run: nothing here creates a table, a function, a policy or a grant that
-- the earlier migrations did not already create. No file in supabase/migrations was changed.
--
-- How each of the forty was verified on the remote before being recorded:
--   * thirty-one create tables, functions or columns: every object name in the file was checked
--     against information_schema / pg_proc, and none was missing;
--   * nine change data or privileges only (0009, 0010, 0018, 0023, 0024, 0025, 0037, 0038, 0039):
--     each was checked by its effect — the policies exist, the write privileges are absent, the
--     PUBLIC execute is revoked, the organisation name and rover age bands match, the five
--     permission rows are present, leader no longer holds organization.assign, and the ten roles
--     with fifteen mapped posts are there.
--
-- inserted_at carries the date each file entered the repository, taken from git, because the actual
-- application times were never recorded anywhere. It is the closest honest date available.
--
-- The file prefixes are 0001..0039 rather than CLI timestamps, so `supabase migration list` will not
-- pair these rows with the files automatically. The table is an accurate record even where the CLI
-- cannot line it up.

create schema if not exists supabase_migrations;

create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  statements text[],
  name text,
  created_by text,
  idempotency_key text,
  inserted_at timestamptz not null default now()
);

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0001', 'core', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0002', 'identity', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0003', 'organization', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0004', 'members', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0004b', 'helpers', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0005', 'programme', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0006', 'finance', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0007', 'operations', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0008', 'audit', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0009', 'rls', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0010', 'grants', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0011', 'authorization', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0012', 'permission_catalog', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0013', 'authn', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0014', 'organization_module', 'asos-provisioning', '2026-12-26T16:55:16+02:00'),
  ('0015', 'members_registry', 'asos-provisioning', '2026-12-26T16:57:19+02:00'),
  ('0016', 'enrollment', 'asos-provisioning', '2026-12-26T16:58:44+02:00'),
  ('0017', 'public_application', 'asos-provisioning', '2026-12-26T17:02:50+02:00'),
  ('0018', 'service_role_grants', 'asos-provisioning', '2026-12-26T17:15:49+02:00'),
  ('0019', 'authn_wrappers', 'asos-provisioning', '2026-12-26T17:15:49+02:00'),
  ('0020', 'public_rpc_wrappers', 'asos-provisioning', '2026-12-26T17:42:45+02:00'),
  ('0021', 'activities', 'asos-provisioning', '2026-12-26T18:03:52+02:00'),
  ('0022', 'activity_writes', 'asos-provisioning', '2026-12-26T18:03:52+02:00'),
  ('0023', 'execute_lockdown', 'asos-provisioning', '2026-12-26T18:15:36+02:00'),
  ('0024', 'org_identity_and_age_bands', 'asos-provisioning', '2026-12-26T18:15:36+02:00'),
  ('0025', 'execute_lockdown_rest', 'asos-provisioning', '2026-12-26T18:24:09+02:00'),
  ('0026', 'public_application_endpoint', 'asos-provisioning', '2026-12-26T18:46:11+02:00'),
  ('0027', 'phase01_foundation', 'asos-provisioning', '2026-12-26T18:46:11+02:00'),
  ('0028', 'raci_engine', 'asos-provisioning', '2026-12-26T18:46:11+02:00'),
  ('0029', 'activation_codes', 'asos-provisioning', '2026-12-26T18:46:11+02:00'),
  ('0030', 'activation_candidates', 'asos-provisioning', '2026-12-26T19:07:51+02:00'),
  ('0031', 'org_structure_writes', 'asos-provisioning', '2026-12-26T19:17:07+02:00'),
  ('0032', 'grants_and_audit_columns', 'asos-provisioning', '2026-12-26T19:23:44+02:00'),
  ('0033', 'org_chart_leaders_and_permissions', 'asos-provisioning', '2026-12-26T20:03:04+02:00'),
  ('0034', 'appointments', 'asos-provisioning', '2026-12-26T20:03:04+02:00'),
  ('0035', 'appointment_scope_and_people', 'asos-provisioning', '2026-12-26T20:03:04+02:00'),
  ('0036', 'media_publications', 'asos-provisioning', '2026-12-26T20:20:43+02:00'),
  ('0037', 'phase2_screen_permissions', 'asos-provisioning', '2026-12-26T20:32:43+02:00'),
  ('0038', 'remove_leader_assign', 'asos-provisioning', '2026-12-26T20:34:00+02:00'),
  ('0039', 'functional_roles', 'asos-provisioning', '2026-12-26T20:38:59+02:00')
on conflict (version) do nothing;
