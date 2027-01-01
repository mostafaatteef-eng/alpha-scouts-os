-- 0350_the_dashboard_says_what_it_could_not_read.sql
-- ASOS-04-032, from Phase 04's second walk: a safety account signs in and the dashboard tells him «الأعضاء النشطون 0 من
-- 0» while the administrator's dashboard says 39. Both screens are honest about the number they computed; the zero is
-- the lie, because `public.dashboard_summary` (0100) is `security invoker` and reads `members` under RLS: an account
-- without `members.view` gets no rows and no error, so the count is 0 and the screen prints "0 of 0" as if the
-- organisation had no members. A zero that means "you cannot see" and a zero that means "there are none" are different
-- answers, and the screen must be able to tell them apart.
--
-- So the read declares which of its numbers this account could actually see. The counts keep their meaning — they are
-- still what the caller may read — and the screen stops printing a false zero: it prints «—» with the reason.
--
-- The flag is computed inside the function, from the product's own permission function, and it is added rather than
-- replacing anything, so an older client keeps working: it ignores the key it does not know.

begin;

create or replace function public.dashboard_summary(p_organization uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public, app
as $$
  with member_groups as (
    select s.id, s.name_ar, s.name_en, s.sort_order,
           count(*)::int as total,
           count(*) filter (where m.status = 'active')::int as active
    from members m
    join scout_stages s on s.id = m.stage_id
    join units u on u.id = m.unit_id
    where m.organization_id = p_organization
    group by s.id, s.name_ar, s.name_en, s.sort_order
  ),
  upcoming as (
    select a.id, a.title_ar, a.title_en, a.status, a.starts_at, a.capacity,
           (select count(*)::int
              from activity_registrations r
             where r.activity_id = a.id and r.state in ('registered', 'attended')) as registered
    from activities a
    where a.organization_id = p_organization
      and a.starts_at >= now()
      and a.status in ('approved', 'open', 'closed')
  ),
  next_five as (
    select * from upcoming order by starts_at, id limit 5
  ),
  active_members as (
    select m.id as member_id, m.unit_id, m.stage_id, m.joined_on
    from members m
    where m.organization_id = p_organization and m.status = 'active'
  ),
  attendance_pairs as (
    select am.member_id, am.stage_id, st.name_ar as stage_name_ar, st.name_en as stage_name_en,
           am.unit_id, u.name_ar as unit_name_ar, u.name_en as unit_name_en,
           date_trunc('week', mt.starts_at at time zone 'Africa/Cairo')::date as week_start,
           mt.id as meeting_id, a.state::text as attendance_state
    from active_members am
    join scout_stages st on st.id = am.stage_id
    join units u on u.id = am.unit_id
    join meetings mt on mt.unit_id = am.unit_id
      and mt.starts_at <= now()
      and (am.joined_on is null or (mt.starts_at at time zone 'Africa/Cairo')::date >= am.joined_on)
    left join attendance a on a.meeting_id = mt.id and a.member_id = am.member_id
    where (mt.starts_at at time zone 'Africa/Cairo') >=
      (date_trunc('week', now() at time zone 'Africa/Cairo') - interval '11 weeks')
  ),
  attendance_totals as (
    select count(*)::int as eligible_count,
           count(*) filter (where attendance_state in ('present', 'late'))::int as attended_count,
           count(*) filter (where attendance_state = 'present')::int as present_count,
           count(*) filter (where attendance_state = 'late')::int as late_count,
           count(*) filter (where attendance_state = 'absent')::int as absent_count,
           count(*) filter (where attendance_state = 'excused')::int as excused_count,
           count(*) filter (where attendance_state is null)::int as unrecorded_count,
           count(distinct meeting_id)::int as meetings_count,
           count(distinct member_id)::int as members_tracked
    from attendance_pairs
  ),
  attendance_weekly as (
    select week_start, stage_id, stage_name_ar, stage_name_en, unit_id, unit_name_ar, unit_name_en,
           count(*)::int as eligible_count,
           count(*) filter (where attendance_state in ('present', 'late'))::int as attended_count,
           count(*) filter (where attendance_state = 'present')::int as present_count,
           count(*) filter (where attendance_state = 'late')::int as late_count,
           count(*) filter (where attendance_state = 'absent')::int as absent_count,
           count(*) filter (where attendance_state = 'excused')::int as excused_count,
           count(*) filter (where attendance_state is null)::int as unrecorded_count,
           round(100.0 * count(*) filter (where attendance_state in ('present', 'late')) / nullif(count(*), 0))::int
             as rate_percent
    from attendance_pairs
    group by week_start, stage_id, stage_name_ar, stage_name_en, unit_id, unit_name_ar, unit_name_en
  ),
  task_totals as (
    select count(*)::int as total_count,
           count(*) filter (where t.status = 'open')::int as open_count,
           count(*) filter (where t.status = 'open' and t.due_on is not null and t.due_on < app.cairo_today())::int
             as overdue_count
    from tasks t
    where t.organization_id = p_organization
  )
  select jsonb_build_object(
    'memberTotal', (select coalesce(sum(total), 0)::int from member_groups),
    'activeTotal', (select coalesce(sum(active), 0)::int from member_groups),
    -- What this account could actually read. False means the counts above are not "none", they are "not visible".
    'membersReadable', (app.is_admin() or app.has_permission('members.view', null)),
    'stages', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'nameAr', name_ar, 'nameEn', name_en, 'count', active)
        order by sort_order, name_ar)
      from member_groups
    ), '[]'::jsonb),
    'upcomingTotal', (select count(*)::int from upcoming),
    'upcoming', coalesce((
      select jsonb_agg(jsonb_build_object(
        'activityId', id, 'titleAr', title_ar, 'titleEn', title_en, 'status', status,
        'startsAt', starts_at, 'capacity', capacity, 'registered', registered
      ) order by starts_at, id)
      from next_five
    ), '[]'::jsonb),
    'draftTotal', (select count(*)::int from activities where organization_id = p_organization and status = 'draft'),
    'activityTotals', jsonb_build_object(
      'registered', coalesce((select sum(registered)::int from upcoming), 0),
      'registeredWithCapacity', coalesce((select sum(registered)::int from upcoming where capacity is not null), 0),
      'capacity', coalesce((select sum(capacity)::int from upcoming where capacity is not null), 0),
      'capacityActivities', (select count(*)::int from upcoming where capacity is not null)
    ),
    'attendance', jsonb_build_object(
      'periodWeeks', 12,
      'meetingsCount', (select meetings_count from attendance_totals),
      'membersTracked', (select members_tracked from attendance_totals),
      'eligibleCount', (select eligible_count from attendance_totals),
      'attendedCount', (select attended_count from attendance_totals),
      'presentCount', (select present_count from attendance_totals),
      'lateCount', (select late_count from attendance_totals),
      'absentCount', (select absent_count from attendance_totals),
      'excusedCount', (select excused_count from attendance_totals),
      'unrecordedCount', (select unrecorded_count from attendance_totals),
      'ratePercent', (select round(100.0 * attended_count / nullif(eligible_count, 0))::int from attendance_totals),
      'weekly', coalesce((
        select jsonb_agg(jsonb_build_object(
          'weekStart', week_start, 'stageId', stage_id, 'stageNameAr', stage_name_ar, 'stageNameEn', stage_name_en,
          'unitId', unit_id, 'unitNameAr', unit_name_ar, 'unitNameEn', unit_name_en,
          'eligibleCount', eligible_count, 'attendedCount', attended_count, 'presentCount', present_count,
          'lateCount', late_count, 'absentCount', absent_count, 'excusedCount', excused_count,
          'unrecordedCount', unrecorded_count, 'ratePercent', rate_percent
        ) order by week_start, stage_name_ar, unit_name_ar)
        from attendance_weekly
      ), '[]'::jsonb)
    ),
    'tasks', jsonb_build_object(
      'open', (select open_count from task_totals),
      'overdue', (select overdue_count from task_totals),
      'totalVisible', (select total_count from task_totals)
    )
  )
$$;

comment on function public.dashboard_summary(uuid) is
  'The dashboard read model (0100). `membersReadable` says whether this account could read the member counts at all '
  '(0350): with it false the counts are 0 because RLS returned no rows, not because the organisation has none.';

revoke all on function public.dashboard_summary(uuid) from public, anon, service_role;
grant execute on function public.dashboard_summary(uuid) to authenticated;

-- The file asserts what it wrote: the flag is in the payload, and the counts are still the caller's own.
do $$
declare
  v_src text;
begin
  select p.prosrc into v_src from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'dashboard_summary';
  if v_src is null then raise exception '0350: dashboard_summary does not exist after the replace'; end if;
  if v_src not like '%membersReadable%' then raise exception '0350: the payload did not get the readability flag'; end if;
  if v_src not like '%members.view%' then raise exception '0350: the flag is not asking the product''s permission function'; end if;
  if v_src not like '%activeTotal%' then raise exception '0350: the replace lost the member counts'; end if;
  raise notice '0350: dashboard_summary carries membersReadable and keeps the counts';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0350', 'the_dashboard_says_what_it_could_not_read')
on conflict (version) do nothing;

commit;
