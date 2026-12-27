-- 0125_stage_advancement.sql — the promotion act itself: a scout changes stage once, with a date, a reason and a name.
--
-- What was missing. `app.programme_state` (0080f) computes where a scout stands, and `stage_due` already says that the
-- birthday has carried them past their stage's band — but nothing moved them. `members.stage_id` was written only by
-- the member form, with no record of who moved the scout, on which day, or why; and two presses of the same button
-- produced two different answers. The leader's screen could see the fact and could not act on it.
--
-- The rule this file enforces is the curriculum's own, and it is the only one: **a stage follows the birthday**
-- (`app.member_programme_level`, 0080f). The target is therefore never chosen by the leader — it is the stage the
-- scout's age puts them in, and the click makes the placement agree with it. So a scout cannot be moved forward early,
-- cannot be moved into a stage their age does not put them in, and cannot be moved twice: the second press finds
-- nothing to do and says so with a code, not with a unique-violation.
--
-- The record. One row per move: from stage, to stage, from unit, to unit, the day it takes effect, the reason, and who
-- recorded it. A partial unique index on (member_id, to_stage_id) where the row has not been reversed is the database's
-- own answer to a double press; the screen's disabled button is a courtesy, not the rule.
--
-- A mistake is corrected, never deleted: `app.reverse_member_stage` moves the scout back, writes its own reason, and
-- the original row keeps that it was reversed. History is corrected by a later entry.

-- ---------------------------------------------------------------- the record

create table if not exists member_stage_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  from_stage_id uuid references scout_stages(id) on delete restrict,
  to_stage_id uuid not null references scout_stages(id) on delete restrict,
  from_unit_id uuid references units(id) on delete restrict,
  to_unit_id uuid not null references units(id) on delete restrict,
  -- The day the move takes effect, in Cairo. Not the day it was typed: a promotion agreed on Sunday for the first of
  -- the month is recorded with the first, and the record is what a certificate or a report reads.
  effective_on date not null,
  reason text not null check (btrim(reason) <> ''),
  recorded_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  reversed_on date,
  reversed_by uuid references profiles(id),
  reversed_reason text,
  constraint member_stage_history_reversal_ck check (
    (reversed_on is null and reversed_by is null and reversed_reason is null)
    or (reversed_on is not null and reversed_reason is not null))
);

comment on table member_stage_history is
  'One row per stage move: who, when it takes effect, why, and the unit the scout came from. A live row is unique per '
  '(member, destination stage) — that index is what makes a double press impossible. Reversal keeps the row.';

create unique index if not exists member_stage_history_once
  on member_stage_history (member_id, to_stage_id)
  where reversed_on is null;

create index if not exists member_stage_history_member_idx
  on member_stage_history (member_id, created_at desc);

alter table member_stage_history enable row level security;

-- Member data: no direct read, no direct write. The functions below are the only route, and they ask the permission on
-- the scout's unit — the same shape 0080a gave `member_rank_history`.
drop policy if exists member_stage_history_admin on member_stage_history;
create policy member_stage_history_admin on member_stage_history for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

revoke all on member_stage_history from anon;

-- ---------------------------------------------------------------- who may move a scout
--
-- `progression.manage` has no holder in the role templates: 0012 builds the templates from `%.view` / `%.create` /
-- `%.update` only, so a function that asks for `.manage` alone is a function no leader can call — the defect AGENTS.md
-- records («a permission that nobody holds closes the screen to everybody»). A leader does hold `progression.update`,
-- and moving a scout in their own unit is exactly that act. So the gate is the pattern 0059 set: the administrator, or
-- an explicit `progression.update`, or `.manage` for a role that may be given it later.
create or replace function app.can_advance_programme(p_unit uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin()
      or app.has_permission('progression.update', p_unit)
      or app.has_permission('progression.manage', p_unit)
$$;

revoke all on function app.can_advance_programme(uuid) from public;
grant execute on function app.can_advance_programme(uuid) to authenticated;

-- ---------------------------------------------------------------- what the panel reads, in one answer

/**
 * One scout's advancement: where the placement stands, where the birthday puts them, the units that can take them,
 * and every move already recorded.
 *
 * One read, so the panel's button and its history cannot disagree about the scout's stage. The history is read here
 * rather than by a second call because a screen that reads two answers has two chances to show a stale one.
 */
create or replace function app.member_advancement(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_state jsonb;
  v_stage scout_stages%rowtype;
  v_target scout_stages%rowtype;
  v_level smallint;
  v_placed smallint;
  v_due boolean := false;
  v_units jsonb := '[]'::jsonb;
  v_history jsonb := '[]'::jsonb;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into v_m from members where id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.view', v_m.unit_id)
                             or app.has_permission('progression.manage', v_m.unit_id)
                             or app.has_permission('progression.update', v_m.unit_id)) then
    raise exception 'not allowed to read this member''s advancement' using errcode = '42501';
  end if;

  select * into v_stage from scout_stages s where s.id = v_m.stage_id;
  v_state := app.programme_state(p_member);
  v_level := nullif(v_state ->> 'level', '')::smallint;
  v_placed := nullif(v_state ->> 'placed_level', '')::smallint;
  v_due := v_level is not null and v_placed is distinct from v_level;

  if v_level is not null then
    select * into v_target
      from scout_stages s
     where s.organization_id = v_m.organization_id
       and s.programme_level = v_level
       and (s.gender::text = v_m.gender::text or s.gender = 'mixed')
     order by (s.gender::text = v_m.gender::text) desc, s.sort_order
     limit 1;

    if v_target.id is not null then
      v_units := coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', u.id, 'code', u.code, 'name_ar', u.name_ar,
                 'capacity', u.capacity, 'taken', taken.n, 'fits', taken.n < u.capacity)
               order by u.code)
          from units u
          cross join lateral (
            select count(*)::int as n from members x where x.unit_id = u.id and x.status = 'active') taken
         where u.stage_id = v_target.id
           and u.is_active
           and (u.gender is null or u.gender = 'mixed' or u.gender::text = v_m.gender::text)), '[]'::jsonb);
    end if;
  end if;

  v_history := coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', h.id,
             'from_stage_ar', fs.name_ar, 'to_stage_ar', ts.name_ar,
             'from_unit_ar', fu.name_ar, 'to_unit_ar', tu.name_ar,
             'effective_on', to_char(h.effective_on, 'YYYY-MM-DD'),
             'reason', h.reason,
             'recorded_by_name', p.full_name_ar,
             'recorded_at', to_char(h.created_at at time zone 'Africa/Cairo', 'YYYY-MM-DD'),
             'reversed_on', case when h.reversed_on is null then null else to_char(h.reversed_on, 'YYYY-MM-DD') end,
             'reversed_reason', h.reversed_reason,
             'live', h.reversed_on is null)
           order by h.created_at desc)
      from member_stage_history h
      left join scout_stages fs on fs.id = h.from_stage_id
      left join scout_stages ts on ts.id = h.to_stage_id
      left join units fu on fu.id = h.from_unit_id
      left join units tu on tu.id = h.to_unit_id
      left join profiles p on p.id = h.recorded_by
     where h.member_id = p_member), '[]'::jsonb);

  return jsonb_build_object(
    'member_id', p_member,
    'placed_level', v_placed,
    'placed_stage_ar', v_stage.name_ar,
    'age_level', v_level,
    'due', v_due,
    'can_promote', app.can_advance_programme(v_m.unit_id),
    'target', case when v_target.id is null then null else jsonb_build_object(
      'level', v_target.programme_level, 'stage_code', v_target.code,
      'stage_name_ar', v_target.name_ar, 'stage_name_en', v_target.name_en,
      'unit_name_ar', v_target.unit_name_ar, 'journey_kind', v_target.journey_kind,
      'min_age', v_target.min_age, 'max_age', v_target.max_age) end,
    'units', v_units,
    'history', v_history);
end $$;

revoke all on function app.member_advancement(uuid) from public;
grant execute on function app.member_advancement(uuid) to authenticated;

-- ---------------------------------------------------------------- the act

/**
 * Moves a scout to the stage their age puts them in, in a unit of that stage.
 *
 * Refusals are codes with their numbers, because the screen writes the sentence (0059's rule): `reason_required`,
 * `effective_on_future`, `no_programme_for_age`, `stage_not_due`, `stage_already_promoted`, `no_stage_for_age`,
 * `unit_not_found`, `unit_not_in_stage`, `unit_not_for_gender`, `no_unit_for_stage`, `unit_full`.
 *
 * The member row is locked first, so two presses that arrive together are serialised: the second one reads the stage the
 * first one wrote and is refused as `stage_not_due`. The unique index behind it is the second line of that defence, not
 * the first — a refusal a person can read beats a constraint error they cannot.
 */
create or replace function app.promote_member_stage(
  p_member uuid,
  p_to_unit uuid default null,
  p_effective_on date default null,
  p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_stage scout_stages%rowtype;
  v_target scout_stages%rowtype;
  v_unit units%rowtype;
  v_level smallint;
  v_placed smallint;
  v_reason text;
  v_on date;
  v_taken int;
  v_id uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into v_m from members where id = p_member for update;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not app.can_advance_programme(v_m.unit_id) then
    raise exception 'not allowed to move a scout to another stage' using errcode = '42501';
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then
    perform app.save_problem('reason_required');
  end if;

  v_on := coalesce(p_effective_on, app.cairo_today());
  if v_on > app.cairo_today() then
    perform app.save_problem('effective_on_future',
      jsonb_build_object('today', to_char(app.cairo_today(), 'YYYY-MM-DD')));
  end if;

  v_level := app.member_programme_level(p_member);
  if v_level is null then
    perform app.save_problem('no_programme_for_age');
  end if;

  select * into v_stage from scout_stages s where s.id = v_m.stage_id;
  v_placed := v_stage.programme_level;

  -- The double press, and the early press, in one test: the placement already agrees with the birthday.
  if v_placed is not null and v_level <= v_placed then
    perform app.save_problem('stage_not_due');
  end if;

  select * into v_target
    from scout_stages s
   where s.organization_id = v_m.organization_id
     and s.programme_level = v_level
     and (s.gender::text = v_m.gender::text or s.gender = 'mixed')
   order by (s.gender::text = v_m.gender::text) desc, s.sort_order
   limit 1;
  if v_target.id is null then
    perform app.save_problem('no_stage_for_age');
  end if;

  if exists (select 1 from member_stage_history h
              where h.member_id = p_member and h.to_stage_id = v_target.id and h.reversed_on is null) then
    perform app.save_problem('stage_already_promoted');
  end if;

  if p_to_unit is not null then
    select * into v_unit from units u where u.id = p_to_unit;
    if not found then
      perform app.save_problem('unit_not_found');
    end if;
    if v_unit.stage_id <> v_target.id then
      perform app.save_problem('unit_not_in_stage', jsonb_build_object('stage', v_target.name_ar));
    end if;
    if v_unit.gender is not null and v_unit.gender <> 'mixed' and v_unit.gender::text <> v_m.gender::text then
      perform app.save_problem('unit_not_for_gender', jsonb_build_object('unit', v_unit.code));
    end if;
  else
    select u.* into v_unit
      from units u
     where u.stage_id = v_target.id
       and u.is_active
       and (u.gender is null or u.gender = 'mixed' or u.gender::text = v_m.gender::text)
       and (select count(*) from members x where x.unit_id = u.id and x.status = 'active') < u.capacity
     order by u.code
     limit 1;
    if v_unit.id is null then
      perform app.save_problem('no_unit_for_stage', jsonb_build_object('stage', v_target.name_ar));
    end if;
  end if;

  -- The unit's places are counted under a lock, the same way the placement trigger counts them, so two promotions into
  -- the last place cannot both succeed.
  if v_m.status = 'active' then
    perform 1 from units u where u.id = v_unit.id for update;
    select count(*) into v_taken from members x where x.unit_id = v_unit.id and x.status = 'active' and x.id <> v_m.id;
    if v_taken >= v_unit.capacity then
      perform app.save_problem('unit_full',
        jsonb_build_object('unit', v_unit.name_ar, 'taken', v_taken::text, 'capacity', v_unit.capacity::text));
    end if;
  end if;

  insert into member_stage_history (
    organization_id, member_id, from_stage_id, to_stage_id, from_unit_id, to_unit_id, effective_on, reason, recorded_by)
  values (
    v_m.organization_id, p_member, v_m.stage_id, v_target.id, v_m.unit_id, v_unit.id, v_on, v_reason,
    app.current_user_id())
  returning id into v_id;

  update members set stage_id = v_target.id, unit_id = v_unit.id where id = p_member;

  perform app.audit_write('progression.stage_promoted', 'member_stage_history', v_id, 'create', 'success',
    jsonb_build_object('member_id', p_member, 'from_stage', v_stage.code, 'to_stage', v_target.code,
                       'to_unit', v_unit.code, 'effective_on', v_on, 'level', v_level), 'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.promote_member_stage(uuid, uuid, date, text) from public;
grant execute on function app.promote_member_stage(uuid, uuid, date, text) to authenticated;

/**
 * Puts a scout back where they were, with its own reason. The promotion row stays, marked reversed.
 *
 * Only the latest live move can be reversed: an older one is not the scout's current stage, and reversing it would
 * write a placement nobody made. The unit the scout came from is used when it still has a place; when it does not, the
 * first unit of that stage with a place is used, and the record says which unit was written either way.
 */
create or replace function app.reverse_member_stage(p_member uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_h member_stage_history%rowtype;
  v_unit units%rowtype;
  v_reason text;
  v_taken int;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into v_m from members where id = p_member for update;
  if not found then
    perform app.save_problem('member_not_found');
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then
    perform app.save_problem('reason_required');
  end if;

  select * into v_h
    from member_stage_history h
   where h.member_id = p_member and h.reversed_on is null
   order by h.created_at desc, h.id desc
   limit 1;
  if not found then
    perform app.save_problem('nothing_to_reverse');
  end if;

  -- Either unit opens this act. The scout has already left the unit they came from, so a leader who may only act there
  -- could not undo the move they themselves made; and the unit that holds the scout today may not be theirs at all.
  -- Asking both is what keeps the correction in the hands of the people who ran the move, without widening the act to
  -- anyone who happens to lead either unit.
  if not (app.can_advance_programme(v_m.unit_id) or app.can_advance_programme(v_h.from_unit_id)) then
    raise exception 'not allowed to reverse a stage move' using errcode = '42501';
  end if;
  if v_h.to_stage_id <> v_m.stage_id then
    perform app.save_problem('not_last_promotion');
  end if;
  if v_h.from_stage_id is null then
    perform app.save_problem('nothing_to_reverse');
  end if;

  -- The unit the scout came from, if it still has a place; otherwise the first unit of that stage that has one.
  select u.* into v_unit from units u where u.id = v_h.from_unit_id;
  if not found or not v_unit.is_active
     or (v_m.status = 'active' and (select count(*) from members x
                                     where x.unit_id = v_unit.id and x.status = 'active' and x.id <> v_m.id) >= v_unit.capacity) then
    select u.* into v_unit
      from units u
     where u.stage_id = v_h.from_stage_id
       and u.is_active
       and (u.gender is null or u.gender = 'mixed' or u.gender::text = v_m.gender::text)
       and (v_m.status <> 'active'
            or (select count(*) from members x
                 where x.unit_id = u.id and x.status = 'active' and x.id <> v_m.id) < u.capacity)
     order by u.code
     limit 1;
    if v_unit.id is null then
      perform app.save_problem('no_unit_for_stage', jsonb_build_object('stage', ''));
    end if;
  end if;

  if v_m.status = 'active' then
    perform 1 from units u where u.id = v_unit.id for update;
    select count(*) into v_taken from members x where x.unit_id = v_unit.id and x.status = 'active' and x.id <> v_m.id;
    if v_taken >= v_unit.capacity then
      perform app.save_problem('unit_full',
        jsonb_build_object('unit', v_unit.name_ar, 'taken', v_taken::text, 'capacity', v_unit.capacity::text));
    end if;
  end if;

  update members set stage_id = v_h.from_stage_id, unit_id = v_unit.id where id = p_member;

  update member_stage_history
     set reversed_on = app.cairo_today(), reversed_by = app.current_user_id(), reversed_reason = v_reason
   where id = v_h.id;

  perform app.audit_write('progression.stage_promotion_reversed', 'member_stage_history', v_h.id, 'update', 'success',
    jsonb_build_object('member_id', p_member, 'back_to_unit', v_unit.code), 'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.reverse_member_stage(uuid, text) from public;
grant execute on function app.reverse_member_stage(uuid, text) to authenticated;

-- ---------------------------------------------------------------- the public wrappers
-- Invoker wrappers like every other module's (0032): the browser calls `public.*`, and the permission is asked inside.

create or replace function public.member_advancement(p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.member_advancement(p_member)
$$;

create or replace function public.promote_member_stage(
  p_member uuid, p_to_unit uuid default null, p_effective_on date default null, p_reason text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.promote_member_stage(p_member, p_to_unit, p_effective_on, p_reason)
$$;

create or replace function public.reverse_member_stage(p_member uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.reverse_member_stage(p_member, p_reason)
$$;

revoke all on function public.member_advancement(uuid) from public, anon;
revoke all on function public.promote_member_stage(uuid, uuid, date, text) from public, anon;
revoke all on function public.reverse_member_stage(uuid, text) from public, anon;

grant execute on function public.member_advancement(uuid) to authenticated;
grant execute on function public.promote_member_stage(uuid, uuid, date, text) to authenticated;
grant execute on function public.reverse_member_stage(uuid, text) to authenticated;
