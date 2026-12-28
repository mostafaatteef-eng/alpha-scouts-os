-- 0176_mark_password_changed.sql
--
-- The accounts screen promises, in its own words, that the temporary password is handed over once and changed on the
-- first sign-in. Nothing enforced it: `staff_accounts.must_change_password` was written true at creation and never
-- read by anything, and `authenticated` holds no update policy on the table, so a client could not clear it either.
--
-- This migration gives the signed-in account exactly one thing it may write about itself: that it has replaced its
-- temporary password. It cannot touch another account, and it cannot set the flag back to true (there is no path to
-- that, and an administrator who wants a reset re-creates the credential, not the flag).
--
-- `app.current_user_id()` is the caller's own id from the JWT; a session without one is refused rather than treated as
-- "no row to update", so a broken session cannot report success.

create or replace function app.mark_password_changed()
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_rows int;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  update staff_accounts
     set must_change_password = false
   where user_id = v_user
     and must_change_password;

  get diagnostics v_rows = row_count;
  -- False means "there was nothing to change" — either this account had already replaced its password, or it is not a
  -- staff account at all. Both are answered, not raised: the screen shows the flag it read, and a second submission
  -- from a double click must not look like a failure.
  return v_rows > 0;
end $$;

comment on function app.mark_password_changed() is
  'The signed-in account records that it has replaced its temporary password (0176). Own row only.';

revoke all on function app.mark_password_changed() from public, anon;
grant execute on function app.mark_password_changed() to authenticated;

create or replace function public.mark_password_changed()
returns boolean
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.mark_password_changed()
$$;

comment on function public.mark_password_changed() is
  'PostgREST-visible door to app.mark_password_changed() (0176).';

revoke all on function public.mark_password_changed() from public, anon;
grant execute on function public.mark_password_changed() to authenticated;
