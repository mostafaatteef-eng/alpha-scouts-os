-- 0333_leader_indicators.sql — the six leadership indicators, computed from the post-meeting report.
--
-- The owner named the six on 2026-12-29: commitment and discipline, the quality of planning and preparation, the
-- quality of execution, the variety of activities and innovation, the satisfaction of the unit's members, and the
-- measured impact on them. The post-meeting report (0332) is the source he named first, because it is the only place
-- that records what actually happened rather than what was planned.
--
-- What this file will not do is invent a number. Four of the six have a source today; two do not, and each of those
-- answers `measured: false` with the reason written beside it. A screen that printed a zero for "member satisfaction"
-- would read as a leader scoring badly, when the truth is that nobody has been asked.
--
--   * commitment  = meetings held and reported / meetings due              (report)
--   * planning    = meetings with a preparation sheet / meetings due        (0251)
--   * execution   = parts executed / parts planned, over reported meetings  (report)
--   * variety     = distinct tools named across the plan, and the share of parts carrying one
--   * satisfaction= not measured: no member evaluation of a meeting exists in the product yet
--   * impact      = not measured: nothing records what a member gained from a meeting yet
--
-- A leader is the person the organisation appointed to the unit: `leadership_positions` while it runs, or a unit-scoped
-- role. Both are read, so an appointment made either way counts.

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
        'value', null,
        'unit', 'percent',
        'measured', false,
        'basis', null,
        'reason', 'nothing asks a member to evaluate a meeting, so there is no satisfaction to report'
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
  from agg a, tools t;

  return v_result;
end $$;

revoke all on function app.leader_indicators(uuid, date, date) from public, anon;
grant execute on function app.leader_indicators(uuid, date, date) to authenticated;

create or replace function public.leader_indicators(p_leader uuid, p_from date, p_to date)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.leader_indicators(p_leader, p_from, p_to) $$;

revoke all on function public.leader_indicators(uuid, date, date) from public, anon;
grant execute on function public.leader_indicators(uuid, date, date) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0333', 'leader_indicators', 'asos-agent')
on conflict (version) do nothing;
