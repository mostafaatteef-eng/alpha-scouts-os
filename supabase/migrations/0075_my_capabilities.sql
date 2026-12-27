-- 0075_my_capabilities.sql — what this account may actually use, in one answer the interface can read.
--
-- The owner's rule: **a tab, a link or a button the person cannot use is not shown at all.** Not shown and then
-- refused — hidden by the same answer that would have refused it. Two things follow, and both are the reason this
-- function exists rather than each screen reading `my_permissions` for itself:
--
--   * the navigation and the gate read **one** source, so a menu item and its screen cannot disagree after the first
--     change to a permission;
--   * the interface never interprets a permission code. `members.view` and `members.update` mean what the database
--     says they mean; the screen is told "members" and draws or omits it.
--
-- `is_admin() or has_permission(...)` is the pattern (0059, AGENTS.md §10): a code no role holds must never be the
-- only way in. Where an area has one obvious entry permission, that is the key; where two codes open the same screen,
-- the expression names both.
--
-- The keys are named for the area the person uses, not for the code behind it: renaming a permission changes this
-- function and nothing else.

create or replace function app.my_capabilities()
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
    -- people
    'members',       (app.is_admin() or app.has_permission('members.view', null)),
    'membersCreate', (app.is_admin() or app.has_permission('members.create', null)),
    'guardians',     (app.is_admin() or app.has_permission('guardians.view', null)
                                 or app.has_permission('members.view', null)),
    'appointments',  (app.is_admin() or app.has_permission('organization.assign', null)),
    'organization',  (app.is_admin() or app.has_permission('organization.view', null)
                                 or app.has_permission('organization.update', null)),
    'applications',  (app.is_admin() or app.has_permission('applications.view', null)),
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

create or replace function public.my_capabilities()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.my_capabilities()
$$;

revoke all on function public.my_capabilities() from public, anon;
grant execute on function public.my_capabilities() to authenticated;
