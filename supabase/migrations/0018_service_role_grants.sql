-- 0018_service_role_grants.sql — the narrow privileges the provisioning script needs.
--
-- `service_role` bypasses row level security by design, so every table granted here is fully
-- open to it. The grants are therefore limited to what the bootstrap script
-- (db/scripts/bootstrap-synthetic-member.mjs) actually touches: no attendance, no finance, no
-- health, no documents, no audit log.
--
-- Supabase creates the role; a local test database may not have it, so it is created here if
-- missing. Creating the role grants nothing on its own.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit;
  end if;
end $$;

grant usage on schema public to service_role;
grant usage on schema app to service_role;

-- Provisioning: profile, role assignment, account state, an application, the member row.
grant select, insert, update on profiles to service_role;
grant select, insert, update on user_roles to service_role;
grant select, insert, update on accounts to service_role;
grant select, insert, update on applications to service_role;
grant select, insert, update on members to service_role;

-- Read-only where the script only reads.
grant select on organizations, organizational_sections, scout_stages, units, subunits,
  subunit_types, position_definitions, guardians, member_guardians, application_decisions,
  application_windows, configuration to service_role;

grant usage, select on sequence member_number_seq to service_role;
grant usage, select on sequence application_attempts_id_seq to service_role;

-- Only the functions the provisioning path calls.
grant execute on function app.next_membership_number(uuid) to service_role;
grant execute on function app.issue_membership_number(uuid) to service_role;
grant execute on function app.submit_application(uuid, jsonb) to service_role;
grant execute on function app.decide_application(uuid, app.application_decision, text) to service_role;
grant execute on function app.import_member(uuid, jsonb, text) to service_role;
grant execute on function app.org_tree(uuid) to service_role;
grant execute on function app.public_window_state(uuid) to service_role;
