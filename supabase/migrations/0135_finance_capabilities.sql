-- 0135_finance_capabilities.sql — M14 tells its screens what they may do.
--
-- `app.finance_capabilities()` names the actions a person performs in this module — view, create, update, delete,
-- budget — and computes each one with the same expression the write functions themselves use. A screen that read
-- `my_permissions` and decided for itself that `finance.update` means "may remove an expense" is a second opinion
-- about authorization, and the two opinions drift the first time a function changes what it asks. This is 0067's
-- pattern, one module along.
--
-- Which codes, and why these:
--   * `finance.view`, `.create`, `.update`, `.manage` are held by the treasurer role, and the administrator holds them
--     through `app.is_admin()` (0012's template grants view/create/update, and `is_admin()` is asked beside them, the
--     way 0059 established);
--   * `finance.approve` is held by the GSL alone (0039), and it is the code the budget asks for beside `.manage`,
--     because planning spending is the accountable role's decision as much as the treasurer's. Deliberately **not**
--     asked for recording an expense: the treasurer records and the GSL approves, and a recording that needs the
--     approver's permission is a recording nobody makes.
--
-- **This file does not touch the capability door.** The area key the shell reads (`finance` in `app.my_capabilities()`)
-- is not added here: keys are being added once, in one consolidated migration, because six modules are being built in
-- parallel and six rebuilds of the door is how the door broke three times on 2026-12-27. The menu entry stands on a key
-- that already exists (see `portals.ts`), and the module's own gate below is what every screen and every function in
-- this module reads.

-- ---------------------------------------------------------------- the module's own answer

create or replace function app.finance_capabilities()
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
    'view',   (app.is_admin() or app.has_permission('finance.view', null)),
    'create', (app.is_admin() or app.has_permission('finance.create', null)),
    'update', (app.is_admin() or app.has_permission('finance.update', null)),
    -- Removing a purchase is a correction to the ledger, not a new permission: `finance.delete` is not in the
    -- catalogue, and inventing it here would be a code no role holds — the defect 0012's note warns about.
    'delete', (app.is_admin() or app.has_permission('finance.update', null) or app.has_permission('finance.manage', null)),
    -- Planning is the accountable role's decision as well as the treasurer's (0039: GSL holds `finance.approve`).
    'budget', (app.is_admin() or app.has_permission('finance.manage', null) or app.has_permission('finance.approve', null))
  );
end $$;

revoke all on function app.finance_capabilities() from public;
grant execute on function app.finance_capabilities() to authenticated;

create or replace function public.finance_capabilities()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_capabilities()
$$;

revoke all on function public.finance_capabilities() from public, anon;
grant execute on function public.finance_capabilities() to authenticated;
