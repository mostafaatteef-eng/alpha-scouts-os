-- 0032_grants_and_audit_columns.sql — what the deployed roles actually need, and the audit columns that
-- were left empty.
--
-- Two fixes, both found on the live database rather than in the harness:
--
-- 1. `service_role` could not read `activation_codes`. The activation function reads the code table to
--    check a code, so the role holding the service key needs SELECT on it. It was granted by hand on the
--    remote to get past a 403; a hand grant is not a migration and would be lost on the next environment.
--
-- 2. `audit_events.actor_role`, `actor_scope` and `reason` were empty on every row. The columns exist and
--    the specification asks for them; `audit_write` simply never filled them. A trail that does not say
--    which role the actor was acting in, in which scope, or why is a trail that cannot answer the question
--    it exists for.

grant select on public.activation_codes to service_role;

-- ---------------------------------------------------------------- the audit trail fills its own columns

-- The old seven-argument form is dropped rather than kept beside the new one: with defaults on both, a
-- six-argument call would match either and Postgres would refuse it as ambiguous.
drop function if exists app.audit_write(text, text, uuid, text, text, jsonb, text);

create or replace function app.audit_write(
  p_event_type text,
  p_resource_type text,
  p_resource_id uuid,
  p_action text,
  p_result text,
  p_summary jsonb default null,
  p_classification text default 'internal',
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_actor uuid := app.current_user_id();
  v_role text;
  v_scope uuid;
begin
  -- The role the actor was acting in, and the scope they were acting on. Taken from their own active
  -- assignment, most senior first, so the trail names a real role rather than "authenticated".
  select ur.role_code, ur.scope_id
    into v_role, v_scope
    from user_roles ur
   where ur.user_id = v_actor
     and (ur.expires_on is null or ur.expires_on >= current_date)
   order by case ur.role_code
              when 'admin' then 0 when 'safety' then 1 when 'finance' then 2
              when 'leader' then 3 else 4 end,
            ur.scope_type
   limit 1;

  insert into audit_events (
    event_type, actor_id, actor_role, actor_scope, resource_type, resource_id, action, result,
    reason, redacted_change_summary, security_classification
  ) values (
    p_event_type, v_actor, v_role, v_scope, p_resource_type, p_resource_id, p_action, p_result,
    -- the reason is a first-class column; a summary that carries one fills it, so callers do not have to
    -- remember to pass it twice
    coalesce(p_reason, nullif(p_summary ->> 'reason', '')),
    p_summary, p_classification
  );
end;
$$;

revoke all on function app.audit_write(text, text, uuid, text, text, jsonb, text, text) from public;
revoke all on function app.audit_write(text, text, uuid, text, text, jsonb, text, text) from anon, authenticated;
