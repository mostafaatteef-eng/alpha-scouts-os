-- 0255_badge_approval_is_a_decision.sql — approving a badge asks `progression.approve`, and nothing else.
--
-- `0155` recorded the owner's decision of 2026-12-27 in its own comment — «the leader records, the administrator
-- approves» — and then wrote the guard as
--
--     app.is_admin() or has_permission('progression.approve') or has_permission('progression.manage')
--
-- The last disjunct undoes the decision: `unit_leader` holds `progression.manage` and not `progression.approve`, so a
-- unit leader could approve a badge, while the certificate path (`0111`) refuses them the same kind of act because it
-- asks for `progression.approve` alone. Two acts of the same kind, gated by two different codes, is how a system ends
-- up with an authority nobody granted. Found on 2026-12-28 while moving the leadership roles into the leader portal:
-- copying `unit_leader`'s grants into the deprecated `leader` role turned three harness refusals green at once, and the
-- badge one led here.
--
-- What changes: `app.approve_badge` and `app.reject_badge` ask `progression.approve`; `app.badge_capabilities` answers
-- the same, so the button and the function cannot disagree. Nothing else in either function moves — both bodies are
-- replaced verbatim from `0155` with the one predicate narrowed.
--
-- What does NOT change: `revoke`. Taking an approved badge back is `progression.manage`, and it stays there. It is the
-- same class of act as approval on paper, but the write function and the screen both ask for management today, and
-- moving it would take the act away from the unit leader who records badges without an owner's ruling to do so. It is
-- recorded in BLOCKERS as a question, not changed here.
--
-- Idempotent: `create or replace` throughout.

create or replace function app.approve_badge(p_member uuid, p_badges uuid[])
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_badge uuid;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.approve', v_m.unit_id)) then
    raise exception 'not allowed to approve a badge in this unit' using errcode = '42501';
  end if;

  if p_badges is null or array_length(p_badges, 1) is null then
    perform app.save_problem('badge_not_pending');
  end if;

  foreach v_badge in array p_badges loop
    select * into v_row from member_badges mb
     where mb.member_id = p_member and mb.badge_id = v_badge;
    if not found or v_row.status <> 'pending' then
      perform app.save_problem('badge_not_pending', jsonb_build_object('badge_id', v_badge::text));
    end if;

    update member_badges mb
       set status = 'approved', approved_by = app.current_user_id(), approved_at = now()
     where mb.id = v_row.id;

    insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id)
    values (v_m.organization_id, p_member, v_badge, 'approved', app.current_user_id());

    perform app.audit_write('progression.badge_approved', 'member_badges', v_row.id, 'update', 'success',
      jsonb_build_object('member_id', p_member, 'badge_id', v_badge), 'internal');
  end loop;

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.approve_badge(uuid, uuid[]) from public, anon;
grant execute on function app.approve_badge(uuid, uuid[]) to authenticated;

/**
 * A claim the approver does not accept. The reason is required: «rejected» with no sentence is a scout who cannot tell
 * what to do next, and a leader who cannot tell whether to record it again.
 */
create or replace function app.reject_badge(p_member uuid, p_badge uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.approve', v_m.unit_id)) then
    raise exception 'not allowed to reject a badge in this unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    perform app.save_problem('reject_reason_required');
  end if;

  select * into v_row from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge;
  if not found or v_row.status <> 'pending' then
    perform app.save_problem('badge_not_pending');
  end if;

  update member_badges mb
     set status = 'rejected', rejected_at = now(), reject_reason = btrim(p_reason)
   where mb.id = v_row.id;

  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, reason)
  values (v_m.organization_id, p_member, p_badge, 'rejected', app.current_user_id(), btrim(p_reason));

  perform app.audit_write('progression.badge_rejected', 'member_badges', v_row.id, 'update', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge), 'internal');

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.reject_badge(uuid, uuid, text) from public, anon;
grant execute on function app.reject_badge(uuid, uuid, text) to authenticated;

/**
 * Taking an approved badge back (سحب). `progression.manage` or the administrator: a badge on a child's record is not
 * removed by the same click that added it, and the reason is required for the same reason a rejection's is.
 */
create or replace function app.revoke_badge(p_member uuid, p_badge uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to revoke a badge in this unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    perform app.save_problem('revoke_reason_required');
  end if;

  select * into v_row from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge;
  if not found or v_row.status <> 'approved' then
    perform app.save_problem('badge_not_approved');
  end if;

  update member_badges mb
     set status = 'revoked', revoked_at = now(), revoke_reason = btrim(p_reason)
   where mb.id = v_row.id;

  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, reason)
  values (v_m.organization_id, p_member, p_badge, 'revoked', app.current_user_id(), btrim(p_reason));

  perform app.audit_write('progression.badge_revoked', 'member_badges', v_row.id, 'update', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge), 'internal');

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.revoke_badge(uuid, uuid, text) from public, anon;
grant execute on function app.revoke_badge(uuid, uuid, text) to authenticated;

/**
 * The leader takes back their own claim, before anybody has approved it.
 *
 * The row leaves `member_badges` — a claim nobody accepted is not part of the scout's record — and the event log keeps
 * that it was made and withdrawn. Only the hand that recorded it, or the administrator, may withdraw it: an approver
 * who disagrees uses `reject_badge`, which leaves the refusal visible on the record instead of erasing it.
 */
create or replace function app.withdraw_badge(p_member uuid, p_badge uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.create', v_m.unit_id)
                              or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to withdraw a badge claim in this unit' using errcode = '42501';
  end if;

  select * into v_row from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge;
  if not found or v_row.status <> 'pending' then
    perform app.save_problem('badge_not_pending');
  end if;
  if not app.is_admin() and v_row.awarded_by is distinct from app.current_user_id() then
    perform app.save_problem('badge_not_yours_to_withdraw');
  end if;

  delete from member_badges mb where mb.id = v_row.id;

  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, evidence)
  values (v_m.organization_id, p_member, p_badge, 'withdrawn', app.current_user_id(), v_row.evidence);

  perform app.audit_write('progression.badge_withdrawn', 'member_badges', v_row.id, 'delete', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge), 'internal');

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.withdraw_badge(uuid, uuid) from public, anon;
grant execute on function app.withdraw_badge(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- the public wrappers
-- Invoker wrappers, like every other module's (0032): the browser calls `public.*`, and the permission is asked inside.

create or replace function public.grant_badge(p_member uuid, p_badges uuid[], p_evidence text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.grant_badge(p_member, p_badges, p_evidence)
$$;

create or replace function app.reject_badge(p_member uuid, p_badge uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.approve', v_m.unit_id)) then
    raise exception 'not allowed to reject a badge in this unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    perform app.save_problem('reject_reason_required');
  end if;

  select * into v_row from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge;
  if not found or v_row.status <> 'pending' then
    perform app.save_problem('badge_not_pending');
  end if;

  update member_badges mb
     set status = 'rejected', rejected_at = now(), reject_reason = btrim(p_reason)
   where mb.id = v_row.id;

  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, reason)
  values (v_m.organization_id, p_member, p_badge, 'rejected', app.current_user_id(), btrim(p_reason));

  perform app.audit_write('progression.badge_rejected', 'member_badges', v_row.id, 'update', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge), 'internal');

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.reject_badge(uuid, uuid, text) from public, anon;
grant execute on function app.reject_badge(uuid, uuid, text) to authenticated;

/**
 * Taking an approved badge back (سحب). `progression.manage` or the administrator: a badge on a child's record is not
 * removed by the same click that added it, and the reason is required for the same reason a rejection's is.
 */
create or replace function app.revoke_badge(p_member uuid, p_badge uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to revoke a badge in this unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    perform app.save_problem('revoke_reason_required');
  end if;

  select * into v_row from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge;
  if not found or v_row.status <> 'approved' then
    perform app.save_problem('badge_not_approved');
  end if;

  update member_badges mb
     set status = 'revoked', revoked_at = now(), revoke_reason = btrim(p_reason)
   where mb.id = v_row.id;

  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, reason)
  values (v_m.organization_id, p_member, p_badge, 'revoked', app.current_user_id(), btrim(p_reason));

  perform app.audit_write('progression.badge_revoked', 'member_badges', v_row.id, 'update', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge), 'internal');

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.revoke_badge(uuid, uuid, text) from public, anon;
grant execute on function app.revoke_badge(uuid, uuid, text) to authenticated;

/**
 * The leader takes back their own claim, before anybody has approved it.
 *
 * The row leaves `member_badges` — a claim nobody accepted is not part of the scout's record — and the event log keeps
 * that it was made and withdrawn. Only the hand that recorded it, or the administrator, may withdraw it: an approver
 * who disagrees uses `reject_badge`, which leaves the refusal visible on the record instead of erasing it.
 */
create or replace function app.withdraw_badge(p_member uuid, p_badge uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.create', v_m.unit_id)
                              or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to withdraw a badge claim in this unit' using errcode = '42501';
  end if;

  select * into v_row from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge;
  if not found or v_row.status <> 'pending' then
    perform app.save_problem('badge_not_pending');
  end if;
  if not app.is_admin() and v_row.awarded_by is distinct from app.current_user_id() then
    perform app.save_problem('badge_not_yours_to_withdraw');
  end if;

  delete from member_badges mb where mb.id = v_row.id;

  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, evidence)
  values (v_m.organization_id, p_member, p_badge, 'withdrawn', app.current_user_id(), v_row.evidence);

  perform app.audit_write('progression.badge_withdrawn', 'member_badges', v_row.id, 'delete', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge), 'internal');

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.withdraw_badge(uuid, uuid) from public, anon;
grant execute on function app.withdraw_badge(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- the public wrappers
-- Invoker wrappers, like every other module's (0032): the browser calls `public.*`, and the permission is asked inside.

create or replace function public.grant_badge(p_member uuid, p_badges uuid[], p_evidence text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.grant_badge(p_member, p_badges, p_evidence)
$$;

create or replace function app.badge_capabilities()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'view',    (app.is_admin() or app.has_permission('progression.view', null)),
    -- Recording a badge is `progression.create`, which the leader template already carries: the act a unit leader
    -- does while running their unit, and the one the module was missing.
    'grant',   (app.is_admin() or app.has_permission('progression.create', null)
                                  or app.has_permission('progression.manage', null)),
    -- The second look, and only `progression.approve` grants it: approval is a decision, not management. A management
    -- code let a unit leader approve a badge while the certificate path refused them the same kind of act (0255).
    'approve', (app.is_admin() or app.has_permission('progression.approve', null)),
    'revoke',  (app.is_admin() or app.has_permission('progression.manage', null)),
    'admin',   app.is_admin());
end $$;

revoke all on function app.badge_capabilities() from public, anon;
grant execute on function app.badge_capabilities() to authenticated;

-- ---------------------------------------------------------------- the public wrappers

create or replace function public.member_badge_ledger(p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.member_badge_ledger(p_member)
$$;
