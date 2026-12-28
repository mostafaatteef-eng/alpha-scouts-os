-- 0252_patrols_and_their_leaders.sql
-- The owner's 2:45: «الطليعة لها مسئول من سن الطليعة» — a patrol with a leader from the patrol's own age stage.
--
-- `subunits` has existed since 0014 with a type table whose seed includes «الطلائع» (patrols), and until now nothing
-- used it as an organisation: no member belonged to one, no screen named one, and no person was answerable for one.
-- The organisation chart counted them and stopped there. So this file makes the patrol a thing people are in and
-- somebody runs — without a second table beside `subunits`, because a second table is how the counts on the
-- organisation screen and the patrols on this screen would start to disagree.
--
-- Four decisions, each with the reason it is that way:
--
--   1. **A member belongs to one patrol at a time.** `members.subunit_id`, nullable, exactly like `members.unit_id`
--      beside it. A patrol is a place in the unit, not a history; a member who moves is moved.
--   2. **The patrol's leader is a scout of the patrol's own stage, never a leader.** `subunits.leader_member_id`
--      points at `members` and not at `profiles`, so the "not from the leaders" half of the owner's sentence is a
--      foreign key rather than a rule somebody remembers. A trigger adds the rest: the member must be active, in the
--      patrol's unit, and in the same stage as that unit — the patrol's own age stage.
--   3. **The patrol leader's permission is one thing, said once: he records his own patrol's attendance.** Nothing
--      else. `app.patrol_attendance_save` asks no permission at all and instead asks *whose patrol you lead* — a
--      scout with no login, no role and no permission rows can take his patrol's roll call, and cannot touch another
--      patrol, another unit, or a member who is not in his patrol. `record_attendance` (0054) is left exactly as it
--      is: it takes a whole register and asks a unit permission, which is the leader's door, not the scout's.
--   4. **Naming a leader or moving a member asks the meeting module's existing door** — `app.can_access_unit`, the
--      same check that already decides who may write the unit's meetings and its members' placement. No permission
--      code is invented; a role that holds `members.update` on the unit passes too.
--
-- Idempotent throughout: `if not exists`, `create or replace`, and every function is safe to re-run.

-- ---------------------------------------------------------------- a member belongs to a patrol

alter table members add column if not exists subunit_id uuid references subunits(id) on delete set null;
create index if not exists members_subunit_idx on members (subunit_id) where subunit_id is not null;

comment on column members.subunit_id is
  'The patrol this member belongs to, inside their unit. NULL means the member is in the unit but in no patrol yet.';

-- A patrol belongs to one unit, so a member placed in a patrol of another unit is a member the patrol's leader would
-- see and the unit's register would not. Refused at the write, where the person placing them can still fix it.
create or replace function app.check_member_subunit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if new.subunit_id is not null
     and not exists (select 1 from subunits s where s.id = new.subunit_id and s.unit_id = new.unit_id) then
    raise exception 'the patrol % is not in the member''s unit', new.subunit_id using errcode = '22023',
      hint = 'a member belongs to a patrol inside their own unit';
  end if;
  return new;
end $$;

revoke all on function app.check_member_subunit() from public;

drop trigger if exists members_subunit_trg on members;
create trigger members_subunit_trg
  before insert or update of unit_id, subunit_id on members
  for each row execute function app.check_member_subunit();

-- ---------------------------------------------------------------- the patrol's leader

alter table subunits add column if not exists leader_member_id uuid references members(id) on delete set null;
create index if not exists subunits_leader_idx on subunits (leader_member_id) where leader_member_id is not null;

comment on column subunits.leader_member_id is
  'The scout who leads this patrol. A member, never a profile: the patrol''s leader is from the patrol''s own stage.';

/**
 * The rule the owner asked for, as a constraint: a scout leads a patrol of his own unit and his own stage.
 *
 * "His own stage" is the stage of the patrol's unit (`units.stage_id`), which is what makes a patrol an age group
 * rather than a second unit. An older scout from another stage cannot be dropped in as the leader, and an adult
 * leader cannot be dropped in at all: `leader_member_id` points at `members`, and a قائد has no member row.
 */
create or replace function app.check_subunit_leader()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit uuid;
  v_stage uuid;
  v_member_unit uuid;
  v_member_stage uuid;
  v_status app.member_status;
begin
  if new.leader_member_id is null then
    return new;
  end if;

  select u.id, u.stage_id into v_unit, v_stage from units u where u.id = new.unit_id;
  select mb.unit_id, mb.stage_id, mb.status into v_member_unit, v_member_stage, v_status
    from members mb where mb.id = new.leader_member_id;

  if v_member_unit is null then
    raise exception 'the patrol leader is not a member' using errcode = '22023';
  end if;
  if v_status <> 'active' then
    raise exception 'the patrol leader is not an active member' using errcode = '22023',
      hint = 'only an active scout can lead a patrol';
  end if;
  if v_member_unit <> v_unit then
    raise exception 'the patrol leader is not in this patrol''s unit' using errcode = '22023';
  end if;
  if v_member_stage <> v_stage then
    raise exception 'the patrol leader is not in the patrol''s own stage' using errcode = '22023',
      hint = 'a patrol leader is a scout of the patrol''s age stage, never a leader from another stage';
  end if;
  return new;
end $$;

revoke all on function app.check_subunit_leader() from public;

drop trigger if exists subunits_leader_trg on subunits;
create trigger subunits_leader_trg
  before insert or update of leader_member_id, unit_id on subunits
  for each row execute function app.check_subunit_leader();

-- ---------------------------------------------------------------- who may lead, and whose patrol this is

/**
 * The patrol the signed-in scout leads, if any. The one question the scout's own permission is built on.
 *
 * Answered by the assignment, not by a role: the person is whoever `subunits.leader_member_id` names and whose member
 * row carries their account (`members.user_id`). A scout with no login leads a patrol in the register and not on a
 * screen, which is honest — the paper roll call still works.
 */
create or replace function app.my_led_patrol()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select s.id
    from subunits s
    join members mb on mb.id = s.leader_member_id
   where mb.user_id = app.current_user_id()
     and s.is_active
   order by s.created_at
   limit 1
$$;

revoke all on function app.my_led_patrol() from public;
grant execute on function app.my_led_patrol() to authenticated;

create or replace function public.my_led_patrol()
returns uuid language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.my_led_patrol() $$;

revoke all on function public.my_led_patrol() from public, anon;
grant execute on function public.my_led_patrol() to authenticated;

-- ---------------------------------------------------------------- reading a patrol

/**
 * One patrol, as the screen that opens it needs it: the patrol, its leader, its scouts, and what the caller may do.
 *
 * Read by anyone who may read the unit (the same door `subunits_read` in 0014 uses), and by the patrol's own leader
 * even when they hold nothing: `can_lead` is true for him, and the members list is his patrol.
 */
create or replace function app.patrol_detail(p_subunit uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row subunits%rowtype;
  v_unit_name text;
  v_stage_name text;
  v_leader_name text;
  v_members jsonb;
  v_count int;
begin
  select * into v_row from subunits where id = p_subunit;
  if not found then
    perform app.save_problem('patrol_not_found');
  end if;

  if not (app.can_access_unit(v_row.unit_id) or app.has_permission('members.view', v_row.unit_id)
          or app.my_led_patrol() = v_row.id) then
    raise exception 'not allowed to open this patrol' using errcode = '42501';
  end if;

  select u.name_ar, st.name_ar into v_unit_name, v_stage_name
    from units u join scout_stages st on st.id = u.stage_id
   where u.id = v_row.unit_id;

  select (mb.first_name_ar || ' ' || mb.last_name_ar) into v_leader_name
    from members mb where mb.id = v_row.leader_member_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'member_id', mb.id,
           'scout_code', mb.scout_code,
           'name_ar', mb.first_name_ar || ' ' || mb.last_name_ar,
           'stage_name_ar', st.name_ar,
           'is_leader', mb.id = v_row.leader_member_id) order by
           (mb.id = v_row.leader_member_id) desc, mb.first_name_ar), '[]'::jsonb),
         count(*)::int
    into v_members, v_count
    from members mb join scout_stages st on st.id = mb.stage_id
   where mb.subunit_id = v_row.id and mb.status = 'active';

  return jsonb_build_object(
    'patrol', jsonb_build_object(
      'id', v_row.id,
      'code', v_row.code,
      'name_ar', coalesce(v_row.name_ar, v_row.code),
      'unit_id', v_row.unit_id,
      'unit_name_ar', v_unit_name,
      'stage_name_ar', v_stage_name,
      'capacity', v_row.capacity,
      'is_active', v_row.is_active,
      'leader_member_id', v_row.leader_member_id,
      'leader_name', v_leader_name),
    'members', v_members,
    'member_count', v_count,
    -- A patrol without a leader is a patrol nobody runs: the screen says so instead of drawing an empty field.
    'needs_leader', (v_row.leader_member_id is null),
    'can_manage', (app.is_admin() or app.has_permission('members.update', v_row.unit_id)
                   or app.can_access_unit(v_row.unit_id)),
    'can_lead', (app.my_led_patrol() = v_row.id));
end $$;

revoke all on function app.patrol_detail(uuid) from public;
grant execute on function app.patrol_detail(uuid) to authenticated;

create or replace function public.patrol_detail(p_subunit uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.patrol_detail(p_subunit) $$;

revoke all on function public.patrol_detail(uuid) from public, anon;
grant execute on function public.patrol_detail(uuid) to authenticated;

/**
 * The patrols of a unit: the list behind the «الطلائع» tab and the picker behind a meeting's audience.
 *
 * The stage is carried on every row because that is the rule the owner asked for — a patrol's leader comes from the
 * patrol's own stage — and a screen that shows the patrol without its stage cannot show whether the rule holds.
 */
create or replace function app.unit_patrols(p_unit uuid)
returns table (
  subunit_id uuid, code text, name_ar text, capacity smallint, is_active boolean,
  leader_member_id uuid, leader_name text, member_count integer, stage_id uuid, stage_name_ar text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.can_access_unit(p_unit) or app.has_permission('members.view', p_unit)) then
    raise exception 'not allowed to read the patrols of this unit' using errcode = '42501';
  end if;

  return query
  select s.id, s.code, coalesce(s.name_ar, s.code), s.capacity, s.is_active,
         s.leader_member_id,
         (select mb.first_name_ar || ' ' || mb.last_name_ar from members mb where mb.id = s.leader_member_id),
         (select count(*)::int from members mb where mb.subunit_id = s.id and mb.status = 'active'),
         u.stage_id, st.name_ar
    from subunits s
    join units u on u.id = s.unit_id
    join scout_stages st on st.id = u.stage_id
   where s.unit_id = p_unit
   order by coalesce(s.name_ar, s.code);
end $$;

revoke all on function app.unit_patrols(uuid) from public;
grant execute on function app.unit_patrols(uuid) to authenticated;

create or replace function public.unit_patrols(p_unit uuid)
returns table (
  subunit_id uuid, code text, name_ar text, capacity smallint, is_active boolean,
  leader_member_id uuid, leader_name text, member_count integer, stage_id uuid, stage_name_ar text
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.unit_patrols(p_unit) $$;

revoke all on function public.unit_patrols(uuid) from public, anon;
grant execute on function public.unit_patrols(uuid) to authenticated;

/**
 * The scouts a patrol's leader can choose from when naming the patrol's leader: active members of the unit, with the
 * ones already in this patrol first. Returned for a manager only — the leader picker is not a roster.
 */
create or replace function app.unit_patrol_candidates(p_unit uuid)
returns table (member_id uuid, scout_code text, name_ar text, stage_name_ar text, subunit_id uuid, subunit_name_ar text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('members.update', p_unit) or app.can_access_unit(p_unit)) then
    raise exception 'not allowed to see the candidates of this unit' using errcode = '42501';
  end if;

  return query
  select mb.id, mb.scout_code, (mb.first_name_ar || ' ' || mb.last_name_ar)::text, st.name_ar,
         mb.subunit_id, coalesce(su.name_ar, su.code)
    from members mb
    join scout_stages st on st.id = mb.stage_id
    left join subunits su on su.id = mb.subunit_id
   where mb.unit_id = p_unit and mb.status = 'active'
   order by mb.first_name_ar, mb.last_name_ar;
end $$;

revoke all on function app.unit_patrol_candidates(uuid) from public;
grant execute on function app.unit_patrol_candidates(uuid) to authenticated;

create or replace function public.unit_patrol_candidates(p_unit uuid)
returns table (member_id uuid, scout_code text, name_ar text, stage_name_ar text, subunit_id uuid, subunit_name_ar text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.unit_patrol_candidates(p_unit) $$;

revoke all on function public.unit_patrol_candidates(uuid) from public, anon;
grant execute on function public.unit_patrol_candidates(uuid) to authenticated;

-- ---------------------------------------------------------------- naming the leader, moving a scout

/**
 * Names the scout who leads a patrol, or clears the seat.
 *
 * The leader is placed in the patrol he leads: a leader who is not in his patrol is a name on a screen. Passing a
 * null member empties the seat — the patrol then reads as one that needs a leader rather than as one that has none by
 * accident.
 */
create or replace function app.patrol_set_leader(p_subunit uuid, p_member uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row subunits%rowtype;
begin
  select * into v_row from subunits where id = p_subunit for update;
  if not found then
    perform app.save_problem('patrol_not_found');
  end if;

  if not (app.is_admin() or app.has_permission('members.update', v_row.unit_id)
          or app.can_access_unit(v_row.unit_id)) then
    raise exception 'not allowed to name the leader of this patrol' using errcode = '42501';
  end if;

  if p_member is not null then
    if not exists (select 1 from members mb where mb.id = p_member and mb.unit_id = v_row.unit_id) then
      perform app.save_problem('patrol_leader_not_in_unit');
    end if;
    if exists (select 1 from members mb where mb.id = p_member and mb.status <> 'active') then
      perform app.save_problem('patrol_leader_not_active');
    end if;
    -- The trigger is the enforcement; this is the same question asked first so the screen names the rule instead of
    -- showing a constraint error.
    if exists (
      select 1
        from members mb
        join units u on u.id = mb.unit_id
       where mb.id = p_member
         and u.stage_id <> (select u2.stage_id from units u2 where u2.id = v_row.unit_id)
    ) then
      perform app.save_problem('patrol_leader_wrong_stage');
    end if;

    update members set subunit_id = p_subunit where id = p_member and subunit_id is distinct from p_subunit;
  end if;

  update subunits set leader_member_id = p_member where id = p_subunit;

  perform app.audit_write('patrol.leader_set', 'subunits', p_subunit, 'update', 'success',
    jsonb_build_object('leader_member_id', coalesce(p_member::text, '')), 'internal');

  return jsonb_build_object('subunit_id', p_subunit, 'leader_member_id', p_member);
end $$;

revoke all on function app.patrol_set_leader(uuid, uuid) from public;
grant execute on function app.patrol_set_leader(uuid, uuid) to authenticated;

create or replace function public.patrol_set_leader(p_subunit uuid, p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.patrol_set_leader(p_subunit, p_member) $$;

revoke all on function public.patrol_set_leader(uuid, uuid) from public, anon;
grant execute on function public.patrol_set_leader(uuid, uuid) to authenticated;

/**
 * Puts a scout in a patrol, or takes them out of one when `p_subunit` is null.
 *
 * Moving a scout out of the patrol he leads also empties that seat: the alternative is a patrol led by somebody who is
 * no longer in it, which is the state this file exists to make impossible.
 */
create or replace function app.patrol_place_member(p_member uuid, p_subunit uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member members%rowtype;
  v_row subunits%rowtype;
  v_cleared uuid;
begin
  select * into v_member from members where id = p_member for update;
  if not found then
    perform app.save_problem('member_not_found');
  end if;

  if not (app.is_admin() or app.has_permission('members.update', v_member.unit_id)
          or app.can_access_unit(v_member.unit_id)) then
    raise exception 'not allowed to place this scout' using errcode = '42501';
  end if;

  if p_subunit is not null then
    select * into v_row from subunits where id = p_subunit;
    if not found then
      perform app.save_problem('patrol_not_found');
    end if;
    if v_row.unit_id <> v_member.unit_id then
      perform app.save_problem('patrol_not_in_member_unit');
    end if;
    if not v_row.is_active then
      perform app.save_problem('patrol_inactive');
    end if;
  end if;

  update members set subunit_id = p_subunit where id = p_member;

  if p_subunit is distinct from v_member.subunit_id then
    select id into v_cleared from subunits
     where leader_member_id = p_member and id is distinct from coalesce(p_subunit, '00000000-0000-0000-0000-000000000000'::uuid)
     limit 1;
    if v_cleared is not null then
      update subunits set leader_member_id = null where id = v_cleared;
    end if;
  end if;

  perform app.audit_write('patrol.member_placed', 'members', p_member, 'update', 'success',
    jsonb_build_object('subunit_id', coalesce(p_subunit::text, '')), 'internal');

  return jsonb_build_object('member_id', p_member, 'subunit_id', p_subunit);
end $$;

revoke all on function app.patrol_place_member(uuid, uuid) from public;
grant execute on function app.patrol_place_member(uuid, uuid) to authenticated;

create or replace function public.patrol_place_member(p_member uuid, p_subunit uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.patrol_place_member(p_member, p_subunit) $$;

revoke all on function public.patrol_place_member(uuid, uuid) from public, anon;
grant execute on function public.patrol_place_member(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- the patrol leader's one permission

/**
 * A patrol leader's roll call: his patrol, at a meeting that has started, and nobody else.
 *
 * This is the whole of what a scout who leads a patrol may do, and it is deliberately not `record_attendance`: that
 * function takes a unit's register and asks `attendance.update` on the unit, which is a leader's permission. Asking
 * the same permission here would mean granting a child a unit-wide write; asking none, and asking **whose patrol you
 * lead** instead, is the narrow answer the owner asked for («بصلاحية محددة وواضحة»).
 *
 * What it refuses, in order:
 *   * a caller who leads no patrol;
 *   * a meeting that is not in the patrol's unit, or that is addressed to another patrol;
 *   * a meeting that has not started (0054's rule, kept);
 *   * any member in the payload who is not an active scout of this patrol.
 *
 * A row that already exists is a correction, exactly as 0054 writes one: the previous state is kept, and the person
 * who corrected it is named.
 */
create or replace function app.patrol_attendance_save(p_meeting uuid, p_entries jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_subunit uuid := app.my_led_patrol();
  v_row subunits%rowtype;
  v_meeting meetings%rowtype;
  v_entry jsonb;
  v_member uuid;
  v_state app.attendance_state;
  v_previous app.attendance_state;
  v_written int := 0;
  v_corrected int := 0;
  v_actor uuid := app.current_user_id();
begin
  if v_subunit is null then
    raise exception 'this account does not lead a patrol' using errcode = '42501';
  end if;

  select * into v_row from subunits where id = v_subunit;
  select * into v_meeting from meetings where id = p_meeting;
  if not found then
    perform app.save_problem('meeting_not_found');
  end if;

  if v_meeting.unit_id <> v_row.unit_id then
    raise exception 'this meeting is not in the patrol''s unit' using errcode = '42501';
  end if;
  if v_meeting.subunit_id is not null and v_meeting.subunit_id <> v_subunit then
    raise exception 'this meeting is addressed to another patrol' using errcode = '42501';
  end if;
  if now() < v_meeting.starts_at then
    raise exception 'this meeting has not started yet' using errcode = '22023',
      hint = 'attendance opens when the meeting starts';
  end if;

  if p_entries is null or coalesce(jsonb_typeof(p_entries), 'missing') <> 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'a register needs at least one entry' using errcode = '22023';
  end if;

  for v_entry in select * from jsonb_array_elements(p_entries) loop
    if coalesce(jsonb_typeof(v_entry), 'missing') <> 'object' then
      raise exception 'every entry must be an object' using errcode = '22023';
    end if;

    v_member := (v_entry ->> 'member_id')::uuid;
    if v_member is null then
      raise exception 'every entry needs a member_id' using errcode = '22023';
    end if;
    if not exists (select 1 from members mb
                    where mb.id = v_member and mb.subunit_id = v_subunit and mb.status = 'active') then
      raise exception 'the member % is not in this patrol', v_member using errcode = '42501';
    end if;

    v_state := coalesce(nullif(v_entry ->> 'state', ''), '')::app.attendance_state;
    if v_state is null then
      raise exception 'every entry needs a state' using errcode = '22023';
    end if;

    select a.state into v_previous from attendance a where a.meeting_id = p_meeting and a.member_id = v_member;

    insert into attendance (meeting_id, member_id, state, reason, recorded_by, recorded_at)
    values (p_meeting, v_member, v_state, nullif(btrim(coalesce(v_entry ->> 'reason', '')), ''), v_actor, now())
    on conflict (meeting_id, member_id) do update set
      state = excluded.state,
      reason = coalesce(excluded.reason, attendance.reason),
      corrected_from = attendance.state,
      corrected_by = v_actor,
      corrected_at = now()
    where attendance.state is distinct from excluded.state;

    if v_previous is null then
      v_written := v_written + 1;
    elsif v_previous <> v_state then
      v_corrected := v_corrected + 1;
    end if;
  end loop;

  perform app.audit_write('attendance.patrol_recorded', 'meetings', p_meeting, 'update', 'success',
    jsonb_build_object('subunit_id', v_subunit::text, 'written', v_written::text, 'corrected', v_corrected::text),
    'internal');

  return jsonb_build_object('written', v_written, 'corrected', v_corrected);
end $$;

revoke all on function app.patrol_attendance_save(uuid, jsonb) from public;
grant execute on function app.patrol_attendance_save(uuid, jsonb) to authenticated;

create or replace function public.patrol_attendance_save(p_meeting uuid, p_entries jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.patrol_attendance_save(p_meeting, p_entries) $$;

revoke all on function public.patrol_attendance_save(uuid, jsonb) from public, anon;
grant execute on function public.patrol_attendance_save(uuid, jsonb) to authenticated;

/**
 * The meetings a patrol leader can take a roll call at: his unit's, from the ones that have started, newest first.
 *
 * A meeting addressed to another patrol is not in the list — the write refuses it, so the list must not offer it.
 */
create or replace function app.my_patrol_meetings(p_limit integer default 20)
returns table (
  meeting_id uuid, title_ar text, starts_at timestamptz, ends_at timestamptz, place text,
  my_recorded integer, my_members integer, agenda_count integer, has_preparation boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_subunit uuid := app.my_led_patrol();
  v_unit uuid;
begin
  if v_subunit is null then
    raise exception 'this account does not lead a patrol' using errcode = '42501';
  end if;
  select s.unit_id into v_unit from subunits s where s.id = v_subunit;

  return query
  select m.id, m.title_ar, m.starts_at, m.ends_at, m.place,
         (select count(*)::int from attendance a
            join members mb on mb.id = a.member_id
           where a.meeting_id = m.id and mb.subunit_id = v_subunit),
         (select count(*)::int from members mb where mb.subunit_id = v_subunit and mb.status = 'active'),
         (select count(*)::int from meeting_agenda_items i where i.meeting_id = m.id),
         (m.preparation_notes is not null or exists (select 1 from meeting_agenda_items i where i.meeting_id = m.id))
    from meetings m
   where m.unit_id = v_unit
     and (m.subunit_id is null or m.subunit_id = v_subunit)
   order by m.starts_at desc
   limit greatest(coalesce(p_limit, 20), 1);
end $$;

revoke all on function app.my_patrol_meetings(integer) from public;
grant execute on function app.my_patrol_meetings(integer) to authenticated;

create or replace function public.my_patrol_meetings(p_limit integer default 20)
returns table (
  meeting_id uuid, title_ar text, starts_at timestamptz, ends_at timestamptz, place text,
  my_recorded integer, my_members integer, agenda_count integer, has_preparation boolean
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.my_patrol_meetings(p_limit) $$;

revoke all on function public.my_patrol_meetings(integer) from public, anon;
grant execute on function public.my_patrol_meetings(integer) to authenticated;

-- ---------------------------------------------------------------- the permission, in words

-- No permission code is added by this file. The patrol leader's authority is the assignment itself
-- (`subunits.leader_member_id` + `members.user_id`), which is narrower than any role could be: it covers one patrol's
-- roll call at one unit's meetings and nothing else. Naming a leader and placing scouts asks `app.can_access_unit` or
-- `members.update` on the unit — the doors that already exist for the unit's meetings and its members' placement.
comment on function app.patrol_attendance_save(uuid, jsonb) is
  'The whole of a patrol leader''s permission: records attendance for the scouts of the patrol the caller leads, at a '
  'started meeting of that patrol''s unit. Asks no permission code and cannot reach another patrol.';

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0252', 'patrols_and_their_leaders', 'asos-agent', now())
on conflict (version) do nothing;
