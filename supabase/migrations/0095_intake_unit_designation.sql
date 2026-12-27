-- 0095_intake_unit_designation.sql — the waiting room is designated, not guessed from a code.
--
-- 0094 decided that a stage's intake unit is the unit whose code is `INTAKE-<stage code>`. On the first real
-- organisation that was wrong: the members who have not been placed yet sit in units coded `UN-ASHBAL`,
-- `UN-MURSHIDAT`, `UN-ZAHRAT`, `UN-KASHAFA`, `UN-MOTAQADEM`, and the screen counted zero waiting in every stage while
-- thirty-eight members were sitting in exactly those units. A counter that reads zero is worse than an error: it tells
-- the person there is no work while the work is in front of him.
--
-- So the designation becomes data the owner sets, and the code convention becomes only the default for a stage he has
-- not designated yet. The designation lives in the configuration store (0043) — versioned, published, audited, and
-- readable by the same `app.config_value` every other configured list goes through. No table, column or row of the
-- schema changes; one key appears in a store built for keys.
--
-- Why not a `units.is_intake` column, which is still the cleaner model: this is the same trade 0094 recorded in
-- DECISIONS.md, and the designation closes the defect without one. If the column is ever added, `is_intake` below
-- changes and no screen does: the interface reads `is_intake`, never the code and never the key.

-- ---------------------------------------------------------------- who the waiting room is

/**
 * The units the owner has named as intake units, as `{ "<stage id>": "<unit id>" }`.
 *
 * A missing key means "not designated", and the stage falls back to `INTAKE-<stage code>`. A key whose unit has been
 * deleted, or moved to another stage, simply stops matching anything: the stage falls back rather than erroring.
 */
create or replace function app.intake_units()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select coalesce(app.config_value('members', 'intake_units'), '{}'::jsonb)
$$;

revoke all on function app.intake_units() from public;
grant execute on function app.intake_units() to authenticated;

/**
 * Names the unit a stage's unplaced members wait in, or clears the designation with `p_unit = null`.
 *
 * It is a configuration act, so it asks for the configuration permissions rather than `members.update`: the waiting
 * room is a fact about how the organisation works, not a member's record. Publishing is the store's own path — a new
 * version, an approver, an audit row — so the change is visible and reversible like every other configuration.
 */
create or replace function app.set_intake_unit(p_stage uuid, p_unit uuid)
returns jsonb
language plpgsql
as $$
declare
  v_stage scout_stages%rowtype;
  v_unit units%rowtype;
  v_map jsonb;
  v_payload jsonb;
  v_version uuid;
begin
  if not (app.is_admin() or app.has_permission('configuration.publish', null)) then
    raise exception 'not allowed to designate an intake unit' using errcode = '42501';
  end if;

  select * into v_stage from scout_stages where id = p_stage;
  if not found then
    raise exception 'unknown stage' using errcode = '22023';
  end if;

  v_map := app.intake_units();

  if p_unit is null then
    v_payload := v_map - v_stage.id::text;
  else
    select * into v_unit from units where id = p_unit;
    if not found then
      raise exception 'unknown unit' using errcode = '22023';
    end if;
    if v_unit.stage_id <> v_stage.id then
      -- A unit of another stage would count the wrong people, and the screen would show a number that means nothing.
      raise exception 'that unit belongs to a different stage' using errcode = '22023';
    end if;
    -- The store's `map` payload is an object of objects, and that check is what proves the shape before it is
    -- published: `{ "<stage id>": { "unit": "<unit id>" } }`.
    v_payload := jsonb_set(v_map, array[v_stage.id::text], jsonb_build_object('unit', v_unit.id::text), true);
  end if;

  v_version := app.propose_configuration(
    'members', 'intake_units', v_payload,
    case when p_unit is null
      then 'clear the intake unit of stage ' || v_stage.code
      else 'intake unit for stage ' || v_stage.code || ': ' || v_unit.code
    end,
    'map');
  perform app.publish_configuration(v_version);

  return v_payload;
end $$;

revoke all on function app.set_intake_unit(uuid, uuid) from public;
grant execute on function app.set_intake_unit(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- the read model, with the designation

-- The return shape gains a column, and `create or replace` cannot change a return type: the two functions are dropped
-- and rebuilt. Nothing depends on them but the screen and the wrapper below, which are recreated in the same
-- transaction, so there is no window where a caller finds nothing.
drop function if exists public.unit_distribution(uuid);
drop function if exists app.unit_distribution(uuid);

/**
 * Every unit of the organisation with the numbers the distribution screen needs, one row per unit.
 *
 * Invoker rights, like `org_tree`: row level security still decides which units and which members this person sees.
 *
 * `is_intake` is the one answer the screen reads, and it is the designation when there is one and the code otherwise.
 * `intake_designated` says which of the two it was, so the screen can tell the owner "this is the unit you named" from
 * "this is the unit the code names" — and so a stage with neither is visibly undecided rather than silently empty.
 */
create or replace function app.unit_distribution(p_organization uuid)
returns table (
  stage_id uuid, stage_code text, stage_name_ar text, stage_name_en text, stage_sort int,
  stage_intake_code text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  section_id uuid, section_name_ar text,
  unit_capacity smallint, unit_active boolean,
  is_intake boolean, intake_designated boolean,
  members int, active_members int, capacity_left int
)
language plpgsql
stable
as $$
declare
  v_map jsonb := app.intake_units();
begin
  if not (app.is_admin() or app.has_permission('members.view', null)) then
    raise exception 'not allowed to read the distribution' using errcode = '42501';
  end if;

  return query
  select st.id, st.code, st.name_ar, st.name_en, st.sort_order,
         app.intake_unit_code(st.code),
         u.id, u.code, u.name_ar, u.name_en,
         s.id, s.name_ar,
         u.capacity, u.is_active,
         case
           when v_map ? st.id::text then u.id::text = (v_map -> st.id::text ->> 'unit')
           else upper(u.code) = app.intake_unit_code(st.code)
         end,
         v_map ? st.id::text,
         (select count(*)::int from members m where m.unit_id = u.id),
         (select count(*)::int from members m where m.unit_id = u.id and m.status = 'active'),
         u.capacity - (select count(*)::int from members m where m.unit_id = u.id and m.status = 'active')
  from organizational_sections s
  join units u on u.section_id = s.id
  join scout_stages st on st.id = u.stage_id
  where s.organization_id = p_organization
  order by st.sort_order, st.code, s.sort_order, s.code, u.code;
end $$;

revoke all on function app.unit_distribution(uuid) from public;
grant execute on function app.unit_distribution(uuid) to authenticated;

-- ---------------------------------------------------------------- public wrappers

create or replace function public.unit_distribution(p_organization uuid)
returns table (
  stage_id uuid, stage_code text, stage_name_ar text, stage_name_en text, stage_sort int,
  stage_intake_code text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  section_id uuid, section_name_ar text,
  unit_capacity smallint, unit_active boolean,
  is_intake boolean, intake_designated boolean,
  members int, active_members int, capacity_left int
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.unit_distribution(p_organization)
$$;

create or replace function public.set_intake_unit(p_stage uuid, p_unit uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.set_intake_unit(p_stage, p_unit)
$$;

create or replace function public.intake_units()
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.intake_units()
$$;

revoke all on function public.unit_distribution(uuid) from public, anon;
revoke all on function public.set_intake_unit(uuid, uuid) from public, anon;
revoke all on function public.intake_units() from public, anon;
grant execute on function public.unit_distribution(uuid) to authenticated;
grant execute on function public.set_intake_unit(uuid, uuid) to authenticated;
grant execute on function public.intake_units() to authenticated;
