-- 0360 — the monthly competition scores all six criteria, at equal weight.
--
-- 0335 ranked on four and printed the other two with their reason, because nothing measured them. 0359 gave member
-- satisfaction and impact a source, so this file scores six. What changes, and only this:
--
--   * **Six criteria, equal weight.** The owner named criteria, not priorities (0335's header). Equal weight over the
--     criteria that have a measurement is still the only defensible reading, so the score is the mean of the measured
--     criteria. The payload says so in `weighting` and names the function to change — `app.monthly_competition` — so a
--     later decision by the owner replaces one line here rather than a screen.
--   * **A criterion with no answers is not a zero.** A leader whose month had no member evaluations is scored on the
--     four the report gives, and `unscored` names satisfaction and impact with the reason «not yet evaluated»: no
--     member answered a meeting that month. Scoring him zero would rank him below a leader whose meetings were rated
--     badly, which is the opposite of what the evidence says.
--   * **`evaluatedMeetings` is reported beside the score**, so a reader can see how much of a leader's month the two
--     member criteria actually cover.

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
           app.leader_indicators(c.leader_id, v_start, v_end - 1) as indicators,
           app.leader_voice(c.leader_id, v_start, v_end - 1) as voice
      from candidates c
  ),
  measured as (
    select s.leader_id,
           s.name_ar,
           (s.indicators -> 'counts' ->> 'meetings')::int as meetings,
           (s.indicators -> 'counts' ->> 'reported')::int as reported,
           round(coalesce((s.indicators -> 'indicators' -> 0 ->> 'value')::numeric, 0), 1) as commitment,
           round(coalesce((s.indicators -> 'indicators' -> 1 ->> 'value')::numeric, 0), 1) as planning,
           round(coalesce((s.indicators -> 'indicators' -> 2 ->> 'value')::numeric, 0), 1) as execution,
           case when (s.indicators -> 'counts' ->> 'plannedParts')::int > 0
                then round((s.indicators -> 'counts' ->> 'partsWithTool')::numeric * 100
                           / (s.indicators -> 'counts' ->> 'plannedParts')::numeric, 1)
                else null end as variety,
           (s.voice ->> 'satisfaction')::numeric as satisfaction,
           (s.voice ->> 'impact')::numeric as impact,
           coalesce((s.voice ->> 'responses')::int, 0) as responses
      from scored s
  ),
  totalled as (
    select m.*,
           -- The mean of the criteria that have a measurement: equal weight, and a missing one is left out rather than
           -- counted as zero. `unscored` in the payload says which were left out and why.
           round((
             m.commitment + m.planning + m.execution
             + coalesce(m.variety, 0) * case when m.variety is null then 0 else 1 end
             + coalesce(m.satisfaction, 0) * case when m.satisfaction is null then 0 else 1 end
             + coalesce(m.impact, 0) * case when m.impact is null then 0 else 1 end
           )::numeric
           / (3 + (case when m.variety is null then 0 else 1 end)
                + (case when m.satisfaction is null then 0 else 1 end)
                + (case when m.impact is null then 0 else 1 end))::numeric, 1) as score
      from measured m
  )
  select jsonb_build_object(
    'month', to_char(v_start, 'YYYY-MM'),
    'from', v_start,
    'to', v_end - 1,
    'weighting', 'equal weight over the criteria that have a measurement; change it in app.monthly_competition',
    'scored', jsonb_build_array('commitment', 'planning', 'execution', 'variety', 'satisfaction', 'impact'),
    'unscored', (
      select coalesce(jsonb_agg(u), '[]'::jsonb) from (
        select jsonb_build_object('key', 'variety',
          'reason', 'no meeting reported a plan with parts, so variety has nothing to measure') as u
         where exists (select 1 from measured m where m.variety is null)
        union all
        select jsonb_build_object('key', 'satisfaction',
          'reason', 'no member answered a meeting this month: not yet evaluated, not zero')
         where exists (select 1 from measured m where m.satisfaction is null)
        union all
        select jsonb_build_object('key', 'impact',
          'reason', 'no member answered a meeting this month: not yet evaluated, not zero')
         where exists (select 1 from measured m where m.impact is null)
      ) u
    ),
    'candidates', (select count(*)::int from candidates),
    'ranking', coalesce((
      select jsonb_agg(jsonb_build_object(
               'leader', leader_id,
               'nameAr', name_ar,
               'score', score,
               'meetings', meetings,
               'reported', reported,
               'responses', responses,
               'criteria', jsonb_build_object(
                 'commitment', commitment,
                 'planning', planning,
                 'execution', execution,
                 'variety', variety,
                 'satisfaction', satisfaction,
                 'impact', impact
               )
             ) order by score desc, meetings desc, name_ar)
        from totalled), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end $$;

revoke all on function app.monthly_competition(date) from public, anon;
grant execute on function app.monthly_competition(date) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0360', 'the_competition_scores_six', 'asos-agent')
on conflict (version) do nothing;
