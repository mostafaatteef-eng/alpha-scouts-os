-- 0255_certificate_capabilities_ask_and_approve.sql — the module's own door learns the two new acts.
--
-- 0241 split issuing into an ask and a grant, and 0242 moved the grant's gate to `progression.approve`. The door
-- (`app.certificate_capabilities`, 0111) still answers only view/print/issue/revoke/design, so a screen that asks it
-- what this account may do cannot tell a stage leader who may ask from a group leader who may grant — and the module's
-- own rule (0111) is that the screen never reads a permission code for itself.
--
-- Two keys, each the same expression its write function asks, so a tab the door does not open is a tab the server
-- would refuse:
--
--   request  the asker: `progression.manage` at any scope, which is what `certificate_request` asks per member's unit
--   approve  the grant: `progression.approve`, which 0242 measured as held by admin and gsl, exactly the two parties
--            the owner named
--
-- Nothing else changes: the five existing keys keep their expressions, and the `public.` wrapper keeps calling this.

begin;

create or replace function app.certificate_capabilities()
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
    'view',    (app.is_admin() or app.has_permission('progression.view', null)
                             or app.has_permission('progression.manage', null)),
    'print',   (app.is_admin() or app.has_permission('progression.view', null)
                             or app.has_permission('progression.manage', null)),
    'issue',   (app.is_admin() or app.has_permission('progression.manage', null)),
    'revoke',  (app.is_admin() or app.has_permission('progression.manage', null)),
    'design',  (app.is_admin() or app.has_permission('progression.manage', null)),
    'request', (app.is_admin() or app.has_permission('progression.manage', null)),
    'approve', (app.is_admin() or app.has_permission('progression.approve', null))
  );
end $$;

revoke all on function app.certificate_capabilities() from public;
grant execute on function app.certificate_capabilities() to authenticated;

create or replace function public.certificate_capabilities()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.certificate_capabilities()
$$;

revoke all on function public.certificate_capabilities() from public, anon;
grant execute on function public.certificate_capabilities() to authenticated;

commit;
