-- 0099_finance_capability.sql — the money area joins the one answer the interface reads.
--
-- M13 is the owner of the `finance` key for the whole money area; M14 (expenses) reads the same key and adds nothing.
-- The shape is 0093's, which is the shape that survives being widened again: the body the door answers with is
-- **renamed**, never replaced, and the new key is appended at the one place every reader goes through. A file that
-- wrote a fixed body here would delete every key added after it was written — the messaging keys, `progression` and
-- `consents` among them — and the menu would lose entries with no error anywhere.
--
-- Why the key exists at all: `0012` gives the `finance` role `finance.view` / `.create` / `.update`, but no capability
-- key answered for money, so a finance officer's menu had no money entry and the administrator saw none either. The
-- key is named for the area a person uses, and the expression is the pattern 0059 set — `is_admin() or
-- has_permission(...)` — so a code no role holds can never be the only way in.
--
-- `gsl` is deliberately **not** included: the owner asked for the arrears to stay with administration and the finance
-- officer until he decides otherwise.

do $$
begin
  if to_regprocedure('app.my_capabilities_door_0099()') is null then
    alter function app.my_capabilities() rename to my_capabilities_door_0099;
  end if;
end $$;

-- The preserved body answers for the door, never for a client.
revoke all on function app.my_capabilities_door_0099() from public, anon, authenticated;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  -- Every key the door owes is whatever it answered before, plus the one this file owns. Nothing is re-listed here, so
  -- nothing an earlier migration added can be dropped by this file.
  select app.my_capabilities_door_0099()
         || jsonb_build_object(
              'finance', (app.is_admin()
                          or app.has_permission('finance.view', null)
                          or app.has_permission('finance.create', null)
                          or app.has_permission('finance.update', null)))
$$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;

-- ---------------------------------------------------------------- the module's own door
-- The area answers what this person may do inside it, with the same expressions its own write functions use (0067's
-- pattern). A screen shows what the server says it may do instead of interpreting a permission code itself.

create or replace function app.fees_capabilities()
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
    'view',    (app.is_admin() or app.has_permission('finance.view', null)),
    'create',  (app.is_admin() or app.has_permission('finance.create', null)),
    'update',  (app.is_admin() or app.has_permission('finance.update', null)),
    -- What a discount, a credit note and a reversal actually ask for.
    'approve', (app.is_admin() or app.has_permission('finance.approve', null)),
    'export',  (app.is_admin() or app.has_permission('finance.export', null))
  );
end $$;

revoke all on function app.fees_capabilities() from public;
grant execute on function app.fees_capabilities() to authenticated;

create or replace function public.fees_capabilities()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.fees_capabilities()
$$;

revoke all on function public.fees_capabilities() from public, anon;
grant execute on function public.fees_capabilities() to authenticated;
