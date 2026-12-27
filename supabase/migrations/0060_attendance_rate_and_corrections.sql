-- 0060_attendance_rate_and_corrections.sql — who changed a row, and how often a member is there.
--
-- Two questions the register could not answer. It knew a row had been corrected (`corrected` was a boolean) but not by
-- whom: 0054 records `recorded_by`, `corrected_by` and `corrected_at`, and nothing read the names back. And nothing in
-- the product computed an attendance rate at all — the number a leader is actually asked for.
--
-- The rate has one definition, written here and read everywhere: a meeting that has **started** is a meeting that
-- counts, `present` and `late` are attendance, and a member with no row was not there. A rate that counts meetings
-- that have not happened yet flatters everybody, and a rate computed in the screen would be a second definition.

-- ---------------------------------------------------------------- who wrote and who corrected

-- A return type cannot be changed by `create or replace`, so the register function and its invoker wrapper are dropped
-- and rebuilt in one transaction: the read gains the two names, the correction time and the rate. Nothing else depends
-- on the wrapper's row type, and dropping it inside the same transaction leaves no window where it does not exist.
drop function if exists public.meeting_register(uuid);
drop function if exists app.meeting_register(uuid);

create or replace function app.meeting_register(p_meeting uuid)
returns table (
  member_id uuid, scout_code text, full_name_ar text, state text, reason text, corrected boolean,
  recorded_by_name text, corrected_by_name text, corrected_at timestamptz, rate_percent int, meetings_count int
)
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
  select mb.id,
         mb.scout_code,
         (mb.first_name_ar || ' ' || mb.last_name_ar)::text,
         a.state::text,
         a.reason,
         (a.corrected_from is not null) as corrected,
         recorder.full_name_ar as recorded_by_name,
         corrector.full_name_ar as corrected_by_name,
         a.corrected_at,
         r.rate_percent,
         r.meetings_count
  from members mb
  left join attendance a on a.meeting_id = p_meeting and a.member_id = mb.id
  left join profiles recorder on recorder.id = a.recorded_by
  left join profiles corrector on corrector.id = a.corrected_by
  left join lateral (
    select case when count(mt.id) = 0 then null
                else round(100.0 * count(at.id) filter (where at.state in ('present', 'late')) / count(mt.id))::int end as rate_percent,
           count(mt.id)::int as meetings_count
    from meetings mt
    left join attendance at on at.meeting_id = mt.id and at.member_id = mb.id
    where mt.unit_id = v_unit and mt.starts_at <= now()
  ) r on true
  where mb.unit_id = v_unit and mb.status = 'active'
  order by mb.first_name_ar, mb.last_name_ar;
end $$;

revoke all on function app.meeting_register(uuid) from public;
grant execute on function app.meeting_register(uuid) to authenticated;

-- ---------------------------------------------------------------- the rate, on its own

/**
 * Attendance for every active member of the organisation, over a date range.
 *
 * `p_from` and `p_to` bound the meetings by their start. Only meetings that have started are counted, so reading the
 * same range twice does not change on its own, and a member is not charged for meetings before they joined: the count
 * is the unit's meetings from `joined_on` onwards.
 */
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
begin
  if not (app.is_admin() or app.has_permission('attendance.view', null)) then
    raise exception 'not allowed to read attendance rates' using errcode = '42501';
  end if;
  if v_to < v_from then
    raise exception 'the range ends before it starts' using errcode = '22023';
  end if;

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
  group by mb.id, mb.scout_code, mb.first_name_ar, mb.last_name_ar, u.id, u.code, u.name_ar
  order by u.name_ar, mb.first_name_ar, mb.last_name_ar;
end $$;

revoke all on function app.attendance_rates(uuid, date, date) from public;
grant execute on function app.attendance_rates(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------- public wrappers

create or replace function public.meeting_register(p_meeting uuid)
returns table (
  member_id uuid, scout_code text, full_name_ar text, state text, reason text, corrected boolean,
  recorded_by_name text, corrected_by_name text, corrected_at timestamptz, rate_percent int, meetings_count int
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.meeting_register(p_meeting)
$$;

revoke all on function public.meeting_register(uuid) from public;
revoke all on function public.meeting_register(uuid) from anon;
grant execute on function public.meeting_register(uuid) to authenticated;

create or replace function public.attendance_rates(p_organization uuid, p_from date default null, p_to date default null)
returns table (
  member_id uuid, scout_code text, full_name_ar text,
  unit_id uuid, unit_code text, unit_name_ar text,
  meetings_count int, present_count int, late_count int, absent_count int, excused_count int, rate_percent int
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.attendance_rates(p_organization, p_from, p_to)
$$;

revoke all on function public.attendance_rates(uuid, date, date) from public;
revoke all on function public.attendance_rates(uuid, date, date) from anon;
grant execute on function public.attendance_rates(uuid, date, date) to authenticated;
