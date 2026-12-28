-- 0173_public_wrappers_for_client_rpcs.sql
--
-- PostgREST exposes only the `public` schema, so a browser call `db.rpc('x')` resolves `public.x` and nothing else.
-- Two client calls name routines that live in `app` only, so production answers:
--
--   Could not find the function public.admin_create_account(p_full_name, p_password, p_phone, p_role) in the schema cache
--
-- measured on the live site (build 1798408447672) pressing «أنشئ الحساب» on /admin/accounts. Every other part of the
-- accounts feature goes through `app.*` from the server side, which is why the gap survived the gate: `tsc`, vitest and
-- the PGlite schema checks all ran against the migrations, and none of them asks whether a routine the client calls
-- exists where PostgREST can reach it.
--
-- `certificate_default_fields()` has the same defect: `src/core/certificates` calls it bare, and `app` is the only
-- schema that defines it, so the certificate form's defaults never arrive.
--
-- Both wrappers are `security invoker`: they forward the caller's identity, and the `app` routine keeps its own
-- permission check (`app.has_permission('roles') or app.is_admin()` for account creation). A wrapper that ran as its
-- owner would turn a signed-in member into an administrator.

create or replace function public.admin_create_account(
  p_full_name text,
  p_role text,
  p_password text,
  p_phone text default null,
  p_scope_type text default 'organization',
  p_scope_id uuid default null
)
returns table (user_id uuid, login_code text, login_email text)
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select * from app.admin_create_account(p_full_name, p_role, p_password, p_phone, p_scope_type, p_scope_id)
$$;

comment on function public.admin_create_account(text, text, text, text, text, uuid) is
  'PostgREST-visible door to app.admin_create_account (0168/0171). The permission check stays in the app routine.';

revoke all on function public.admin_create_account(text, text, text, text, text, uuid) from public, anon;
grant execute on function public.admin_create_account(text, text, text, text, text, uuid) to authenticated;

create or replace function public.certificate_default_fields()
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.certificate_default_fields()
$$;

comment on function public.certificate_default_fields() is
  'PostgREST-visible door to app.certificate_default_fields(), which the certificate form calls bare.';

revoke all on function public.certificate_default_fields() from public, anon;
grant execute on function public.certificate_default_fields() to authenticated;
