-- 0074_registry_override_scope.sql — a permission granted straight to a person, on a unit, counts for that unit.
--
-- What the registry asked, before this migration, in three answers:
--
--   * `app.can_access_member` (0004b) — is_admin, the member's own account, a **unit leader by appointment**
--     (`can_access_unit`: any `user_roles` row at unit scope, or an active `leadership_positions` row), or a guardian.
--     It asks nothing about permission: no code, no scope, no override.
--   * `app.search_members` / `app.count_members` (0066) — the above, **or** `members.view` reaching the member's unit.
--   * and that expansion filtered its sources to `array['role']` — so a `permission_overrides` row that grants
--     `members.view` on unit A reached nothing. An account holding exactly that saw zero members of a unit it may read.
--
-- The owner's decision: an override whose scope covers the member's unit counts. An override is a direct grant an
-- administrator makes on the permissions screen, and a permission that is shown there and does nothing is the screen
-- lying to the administrator — worse than a refusal, because it is silent. A **delegation** still does not open the
-- registry: lent authority must not hand someone a roster of other people's children, and that rule is unchanged.
--
-- One definition, so the two functions cannot drift: `app.member_registry_units()` is what opens the registry, and
-- both the search and the count read it.

create or replace function app.member_registry_units()
returns table (unit_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  -- A role grant or a direct grant to the person; never a delegation, never an appointment (which `can_access_member`
  -- already answers, per row, and is not narrowed by this function).
  select pu.unit_id from app.my_permitted_units(array['members.view'], array['role', 'override']) pu
$$;

revoke all on function app.member_registry_units() from public;
grant execute on function app.member_registry_units() to authenticated;

-- The search and the count keep their signatures; only where they read the units from changes.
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

  select coalesce(array_agg(u.unit_id), '{}'::uuid[]) into v_units from app.member_registry_units() u;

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

  select coalesce(array_agg(u.unit_id), '{}'::uuid[]) into v_units from app.member_registry_units() u;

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
