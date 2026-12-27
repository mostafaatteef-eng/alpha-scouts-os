-- 0086_progression_at_door.sql — `progression` reaches the shell from the door, not from a base a later file replaces.
--
-- The live database answers twenty-three keys: the nineteen areas, and the four messaging keys 0085 appended at the
-- door. `progression` is missing because 0081 appends it to the body 0084 (the applied version) replaces, so the key
-- is written and then discarded. Rewriting 0084 or 0081 after they have run is not an option: an applied migration
-- stays as it ran. So the key is appended here, at the one place every reader goes through, the same way 0085
-- appends the messaging keys — and a base that a later file rewrites can no longer take it away.

do $$
begin
  if to_regprocedure('app.my_capabilities_door_0086()') is null then
    alter function app.my_capabilities() rename to my_capabilities_door_0086;
  end if;
end $$;

revoke all on function app.my_capabilities_door_0086() from public, anon, authenticated;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.my_capabilities_door_0086()
         - 'applications'
         || jsonb_build_object(
              'messaging.view',      app.can_use_messaging('messages.view'),
              'messaging.send',      app.can_use_messaging('messages.send'),
              'messaging.broadcast', app.can_use_messaging('messages.broadcast'),
              'messaging.read',      app.can_use_messaging('messages.view'),
              'progression',         (app.is_admin() or app.has_permission('progression.view', null)
                                                       or app.has_permission('progression.manage', null)))
$$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;
