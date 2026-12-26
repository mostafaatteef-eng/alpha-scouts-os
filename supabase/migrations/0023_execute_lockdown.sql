-- 0023_execute_lockdown.sql — the internal functions keep execute for signed-in callers only.
--
-- A function is executable by PUBLIC the moment it is created, and `grant execute ... to
-- authenticated` does not take that away. 0020 revoked PUBLIC before granting; 0021 and 0022
-- granted to authenticated without that revoke, so the `app.` functions kept PUBLIC = X. The app
-- schema is not exposed through PostgREST, so nothing was reachable from outside, but the grant is
-- wider than the design says and it is exactly the kind of thing that becomes reachable the day
-- someone exposes a schema.
--
-- The rule for every function from here on: revoke first, then grant.
--   revoke all on function <signature> from public;
--   revoke all on function <signature> from anon, service_role;
--   grant execute on function <signature> to authenticated;

revoke all on function app.list_activities(uuid, text, text, date, date) from public;
revoke all on function app.list_activities(uuid, text, text, date, date) from anon, service_role;
grant execute on function app.list_activities(uuid, text, text, date, date) to authenticated;

revoke all on function app.create_activity(uuid, jsonb) from public;
revoke all on function app.create_activity(uuid, jsonb) from anon, service_role;
grant execute on function app.create_activity(uuid, jsonb) to authenticated;

revoke all on function app.update_activity_draft(uuid, jsonb) from public;
revoke all on function app.update_activity_draft(uuid, jsonb) from anon, service_role;
grant execute on function app.update_activity_draft(uuid, jsonb) to authenticated;
