-- 0054 — recording attendance, with the permission asked on the unit and the correction attributed.
--
-- The mechanism is one: `attendance.update` on the unit's scope. A unit leader holds it because their appointment or
-- their role carries it in that scope — not because the code recognises a leader. An administrator who wants to let a
-- deputy record attendance gives them the permission on the unit from the roles screen; no code changes.
--
-- Two small rules, both because they are the mistakes that pass silently:
--   * attendance cannot be recorded before the meeting has started. A register filled a week early is a register that
--     records intention, and it looks exactly like a register filled afterwards.
--   * every row says who recorded it, and a correction says who corrected it — not only that it was corrected.

-- ---------------------------------------------------------------- who corrected it

alter table attendance add column if not exists corrected_by uuid references profiles(id);
alter table attendance add column if not exists corrected_at timestamptz;

comment on column attendance.corrected_by is
  'Who changed the recorded state. `recorded_by` stays the person who first wrote the row.';

-- ---------------------------------------------------------------- the meeting, as the leader sees it

/**
 * The meetings of a unit, with what is known about each: how many members it has, how many rows are recorded, and
 * whether recording is open yet. One call, because the screen draws them in one list.
 */
create or replace function app.unit_meetings(p_unit uuid, p_limit integer default 20)
returns table (
  meeting_id uuid, title_ar text, title_en text, starts_at timestamptz, ends_at timestamptz, place text,
  member_count integer, recorded_count integer, can_record boolean, is_recorded boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.has_permission('attendance.update', p_unit) or app.has_permission('attendance.view', p_unit)
          or app.has_permission('organization.update', null)) then
    raise exception 'not allowed to read the meetings of this unit' using errcode = '42501';
  end if;

  return query
  select m.id, m.title_ar, m.title_en, m.starts_at, m.ends_at, m.place,
         (select count(*)::int from members mb where mb.unit_id = m.unit_id and mb.status = 'active') as member_count,
         (select count(*)::int from attendance a where a.meeting_id = m.id) as recorded_count,
         -- Recording opens when the meeting starts: the same condition the write enforces, said once.
         (now() >= m.starts_at and app.has_permission('attendance.update', m.unit_id)) as can_record,
         exists (select 1 from attendance a where a.meeting_id = m.id) as is_recorded
  from meetings m
  where m.unit_id = p_unit
  order by m.starts_at desc
  limit greatest(coalesce(p_limit, 20), 1);
end $$;

revoke all on function app.unit_meetings(uuid, integer) from public;
grant execute on function app.unit_meetings(uuid, integer) to authenticated;

/** The register: every active member of the unit, with their recorded state if there is one. */
create or replace function app.meeting_register(p_meeting uuid)
returns table (member_id uuid, scout_code text, full_name_ar text, state text, reason text, corrected boolean)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit uuid;
begin
  select m.unit_id into v_unit from meetings m where m.id = p_meeting;
  if v_unit is null then
    raise exception 'unknown meeting' using errcode = 'P0002';
  end if;
  if not (app.has_permission('attendance.view', v_unit) or app.has_permission('attendance.update', v_unit)
          or app.has_permission('organization.update', null)) then
    raise exception 'not allowed to read this register' using errcode = '42501';
  end if;

  return query
  select mb.id, mb.scout_code, (mb.first_name_ar || ' ' || mb.last_name_ar)::text, a.state::text, a.reason,
         (a.corrected_from is not null) as corrected
  from members mb
  left join attendance a on a.meeting_id = p_meeting and a.member_id = mb.id
  where mb.unit_id = v_unit and mb.status = 'active'
  order by mb.first_name_ar, mb.last_name_ar;
end $$;

revoke all on function app.meeting_register(uuid) from public;
grant execute on function app.meeting_register(uuid) to authenticated;

-- ---------------------------------------------------------------- writing the register

/**
 * Records a register in one transaction.
 *
 * `p_entries` is `[{member_id, state, reason?}]`. All of it or none of it: a half-saved register is a register nobody
 * can trust, and the screen would have no way to say which half.
 *
 * A member who already has a row is a correction: the state changes, `corrected_from` keeps what it was, and
 * `corrected_by` names who did it. `recorded_by` is not overwritten — the person who first wrote the row stays on it.
 */
create or replace function app.record_attendance(p_meeting uuid, p_entries jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit uuid;
  v_starts timestamptz;
  v_entry jsonb;
  v_state app.attendance_state;
  v_member uuid;
  v_written integer := 0;
  v_corrected integer := 0;
  v_previous app.attendance_state;
  v_actor uuid := app.current_user_id();
begin
  select m.unit_id, m.starts_at into v_unit, v_starts from meetings m where m.id = p_meeting;
  if v_unit is null then
    raise exception 'unknown meeting' using errcode = 'P0002';
  end if;

  -- The permission is asked on the unit, which is how an appointment and a role both answer it.
  if not app.has_permission('attendance.update', v_unit) then
    raise exception 'not allowed to record attendance for this unit' using errcode = '42501';
  end if;

  -- A register filled before the meeting records intention, and looks exactly like a register filled afterwards.
  if now() < v_starts then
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

    -- The member must be in this unit: a register that names somebody else's member is a register for the wrong unit.
    if not exists (select 1 from members mb where mb.id = v_member and mb.unit_id = v_unit) then
      raise exception 'the member % is not in this unit', v_member using errcode = '22023';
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

  perform app.audit_write('attendance.recorded', 'meetings', p_meeting, 'update', 'success',
    jsonb_build_object('unit_id', v_unit, 'written', v_written, 'corrected', v_corrected), 'internal');

  return jsonb_build_object('meeting_id', p_meeting, 'written', v_written, 'corrected', v_corrected);
end $$;

revoke all on function app.record_attendance(uuid, jsonb) from public;
grant execute on function app.record_attendance(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- creating a meeting

create or replace function app.create_meeting(p_unit uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
begin
  if not app.has_permission('attendance.update', p_unit) then
    raise exception 'not allowed to schedule a meeting for this unit' using errcode = '42501';
  end if;

  if coalesce(btrim(coalesce(p_payload ->> 'title_ar', '')), '') = '' then
    raise exception 'a meeting needs an Arabic title' using errcode = '22023';
  end if;
  if nullif(p_payload ->> 'starts_at', '') is null then
    raise exception 'a meeting needs a start' using errcode = '22023';
  end if;

  insert into meetings (unit_id, title_ar, title_en, starts_at, ends_at, place, created_by)
  values (p_unit, btrim(p_payload ->> 'title_ar'), nullif(btrim(coalesce(p_payload ->> 'title_en', '')), ''),
          (p_payload ->> 'starts_at')::timestamptz, nullif(p_payload ->> 'ends_at', '')::timestamptz,
          nullif(btrim(coalesce(p_payload ->> 'place', '')), ''), app.current_user_id())
  returning id into v_id;

  perform app.audit_write('meeting.created', 'meetings', v_id, 'create', 'success',
    jsonb_build_object('unit_id', p_unit), 'internal');
  return v_id;
end $$;

revoke all on function app.create_meeting(uuid, jsonb) from public;
grant execute on function app.create_meeting(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- what the browser calls

create or replace function public.unit_meetings(p_unit uuid, p_limit integer default 20)
returns table (
  meeting_id uuid, title_ar text, title_en text, starts_at timestamptz, ends_at timestamptz, place text,
  member_count integer, recorded_count integer, can_record boolean, is_recorded boolean
)
language sql stable security invoker set search_path = public, app
as $$ select * from app.unit_meetings(p_unit, p_limit) $$;

create or replace function public.meeting_register(p_meeting uuid)
returns table (member_id uuid, scout_code text, full_name_ar text, state text, reason text, corrected boolean)
language sql stable security invoker set search_path = public, app
as $$ select * from app.meeting_register(p_meeting) $$;

create or replace function public.record_attendance(p_meeting uuid, p_entries jsonb)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.record_attendance(p_meeting, p_entries) $$;

create or replace function public.create_meeting(p_unit uuid, p_payload jsonb)
returns uuid language sql security invoker set search_path = public, app
as $$ select app.create_meeting(p_unit, p_payload) $$;

revoke all on function public.unit_meetings(uuid, integer) from public;
revoke all on function public.meeting_register(uuid) from public;
revoke all on function public.record_attendance(uuid, jsonb) from public;
revoke all on function public.create_meeting(uuid, jsonb) from public;
grant execute on function public.unit_meetings(uuid, integer) to authenticated;
grant execute on function public.meeting_register(uuid) to authenticated;
grant execute on function public.record_attendance(uuid, jsonb) to authenticated;
grant execute on function public.create_meeting(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- the permission itself

insert into permissions (code, module, description)
values
  ('attendance.view', 'attendance', 'Meetings - read the register'),
  ('attendance.update', 'attendance', 'Meetings - record and correct the register')
on conflict (code) do nothing;

-- The unit leader holds it in the unit, through the role the appointment carries: one mechanism, not a second rule.
insert into role_permissions (role_code, permission_code)
values ('unit_leader', 'attendance.view'), ('unit_leader', 'attendance.update')
on conflict do nothing;
insert into role_permissions (role_code, permission_code)
values ('gsl', 'attendance.view'), ('gsl', 'attendance.update'), ('admin', 'attendance.view'), ('admin', 'attendance.update')
on conflict do nothing;
