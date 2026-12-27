-- 0131_guardian_attendance_summary.sql — M07: the attendance a parent can actually read.
--
-- The leader's register answers "who was there". A parent asking "how is my son doing" cannot read a register: it has
-- twenty names, four states, correction names and a percentage column, and the answer is one line about one child.
-- This is that line, for every child the caller is linked to — and for nobody else.
--
-- The shape of the function is the permission. **It takes no member id.** 0065 made the same decision for the scout's
-- own portal: a function with a member parameter is a function that can be asked about somebody else, and the answer
-- then depends on a policy being right every time. A function with no such parameter can only answer about the person
-- asking, and the guardian link is read from `member_guardians`, not from anything the browser sends.
--
-- The numbers are 0060's numbers, not a second definition: a meeting that has started counts, `present` and `late`
-- are attendance, a member with no row was not there, and the window starts on the day the member joined. A parent's
-- percentage and the leader's percentage for the same child must be the same number, or both are wrong.
--
-- What comes back is facts and codes, never sentences. The database stores what happened; the screen writes the words
-- in the language the parent reads, which is why this function returns `state` and `rate_percent` and not a paragraph.

-- ---------------------------------------------------------------- who may read

/**
 * True when the caller is a guardian of at least one member.
 *
 * It is a function rather than a condition inside each read, so the three reads below cannot drift: a fourth read
 * added later asks the same question.
 */
create or replace function app.is_guardian()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.current_user_id() is not null
     and exists (
       select 1
         from guardians g
         join member_guardians mg on mg.guardian_id = g.id
        where g.user_id = app.current_user_id()
     )
$$;

revoke all on function app.is_guardian() from public;
grant execute on function app.is_guardian() to authenticated;

-- ---------------------------------------------------------------- the summary a parent reads

/**
 * One entry per child linked to the caller: how many meetings their unit held, how many they attended, the rate, the
 * current month, and the last few meetings they were not in.
 *
 * A child with no meetings yet is returned with `meetings = 0` and `rate_percent = null` — not with a zero, which
 * would read as "never attends" instead of "nothing has happened yet".
 */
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
       where m.status = 'active'
    ) s;

  return jsonb_build_object('children', v_children);
end $$;

revoke all on function app.guardian_attendance_summary() from public;
grant execute on function app.guardian_attendance_summary() to authenticated;

-- ---------------------------------------------------------------- one child, opened

/**
 * Every meeting of one child's unit that has started, with the state recorded for that child.
 *
 * This one does take a member id — a parent opens a child, and the list has to be about that child. The link is
 * checked against the caller's own guardians row, so the id is a request and the answer is still only about a member
 * this person is the guardian of. An id that is not theirs and an id that does not exist get the same answer.
 */
create or replace function app.guardian_child_attendance(p_member uuid, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_child jsonb;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select jsonb_build_object(
           'member_id', m.id,
           'name', (m.first_name_ar || ' ' || m.last_name_ar)::text,
           'scout_code', m.scout_code,
           'unit_name_ar', u.name_ar,
           'meetings', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'meeting_id', r.id,
                      'title_ar', r.title_ar,
                      'starts_at', r.starts_at,
                      'state', r.state,
                      'reason', r.reason
                    ) order by r.starts_at desc)
               from (
                 select mt.id, mt.title_ar, mt.starts_at, coalesce(a.state::text, 'not_recorded') as state, a.reason
                   from meetings mt
                   left join attendance a on a.meeting_id = mt.id and a.member_id = m.id
                  where mt.unit_id = m.unit_id
                    and mt.starts_at <= now()
                    and (m.joined_on is null or mt.starts_at::date >= m.joined_on)
                  order by mt.starts_at desc
                  limit greatest(coalesce(p_limit, 20), 1)
               ) r
           ), '[]'::jsonb)
         )
    into v_child
    from members m
    join units u on u.id = m.unit_id
    join member_guardians mg on mg.member_id = m.id
    join guardians g on g.id = mg.guardian_id
   where m.id = p_member
     and g.user_id = v_user;

  if v_child is null then
    raise exception 'not a guardian of this member' using errcode = '42501';
  end if;

  return v_child;
end $$;

revoke all on function app.guardian_child_attendance(uuid, integer) from public;
grant execute on function app.guardian_child_attendance(uuid, integer) to authenticated;

-- ---------------------------------------------------------------- what the browser calls

create or replace function public.guardian_attendance_summary()
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.guardian_attendance_summary() $$;

create or replace function public.guardian_child_attendance(p_member uuid, p_limit integer default 20)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.guardian_child_attendance(p_member, p_limit) $$;

revoke all on function public.guardian_attendance_summary() from public, anon;
revoke all on function public.guardian_child_attendance(uuid, integer) from public, anon;
grant execute on function public.guardian_attendance_summary() to authenticated;
grant execute on function public.guardian_child_attendance(uuid, integer) to authenticated;
