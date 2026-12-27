-- 0064_attendance_units_by_scope.sql — a permission held for the whole organisation opens the register.
--
-- The leader centre asked `my_permission_scopes` and kept only `scope_type = 'unit'`. A person whose
-- `attendance.view` / `attendance.update` comes from an organisation-wide role therefore saw «مفيش وحدة مرتبطة بحسابك»
-- while the database would have let them record attendance for every unit — the owner's own account was one of them, so
-- the screen was closed to the person who owns the data. A section-scoped holder was dropped the same way.
--
-- The rule is the one the permission already has: a scope covers what is inside it. This function expands the scope the
-- person holds into the units it reaches, and the screen reads units from here instead of reading scopes and guessing.
--
-- `scope` says why a unit is in the list — `unit`, `section` or `organization` — so the screen can tell a leader with
-- one unit from an administrator with all of them.

create or replace function app.my_attendance_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  return query
  with scopes as (
    select s.scope_type, s.scope_id
    from app.my_permission_scopes() s
    where s.permission_code in ('attendance.view', 'attendance.update')
  )
  select u.id, u.code, u.name_ar,
         case
           when exists (select 1 from scopes sc where sc.scope_type = 'organization') then 'organization'
           when exists (select 1 from scopes sc where sc.scope_type = 'unit' and sc.scope_id = u.id) then 'unit'
           when exists (select 1 from scopes sc where sc.scope_type = 'section' and sc.scope_id = u.section_id) then 'section'
         end as scope
  from units u
  where u.is_active
    and (
      exists (select 1 from scopes sc where sc.scope_type = 'organization')
      or exists (select 1 from scopes sc where sc.scope_type = 'unit' and sc.scope_id = u.id)
      or exists (select 1 from scopes sc where sc.scope_type = 'section' and sc.scope_id = u.section_id)
    )
  order by u.name_ar;
end $$;

revoke all on function app.my_attendance_units() from public;
grant execute on function app.my_attendance_units() to authenticated;

create or replace function public.my_attendance_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.my_attendance_units()
$$;

revoke all on function public.my_attendance_units() from public;
revoke all on function public.my_attendance_units() from anon;
grant execute on function public.my_attendance_units() to authenticated;
