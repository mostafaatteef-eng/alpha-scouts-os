-- 0094_member_distribution.sql — distributing members into units, and the record of every move.
--
-- The registry could list, search and edit one member at a time. Handing 40 imported members out to the units they
-- belong to therefore meant forty screens. This migration is the server half of the screen that does it in one act.
--
-- **No table, column or data changes.** Everything here is functions, for three reasons:
--
--   1. `members.unit_id` is already the fact; a move is an update of that column, and the placement trigger (0014)
--      already refuses a move across stages, across genders, or into a full unit. Nothing needs a new column.
--   2. The audit trail has a home: `audit_events` (0027) and its writer `app.audit_write`. A move is recorded per
--      member, with who, when, from and to — no new table.
--   3. A bulk move cannot be done from the browser in one statement. One `update … where id = any(...)` would run the
--      capacity check of every row against the same statement snapshot, so twelve members could be pushed into a unit
--      with two places left and every row would pass. The loop below writes one row per statement, which is what makes
--      the trigger count what the previous statement wrote; and because it is one transaction, a refusal anywhere
--      moves nobody.
--
-- The one convention this file introduces, and the reason it is written here rather than in the screen: **a unit is an
-- intake unit when its code is `INTAKE-<stage code>`**. There is no "unassigned" state in the schema — `unit_id` is
-- `not null` — so the members who have not been placed yet are the members sitting in such a unit. Recognising it by a
-- code rather than by a new column keeps this a UI change, and the code is computed in one place, `app.intake_unit_code`,
-- which every read below uses. DECISIONS.md records the assumption, the alternative and what reversing it costs.

-- ---------------------------------------------------------------- the convention, in one place

create or replace function app.intake_unit_code(p_stage_code text)
returns text
language sql
immutable
as $$
  select 'INTAKE-' || upper(btrim(coalesce(p_stage_code, '')))
$$;

comment on function app.intake_unit_code(text) is
  'The unit code that marks a stage''s intake unit: the place unplaced members sit until they are distributed.';

revoke all on function app.intake_unit_code(text) from public;
grant execute on function app.intake_unit_code(text) to authenticated;

-- ---------------------------------------------------------------- the structure the screen draws

/**
 * Every unit of the organisation with the numbers the distribution screen needs, one row per unit.
 *
 * Invoker rights, like `org_tree`: row level security still decides which units and which members this person sees, and
 * the counts are therefore counts of what they may see. The screen groups the rows by stage; the database does not
 * decide how the screen is laid out.
 */
create or replace function app.unit_distribution(p_organization uuid)
returns table (
  stage_id uuid, stage_code text, stage_name_ar text, stage_name_en text, stage_sort int,
  stage_intake_code text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  section_id uuid, section_name_ar text,
  unit_capacity smallint, unit_active boolean,
  is_intake boolean,
  members int, active_members int, capacity_left int
)
language plpgsql
stable
as $$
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
         upper(u.code) = app.intake_unit_code(st.code),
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

-- ---------------------------------------------------------------- the move

/**
 * Moves a selection of members into one unit, in one transaction.
 *
 * Refusals are codes, as everywhere else (`app.save_problem`, 0059): the database refuses, the screen writes the
 * sentence. The codes are the ones the member form already uses for placement — `unit_not_found`, `unit_not_in_stage`,
 * `gender_not_unit`, `unit_full` — because it is the same rule and must not be worded twice.
 *
 * What it returns is what happened: how many moved, how many were already there, the batch id every audit row carries,
 * and how many came from each unit. A caller that gets `moved = 0` moved nobody, and the audit log has nothing in it.
 */
create or replace function app.members_move(
  p_members uuid[],
  p_unit uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit units%rowtype;
  v_stage scout_stages%rowtype;
  v_org uuid;
  v_member members%rowtype;
  v_id uuid;
  v_ids uuid[];
  v_moved int := 0;
  v_unchanged int := 0;
  v_active_in int := 0;
  v_left int;
  v_batch uuid := gen_random_uuid();
  v_from jsonb := '{}'::jsonb;
  v_from_code text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not (app.is_admin() or app.has_permission('members.update', null)) then
    raise exception 'not allowed to move members' using errcode = '42501';
  end if;

  -- A selection typed twice is one selection: counting a member twice would double the capacity demand.
  if p_members is null or coalesce(array_length(p_members, 1), 0) = 0 then
    perform app.save_problem('members_required');
  end if;
  select array_agg(distinct x) into v_ids from unnest(p_members) as x where x is not null;
  if v_ids is null then
    perform app.save_problem('members_required');
  end if;

  select * into v_unit from units where id = p_unit;
  if not found then perform app.save_problem('unit_not_found'); end if;
  if not v_unit.is_active then
    perform app.save_problem('unit_archived', jsonb_build_object('unit', v_unit.code));
  end if;
  select * into v_stage from scout_stages where id = v_unit.stage_id;
  select s.organization_id into v_org from organizational_sections s where s.id = v_unit.section_id;

  -- A security-definer function reads past row level security, so the scope is asked here explicitly. A leader moves
  -- the members of the units they run, into a unit they run: the same two questions the policies ask.
  if not app.can_access_unit(v_unit.id) then
    raise exception 'not allowed to move members into that unit' using errcode = '42501';
  end if;

  -- One pass that refuses before anything is written: a refusal halfway through would leave the selection split
  -- between two units, which is the state the person cannot see and did not ask for.
  foreach v_id in array v_ids loop
    select * into v_member from members m where m.id = v_id and m.organization_id = v_org;
    if not found then
      perform app.save_problem('member_not_found', jsonb_build_object('member', v_id::text));
    end if;
    if not app.can_access_member(v_id) then
      perform app.save_problem('member_out_of_scope', jsonb_build_object('member', v_member.scout_code));
    end if;
    if v_member.unit_id = v_unit.id then
      v_unchanged := v_unchanged + 1;
      continue;
    end if;
    if v_member.stage_id <> v_unit.stage_id then
      perform app.save_problem('unit_not_in_stage', jsonb_build_object('unit', v_unit.code, 'stage', v_stage.code));
    end if;
    if v_stage.gender <> 'mixed' and v_stage.gender::text <> v_member.gender::text then
      perform app.save_problem('gender_not_unit', jsonb_build_object('unit', v_unit.code));
    end if;
    if v_unit.gender is not null and v_unit.gender <> 'mixed' and v_unit.gender::text <> v_member.gender::text then
      perform app.save_problem('gender_not_unit', jsonb_build_object('unit', v_unit.code));
    end if;
    if v_member.status = 'active' then
      v_active_in := v_active_in + 1;
    end if;
  end loop;

  -- Capacity, asked once with the whole selection: the trigger asks it again per row, and it is the trigger that wins.
  select count(*)::int into v_left from members m where m.unit_id = v_unit.id and m.status = 'active';
  v_left := v_unit.capacity - v_left;
  if v_active_in > v_left then
    perform app.save_problem('unit_full', jsonb_build_object('unit', v_unit.code, 'capacity', v_unit.capacity::text));
  end if;

  -- One statement per member, so the placement trigger's count includes what the previous statements wrote.
  foreach v_id in array v_ids loop
    select * into v_member from members m where m.id = v_id;
    if v_member.unit_id = v_unit.id then continue; end if;

    select u.code into v_from_code from units u where u.id = v_member.unit_id;
    update members m set unit_id = v_unit.id where m.id = v_id;

    v_moved := v_moved + 1;
    v_from := jsonb_set(v_from, array[v_from_code],
                        to_jsonb(coalesce((v_from ->> v_from_code)::int, 0) + 1));

    -- The ids travel with the codes: the log is read by a person, and a person reads a unit's name. A code is unique only
    -- inside its section, so the name is looked up by id, never by matching the code back to a unit.
    perform app.audit_write(
      'members.unit_moved', 'members', v_id, 'move', 'success',
      jsonb_build_object(
        'from_unit', v_from_code,
        'from_unit_id', v_member.unit_id,
        'to_unit', v_unit.code,
        'to_unit_id', v_unit.id,
        'batch', v_batch,
        'reason', v_reason
      ),
      'internal');
  end loop;

  return jsonb_build_object(
    'moved', v_moved,
    'unchanged', v_unchanged,
    'batch', v_batch,
    'to_unit', v_unit.code,
    'from', v_from
  );
end $$;

revoke all on function app.members_move(uuid[], uuid, text) from public;
grant execute on function app.members_move(uuid[], uuid, text) to authenticated;

-- ---------------------------------------------------------------- the record of the moves

/**
 * Who moved whom, when, and from where to where. One row per member per move, newest first.
 *
 * It reads `audit_events`, which no application role may write, and it is guarded by the permission that lets a person
 * move members at all — a person who can move forty children between units can read where the last forty went.
 */
create or replace function app.members_moves(p_organization uuid, p_limit int default 50)
returns table (
  occurred_at timestamptz,
  actor_name text,
  batch uuid,
  member_id uuid,
  member_name text,
  scout_code text,
  from_unit text,
  from_unit_code text,
  to_unit text,
  to_unit_code text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin()
          or app.has_permission('audit.view', null)
          or app.has_permission('members.update', null)) then
    raise exception 'not allowed to read the move log' using errcode = '42501';
  end if;

  return query
  select e.occurred_at,
         coalesce(nullif(btrim(coalesce(p.full_name_ar, '')), ''), p.full_name_en) as actor_name,
         (e.redacted_change_summary ->> 'batch')::uuid,
         m.id,
         (m.first_name_ar || ' ' || m.last_name_ar),
         m.scout_code,
         coalesce(fu.name_ar, e.redacted_change_summary ->> 'from_unit') as from_unit,
         e.redacted_change_summary ->> 'from_unit' as from_unit_code,
         coalesce(tu.name_ar, e.redacted_change_summary ->> 'to_unit') as to_unit,
         e.redacted_change_summary ->> 'to_unit' as to_unit_code
  from audit_events e
  join members m on m.id = e.resource_id
  left join profiles p on p.id = e.actor_id
  left join units fu on fu.id = nullif(e.redacted_change_summary ->> 'from_unit_id', '')::uuid
  left join units tu on tu.id = nullif(e.redacted_change_summary ->> 'to_unit_id', '')::uuid
  where e.event_type = 'members.unit_moved'
    and m.organization_id = p_organization
  order by e.occurred_at desc, m.scout_code
  limit greatest(1, least(coalesce(p_limit, 50), 200));
end $$;

revoke all on function app.members_moves(uuid, int) from public;
grant execute on function app.members_moves(uuid, int) to authenticated;

-- ---------------------------------------------------------------- public wrappers
-- The browser calls one named thing per operation. Invoker rights, so row level security still decides what is visible.

create or replace function public.unit_distribution(p_organization uuid)
returns table (
  stage_id uuid, stage_code text, stage_name_ar text, stage_name_en text, stage_sort int,
  stage_intake_code text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  section_id uuid, section_name_ar text,
  unit_capacity smallint, unit_active boolean,
  is_intake boolean,
  members int, active_members int, capacity_left int
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.unit_distribution(p_organization)
$$;

create or replace function public.members_move(p_members uuid[], p_unit uuid, p_reason text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.members_move(p_members, p_unit, p_reason)
$$;

create or replace function public.members_moves(p_organization uuid, p_limit int default 50)
returns table (
  occurred_at timestamptz,
  actor_name text,
  batch uuid,
  member_id uuid,
  member_name text,
  scout_code text,
  from_unit text,
  from_unit_code text,
  to_unit text,
  to_unit_code text
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.members_moves(p_organization, p_limit)
$$;

revoke all on function public.unit_distribution(uuid) from public;
revoke all on function public.members_move(uuid[], uuid, text) from public;
revoke all on function public.members_moves(uuid, int) from public;
revoke all on function public.unit_distribution(uuid) from anon;
revoke all on function public.members_move(uuid[], uuid, text) from anon;
revoke all on function public.members_moves(uuid, int) from anon;
grant execute on function public.unit_distribution(uuid) to authenticated;
grant execute on function public.members_move(uuid[], uuid, text) to authenticated;
grant execute on function public.members_moves(uuid, int) to authenticated;
