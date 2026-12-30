-- 0318 - the parent's attendance screen shows every child, whatever their status.
--
-- Why: `app.guardian_attendance_summary()` (0131) filtered `m.status = 'active'`, while `app.my_children()` (0180) did
-- not. A guardian whose child had left saw the child on /parent and then read "no children linked to this account" on
-- /parent/attendance - a false statement about the link, produced by a filter about the child's status. A withdrawn
-- member still owns their attendance history, and hiding it is not protection.
--
-- This replaces the function with the same body minus that filter, and with the member's status returned so the screen
-- can say why there is no new attendance. The assertion below checks the shape this migration produced (the function's
-- own definition) - not any row in production.

begin;

create or replace function app.guardian_attendance_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_children jsonb;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not app.is_guardian() then
    raise exception 'this account is not linked to a scout as a guardian' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(child order by child ->> 'name'), '[]'::jsonb)
    into v_children
    from (
      select jsonb_build_object(
               'member_id', m.id,
               'scout_code', m.scout_code,
               'name', (m.first_name_ar || ' ' || m.last_name_ar)::text,
               'unit_name_ar', u.name_ar,
               'relation', mg.relation,
               'is_primary', mg.is_primary,
               'status', m.status::text,
               'meetings', coalesce(t.meetings, 0),
               'attended', coalesce(t.attended, 0),
               'absent', coalesce(t.absent, 0),
               'excused', coalesce(t.excused, 0),
               'late', coalesce(t.late, 0),
               'rate_percent', t.rate_percent,
               'month_meetings', coalesce(t.month_meetings, 0),
               'month_absent', coalesce(t.month_absent, 0),
               'last_meetings', coalesce(t.last_meetings, '[]'::jsonb)
             ) as child
        from member_guardians mg
        join guardians g on g.id = mg.guardian_id and g.user_id = v_user
        join members m on m.id = mg.member_id
        join units u on u.id = m.unit_id
        left join lateral (
          select count(mt.id)::int as meetings,
                 count(a.id) filter (where a.state in ('present', 'late'))::int as attended,
                 count(a.id) filter (where a.state = 'absent')::int as absent,
                 count(a.id) filter (where a.state = 'excused')::int as excused,
                 count(a.id) filter (where a.state = 'late')::int as late,
                 case when count(mt.id) = 0 then null
                      else round(100.0 * count(a.id) filter (where a.state in ('present', 'late')) / count(mt.id))::int
                 end as rate_percent,
                 -- The current month is Cairo's month, not the server's: a meeting at 11pm on the 31st belongs to the
                 -- month the leader and the parent both call "this month".
                 count(mt.id) filter (
                   where date_trunc('month', mt.starts_at at time zone 'Africa/Cairo')
                       = date_trunc('month', now() at time zone 'Africa/Cairo')
                 )::int as month_meetings,
                 count(a.id) filter (
                   where a.state = 'absent'
                     and date_trunc('month', mt.starts_at at time zone 'Africa/Cairo')
                       = date_trunc('month', now() at time zone 'Africa/Cairo')
                 )::int as month_absent,
                 coalesce((
                   select jsonb_agg(jsonb_build_object(
                            'meeting_id', r.id,
                            'title_ar', r.title_ar,
                            'starts_at', r.starts_at,
                            'state', r.state
                          ) order by r.starts_at desc)
                     from (
                       select mt2.id, mt2.title_ar, mt2.starts_at, coalesce(a2.state::text, 'not_recorded') as state
                         from meetings mt2
                         left join attendance a2 on a2.meeting_id = mt2.id and a2.member_id = m.id
                        where mt2.unit_id = m.unit_id
                          and mt2.starts_at <= now()
                          and (m.joined_on is null or mt2.starts_at::date >= m.joined_on)
                          and coalesce(a2.state::text, 'not_recorded') <> 'present'
                        order by mt2.starts_at desc
                        limit 5
                     ) r
                 ), '[]'::jsonb) as last_meetings
            from meetings mt
            left join attendance a on a.meeting_id = mt.id and a.member_id = m.id
           where mt.unit_id = m.unit_id
             and mt.starts_at <= now()
             and (m.joined_on is null or mt.starts_at::date >= m.joined_on)
        ) t on true
    ) s;

  return jsonb_build_object('children', v_children);
end $$;

revoke all on function app.guardian_attendance_summary() from public;
grant execute on function app.guardian_attendance_summary() to authenticated;

-- The value this migration produced, asserted on the function's own definition.
do $$
declare
  v_def text := pg_get_functiondef('app.guardian_attendance_summary()'::regprocedure);
begin
  if strpos(v_def, 'status = ''active''') > 0 then
    raise exception 'guardian_attendance_summary still filters members by status';
  end if;
  if strpos(v_def, '''status''') = 0 then
    raise exception 'guardian_attendance_summary does not return the member status';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0318', 'guardian_attendance_all_children', 'asos-agent', now())
on conflict (version) do nothing;

commit;
