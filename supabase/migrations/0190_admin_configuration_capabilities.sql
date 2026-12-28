-- 0190 — the administrator may propose and publish configuration.
--
-- `#/admin/configuration` refused the highest role in the product: the screen asks for `configuration.propose` and
-- `configuration.publish`, and only `config_admin` held them. An administrator could not reach the configuration
-- screen at all — the screen was built, tested, and locked.
--
-- The owner hit this on his own account on 28 December 2026. It is the fourth of its kind tonight (programme_ranks,
-- staff_accounts, curriculum.review/approve, and this): a capability that exists in the catalogue and is held by
-- nobody the screen lets in is indistinguishable, from the user's side, from a feature that was never built.

insert into role_permissions (role_code, permission_code)
select 'admin', p.permission_code
  from (values ('configuration.propose'), ('configuration.publish')) as p(permission_code)
 where not exists (
   select 1 from role_permissions r where r.role_code = 'admin' and r.permission_code = p.permission_code
 );

comment on table role_permissions is
  'Which role holds which capability. Since 0190 the admin role holds configuration.propose and configuration.publish: an administrator who cannot reach the configuration screen is an administrator with a locked door in their own product.';
