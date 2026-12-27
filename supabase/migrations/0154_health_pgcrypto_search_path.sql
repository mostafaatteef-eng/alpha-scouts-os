-- 0154_health_pgcrypto_search_path.sql
-- Hosted Supabase installs pgcrypto in the `extensions` schema (checked in production:
-- pg_extension.extnamespace = extensions, version 1.3). The health routines call
-- pgp_sym_encrypt / pgp_sym_decrypt with `search_path = pg_catalog, public, app`, so every
-- call failed at runtime with 42883 "function pgp_sym_decrypt(bytea, text) does not exist"
-- and the health screens showed a read error although the migration and its gate passed.
-- Adding `extensions` to the search_path fixes the calls without moving the extension.

alter function app.health_incidents_list(uuid, uuid, text, integer) set search_path = pg_catalog, public, extensions, app;
alter function app.health_incident_write(jsonb) set search_path = pg_catalog, public, extensions, app;
alter function app.health_record_json(uuid) set search_path = pg_catalog, public, extensions, app;
alter function app.member_health_write(uuid, jsonb) set search_path = pg_catalog, public, extensions, app;
