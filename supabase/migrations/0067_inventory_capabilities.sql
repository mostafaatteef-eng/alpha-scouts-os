-- 0067_inventory_capabilities.sql — the store tells the screen what it may do.
--
-- The move screen asked for `inventory.manage`, which is not the permission the database checks: `app.inventory_move`
-- (0063:552) accepts `inventory.update` **or** `inventory.manage`. An account holding `inventory.view`, `create` and
-- `update` — the ordinary administrator — therefore saw the store, could open an item, and could not record a
-- movement, because a permission nobody holds gated the button. The same `*.manage` gate hid the way into the move
-- screen from the list (Inventory.tsx:385).
--
-- The fix is not another list of codes read in the browser. A screen that reads `my_permissions` and decides for itself
-- which code means "may move stock" is a second opinion about authorization, and the two opinions drift the first time
-- a function changes what it asks. So the store answers the question itself, with the same expressions its own write
-- functions use: `app.is_admin() or app.has_permission(...)`. The screen shows what the server says it may do.
--
-- `move` is named for the action, not for a permission code, so the day the rule changes it changes here and no screen
-- has to be found and edited.

create or replace function app.inventory_capabilities()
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
    'view',    (app.is_admin() or app.has_permission('inventory.view', null)),
    'create',  (app.is_admin() or app.has_permission('inventory.create', null)),
    'update',  (app.is_admin() or app.has_permission('inventory.update', null)),
    'archive', (app.is_admin() or app.has_permission('inventory.archive', null)),
    'manage',  (app.is_admin() or app.has_permission('inventory.manage', null)),
    -- What a movement actually asks for (0063:552): the update permission, or the wider one.
    'move',    (app.is_admin() or app.has_permission('inventory.update', null) or app.has_permission('inventory.manage', null))
  );
end $$;

revoke all on function app.inventory_capabilities() from public;
grant execute on function app.inventory_capabilities() to authenticated;

create or replace function public.inventory_capabilities()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.inventory_capabilities()
$$;

revoke all on function public.inventory_capabilities() from public, anon;
grant execute on function public.inventory_capabilities() to authenticated;
