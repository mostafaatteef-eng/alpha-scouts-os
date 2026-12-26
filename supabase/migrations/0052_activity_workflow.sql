-- 0052 — the activity workflow is configuration, and the only rule in code is that there is no rule in code.
--
-- Which status may follow which, what permission each move needs, whether a person may approve their own activity,
-- and whether an activity closes itself after it ends: all of it is published configuration in the same store as the
-- activity types and the activity fields (0043). An organisation that decides "the administrator may approve his own
-- activity after all" changes a setting, not a migration.
--
-- Two things are deliberately not configurable:
--   * no edge means no transition. A workflow with no published version refuses every move, rather than falling back
--     to a rule this file happens to remember.
--   * every transition is written to the audit, whatever the configuration says. An audit that can be switched off is
--     not an audit.
--
-- This migration adds. It does not redefine `app.propose_configuration`, `app.publish_configuration`,
-- `app.has_permission` or anything else that already exists.

-- ---------------------------------------------------------------- the shape of a workflow

/**
 * One workflow, checked before it can be stored as a version.
 *
 * The statuses are the ones the table already has; an edge that names anything else is a typo that would sit in the
 * configuration looking correct. Every edge needs a permission, because "who may move it" is the question a workflow
 * exists to answer.
 */
create or replace function app.validate_activity_workflow(p_payload jsonb)
returns void
language plpgsql
immutable
as $$
declare
  v_statuses text[] := array['draft', 'approved', 'open', 'closed', 'cancelled'];
  v_edge jsonb;
  v_from text;
  v_to text;
  v_seen text[] := '{}';
  v_key text;
begin
  if p_payload is null or coalesce(jsonb_typeof(p_payload), 'missing') <> 'object' then
    raise exception 'a workflow must be a JSON object' using errcode = '22023';
  end if;

  if not (p_payload ? 'edges') or coalesce(jsonb_typeof(p_payload -> 'edges'), 'missing') <> 'array' then
    raise exception 'a workflow needs an "edges" array' using errcode = '22023';
  end if;

  for v_edge in select * from jsonb_array_elements(p_payload -> 'edges') loop
    if coalesce(jsonb_typeof(v_edge), 'missing') <> 'object' then
      raise exception 'every edge must be an object' using errcode = '22023';
    end if;

    v_from := v_edge ->> 'from';
    v_to := v_edge ->> 'to';

    if v_from is null or not (v_from = any(v_statuses)) then
      raise exception 'an edge starts at an unknown status: %', coalesce(v_from, 'null') using errcode = '22023';
    end if;
    if v_to is null or not (v_to = any(v_statuses)) then
      raise exception 'an edge ends at an unknown status: %', coalesce(v_to, 'null') using errcode = '22023';
    end if;
    if v_from = v_to then
      raise exception 'an edge cannot start and end at %', v_from using errcode = '22023';
    end if;

    if coalesce(v_edge ->> 'permission', '') = '' then
      raise exception 'the edge % → % needs a permission', v_from, v_to using errcode = '22023';
    end if;

    if (v_from || '>' || v_to) = any(v_seen) then
      raise exception 'the edge % → % appears twice', v_from, v_to using errcode = '22023';
    end if;
    v_seen := v_seen || (v_from || '>' || v_to);
  end loop;

  -- The switches are part of the same object, and a switch that is not a boolean is a setting somebody will misread.
  foreach v_key in array array['self_approval_allowed'] loop
    if p_payload ? v_key and coalesce(jsonb_typeof(p_payload -> v_key), 'missing') <> 'boolean' then
      raise exception '% must be true or false', v_key using errcode = '22023';
    end if;
  end loop;

  if p_payload ? 'auto_close' then
    if coalesce(jsonb_typeof(p_payload -> 'auto_close'), 'missing') <> 'object' then
      raise exception 'auto_close must be an object' using errcode = '22023';
    end if;
    if p_payload -> 'auto_close' ? 'enabled'
       and coalesce(jsonb_typeof(p_payload -> 'auto_close' -> 'enabled'), 'missing') <> 'boolean' then
      raise exception 'auto_close.enabled must be true or false' using errcode = '22023';
    end if;
    if p_payload -> 'auto_close' ? 'days_after_end'
       and coalesce(jsonb_typeof(p_payload -> 'auto_close' -> 'days_after_end'), 'missing') <> 'number' then
      raise exception 'auto_close.days_after_end must be a number' using errcode = '22023';
    end if;
  end if;
end $$;

revoke all on function app.validate_activity_workflow(jsonb) from public;

-- ---------------------------------------------------------------- reading it

/** The published workflow, or null when nothing has been published. Null is what makes "no edge, no transition" true. */
create or replace function app.activity_workflow()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select app.config_value('activity', 'workflow')
$$;

revoke all on function app.activity_workflow() from public;
grant execute on function app.activity_workflow() to authenticated;

/** The edge for one move, or null. Read by the screen as well, so the buttons and the database agree on the list. */
create or replace function app.activity_workflow_edge(p_from text, p_to text)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select e
  from jsonb_array_elements(coalesce(app.activity_workflow() -> 'edges', '[]'::jsonb)) as e
  where e ->> 'from' = p_from and e ->> 'to' = p_to
  limit 1
$$;

revoke all on function app.activity_workflow_edge(text, text) from public;
grant execute on function app.activity_workflow_edge(text, text) to authenticated;

-- ---------------------------------------------------------------- proposing a change

create or replace function app.propose_activity_workflow(p_payload jsonb, p_change_reason text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  perform app.validate_activity_workflow(p_payload);
  return app.propose_configuration('activity', 'workflow', p_payload, p_change_reason, 'json');
end $$;

revoke all on function app.propose_activity_workflow(jsonb, text) from public;
grant execute on function app.propose_activity_workflow(jsonb, text) to authenticated;

create or replace function public.propose_activity_workflow(p_payload jsonb, p_change_reason text)
returns uuid language sql security invoker set search_path = public, app
as $$ select app.propose_activity_workflow(p_payload, p_change_reason) $$;

revoke all on function public.propose_activity_workflow(jsonb, text) from public;
grant execute on function public.propose_activity_workflow(jsonb, text) to authenticated;

-- ---------------------------------------------------------------- the move

/**
 * Moves an activity along one published edge.
 *
 * The order of the refusals is the order of the questions a person would ask:
 *   1. does this move exist at all? (no edge → refused, whatever the caller's permissions)
 *   2. is this person allowed to make it? (the edge names its permission)
 *   3. is this person approving their own work, when the configuration says they may not?
 *   4. is it already there? (the same move twice is not an error, and it is not a second audit entry)
 *
 * `p_force` exists for the administrator who has decided, in the configuration, that self-approval is allowed: when the
 * switch is on, this function stops asking the question. It is not a bypass of the permission.
 */
create or replace function app.transition_activity(
  p_activity uuid,
  p_to text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_from text;
  v_edge jsonb;
  v_permission text;
  v_workflow jsonb := app.activity_workflow();
  v_self_allowed boolean;
  v_actor uuid := app.current_user_id();
  v_created_by uuid;
begin
  select * into v_activity from activities where id = p_activity for update;
  if not found then
    raise exception 'unknown activity' using errcode = 'P0002';
  end if;

  v_from := v_activity.status::text;

  -- 4. Already there: the same answer, no second audit entry.
  if v_from = p_to then
    return jsonb_build_object('activity_id', p_activity, 'status', v_from, 'changed', false);
  end if;

  -- 1. The workflow decides which moves exist. No published workflow means no moves at all.
  if v_workflow is null then
    raise exception 'no activity workflow is published, so no activity can change status' using errcode = '22023',
      hint = 'propose and publish a workflow first';
  end if;

  v_edge := app.activity_workflow_edge(v_from, p_to);
  if v_edge is null then
    raise exception 'the workflow does not allow % → %', v_from, p_to using errcode = '22023';
  end if;

  -- 2. The edge names the permission that makes it, and the permission is the product's own function.
  v_permission := v_edge ->> 'permission';
  if not app.has_permission(v_permission, null) then
    raise exception 'this move needs the permission %', v_permission using errcode = '42501';
  end if;

  -- 3. Approving your own work, when the configuration says you may not. "Your own" is the person the activity is
  -- responsible to: `activities` records `responsible_user_id` and no separate author, and inventing a second author
  -- column here would be a schema change in service of a check. The switch is data, so it can be changed without a
  -- migration — which is the whole point of putting it here.
  v_self_allowed := coalesce((v_workflow -> 'self_approval_allowed')::text, 'true')::boolean;
  if not v_self_allowed then
    select a.responsible_user_id into v_created_by from activities a where a.id = p_activity;
    if v_created_by is not null and v_created_by = v_actor then
      raise exception 'this activity is yours, and the workflow does not allow approving your own work'
        using errcode = '42501', hint = 'ask another approver, or change the workflow setting';
    end if;
  end if;

  update activities set status = p_to::app.activity_status where id = p_activity;

  -- The audit is not a setting.
  perform app.audit_write('activity.transitioned', 'activities', p_activity, 'update', 'success',
    jsonb_build_object('from', v_from, 'to', p_to, 'permission', v_permission, 'reason', p_reason,
                       'self_approval_allowed', v_self_allowed), 'internal');

  return jsonb_build_object('activity_id', p_activity, 'status', p_to, 'changed', true, 'from', v_from);
end $$;

revoke all on function app.transition_activity(uuid, text, text) from public;
grant execute on function app.transition_activity(uuid, text, text) to authenticated;

create or replace function public.transition_activity(p_activity uuid, p_to text, p_reason text default null)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.transition_activity(p_activity, p_to, p_reason) $$;

revoke all on function public.transition_activity(uuid, text, text) from public;
grant execute on function public.transition_activity(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- what the screen reads

/** The published workflow and, for one activity, the moves this person may actually make from where it stands. */
create or replace function public.activity_workflow_for(p_activity uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_workflow jsonb := app.activity_workflow();
  v_from text;
  v_moves jsonb := '[]'::jsonb;
  v_edge jsonb;
begin
  if not (app.has_permission('activities.view') or app.has_permission('activities.create')) then
    raise exception 'not allowed to read the activity workflow' using errcode = '42501';
  end if;

  if p_activity is not null then
    select a.status::text into v_from from activities a where a.id = p_activity;
    if v_from is null then
      raise exception 'unknown activity' using errcode = 'P0002';
    end if;

    for v_edge in select * from jsonb_array_elements(coalesce(v_workflow -> 'edges', '[]'::jsonb)) loop
      if v_edge ->> 'from' = v_from and app.has_permission(v_edge ->> 'permission', null) then
        v_moves := v_moves || jsonb_build_array(jsonb_build_object(
          'to', v_edge ->> 'to',
          'permission', v_edge ->> 'permission',
          'label_ar', v_edge ->> 'label_ar'
        ));
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'published', v_workflow is not null,
    'workflow', v_workflow,
    'from', v_from,
    'moves', v_moves
  );
end $$;

revoke all on function public.activity_workflow_for(uuid) from public;
grant execute on function public.activity_workflow_for(uuid) to authenticated;
