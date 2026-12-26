-- 0025_execute_lockdown_rest.sql — the same rule as 0023, applied to the five functions that came
-- before it.
--
-- `org_tree`, `search_members`, `pending_applications`, `submit_application` and `decide_application`
-- were created before the revoke-first rule existed. 0020 revoked PUBLIC on the `public.` wrappers,
-- but the `app.` functions underneath kept the default `PUBLIC = X`, and the wrappers themselves
-- carry it too wherever the grant was re-issued after the revoke. None of it is reachable today
-- because the `app.` schema is not exposed through PostgREST, and that is precisely the kind of
-- "not reachable today" that becomes reachable the day someone exposes a schema.
--
-- The rule, unchanged from 0023: revoke first, then grant.

revoke all on function app.org_tree(uuid) from public;
revoke all on function app.org_tree(uuid) from anon, service_role;
grant execute on function app.org_tree(uuid) to authenticated;

revoke all on function app.search_members(uuid, text, uuid, uuid, app.member_status, int, int) from public;
revoke all on function app.search_members(uuid, text, uuid, uuid, app.member_status, int, int) from anon, service_role;
grant execute on function app.search_members(uuid, text, uuid, uuid, app.member_status, int, int) to authenticated;

revoke all on function app.pending_applications(uuid, app.application_status) from public;
revoke all on function app.pending_applications(uuid, app.application_status) from anon, service_role;
grant execute on function app.pending_applications(uuid, app.application_status) to authenticated;

revoke all on function app.submit_application(uuid, jsonb) from public;
revoke all on function app.submit_application(uuid, jsonb) from anon, service_role;
grant execute on function app.submit_application(uuid, jsonb) to authenticated;

revoke all on function app.decide_application(uuid, app.application_decision, text) from public;
revoke all on function app.decide_application(uuid, app.application_decision, text) from anon, service_role;
grant execute on function app.decide_application(uuid, app.application_decision, text) to authenticated;

-- The public wrappers: submit_application is the one that must stay open to an anonymous caller,
-- because the public enrolment window has no session. It is granted to anon on purpose, and that
-- grant is the only one here that an anonymous caller keeps.
revoke all on function public.org_tree(uuid) from public;
revoke all on function public.org_tree(uuid) from anon, service_role;
grant execute on function public.org_tree(uuid) to authenticated;

revoke all on function public.search_members(uuid, text, uuid, uuid, text, int, int) from public;
revoke all on function public.search_members(uuid, text, uuid, uuid, text, int, int) from anon, service_role;
grant execute on function public.search_members(uuid, text, uuid, uuid, text, int, int) to authenticated;

revoke all on function public.pending_applications(uuid, text) from public;
revoke all on function public.pending_applications(uuid, text) from anon, service_role;
grant execute on function public.pending_applications(uuid, text) to authenticated;

revoke all on function public.decide_application(uuid, text, text) from public;
revoke all on function public.decide_application(uuid, text, text) from anon, service_role;
grant execute on function public.decide_application(uuid, text, text) to authenticated;

revoke all on function public.submit_application(uuid, jsonb) from public;
grant execute on function public.submit_application(uuid, jsonb) to anon, authenticated;
