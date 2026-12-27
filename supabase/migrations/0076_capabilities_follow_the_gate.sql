-- 0076_capabilities_follow_the_gate.sql — a tab's row is the gate's expression, word for word.
--
-- 0075 answered each area with `is_admin() or has_permission(code)`. That is the right shape and the wrong content for
-- two areas, and the difference is the whole point of the rule: **a tab is shown to exactly the people its screen would
-- let in.** Where a screen also opens for an appointment, or for a post on a unit, the tab has to open for the same
-- people — otherwise a unit leader with a post and no `members.view` loses the registry they can actually read, and the
-- menu starts lying in the other direction (hiding what works).
--
-- So each row below is the expression its own gate uses:
--
--   members      `app.search_members` / `app.count_members` (0066 + 0074): admin, a unit reached by `members.view`
--                from a role or a direct grant, **or a post on a unit** — the appointment the registry also opens for.
--                The post is the reason this is not `members.view` alone: a unit leader holding a post and no
--                `members.view` can read their unit's registry, and a tab that ignored the post would hide it from
--                every unit leader. A guardian's own child is deliberately **not** here: that is the parent portal's
--                business, not a seat in the administrative registry.
--   guardians    `app.can_read_guardians()` (0069), the function the guardians screens themselves call.
--   appointments `organization.assign` (to change one) or `organization.view` (to read the list).
--   activation   `users.view` (read the codes) or `users.create` (generate one).
--   new / import `members.create`; editing an existing member is `members.update`.
--
-- The rest keep 0075's shape, which already matched their gates.

create or replace function app.my_capabilities()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_registry boolean;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- The registry's own question, asked the way the registry asks it: a unit the person may read members of, or a member
  -- they may access at all (their own row, a unit they hold a post on, a child they are the guardian of).
  select app.is_admin()
      or exists (select 1 from app.member_registry_units())
      or exists (select 1 from units u where app.can_access_unit(u.id))
    into v_registry;

  return jsonb_build_object(
    -- people
    'members',       v_registry,
    'membersCreate', (app.is_admin() or app.has_permission('members.create', null)),
    'membersUpdate', (app.is_admin() or app.has_permission('members.update', null)),
    'guardians',     app.can_read_guardians(),
    'appointments',  (app.is_admin() or app.has_permission('organization.assign', null)
                                 or app.has_permission('organization.view', null)),
    'organization',  (app.is_admin() or app.has_permission('organization.view', null)
                                 or app.has_permission('organization.update', null)),
    'applications',  (app.is_admin() or app.has_permission('applications.view', null)),
    'activation',    (app.is_admin() or app.has_permission('users.view', null)
                                 or app.has_permission('users.create', null)),
    -- programme
    'activities',    (app.is_admin() or app.has_permission('activities.view', null)),
    'announcements', (app.is_admin() or app.has_permission('announcements.view', null)),
    'media',         (app.is_admin() or app.has_permission('media.view', null)),
    'calendar',      (app.is_admin() or app.has_permission('calendar.view', null)),
    'activityFields',(app.is_admin() or app.has_permission('configuration.view', null)),
    -- stores
    'inventory',     (app.is_admin() or app.has_permission('inventory.view', null)),
    'inventoryMove', (app.is_admin() or app.has_permission('inventory.update', null)
                                 or app.has_permission('inventory.manage', null)),
    -- service and attendance
    'service',       (app.is_admin() or app.has_permission('service.view', null)
                                 or app.has_permission('service.record', null)),
    'attendance',    (app.is_admin() or app.has_permission('attendance.view', null)
                                 or app.has_permission('attendance.update', null)),
    -- governance
    'configuration', (app.is_admin() or app.has_permission('configuration.view', null)),
    'roles',         (app.is_admin() or app.has_permission('roles.view', null)
                                 or app.has_permission('roles.manage', null)),
    'workflow',      (app.is_admin() or app.has_permission('workflow.view', null))
  );
end $$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;
