-- 0344_the_reads_take_their_scope_from_the_person.sql — the six reads that took it from the caller.
--
-- Measured on 2026-12-31. `app.report_run`, `app.attendance_rates`, `app.unit_distribution`, `app.activity_roster`,
-- `app.activity_for_registration` and the camp reads all asked `has_permission(<perm>, null)` — "in any scope" — and
-- then trusted the caller: a filter it chooses, or an id it passes. A holder restricted to one unit read another
-- unit's attendance, its roster, its risks and its budget.
--
-- 0343 built the predicate. This is where it is used: the scope comes from the person, the client's filter intersects
-- it (it can narrow, never widen), and a row that belongs to no unit is shown only to a permission that reaches the
-- organisation. An organisation-wide reader sees exactly what he saw before — the predicate short-circuits on `v_org`.

begin;

/** Whether any of these permissions reaches the whole organisation. */
create or replace function app.scope_reaches_any(p_permissions text[])
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin() or exists (
    select 1 from unnest(p_permissions) p where app.scope_reaches_organisation(p))
$$;

revoke all on function app.scope_reaches_any(text[]) from public;
grant execute on function app.scope_reaches_any(text[]) to authenticated;

/** Whether any of these permissions covers this unit. */
create or replace function app.scope_allows_any(p_permissions text[], p_unit uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select case
           when p_unit is null then app.scope_reaches_any(p_permissions)
           else exists (
             select 1 from unnest(p_permissions) p
              where p_unit in (select app.permitted_unit_ids(p)))
         end
$$;

revoke all on function app.scope_allows_any(text[], uuid) from public;
grant execute on function app.scope_allows_any(text[], uuid) to authenticated;

/**
 * Refuse an activity that is not inside the caller's scope.
 *
 * The activity's own unit is the fact that decides it: an activity of unit A belongs to the people whose permission
 * covers unit A, and to anyone whose permission covers the organisation. An activity with no unit is the group's, so it
 * is the organisation's readers' alone.
 */
create or replace function app.require_activity_scope(p_activity uuid, p_permissions text[])
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit uuid;
begin
  select a.unit_id into v_unit from public.activities a where a.id = p_activity;
  if not found then
    raise exception 'activity_not_found' using errcode = '22023';
  end if;
  if app.is_admin() then
    return;
  end if;
  if not app.scope_allows_any(p_permissions, v_unit) then
    raise exception 'not allowed to read or change this activity' using errcode = '42501';
  end if;
end $$;

revoke all on function app.require_activity_scope(uuid, text[]) from public;
grant execute on function app.require_activity_scope(uuid, text[]) to authenticated;

create or replace function app.attendance_rates(p_organization uuid, p_from date default null, p_to date default null)
returns table (
  member_id uuid, scout_code text, full_name_ar text,
  unit_id uuid, unit_code text, unit_name_ar text,
  meetings_count int, present_count int, late_count int, absent_count int, excused_count int, rate_percent int
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_from date := coalesce(p_from, date '2000-01-01');
  v_to date := coalesce(p_to, current_date);
  v_org boolean;
begin
  if not (app.is_admin() or app.has_permission('attendance.view', null)) then
    raise exception 'not allowed to read attendance rates' using errcode = '42501';
  end if;
  if v_to < v_from then
    raise exception 'the range ends before it starts' using errcode = '22023';
  end if;
  -- 0344: a rate is a row about one member, and a member belongs to one unit. The caller's own units decide which of
  -- them he may count; the organisation's own reader is not narrowed.
  v_org := app.scope_reaches_any(array['attendance.view', 'attendance.update']);

  return query
  select mb.id,
         mb.scout_code,
         (mb.first_name_ar || ' ' || mb.last_name_ar)::text,
         u.id, u.code, u.name_ar,
         count(mt.id)::int,
         count(a.id) filter (where a.state = 'present')::int,
         count(a.id) filter (where a.state = 'late')::int,
         count(a.id) filter (where a.state = 'absent')::int,
         count(a.id) filter (where a.state = 'excused')::int,
         case when count(mt.id) = 0 then null
              else round(100.0 * count(a.id) filter (where a.state in ('present', 'late')) / count(mt.id))::int end
  from members mb
  join units u on u.id = mb.unit_id
  join organizational_sections s on s.id = u.section_id and s.organization_id = p_organization
  left join meetings mt on mt.unit_id = mb.unit_id
    and mt.starts_at <= now()
    and mt.starts_at::date between v_from and v_to
    and (mb.joined_on is null or mt.starts_at::date >= mb.joined_on)
  left join attendance a on a.meeting_id = mt.id and a.member_id = mb.id
  where mb.status = 'active'
    and (v_org or u.id in (select app.permitted_unit_ids('attendance.view')
                            union select app.permitted_unit_ids('attendance.update')))
  group by mb.id, mb.scout_code, mb.first_name_ar, mb.last_name_ar, u.id, u.code, u.name_ar
  order by u.name_ar, mb.first_name_ar, mb.last_name_ar;
end $$;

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
  v_org boolean;
begin
  if not (app.is_admin() or app.has_permission('members.view', null)) then
    raise exception 'not allowed to read the distribution' using errcode = '42501';
  end if;
  v_org := app.scope_reaches_any(array['members.view']);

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
    and (v_org or u.id in (select app.permitted_unit_ids('members.view')))
  order by st.sort_order, st.code, s.sort_order, s.code, u.code;
end $$;

create or replace function app.camp_detail(p_activity uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_body jsonb;
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read this camp' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.view']);

  select jsonb_build_object(
           'activity_id', a.id,
           'title_ar', a.title_ar,
           'status', a.status::text,
           'starts_at', a.starts_at,
           'ends_at', a.ends_at,
           'location', a.location,
           'capacity', a.capacity,
           'registered', (select count(*)::int from activity_registrations r
                           where r.activity_id = a.id and r.state <> 'cancelled'),
           'responsible_name', p.full_name_ar,
           'cost_minor', a.cost_minor,
           'unit_name_ar', u.name_ar,
           'organization_id', a.organization_id
         )
    into v_body
    from activities a
    left join profiles p on p.id = a.responsible_user_id
    left join units u on u.id = a.unit_id
   where a.id = p_activity;

  if v_body is null then
    raise exception 'camp_not_found' using errcode = '22023';
  end if;
  return v_body;
end;
$$;

create or replace function app.camp_risks(p_activity uuid)
returns table (id uuid, sort_order int, hazard_ar text, likelihood smallint, severity smallint,
               mitigation_ar text, owner_profile_id uuid, owner_name text, reviewed_on date)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the risks of this camp' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.view']);

  return query
    select r.id, r.sort_order, r.hazard_ar, r.likelihood, r.severity, r.mitigation_ar,
           r.owner_profile_id, p.full_name_ar, r.reviewed_on
      from camp_risks r
      left join profiles p on p.id = r.owner_profile_id
     where r.activity_id = p_activity
     order by r.sort_order, r.created_at;
end;
$$;

create or replace function app.camp_risk_save(p_activity uuid, p_rows jsonb)
returns int
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row jsonb;
  v_position int := 0;
  v_written int := 0;
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to write the risks of this camp' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.update']);
  if not exists (select 1 from activities a where a.id = p_activity) then
    raise exception 'unknown activity' using errcode = '23503';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'the register must be an array of rows' using errcode = '22023';
  end if;

  -- One register per camp, replaced in one transaction: a merge would keep a hazard the leader deleted on the day.
  delete from camp_risks where activity_id = p_activity;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_position := v_position + 1;
    if coalesce(btrim(v_row ->> 'hazard_ar'), '') = '' then
      raise exception 'a risk needs the hazard it names' using errcode = '23502';
    end if;
    if coalesce(btrim(v_row ->> 'mitigation_ar'), '') = '' then
      raise exception 'a risk needs what is done about it' using errcode = '23502';
    end if;

    insert into camp_risks (
      activity_id, sort_order, hazard_ar, likelihood, severity, mitigation_ar,
      owner_profile_id, reviewed_on, created_by
    ) values (
      p_activity, v_position,
      btrim(v_row ->> 'hazard_ar'),
      (v_row ->> 'likelihood')::smallint,
      (v_row ->> 'severity')::smallint,
      btrim(v_row ->> 'mitigation_ar'),
      nullif(v_row ->> 'owner_profile_id', '')::uuid,
      nullif(v_row ->> 'reviewed_on', '')::date,
      app.current_user_id()
    );
    v_written := v_written + 1;
  end loop;

  perform app.audit_write(
    'camp.risks_saved', 'activities', p_activity, 'update', 'success',
    jsonb_build_object('rows', v_written), 'internal');

  return v_written;
end;
$$;

create or replace function app.camp_budget(p_activity uuid)
returns table (id uuid, sort_order int, category text, label_ar text,
               planned_egp numeric, actual_egp numeric, note text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the budget of this camp' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.update']);

  return query
    select b.id, b.sort_order, b.category, b.label_ar, b.planned_egp, b.actual_egp, b.note
      from camp_budget_lines b
     where b.activity_id = p_activity
     order by b.sort_order, b.created_at;
end;
$$;

create or replace function app.camp_budget_totals(p_activity uuid)
returns table (planned_egp numeric, actual_egp numeric, remaining_egp numeric, lines int, lines_without_actual int)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the budget of this camp' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.view']);

  return query
    select coalesce(sum(b.planned_egp), 0),
           coalesce(sum(b.actual_egp), 0),
           coalesce(sum(b.planned_egp), 0) - coalesce(sum(b.actual_egp), 0),
           count(*)::int,
           (count(*) filter (where b.actual_egp is null))::int
      from camp_budget_lines b
     where b.activity_id = p_activity;
end;
$$;

create or replace function app.camp_budget_save(p_activity uuid, p_rows jsonb)
returns int
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row jsonb;
  v_position int := 0;
  v_written int := 0;
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to write the budget of this camp' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.update']);
  if not exists (select 1 from activities a where a.id = p_activity) then
    raise exception 'unknown activity' using errcode = '23503';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'the budget must be an array of lines' using errcode = '22023';
  end if;

  delete from camp_budget_lines where activity_id = p_activity;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_position := v_position + 1;
    if coalesce(btrim(v_row ->> 'label_ar'), '') = '' then
      raise exception 'a budget line needs what it is for' using errcode = '23502';
    end if;

    insert into camp_budget_lines (
      activity_id, sort_order, category, label_ar, planned_egp, actual_egp, note, created_by
    ) values (
      p_activity, v_position,
      coalesce(nullif(btrim(v_row ->> 'category'), ''), 'other'),
      btrim(v_row ->> 'label_ar'),
      (v_row ->> 'planned_egp')::numeric,
      nullif(v_row ->> 'actual_egp', '')::numeric,
      nullif(btrim(coalesce(v_row ->> 'note', '')), ''),
      app.current_user_id()
    );
    v_written := v_written + 1;
  end loop;

  perform app.audit_write(
    'camp.budget_saved', 'activities', p_activity, 'update', 'success',
    jsonb_build_object('lines', v_written), 'internal');

  return v_written;
end;
$$;

create or replace function app.camp_consents(p_activity uuid)
returns table (member_id uuid, scout_code text, name_ar text, registration_state text,
               consent_status text, recorded_channel text, answered_at timestamptz, recorded_by_name text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the consents of this camp' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.view']);

  return query
    select m.id, m.scout_code, btrim(m.first_name_ar || ' ' || m.last_name_ar), r.state::text,
           coalesce(c.status, 'none'), c.recorded_channel,
           c.granted_at, pr.full_name_ar
      from activity_registrations r
      join members m on m.id = r.member_id
      left join consents c on c.member_id = m.id and c.activity_id = p_activity and c.kind = 'camp'
      left join profiles pr on pr.id = c.recorded_by
     where r.activity_id = p_activity
     order by m.first_name_ar, m.last_name_ar;
end;
$$;

create or replace function app.camp_consent_record(p_activity uuid, p_member uuid, p_answer text)
returns text
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_guardian uuid;
  v_who uuid := app.current_user_id();
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to record a consent for this camp' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.update']);
  if p_answer is null or p_answer not in ('granted', 'refused') then
    raise exception 'the answer must be granted or refused' using errcode = '22023';
  end if;
  if not exists (select 1 from activity_registrations r
                  where r.activity_id = p_activity and r.member_id = p_member and r.state <> 'cancelled') then
    raise exception 'this member is not registered on this camp' using errcode = '23503';
  end if;

  -- A grant names the guardian it came from: the member's primary link, which the register already holds.
  if p_answer = 'granted' then
    select mg.guardian_id into v_guardian
      from member_guardians mg
     where mg.member_id = p_member
     order by mg.is_primary desc
     limit 1;
    if v_guardian is null then
      raise exception 'this member has no guardian on file, so a grant cannot be recorded' using errcode = '23503';
    end if;
  end if;

  insert into consents (member_id, kind, activity_id, text_version, granted_by_guardian_id, status,
                        recorded_by, recorded_channel, granted_at)
  values (p_member, 'camp', p_activity, 'v1', v_guardian, p_answer, v_who, 'staff', now())
  on conflict (member_id, kind, activity_id, text_version) do update
    set status = excluded.status,
        granted_by_guardian_id = excluded.granted_by_guardian_id,
        recorded_by = excluded.recorded_by,
        recorded_channel = excluded.recorded_channel;

  return p_answer;
end;
$$;

create or replace function app.camp_evaluation(p_activity uuid)
returns table (id uuid, summary_ar text, what_worked_ar text, what_to_change_ar text,
               attendance_count int, incidents_count int, evaluated_by uuid, evaluated_by_name text,
               evaluated_on date, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the evaluation of this camp' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.update']);

  return query
    select e.id, e.summary_ar, e.what_worked_ar, e.what_to_change_ar,
           e.attendance_count, e.incidents_count, e.evaluated_by, p.full_name_ar,
           e.evaluated_on, e.updated_at
      from camp_evaluations e
      left join profiles p on p.id = e.evaluated_by
     where e.activity_id = p_activity;
end;
$$;

create or replace function app.camp_evaluation_save(p_activity uuid, p_payload jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to write the evaluation of this camp' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.update']);
  if not exists (select 1 from activities a where a.id = p_activity) then
    raise exception 'unknown activity' using errcode = '23503';
  end if;
  if coalesce(btrim(p_payload ->> 'summary_ar'), '') = '' then
    raise exception 'an evaluation needs what happened' using errcode = '23502';
  end if;

  insert into camp_evaluations (
    activity_id, summary_ar, what_worked_ar, what_to_change_ar,
    attendance_count, incidents_count, evaluated_by, evaluated_on
  ) values (
    p_activity,
    btrim(p_payload ->> 'summary_ar'),
    nullif(btrim(coalesce(p_payload ->> 'what_worked_ar', '')), ''),
    nullif(btrim(coalesce(p_payload ->> 'what_to_change_ar', '')), ''),
    nullif(p_payload ->> 'attendance_count', '')::int,
    nullif(p_payload ->> 'incidents_count', '')::int,
    app.current_user_id(),
    coalesce(nullif(p_payload ->> 'evaluated_on', '')::date, current_date)
  )
  on conflict (activity_id) do update set
    summary_ar = excluded.summary_ar,
    what_worked_ar = excluded.what_worked_ar,
    what_to_change_ar = excluded.what_to_change_ar,
    attendance_count = excluded.attendance_count,
    incidents_count = excluded.incidents_count,
    evaluated_by = excluded.evaluated_by,
    evaluated_on = excluded.evaluated_on,
    updated_at = now()
  returning id into v_id;

  perform app.audit_write(
    'camp.evaluated', 'activities', p_activity, 'update', 'success',
    jsonb_build_object('evaluation', v_id), 'internal');

  return v_id;
end;
$$;

create or replace function app.activity_roster(p_activity uuid)
returns table (
  member_id uuid, scout_code text, first_name_ar text, last_name_ar text,
  unit_name_ar text, stage_name_ar text,
  registration_state text, registered_at timestamptz, recorded_via text,
  consent_state text, allowed boolean, blocked_code text,
  total_count integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_gate jsonb;
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)
          or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to read an activity roster' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.view', 'activities.update']);

  select * into v_activity from activities a where a.id = p_activity;
  if not found then
    raise exception 'activity_not_found' using errcode = '22023';
  end if;

  return query
    select m.id, m.scout_code, m.first_name_ar, m.last_name_ar, u.name_ar, s.name_ar,
           r.state::text, r.registered_at, r.recorded_via,
           app.consent_state_code(m.id),
           coalesce((g.j ->> 'allowed')::boolean, false),
           g.j ->> 'code',
           count(*) over ()::int
      from members m
      join units u on u.id = m.unit_id
      join scout_stages s on s.id = m.stage_id
      left join activity_registrations r on r.activity_id = p_activity and r.member_id = m.id
      cross join lateral (select app.activity_registration_gate(p_activity, m.id) as j) g
     where m.organization_id = v_activity.organization_id
       and m.status = 'active'
       and app.member_in_scope(m.id)
       -- The unit's own members first; an activity without a unit is the whole group's.
       and (v_activity.unit_id is null or m.unit_id = v_activity.unit_id)
     order by
       case when r.state in ('registered', 'waitlisted', 'attended') then 0 else 1 end,
       m.last_name_ar, m.first_name_ar;
end $$;

create or replace function app.activity_for_registration(p_activity uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_registered integer;
  v_waitlisted integer;
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)
          or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to read an activity roster' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.view', 'activities.update']);

  select * into v_activity from activities a where a.id = p_activity;
  if not found then
    raise exception 'activity_not_found' using errcode = '22023';
  end if;

  select count(*) filter (where r.state in ('registered', 'attended'))::int,
         count(*) filter (where r.state = 'waitlisted')::int
    into v_registered, v_waitlisted
    from activity_registrations r where r.activity_id = p_activity;

  return jsonb_build_object(
    'activity_id', v_activity.id,
    'title_ar', v_activity.title_ar,
    'title_en', v_activity.title_en,
    'kind', v_activity.kind,
    'status', v_activity.status::text,
    'starts_at', v_activity.starts_at,
    'ends_at', v_activity.ends_at,
    'location', v_activity.location,
    'capacity', v_activity.capacity,
    'guardian_required', v_activity.guardian_required,
    'registered', v_registered,
    'waitlisted', v_waitlisted,
    'remaining', case when v_activity.capacity is null then null
                      else greatest(v_activity.capacity - v_registered, 0) end,
    'unit_name_ar', (select u.name_ar from units u where u.id = v_activity.unit_id)
  );
end $$;

do $$
declare v_n int;
begin
  -- the helper answers the three questions the reads lean on
  if to_regprocedure('app.scope_allows_any(text[],uuid)') is null
     or to_regprocedure('app.scope_reaches_any(text[])') is null
     or to_regprocedure('app.require_activity_scope(uuid,text[])') is null then
    raise exception 'a scope helper is missing' using errcode = '55000';
  end if;
  -- every read named here refuses an activity outside the caller's scope: the guard is in the body, and a body that
  -- lost it would leave the hole open without failing anything else.
  select count(*) into v_n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app'
     and p.proname in ('camp_detail','camp_risks','camp_risk_save','camp_budget','camp_budget_totals',
                       'camp_budget_save','camp_consents','camp_consent_record','camp_evaluation',
                       'camp_evaluation_save','activity_roster','activity_for_registration')
     and pg_get_functiondef(p.oid) like '%require_activity_scope%';
  if v_n <> 12 then
    raise exception 'only % of the 12 activity reads carry the scope guard', v_n using errcode = '55000';
  end if;
  if pg_get_functiondef('app.attendance_rates(uuid,date,date)'::regprocedure) not like '%v_org%' then
    raise exception 'attendance_rates is not narrowed' using errcode = '55000';
  end if;
  if pg_get_functiondef('app.unit_distribution(uuid)'::regprocedure) not like '%v_org%' then
    raise exception 'unit_distribution is not narrowed' using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0344', 'reads_take_scope_from_the_person', 'asos-agent')
on conflict (version) do nothing;

commit;
