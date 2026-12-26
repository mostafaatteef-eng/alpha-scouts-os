-- 0019_authn_wrappers.sql — two narrow public wrappers for the sign-in function.
--
-- PostgREST exposes only the `public` schema, so a call to `app.resolve_membership_login` from
-- the Edge Function cannot work while `app` stays unexposed — and exposing `app` would publish
-- every helper to every client. The answer is not to widen the schema: it is to publish exactly
-- the two functions the sign-in path needs, to exactly one role.
--
-- Both wrappers are SECURITY DEFINER with an explicit search_path. Execute is revoked from
-- PUBLIC, anon and authenticated, and granted to service_role alone: these functions bypass row
-- level security, so a copy reachable with an anonymous key would be a bigger hole than the one
-- being closed.

create or replace function public.resolve_membership_login(p_code text, p_ip inet default null)
returns uuid
language sql
security definer
set search_path = app, public
as $$
  select app.resolve_membership_login(p_code, p_ip)
$$;

create or replace function public.record_login_attempt(p_identifier text, p_ip inet, p_succeeded boolean)
returns void
language sql
security definer
set search_path = app, public
as $$
  select app.record_login_attempt(p_identifier, p_ip, p_succeeded)
$$;

revoke all on function public.resolve_membership_login(text, inet) from public;
revoke all on function public.record_login_attempt(text, inet, boolean) from public;
revoke all on function public.resolve_membership_login(text, inet) from anon, authenticated;
revoke all on function public.record_login_attempt(text, inet, boolean) from anon, authenticated;

grant execute on function public.resolve_membership_login(text, inet) to service_role;
grant execute on function public.record_login_attempt(text, inet, boolean) to service_role;

comment on function public.resolve_membership_login(text, inet) is
  'Narrow wrapper for the membership-signin Edge Function. service_role only. Implementation lives in app.';
comment on function public.record_login_attempt(text, inet, boolean) is
  'Narrow wrapper for the membership-signin Edge Function. service_role only. Implementation lives in app.';
