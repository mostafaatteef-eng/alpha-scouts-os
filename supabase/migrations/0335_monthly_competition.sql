-- 0335_monthly_competition.sql — the best performance of a month, on the criteria the owner named.
--
-- The owner asked (2026-12-29) for a monthly competition that picks the best performance "on clear evaluation criteria,
-- not just the number of meetings or attendance": planning and execution quality, commitment and discipline, member
-- satisfaction, the positive effect on members, innovation and variety, and continuous improvement.
--
-- What this file will not do is rank on a criterion nobody measured. 0333 answers two of the six as `measured: false`
-- — nothing asks a member to evaluate a meeting, and nothing records what a member gained — so the competition scores
-- four and prints the two it could not, with their reasons. A leader ranked first on a missing number is a leader the
-- organisation cannot defend the award to.
--
-- Two more limits, written into the answer rather than left for the reader to guess:
--   * **The weights are equal.** The owner named criteria, not priorities. Equal weight over the criteria that have a
--     source is the only defensible reading of that, and `weighting` says so in the payload, so a screen can print it
--     and a later decision can replace it with the owner's own weights.
--   * **The competitors are the people who prepared a meeting that month.** The product names no other owner of a
--     meeting yet; a leader who ran nothing that month is not ranked, and `candidates` says how many there were.

create or replace function app.monthly_competition(p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_start date;
  v_end date;
  v_result jsonb;
begin
  if p_month is null then
    raise exception 'a month is required' using errcode = '22023';
  end if;

  if not (app.is_admin() or app.has_permission('members.view')) then
    raise exception 'not allowed to read the competition' using errcode = '42501';
  end if;

  v_start := date_trunc('month', p_month)::date;
  v_end := (date_trunc('month', p_month) + interval '1 month')::date;

  with candidates as (
    select distinct m.prepared_by as leader_id
      from public.meetings m
     where m.prepared_by is not null
       and m.starts_at >= v_start
       and m.starts_at < v_end
  ),
  scored as (
    select c.leader_id,
           (select p.full_name_ar from public.profiles p where p.id = c.leader_id) as name_ar,
           app.leader_indicators(c.leader_id, v_start, v_end - 1) as indicators
      from candidates c
  ),
  ranked as (
    select s.leader_id,
           s.name_ar,
           (s.indicators -> 'counts' ->> 'meetings')::int as meetings,
           (s.indicators -> 'counts' ->> 'reported')::int as reported,
           -- The four criteria that have a source, each 0-100 except variety, which is the share of parts that named a
           -- tool: a count of tools would reward a long plan over a well-equipped one.
           round(coalesce((s.indicators -> 'indicators' -> 0 ->> 'value')::numeric, 0), 1) as commitment,
           round(coalesce((s.indicators -> 'indicators' -> 1 ->> 'value')::numeric, 0), 1) as planning,
           round(coalesce((s.indicators -> 'indicators' -> 2 ->> 'value')::numeric, 0), 1) as execution,
           case
             when (s.indicators -> 'counts' ->> 'plannedParts')::int > 0
             then round((s.indicators -> 'counts' ->> 'partsWithTool')::numeric * 100
                        / (s.indicators -> 'counts' ->> 'plannedParts')::numeric, 1)
             else null
           end as variety
      from scored s
  ),
  totals as (
    select r.*,
           round((r.commitment + r.planning + r.execution + coalesce(r.variety, 0)) / 4.0, 1) as score
      from ranked r
  )
  select jsonb_build_object(
    'month', to_char(v_start, 'YYYY-MM'),
    'from', v_start,
    'to', v_end - 1,
    'weighting', 'equal weights over the four criteria that have a source',
    'scored', jsonb_build_array('commitment', 'planning', 'execution', 'variety'),
    'unscored', jsonb_build_array(
      jsonb_build_object('key', 'satisfaction',
        'reason', 'nothing asks a member to evaluate a meeting, so no leader can be scored on it'),
      jsonb_build_object('key', 'impact',
        'reason', 'nothing records what a member gained from a meeting, so no leader can be scored on it')
    ),
    'candidates', (select count(*)::int from candidates),
    'ranking', coalesce((
      select jsonb_agg(jsonb_build_object(
               'leader', leader_id,
               'nameAr', name_ar,
               'score', score,
               'meetings', meetings,
               'reported', reported,
               'criteria', jsonb_build_object(
                 'commitment', commitment,
                 'planning', planning,
                 'execution', execution,
                 'variety', variety
               )
             ) order by score desc, meetings desc, name_ar)
        from totals), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end $$;

revoke all on function app.monthly_competition(date) from public, anon;
grant execute on function app.monthly_competition(date) to authenticated;

create or replace function public.monthly_competition(p_month date)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.monthly_competition(p_month) $$;

revoke all on function public.monthly_competition(date) from public, anon;
grant execute on function public.monthly_competition(date) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0335', 'monthly_competition', 'asos-agent')
on conflict (version) do nothing;
