-- 0308_the_login_helpers_leave_the_client_surface.sql — two helpers stop being callable by a signed-in client.
--
-- 0013 granted execute on `app.resolve_membership_login` and `app.record_login_attempt` to `authenticated`, and never
-- revoked the PUBLIC default that every function carries. Their only caller is the `membership-signin` Edge Function,
-- which reaches them through the service-role wrappers in 0019 — a signed-in client needs neither, and nothing in the
-- product calls them from a browser.
--
-- Why it matters: `resolve_membership_login` answers a user id for a valid membership number and null for anything else,
-- and it spends the same per-identifier attempt budget the real sign-in spends. Reachable by a client it is an
-- enumeration oracle ("does this number exist") and a way to exhaust somebody else's allowance. The `app` schema is not
-- exposed by PostgREST today, which is the only reason this has not been a hole; that exposure is a configuration
-- change away, and the grant is the part that lives in this repository.
--
-- The two public wrappers in 0019 keep their service_role grant. They are the supported door.

revoke all on function app.resolve_membership_login(text, inet) from public;
revoke all on function app.record_login_attempt(text, inet, boolean) from public;
revoke all on function app.resolve_membership_login(text, inet) from anon, authenticated;
revoke all on function app.record_login_attempt(text, inet, boolean) from anon, authenticated;

grant execute on function app.resolve_membership_login(text, inet) to service_role;
grant execute on function app.record_login_attempt(text, inet, boolean) to service_role;

-- The version row is part of the migration: a file that ran without recording itself leaves production
-- looking unapplied for ever, and the drift gate reading a database that is already changed.
insert into supabase_migrations.schema_migrations (version, name)
values ('0308', 'the_login_helpers_leave_the_client_surface')
on conflict (version) do nothing;
