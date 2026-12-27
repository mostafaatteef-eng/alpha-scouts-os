-- 0077_applications_removed.sql — the enrolment queue leaves the product, record and all.
--
-- The public form is closed: the person who takes a scout's details at the counter is the one who approves them, so a
-- queue of applications did «عضو جديد»'s job twice with nothing in between. The owner's decision is that the feature
-- goes — the screen, the functions, and the tables.
--
-- **The drop refuses to run on data.** Every table is counted first, and one row anywhere stops the migration with the
-- counts in the message. A blind `cascade` on real rows is how a register disappears without anyone deciding it; if
-- this database holds applications, the migration stops and a person decides what to do with them.
--
-- Order matters and is written out rather than left to `cascade`:
--   1. the dashboard aggregate stops counting applications (it reads the table),
--   2. the functions that read or write the tables (public wrappers first, then the `app` functions),
--   3. the tables, child before parent,
--   4. the two enums that only they used,
--   5. the permission module `applications`, so the roles screen stops offering it.
--
-- What this migration found while being written: nothing else in the schema points at `applications`.
-- `application_decisions` is the only child (`application_id`), and the public enrolment endpoint
-- (`0026`) is the only other writer. No member row carries an application id, so no column is lost with the drop.

-- ---------------------------------------------------------------- refuse to drop a record that holds anything
do $$
declare
  v_applications int;
  v_decisions int;
  v_windows int;
  v_otp int;
  v_attempts int;
begin
  select count(*)::int into v_applications from applications;
  select count(*)::int into v_decisions from application_decisions;
  select count(*)::int into v_windows from application_windows;
  select count(*)::int into v_otp from application_otp;
  select count(*)::int into v_attempts from application_attempts;

  if v_applications + v_decisions + v_windows + v_otp + v_attempts > 0 then
    raise exception using
      errcode = '22023',
      message = 'applications_not_empty',
      detail = jsonb_build_object(
        'applications', v_applications, 'decisions', v_decisions, 'windows', v_windows,
        'otp', v_otp, 'attempts', v_attempts)::text;
  end if;
end $$;

-- ---------------------------------------------------------------- the dashboard stops counting what has no screen

create or replace function public.dashboard_summary(p_organization uuid)
returns jsonb language sql stable security invoker set search_path = public, app as $$
  with member_groups as (
    select s.id, s.name_ar, s.name_en, s.sort_order,
           count(*)::int as total,
           count(*) filter (where m.status='active')::int as active
    from members m join scout_stages s on s.id=m.stage_id join units u on u.id=m.unit_id
    where m.organization_id=p_organization
    group by s.id,s.name_ar,s.name_en,s.sort_order
  ), upcoming as (
    select a.id,a.title_ar,a.title_en,a.status,a.starts_at,a.capacity
    from activities a
    where a.organization_id=p_organization and a.starts_at>=now()
      and a.status in ('approved','open','closed')
  ), next_five as (
    select a.*, (select count(*)::int from activity_registrations r
      where r.activity_id=a.id and r.state in ('registered','attended')) as registered
    from upcoming a order by a.starts_at,a.id limit 5
  )
  select jsonb_build_object(
    'memberTotal',coalesce((select sum(total) from member_groups),0),
    'activeTotal',coalesce((select sum(active) from member_groups),0),
    'stages',coalesce((select jsonb_agg(jsonb_build_object('id',id,'nameAr',name_ar,'nameEn',name_en,'count',active) order by sort_order,id) from member_groups where active>0),'[]'::jsonb),
    'upcomingTotal',(select count(*)::int from upcoming),
    'upcoming',coalesce((select jsonb_agg(jsonb_build_object('activityId',id,'titleAr',title_ar,'titleEn',title_en,'status',status,'startsAt',starts_at,'capacity',capacity,'registered',registered) order by starts_at,id) from next_five),'[]'::jsonb),
    'draftTotal',(select count(*)::int from activities where organization_id=p_organization and status='draft')
  )
$$;

revoke all on function public.dashboard_summary(uuid) from public, anon, service_role;
grant execute on function public.dashboard_summary(uuid) to authenticated;

-- ---------------------------------------------------------------- the functions that only the queue used

drop function if exists public.decide_application(uuid, text, text);
drop function if exists public.pending_applications(uuid, text);
drop function if exists public.submit_application(uuid, jsonb);
drop function if exists public.submit_public_application(uuid, jsonb, inet);
drop function if exists app.decide_application(uuid, app.application_decision, text);
drop function if exists app.pending_applications(uuid, app.application_status);
drop function if exists app.submit_application(uuid, jsonb);
drop function if exists app.submit_public_application(uuid, jsonb, inet);
drop function if exists app.request_application_otp(uuid, text, inet);
drop function if exists app.verify_application_otp(text, text, inet);

-- ---------------------------------------------------------------- the permission catalogue loses the module
-- `applications.view` and its ten siblings are still published in `permissions`, and the roles screen reads that table
-- (0050), so a role editor would offer a permission guarding a screen that no longer exists — the exact shape the
-- owner rejected: an item on screen that cannot be used. The module leaves the catalogue with the feature.
-- Three tables point at `permissions(code)`: `permission_overrides` and `role_permissions` cascade, but
-- `emergency_access_grants` (0013) does not, so it is cleared first and by name rather than left to the drop.
delete from emergency_access_grants g
 using permissions p
 where p.code = g.permission_code and p.module = 'applications';
delete from permission_overrides o
 using permissions p
 where p.code = o.permission_code and p.module = 'applications';
delete from role_permissions rp
 using permissions p
 where p.code = rp.permission_code and p.module = 'applications';
delete from permissions where module = 'applications';

-- ---------------------------------------------------------------- the tables, child before parent

drop table if exists application_decisions;
drop table if exists application_attempts;
drop table if exists application_otp;
drop table if exists application_windows;
drop table if exists applications;

-- ---------------------------------------------------------------- the two types that only they used

drop type if exists app.application_decision;
drop type if exists app.application_status;
