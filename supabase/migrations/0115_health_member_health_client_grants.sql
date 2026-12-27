-- 0115_health_member_health_client_grants.sql
-- M17 correction, found by verification against production on 2026-12-27, not by the local gate.
--
-- `member_health` predates M17 (0083 created it) and kept the privileges the project's default privileges had granted
-- to every role. That contradicts the module's design (ADR-043, 0104): the medical record is read and written only
-- through `app.member_health_read` / `app.member_health_write`, both SECURITY DEFINER, and the ciphertext is never
-- handed to a client role at all.
--
-- What the extra privileges did and did not allow, stated precisely:
--   * Not reachable through the public API. PostgREST exposes no TRUNCATE, and `anon` held no SELECT/INSERT/UPDATE/
--     DELETE on the table, so the public anon key alone could not read it and could not empty it.
--   * `authenticated` held all seven privileges, so any signed-in account — every scout and guardian has that role —
--     could read the table's ciphertext rows and metadata directly, outside the audited read path in 0106. That is the
--     part that breaks the design.
--   * TRUNCATE and REFERENCES are not row operations and row level security does not filter them, so those privileges
--     were wrong for any connection that arrives with one of these roles.
--
-- The application never reads these tables directly: `src/core/health/index.ts` calls `member_health_read`,
-- `member_health_write` and `health_incidents_list` only, and no edge function touches them. Every privilege is
-- therefore revoked from every client role and from service_role, matching `health_incidents`, which 0104 already
-- closed. The RLS policies 0105 writes on `member_health` stay in place and are now inert; they are left for the module
-- owner to drop rather than deleted here.
--
-- The guard keeps the file runnable on the in-process PGlite the local gate uses, where those roles do not exist.

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on member_health from %I', r);
    end if;
  end loop;
end $$;
