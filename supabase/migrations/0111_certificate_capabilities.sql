-- 0111_certificate_capabilities.sql — the module answers what this account may do inside it, the way the store does.
--
-- **No key is added to `app.my_capabilities()` here, and none to `CAPABILITY_KEYS`.** Six modules are being built in
-- parallel, each one touching that door would mean six rebuilds of it in a day, and the door is the one function whose
-- breakage empties the whole menu. The owner's rule (2026-12-27): a module that needs finer answers than an existing
-- area gives them **in its own door**, and its menu entry stands on a key that already exists.
--
-- So the certificate area stands on `progression` — the area M05/M06 already answers, because a certificate is the
-- paper half of a rank or a badge award — and this function answers the four things the screens inside it need:
--
--   * `view`   — read the register and print what is in it;
--   * `issue`  — generate a batch;
--   * `revoke` — withdraw one certificate;
--   * `design` — create or change a template.
--
-- The expressions are the same ones the write functions themselves ask (`progression.manage`, scoped to the member's
-- unit), so the button and the refusal cannot disagree: a control the server would refuse is not drawn.
--
-- A key named for the action, not for the code, is what keeps this file the only place a rule changes.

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
    'view',   (app.is_admin() or app.has_permission('progression.view', null)
                            or app.has_permission('progression.manage', null)),
    'print',  (app.is_admin() or app.has_permission('progression.view', null)
                            or app.has_permission('progression.manage', null)),
    'issue',  (app.is_admin() or app.has_permission('progression.manage', null)),
    'revoke', (app.is_admin() or app.has_permission('progression.manage', null)),
    'design', (app.is_admin() or app.has_permission('progression.manage', null))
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
