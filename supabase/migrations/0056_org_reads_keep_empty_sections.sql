-- 0056_org_reads_keep_empty_sections.sql — a section with no units is a section, and the reads must say so.
--
-- `app.org_chart` and `app.org_tree` joined `units` and `scout_stages` with an inner join. A section with no units
-- therefore returned no rows at all: it did not appear in the tree, and it did not appear in the section list of the
-- unit form, because both are drawn from the same call. The first thing an administrator must do — create a section —
-- produced a screen that looked as if nothing had happened, and the unit form could never be submitted because the
-- section list was empty. The structure could not be started from the interface.
--
-- This is the third member of one family in a single day: `has_permission` missing from the exposed schema, the stage
-- list built from existing units, and now the tree built from existing units. The rule they share, written down so it
-- is asked of every read function from now on: **a read that only returns things that already have children cannot
-- show the first one.** Every join in these two functions is a left join, and the unit columns are nullable because a
-- section without units has no unit to describe.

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
  -- Left, both of them: a section with no unit still returns its own row, and a unit whose stage is somehow absent
  -- still returns the unit instead of vanishing from the tree.
  left join units u on u.section_id = s.id
  left join scout_stages st on st.id = u.stage_id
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
  order by s.sort_order, s.code, st.sort_order nulls first, u.code nulls first
$$;

revoke all on function app.org_chart(uuid) from public;
grant execute on function app.org_chart(uuid) to authenticated;

create or replace function app.org_tree(p_organization uuid)
returns table (
  section_id uuid, section_code text, section_name_ar text, section_name_en text,
  section_synthetic boolean,
  stage_id uuid, stage_code text, stage_name_ar text, stage_name_en text, stage_gender app.stage_gender,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text, unit_gender app.stage_gender,
  unit_capacity smallint, unit_active boolean, unit_synthetic boolean, parent_unit_id uuid,
  active_members int, subunits int, capacity_left int
)
language sql
stable
set search_path = pg_catalog, public, app
as $$
  select s.id, s.code, s.name_ar, s.name_en, s.is_synthetic,
         st.id, st.code, st.name_ar, st.name_en, st.gender,
         u.id, u.code, u.name_ar, u.name_en, u.gender,
         u.capacity, u.is_active, u.is_synthetic, u.parent_unit_id,
         (select count(*)::int from members m where m.unit_id = u.id and m.status = 'active'),
         (select count(*)::int from subunits sb where sb.unit_id = u.id and sb.is_active),
         u.capacity - (select count(*)::int from members m where m.unit_id = u.id and m.status = 'active')
  from organizational_sections s
  left join units u on u.section_id = s.id
  left join scout_stages st on st.id = u.stage_id
  where s.organization_id = p_organization
  order by s.sort_order, s.code, st.sort_order nulls first, st.code nulls first, u.code nulls first
$$;

revoke all on function app.org_tree(uuid) from public;
revoke all on function app.org_tree(uuid) from anon, service_role;
grant execute on function app.org_tree(uuid) to authenticated;
