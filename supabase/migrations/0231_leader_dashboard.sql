-- 0231_leader_dashboard.sql — Phase 02: one read for the unit leader's dashboard.
--
-- A unit leader opens the product to answer four questions in this order: is my unit all right, what is waiting on me,
-- who needs me, and what is next. Today those answers are spread across the register, the attendance screen, the badge
-- queue and the service list, and a leader assembles them in their head. This returns them as one object per unit.
--
-- **The units come from the caller's own authority, not from the request.** `app.my_permitted_units` (0066) is the
-- existing answer to "which units does this account hold a permission over", and it is the same function the register
-- uses — so a leader cannot ask about a unit they do not hold, and a leader of two units gets two entries.
--
-- **Every figure is a count of rows.** Nothing is extrapolated, and a number that cannot be computed is `null` rather
-- than zero: a unit with no meeting has no attendance rate, which is not the same as a rate of zero. The screen writes
-- the words; this returns facts and dates.
--
-- What is deliberately not here yet: the patrol distribution and the near-promotion list. Both need a source that does
-- not exist as a read today (subunit membership, and a per-member programme roll-up over the whole unit), and inventing
-- them here would put two different definitions of "near promotion" in the product. They are the next addition.

create or replace function app.my_leader_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_units jsonb;
  v_month_start date := date_trunc('month', app.cairo_today())::date;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(unit order by unit ->> 'unit_name_ar'), '[]'::jsonb)
    into v_units
    from (
      select jsonb_build_object(
               'unit_id', u.unit_id,
               'unit_code', u.unit_code,
               'unit_name_ar', u.unit_name_ar,
               'members_active', coalesce(members.active, 0),
               'last_meeting', last_meeting.json,
               'rate_6', last_meeting.rate_6,
               'badges_month', coalesce(badges.month_count, 0),
               'pending', jsonb_build_object(
                 'badges', coalesce(badges.pending_count, 0),
                 'service', coalesce(service.pending_count, 0)
               ),
               'next_meeting', next_meeting.json,
               'needs_follow_up', coalesce(follow_up.rows, '[]'::jsonb)
             ) as unit
        from app.my_permitted_units(array['attendance.view', 'members.view'], null) u

        left join lateral (
          select count(*)::int as active
            from members m
           where m.unit_id = u.unit_id and m.status = 'active'
        ) members on true

        -- The last meeting that has already started, its own rate, and the rate over the unit's last six.
        left join lateral (
          select jsonb_build_object(
                   'meeting_id', lm.id,
                   'title_ar', lm.title_ar,
                   'starts_at', lm.starts_at,
                   'attended', coalesce(att.attended, 0),
                   'expected', coalesce(members.active, 0),
                   'rate', case when coalesce(members.active, 0) = 0 then null
                                else round(100.0 * coalesce(att.attended, 0) / members.active)::int end
                 ) as json,
                 (
                   select case when count(six.id) = 0 or coalesce(members.active, 0) = 0 then null
                               else round(100.0 * count(a.id) filter (where a.state in ('present', 'late'))
                                          / (count(distinct six.id) * members.active))::int
                          end
                     from (select mm.id
                             from meetings mm
                            where mm.unit_id = u.unit_id and mm.starts_at <= now()
                            order by mm.starts_at desc
                            limit 6) six
                     left join attendance a on a.meeting_id = six.id
                 ) as rate_6
            from (select mm.*
                    from meetings mm
                   where mm.unit_id = u.unit_id and mm.starts_at <= now()
                   order by mm.starts_at desc
                   limit 1) lm
            left join lateral (
              select count(*) filter (where a.state in ('present', 'late'))::int as attended
                from attendance a
               where a.meeting_id = lm.id
                 and exists (select 1 from members mm2 where mm2.id = a.member_id and mm2.unit_id = u.unit_id)
            ) att on true
        ) last_meeting on true

        left join lateral (
          select count(*) filter (where mb.status = 'approved'
                                   and mb.awarded_at >= v_month_start::timestamptz)::int as month_count,
                 count(*) filter (where mb.status = 'pending')::int as pending_count
            from member_badges mb
            join members m2 on m2.id = mb.member_id
           where m2.unit_id = u.unit_id
        ) badges on true

        left join lateral (
          select count(*)::int as pending_count
            from community_service cs
            join members m3 on m3.id = cs.member_id
           where m3.unit_id = u.unit_id and cs.state = 'recorded'
        ) service on true

        left join lateral (
          select jsonb_build_object(
                   'meeting_id', nm.id,
                   'title_ar', nm.title_ar,
                   'starts_at', nm.starts_at,
                   'place', nm.place
                 ) as json
            from meetings nm
           where nm.unit_id = u.unit_id and nm.starts_at > now()
           order by nm.starts_at
           limit 1
        ) next_meeting on true

        -- Who needs the leader: a scout absent from the last meeting, or below 60% over the unit's last six. Both are
        -- counted from rows; the list is capped at ten because a dashboard is not a register.
        left join lateral (
          select jsonb_agg(row order by row ->> 'name') as rows
            from (
              select jsonb_build_object(
                       'member_id', m4.id,
                       'name', btrim(m4.first_name_ar || ' ' || m4.last_name_ar),
                       'scout_code', m4.scout_code,
                       'absent_last', exists (
                         select 1 from attendance a2
                          where a2.member_id = m4.id and a2.meeting_id = (last_meeting.json ->> 'meeting_id')::uuid
                            and a2.state = 'absent'
                       ),
                       'rate_6', (
                         select case when count(six2.id) = 0 then null
                                     else round(100.0 * count(a3.id) filter (where a3.state in ('present', 'late'))
                                                / count(six2.id))::int
                                end
                           from (select mm.id
                                   from meetings mm
                                  where mm.unit_id = u.unit_id and mm.starts_at <= now()
                                  order by mm.starts_at desc
                                  limit 6) six2
                           left join attendance a3 on a3.meeting_id = six2.id and a3.member_id = m4.id
                       )
                     ) as row
                from members m4
               where m4.unit_id = u.unit_id and m4.status = 'active'
               limit 60
            ) candidates
           where candidates.row ->> 'absent_last' = 'true'
              or coalesce((candidates.row ->> 'rate_6')::int, 100) < 60
           limit 10
        ) follow_up on true
    ) units;

  return jsonb_build_object('units', v_units);
end $$;

revoke all on function app.my_leader_dashboard() from public;
grant execute on function app.my_leader_dashboard() to authenticated;

comment on function app.my_leader_dashboard() is
  'Per unit the caller holds attendance or member authority over: counts, the last and next meeting, the six-meeting rate, badges this month, what is pending, and who needs follow-up (0231).';

create or replace function public.my_leader_dashboard()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select app.my_leader_dashboard() $$;

revoke all on function public.my_leader_dashboard() from public, anon;
grant execute on function public.my_leader_dashboard() to authenticated;
