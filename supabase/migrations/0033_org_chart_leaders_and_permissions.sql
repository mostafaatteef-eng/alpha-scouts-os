-- 0033_org_chart_leaders_and_permissions.sql — what the chart needs to draw, and what the screen needs
-- to know before it offers an action.
--
-- Two additions, both additive:
--
-- 1. `org_chart` gains the leader of each unit. A unit with no leader is a real and important state
--    ("وحدة من غير قائد"), so the column is nullable and the screen shows the gap rather than hiding it.
-- 2. `public.my_permissions()` lets a signed-in caller read their own effective permissions. Without it a
--    screen cannot know whether to offer an action, and the alternative — showing buttons that fail with
--    403 — is the kind of interface the project forbids. It returns only the caller's own permissions,
--    never anyone else's.

-- `create or replace` cannot change a return type: the new columns need the old signature dropped first.
drop function if exists public.org_chart(uuid);
drop function if exists app.org_chart(uuid);

create or replace function app.org_chart(p_organization uuid)
returns table (
  section_id uuid,
  section_code text,
  section_name_ar text,
  section_name_en text,
  section_active boolean,
  stage_id uuid,
  stage_name_ar text,
  stage_name_en text,
  unit_id uuid,
  unit_code text,
  unit_name_ar text,
  unit_name_en text,
  unit_capacity smallint,
  unit_active boolean,
  active_members int,
  subunit_count int,
  leader_name_ar text,
  leader_name_en text
)
language sql
stable
set search_path = pg_catalog, public, app
as $$
  select s.id, s.code, s.name_ar, s.name_en, s.is_active,
         st.id, st.name_ar, st.name_en,
         u.id, u.code, u.name_ar, u.name_en, u.capacity, u.is_active,
         coalesce((select count(*) from members m where m.unit_id = u.id and m.status = 'active'), 0)::int,
         coalesce((select count(*) from subunits su where su.unit_id = u.id and su.is_active), 0)::int,
         leader.name_ar,
         leader.name_en
  from organizational_sections s
  join units u on u.section_id = s.id
  join scout_stages st on st.id = u.stage_id
  left join lateral (
    select p.full_name_ar as name_ar, p.full_name_en as name_en
    from leadership_positions lp
    join profiles p on p.id = lp.user_id
    where lp.unit_id = u.id
      and (lp.ends_on is null or lp.ends_on >= current_date)
    order by lp.starts_on desc
    limit 1
  ) leader on true
  where s.organization_id = p_organization
  order by s.sort_order, s.code, st.sort_order, u.code
$$;

revoke all on function app.org_chart(uuid) from public;
grant execute on function app.org_chart(uuid) to authenticated;

create or replace function public.org_chart(p_organization uuid)
returns table (
  section_id uuid, section_code text, section_name_ar text, section_name_en text, section_active boolean,
  stage_id uuid, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  unit_capacity int, unit_active boolean, active_members int, subunit_count int,
  leader_name_ar text, leader_name_en text
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select c.section_id, c.section_code, c.section_name_ar, c.section_name_en, c.section_active,
         c.stage_id, c.stage_name_ar, c.stage_name_en,
         c.unit_id, c.unit_code, c.unit_name_ar, c.unit_name_en,
         c.unit_capacity::int, c.unit_active, c.active_members, c.subunit_count,
         c.leader_name_ar, c.leader_name_en
  from app.org_chart(p_organization) c
$$;

revoke all on function public.org_chart(uuid) from public;
revoke all on function public.org_chart(uuid) from anon, service_role;
grant execute on function public.org_chart(uuid) to authenticated;

-- ---------------------------------------------------------------- the caller's own permissions

create or replace function app.my_permissions()
returns table (permission_code text)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select ep.permission_code from app.effective_permissions(app.current_user_id()) ep
$$;

revoke all on function app.my_permissions() from public;
grant execute on function app.my_permissions() to authenticated;

create or replace function public.my_permissions()
returns table (permission_code text)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select permission_code from app.my_permissions()
$$;

revoke all on function public.my_permissions() from public;
revoke all on function public.my_permissions() from anon, service_role;
grant execute on function public.my_permissions() to authenticated;
