-- 0175_staff_accounts_read_policy_admin.sql
--
-- The accounts list showed «مفيش حسابات لسه.» while the table held an account. Measured on the live site with the
-- administrator's own session (build 1798408447672):
--
--   GET /rest/v1/staff_accounts?select=user_id,login_code   ->  200 []
--   POST /rest/v1/rpc/has_permission {"p_permission":"roles"} ->  200 false
--
-- The request was allowed and RLS filtered every row: the read policy asks for `app.has_permission('roles')`, and the
-- owner's account is an administrator (`app.is_admin()` is what lets it create accounts) without holding the `roles`
-- permission code itself. So the one person who may create an account could not see the ones he had created.
--
-- The policy now names the same two doors the create routine checks: the `roles` permission, or the administrator.
drop policy if exists staff_accounts_read on staff_accounts;
create policy staff_accounts_read on staff_accounts
  for select to authenticated
  using (user_id = app.current_user_id() or app.has_permission('roles') or app.is_admin());
