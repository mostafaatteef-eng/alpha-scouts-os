-- 0084_messaging_capabilities_and_enum.sql — one capability answer for the shell, and the last trace of the
-- application queue.
--
-- Two unrelated leftovers, cleared together because both are small and both belong to the same tidy-up:
--
--   1. `app.application_source` survived 0077. It was the source of an application (`counter`, `import`, `public_form`)
--      and the only column that used it was on the table that 0077 dropped; a type with no column is a name the schema
--      still carries for a feature the product no longer has.
--   2. `my_capabilities` did not answer the messaging keys, so the shell read two functions: the merged answer and the
--      module's own (`useCapabilities` merging `loadShellCapabilities`). One answer is the shape the owner asked for:
--      the navigation reads one map, and a module does not decide for itself what the menu may draw.
--
-- 0082 left `app.my_capabilities()` as a wrapper over `app.my_capabilities_pre0082()` that subtracts the dead key. So
-- the body is widened at the base, not at the door: replacing the wrapper here would delete the rule 0082 established
-- and the next migration that appends a key would have to reinvent it. The wrapper keeps subtracting a key that no
-- longer exists, which is a no-op, and every key added below arrives through the same door.

-- ---------------------------------------------------------------- the enum

drop type if exists app.application_source;

-- ---------------------------------------------------------------- the messaging keys

create or replace function app.my_capabilities_pre0082()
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
    'workflow',      (app.is_admin() or app.has_permission('workflow.view', null)),
    -- messaging (0079): the module's own answer, moved into the one the shell already reads
    'messaging.view',      app.can_use_messaging('messages.view'),
    'messaging.send',      app.can_use_messaging('messages.send'),
    'messaging.broadcast', app.can_use_messaging('messages.broadcast'),
    'messaging.read',      app.can_use_messaging('messages.view')
  );
end $$;

-- The base answers for the wrapper, never for a client (0082 set this; it is restated so a re-run cannot open it).
revoke all on function app.my_capabilities_pre0082() from public, anon, authenticated;
