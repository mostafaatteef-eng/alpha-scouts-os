-- 0337_the_satisfaction_indicator_reads_the_members_answers.sql — the fifth indicator stops saying it cannot be measured.
--
-- 0333 answered "satisfaction" as `measured: false` because nothing asked a member anything. 0336 added the form; this
-- file makes the indicator read it, and keeps the same shape: a value only when there are answers, and a reason when
-- there are none. Nothing else in the six changes, and no screen has to learn a new field.
--
-- The scale is 1-5, and the six indicators share one unit, so the average is read as a percentage of full marks. A
-- leader with four answers and a leader with forty are both shown; the sample size travels in `basis`, and the
-- meeting's own screen is where a small sample is named as small.

create or replace function app.leader_indicators(p_leader uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_units uuid[];
  v_result jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'a period needs a start and an end, and the end cannot precede the start' using errcode = '22023';
  end if;

  -- Who may ask: the leader himself, an administrator, or a reader holding members.view.
  if not (app.is_admin() or p_leader = app.current_user_id() or app.has_permission('members.view')) then
    raise exception 'not allowed to read these indicators' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct u.unit_id), '{}'::uuid[]) into v_units
    from (
      select lp.unit_id
        from leadership_positions lp
       where lp.user_id = p_leader
         and lp.unit_id is not null
         and (lp.ends_on is null or lp.ends_on >= p_from)
      union
      select ur.scope_id
        from user_roles ur
       where ur.user_id = p_leader
         and ur.scope_type = 'unit'
         and ur.scope_id is not null
    ) u;

  with ms as (
    select m.id,
           (select count(*)::int from meeting_agenda_items a where a.meeting_id = m.id) as parts,
           (select count(*)::int
              from meeting_agenda_items a
             where a.meeting_id = m.id
               and nullif(btrim(coalesce(a.tools_ar, '')), '') is not null) as parts_with_tool,
           r.id as report_id,
           coalesce(r.held, false) as held,
           (select count(*)::int
              from meeting_agenda_items a
              join meeting_part_outcomes o on o.agenda_item_id = a.id
             where a.meeting_id = m.id and o.executed) as executed
      from meetings m
      left join meeting_reports r on r.meeting_id = m.id
     where m.unit_id = any (v_units)
       and m.starts_at::date between p_from and p_to
  ),
  agg as (
    select count(*)::int as meetings,
           count(*) filter (where report_id is not null)::int as reported,
           count(*) filter (where report_id is not null and held)::int as held,
           count(*) filter (where parts > 0)::int as prepared,
           coalesce(sum(parts), 0)::int as planned_parts,
           coalesce(sum(executed), 0)::int as executed_parts,
           coalesce(sum(parts_with_tool), 0)::int as parts_with_tool
      from ms
  ),
  feedback as (
    select count(*)::int as responses,
           avg(f.overall)::numeric as overall_avg,
           count(distinct f.meeting_id)::int as meetings_with_feedback
      from public.meeting_feedback f
      join public.meetings m on m.id = f.meeting_id
     where m.unit_id = any (v_units)
       and m.starts_at::date between p_from and p_to
  ),
  tools as (
    select count(distinct lower(btrim(a.tools_ar)))::int as distinct_tools
      from meeting_agenda_items a
      join meetings m on m.id = a.meeting_id
     where m.unit_id = any (v_units)
       and m.starts_at::date between p_from and p_to
       and nullif(btrim(coalesce(a.tools_ar, '')), '') is not null
  )
  select jsonb_build_object(
    'leader', p_leader,
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'units', to_jsonb(v_units),
    'counts', jsonb_build_object(
      'meetings', a.meetings,
      'reported', a.reported,
      'held', a.held,
      'prepared', a.prepared,
      'plannedParts', a.planned_parts,
      'executedParts', a.executed_parts,
      'partsWithTool', a.parts_with_tool,
      'distinctTools', t.distinct_tools
    ),
    'indicators', jsonb_build_array(
      jsonb_build_object(
        'key', 'commitment',
        'value', case when a.meetings > 0 then round(a.held::numeric * 100 / a.meetings, 1) end,
        'unit', 'percent',
        'measured', a.meetings > 0,
        'basis', jsonb_build_object('held', a.held, 'of', a.meetings),
        'reason', case when a.meetings = 0 then 'no meeting of this leader falls in the period' end
      ),
      jsonb_build_object(
        'key', 'planning',
        'value', case when a.meetings > 0 then round(a.prepared::numeric * 100 / a.meetings, 1) end,
        'unit', 'percent',
        'measured', a.meetings > 0,
        'basis', jsonb_build_object('prepared', a.prepared, 'of', a.meetings),
        'reason', case when a.meetings = 0 then 'no meeting of this leader falls in the period' end
      ),
      jsonb_build_object(
        'key', 'execution',
        'value', case when a.planned_parts > 0 then round(a.executed_parts::numeric * 100 / a.planned_parts, 1) end,
        'unit', 'percent',
        'measured', a.planned_parts > 0,
        'basis', jsonb_build_object('executed', a.executed_parts, 'of', a.planned_parts),
        'reason', case when a.planned_parts = 0 then 'no part was planned in the period, so there is nothing to execute' end
      ),
      jsonb_build_object(
        'key', 'variety',
        'value', t.distinct_tools,
        'unit', 'count',
        'measured', a.planned_parts > 0,
        'basis', jsonb_build_object('distinctTools', t.distinct_tools, 'partsWithTool', a.parts_with_tool, 'of', a.planned_parts),
        'reason', case when a.planned_parts = 0 then 'no part was planned in the period' end
      ),
      jsonb_build_object(
        'key', 'satisfaction',
        -- The members' own answers (0336), on a 1-5 scale, read as a percentage of full marks so the six indicators
        -- share one unit. No answer in the period is still not a zero.
        'value', case when fb.responses > 0 then round(fb.overall_avg * 100 / 5, 1) end,
        'unit', 'percent',
        'measured', fb.responses > 0,
        'basis', jsonb_build_object('responses', fb.responses, 'meetings', fb.meetings_with_feedback),
        'reason', case when fb.responses = 0 then 'no member answered the meeting evaluation in this period' end
      ),
      jsonb_build_object(
        'key', 'impact',
        'value', null,
        'unit', 'percent',
        'measured', false,
        'basis', null,
        'reason', 'nothing records what a member gained from a meeting, so the impact is not measurable yet'
      )
    )
  )
  into v_result
  from agg a, tools t, feedback fb;

  return v_result;
end $$;

revoke all on function app.leader_indicators(uuid, date, date) from public, anon;
grant execute on function app.leader_indicators(uuid, date, date) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0337', 'satisfaction_indicator', 'asos-agent')
on conflict (version) do nothing;
