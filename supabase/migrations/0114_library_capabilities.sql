-- 0114_library_capabilities.sql — the shelf tells the screen what it may do.
--
-- The same shape as 0067 for the store, and for the same reason: a screen that reads permission codes and decides for
-- itself which code means "may lend" is a second opinion about authorization, and the two opinions drift the first
-- time a function changes what it asks. Here the module answers, with the same expressions its own write functions use
-- (0113), so a button and the function behind it cannot disagree.
--
-- The keys are named for the actions a person takes — view, create, update, archive, **lend**, **return** — not for the
-- permission codes behind them. `lend` and `return` are asked of `inventory.update` / `inventory.manage` today; the day
-- the owner decides the library needs its own permission family, only this function and the three checks in 0113
-- change, and no screen has to be found and edited.
--
-- **This file adds no key to `app.my_capabilities()`.** The menu entry for the library reads the store's existing
-- `inventory` area, so the shell's one answer is untouched — the parallel modules are not each rewriting the door.

create or replace function app.library_capabilities()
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
    'archive', (app.is_admin() or app.has_permission('inventory.archive', null)
                                  or app.has_permission('inventory.update', null)),
    -- What lending actually asks for (0113): the update permission, or the wider one.
    'lend',    (app.is_admin() or app.has_permission('inventory.update', null)
                                  or app.has_permission('inventory.manage', null)),
    'return',  (app.is_admin() or app.has_permission('inventory.update', null)
                                  or app.has_permission('inventory.manage', null))
  );
end $$;

revoke all on function app.library_capabilities() from public;
grant execute on function app.library_capabilities() to authenticated;

create or replace function public.library_capabilities()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.library_capabilities()
$$;

revoke all on function public.library_capabilities() from public, anon;
grant execute on function public.library_capabilities() to authenticated;
