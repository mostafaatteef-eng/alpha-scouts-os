-- 0194 — the owner holds every permission, not a subset of them.
--
-- The owner's ruling, 2026-12-28: «بس المفروض بما اني مدير الحساب يبقي ليا الصلاحيه مش علي دا بس علي كل حاجة» — as the
-- account owner he holds the authority on everything, not on one screen.
--
-- Measured before this migration: 245 permissions exist, the `admin` role held 75 of them, and 170 were held by no role
-- at all. A guard that names one of those 170 therefore refuses everyone except where the guard also checks
-- `app.is_admin()`, and the owner was refused on the awards screen for exactly that reason: `progression.manage` was
-- granted to four roles and not to his.
--
-- This grants `admin` every permission in the catalogue, which is what "the owner holds everything" means in a model
-- where authority is expressed as permissions. It changes nothing for any other role: the leader, gsl, unit_leader and
-- every other role keep exactly the permissions they had. What other leaders may do is still open with the owner and is
-- not decided here.
--
-- A permission added later is not covered by this insert. The schema harness check that every capability a screen asks
-- for is held by at least one role is what keeps that visible; it is queued.

begin;

insert into role_permissions (role_code, permission_code)
select 'admin', p.code
from permissions p
where not exists (
  select 1 from role_permissions rp where rp.role_code = 'admin' and rp.permission_code = p.code
)
on conflict do nothing;

commit;
