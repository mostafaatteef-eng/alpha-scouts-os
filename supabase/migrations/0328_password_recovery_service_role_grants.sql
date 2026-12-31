-- 0328_password_recovery_service_role_grants.sql — the edge function can call the two functions it needs.
--
-- 0327 revoked the two server-side functions from `public`, `anon` and `authenticated`, which is right: neither the
-- browser nor a signed-in person may call them. It did not grant them back to `service_role`, and revoking from
-- `public` takes the default grant away from everyone who was relying on it. The edge function connects as
-- `service_role`, so every redeem answered 500 — found in the end-to-end test, not by reading the file.
--
-- The rule this restores: a function is callable by exactly the roles that need it, and `service_role` is one of them.

grant usage on schema private to service_role;
grant execute on function app.find_password_recovery(text) to service_role;
grant execute on function app.settle_password_recovery(uuid, boolean) to service_role;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0328', 'password_recovery_service_role_grants', 'asos-agent')
on conflict (version) do nothing;
