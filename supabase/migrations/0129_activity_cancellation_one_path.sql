-- 0129_activity_cancellation_one_path.sql — M08: there is one way to cancel an activity.
--
-- 0052's `app.transition_activity` moves an activity along a published edge and does exactly one thing: it changes the
-- status. For every other move that is correct. For `cancelled` it is not: a cancellation that only changes a column
-- leaves the registrations standing, the invoices asking for money for an activity that will not happen, the paid fees
-- in the ledger and the registrants unaware — which is the defect the owner reported («الفلوس المدفوعة على نشاط ملغي
-- مش بتترجع»).
--
-- So the generic move is closed for `cancelled`, and the refusal names the function that does the whole thing
-- (0128's `app.activity_cancel`). The workflow still decides whether the move exists and who may make it — this file
-- only makes sure that whichever path is taken ends in the same place.
--
-- `create or replace`, no table, no column, no policy: applying it twice is a no-op.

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

  -- Already there: the same answer, no second audit entry.
  if v_from = p_to then
    return jsonb_build_object('activity_id', p_activity, 'status', v_from, 'changed', false);
  end if;

  -- A cancellation is not a status move. One path, so the fees and the notices cannot be skipped by using the other.
  if p_to = 'cancelled' then
    raise exception 'cancelling an activity releases its fees and tells the registrants, so it is not a plain transition'
      using errcode = '22023', hint = 'call public.activity_cancel(activity_id, reason)';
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

  -- 3. Approving your own work, when the configuration says you may not.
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
