-- 0053 — `public.has_permission`, so a screen can ask the question the product already answers.
--
-- `app.has_permission` is the product's single decision point, and PostgREST exposes `public` only. The screens that
-- ask it over `rpc` therefore called a function that does not exist there, and got PGRST202 — which reads, to a
-- person, as "you do not have this permission". The screen was closed to everybody, including the owner.
--
-- This adds a wrapper and nothing else:
--   * `security invoker`, so the check stays inside `app.has_permission` exactly as it is. No new definer path.
--   * no user parameter. The identity comes from the session, inside the original function. A wrapper that took a
--     user id would be a privilege-escalation hole with a friendly name.
--   * `app.has_permission` and every other authorization function are untouched.

create or replace function public.has_permission(p_permission text, p_scope uuid default null)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$ select app.has_permission(p_permission, p_scope) $$;

revoke all on function public.has_permission(text, uuid) from public, anon;
grant execute on function public.has_permission(text, uuid) to authenticated;

comment on function public.has_permission(text, uuid) is
  'Wrapper over app.has_permission for the screens. Invoker rights, no user parameter: the identity is the session.';
