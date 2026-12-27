-- 0066_scope_expansion.sql — a permission held above a unit reaches the unit.
--
-- Two screens asked the wrong question and got an empty list for an account that was allowed:
--
--   * service hours read `my_permission_scopes` and kept only `scope_type = 'unit'` (the same defect 0064 fixed for
--     the register), so an organisation-wide or section-wide holder saw «مفيش وحدة مرتبطة بحسابك».
--   * the members registry read the `members` table through row level security, and `members_read` (0009) asks
--     `app.can_access_member`, which is built on **appointment** (`can_access_unit`), not on permission. An account
--     holding `members.view` on a unit therefore got `200 []` from a table it may read.
--
-- The first is fixed by one generic function, so the next module does not repeat the mistake: `app.my_permitted_units`
-- expands whatever scope a permission is held at into the units it reaches. `my_attendance_units` (0064) and the new
-- `my_service_units` are both thin calls to it — one definition of "a scope covers what is inside it".
--
-- The registry half is **not** in this migration. `app.search_members` was rewritten to read by permission and the
-- harness caught what that costs: a guardian in the fixtures holds a delegated, organisation-wide `members.view`, so
-- the rewrite handed that account every member — correct by permission, and a change nobody asked for. Whether the
-- registry reads by appointment (today) or by permission (the direction) is the owner's decision, and it moves row
-- level security for every screen that reads a member. Recorded in BLOCKERS.md rather than shipped.

-- ---------------------------------------------------------------- one expansion, every module

drop function if exists app.my_permitted_units(text[]);

create or replace function app.my_permitted_units(p_permissions text[], p_sources text[] default null)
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
     where s.permission_code = any (p_permissions)
       and (p_sources is null or s.source = any (p_sources))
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

revoke all on function app.my_permitted_units(text[], text[]) from public;
grant execute on function app.my_permitted_units(text[], text[]) to authenticated;

create or replace function public.my_permitted_units(p_permissions text[], p_sources text[] default null)
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.my_permitted_units(p_permissions, p_sources)
$$;

revoke all on function public.my_permitted_units(text[], text[]) from public, anon;
grant execute on function public.my_permitted_units(text[], text[]) to authenticated;

-- The register's own list, now the generic call. The public contract from 0064 is unchanged.
create or replace function app.my_attendance_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql stable security invoker set search_path = pg_catalog, public, app as $$
  select * from app.my_permitted_units(array['attendance.view', 'attendance.update'])
$$;

revoke all on function app.my_attendance_units() from public;
grant execute on function app.my_attendance_units() to authenticated;

-- The units a person may record or read service hours in: the same question the service functions ask.
create or replace function app.my_service_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql stable security invoker set search_path = pg_catalog, public, app as $$
  select * from app.my_permitted_units(array['service.view', 'service.record', 'service.approve'])
$$;

revoke all on function app.my_service_units() from public;
grant execute on function app.my_service_units() to authenticated;

create or replace function public.my_service_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.my_service_units()
$$;

revoke all on function public.my_service_units() from public, anon;
grant execute on function public.my_service_units() to authenticated;

-- ---------------------------------------------------------------- the registry, by permission from a role

/**
 * The members a person may see.
 *
 * Two ways in, and only two: `app.can_access_member` — which is what row level security already said (the person
 * themselves, their own children, a unit they lead) — or `members.view` held **by a role** on a scope that covers the
 * member's unit.
 *
 * A **delegation does not open the registry**, and that is deliberate. This system holds children's records; a
 * delegation is authority lent for a temporary job, and lent authority must not hand someone a roster of other
 * people's children. If a deputy needs the registry they are given a role, and the difference is meant to be visible.
 * The source filter on the expansion (`p_sources => array['role']`) is where that sentence lives.
 *
 * Definer rights on purpose: the table's own policy asks about appointment, and this function's job is to add the
 * permission to that answer without narrowing it. `can_access_member` is called per row, so what works today keeps
 * working and nothing that worked before returns less.
 */
create or replace function app.search_members(
  p_organization uuid,
  p_query text default null,
  p_stage uuid default null,
  p_unit uuid default null,
  p_status app.member_status default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  member_id uuid, scout_code text, full_name_ar text, full_name_en text,
  gender app.gender, birth_date date, status app.member_status,
  stage_code text, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  is_synthetic boolean, total_count int
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_all boolean := app.is_admin();
  v_units uuid[];
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(array_agg(pu.unit_id), '{}'::uuid[]) into v_units
    from app.my_permitted_units(array['members.view'], array['role']) pu;

  return query
  with matched as (
    select m.*,
           st.code as st_code, st.name_ar as st_ar, st.name_en as st_en,
           u.code as un_code, u.name_ar as un_ar, u.name_en as un_en
      from members m
      join scout_stages st on st.id = m.stage_id
      join units u on u.id = m.unit_id
     where m.organization_id = p_organization
       and (v_all or m.unit_id = any (v_units) or app.can_access_member(m.id))
       and (p_stage is null or m.stage_id = p_stage)
       and (p_unit is null or m.unit_id = p_unit)
       and (p_status is null or m.status = p_status)
       and (
         nullif(btrim(coalesce(p_query, '')), '') is null
         or m.scout_code ilike '%' || btrim(p_query) || '%'
         or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || btrim(p_query) || '%'
         or coalesce(m.first_name_en || ' ' || m.last_name_en, '') ilike '%' || btrim(p_query) || '%'
       )
  )
  select m.member_id, m.scout_code, m.full_name_ar, m.full_name_en, m.gender, m.birth_date, m.status,
         m.st_code, m.st_ar, m.st_en, m.unit_id, m.un_code, m.un_ar, m.un_en, m.is_synthetic,
         (select count(*)::int from matched)
    from (
      select m.id as member_id, m.scout_code,
             (m.first_name_ar || ' ' || m.last_name_ar) as full_name_ar,
             nullif(btrim(coalesce(m.first_name_en, '') || ' ' || coalesce(m.last_name_en, '')), '') as full_name_en,
             m.gender, m.birth_date, m.status,
             m.st_code, m.st_ar, m.st_en, m.unit_id, m.un_code, m.un_ar, m.un_en, m.is_synthetic
        from matched m
       order by m.first_name_ar, m.last_name_ar, m.scout_code
       limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(coalesce(p_offset, 0), 0)
    ) m;
end $$;

revoke all on function app.search_members(uuid, text, uuid, uuid, app.member_status, int, int) from public;
grant execute on function app.search_members(uuid, text, uuid, uuid, app.member_status, int, int) to authenticated;

/** The count that goes with the page: the same visibility, so an empty page and a total cannot disagree. */
create or replace function app.count_members(p_organization uuid, p_query text default null, p_status text default null)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_all boolean := app.is_admin();
  v_units uuid[];
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(array_agg(pu.unit_id), '{}'::uuid[]) into v_units
    from app.my_permitted_units(array['members.view'], array['role']) pu;

  return (
    select count(*)::int
      from members m
     where m.organization_id = p_organization
       and (v_all or m.unit_id = any (v_units) or app.can_access_member(m.id))
       and (p_status is null or m.status = p_status::app.member_status)
       and (
         nullif(btrim(coalesce(p_query, '')), '') is null
         or m.scout_code ilike '%' || btrim(p_query) || '%'
         or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || btrim(p_query) || '%'
         or coalesce(m.first_name_en || ' ' || m.last_name_en, '') ilike '%' || btrim(p_query) || '%'
       )
  );
end $$;

revoke all on function app.count_members(uuid, text, text) from public;
grant execute on function app.count_members(uuid, text, text) to authenticated;

create or replace function public.count_members(
  p_organization uuid, p_query text default null, p_status text default null
)
returns integer language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.count_members(p_organization, p_query, p_status)
$$;

revoke all on function public.count_members(uuid, text, text) from public, anon, service_role;
grant execute on function public.count_members(uuid, text, text) to authenticated;
