-- 0010_grants.sql — privileges for the Supabase `authenticated` role.
-- RLS decides which rows; grants decide which objects are reachable at all.
-- `anon` gets nothing: the public enrollment form will go through a dedicated Edge Function.

grant usage on schema public, app to authenticated;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema app to authenticated;

-- The audit log is written only by its security-definer trigger: no direct writes.
revoke insert, update, delete on audit_log from authenticated;
