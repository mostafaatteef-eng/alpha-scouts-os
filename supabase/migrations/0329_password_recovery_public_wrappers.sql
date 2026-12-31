-- 0329_password_recovery_public_wrappers.sql — PostgREST only sees `public`, so the two server functions need wrappers.
--
-- 0327 put `find_password_recovery` and `settle_password_recovery` in `app`, and the edge function calls them with
-- `rpc(...)`. PostgREST resolves an RPC in `public` only, so the call answered
-- "Could not find the function public.find_password_recovery(p_login_code) in the schema cache" and every redeem was a
-- 500. Found in the end-to-end test; the same rule this project already records for `app.*` functions the client calls.
--
-- The wrappers are `security invoker`: they add no privilege of their own, and they are granted to `service_role` only.
-- `anon` and `authenticated` are refused, so the browser still has no path to either one.

create or replace function public.find_password_recovery(p_login_code text)
returns table (code_id uuid, user_id uuid, code_hash text, expires_at timestamptz)
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select * from app.find_password_recovery(p_login_code) $$;

revoke all on function public.find_password_recovery(text) from public, anon, authenticated;
grant execute on function public.find_password_recovery(text) to service_role;

create or replace function public.settle_password_recovery(p_code_id uuid, p_ok boolean)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.settle_password_recovery(p_code_id, p_ok) $$;

revoke all on function public.settle_password_recovery(uuid, boolean) from public, anon, authenticated;
grant execute on function public.settle_password_recovery(uuid, boolean) to service_role;

-- A new function is invisible to PostgREST until it reloads its schema cache.
notify pgrst, 'reload schema';

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0329', 'password_recovery_public_wrappers', 'asos-agent')
on conflict (version) do nothing;
