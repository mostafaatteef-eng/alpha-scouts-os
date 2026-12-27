-- 0065_member_portal.sql — the scout's own portal: one read for the page, and the badges derived from what is
-- already recorded.
--
-- The member portal is not a smaller copy of the leader's screens. Everything on it is about one person, and the
-- only person these functions can return is the caller: **not one of them takes a member id**. That is deliberate.
-- A function with a member parameter is a function that can be asked about somebody else, and the answer then
-- depends on a policy being right; a function with no such parameter can only answer about the caller.
--
-- The badges are derived, never granted. 0005 created `badges` and `member_badges`, and nothing in the product has
-- ever written to either. The four rules below read what is already recorded — attendance, approved service hours,
-- activity registrations — and insert nothing. A badge is a fact about the past, computed again each time it is
-- asked for, so correcting an attendance row corrects the badge: no backfill, and no second copy to keep in step.

-- ---------------------------------------------------------------- which portal this account belongs in

create or replace function app.my_portal() returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- A scout's account is the one linked to a member row. Any other role on the account (a leader who is also a
  -- scout, an administrator, a guardian) keeps the administrative area: the member portal is the narrower view, and
  -- a person who holds both must not lose the wider one by signing in.
  if exists (select 1 from members m where m.user_id = v_user)
     and not exists (
       select 1 from user_roles ur
        where ur.user_id = v_user
          and ur.role_code not in ('member', 'parent')
     ) then
    return 'member';
  end if;

  return 'admin';
end $$;

revoke all on function app.my_portal() from public;
grant execute on function app.my_portal() to authenticated;

-- ---------------------------------------------------------------- the numbers the badges and the page share

-- The same window the leader's register uses (0060): meetings of the member's own unit that have already started,
-- from the day the member joined. One definition, used by the page and by the badges, so the rate on the page and
-- the rate behind the badge cannot disagree.
create or replace function app.my_attendance_totals()
returns table (meetings int, present int, late int, absent int, excused int, rate_percent int)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_member members%rowtype;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_member from members m where m.user_id = v_user order by m.created_at limit 1;
  if not found then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  return query
    select count(mt.id)::int,
           count(a.id) filter (where a.state = 'present')::int,
           count(a.id) filter (where a.state = 'late')::int,
           count(a.id) filter (where a.state = 'absent')::int,
           count(a.id) filter (where a.state = 'excused')::int,
           case when count(mt.id) = 0 then null
                else round(100.0 * count(a.id) filter (where a.state in ('present', 'late')) / count(mt.id))::int
           end
      from meetings mt
      left join attendance a on a.meeting_id = mt.id and a.member_id = v_member.id
     where mt.unit_id = v_member.unit_id
       and mt.starts_at <= now()
       and (v_member.joined_on is null or mt.starts_at::date >= v_member.joined_on);
end $$;

revoke all on function app.my_attendance_totals() from public;
grant execute on function app.my_attendance_totals() to authenticated;

-- Approved hours are the ones a reviewer accepted (0062). Pending hours are shown as pending, never added in.
create or replace function app.my_service_totals()
returns table (approved_hours numeric, pending_hours numeric, rejected_count int)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_member uuid;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select m.id into v_member from members m where m.user_id = v_user order by m.created_at limit 1;
  if v_member is null then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  return query
    select coalesce(sum(cs.hours) filter (where cs.state = 'approved'), 0)::numeric,
           coalesce(sum(cs.hours) filter (where cs.state = 'recorded'), 0)::numeric,
           count(*) filter (where cs.state = 'rejected')::int
      from community_service cs
     where cs.member_id = v_member;
end $$;

revoke all on function app.my_service_totals() from public;
grant execute on function app.my_service_totals() to authenticated;

-- ---------------------------------------------------------------- the badges

/**
 * The four badges, derived.
 *
 * Each row carries the numbers behind it as `measures`, so the screen can show «٣ من ٥ اجتماعات» rather than a
 * bare lock. The rules are here and nowhere else: no table, no grant, no backfill. A badge cannot be given to
 * someone who has not earned it, because nothing can be given at all.
 *
 *   regular_attendance  90% or more over at least 5 meetings
 *   hours_100           at least 100 approved service hours
 *   hours_50            at least 50 approved service hours
 *   active_member       3 or more activities of their unit they are registered in (registered or attended)
 */
create or replace function app.my_badges()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_member members%rowtype;
  v_meetings int;
  v_rate int;
  v_approved numeric;
  v_activities int;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_member from members m where m.user_id = v_user order by m.created_at limit 1;
  if not found then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  select t.meetings, t.rate_percent into v_meetings, v_rate from app.my_attendance_totals() t;
  select s.approved_hours into v_approved from app.my_service_totals() s;

  -- A registration counts when the member signed up and did not cancel, on an activity that has already started:
  -- a sign-up for next month is not yet an activity the member took part in.
  select count(*)::int into v_activities
    from activity_registrations ar
    join activities a on a.id = ar.activity_id
   where ar.member_id = v_member.id
     and ar.state in ('registered', 'attended')
     and a.starts_at <= now();

  return jsonb_build_array(
    jsonb_build_object(
      'code', 'regular_attendance',
      'earned', (coalesce(v_meetings, 0) >= 5 and coalesce(v_rate, 0) >= 90),
      'measures', jsonb_build_array(
        jsonb_build_object('unit', 'meetings', 'have', coalesce(v_meetings, 0), 'need', 5),
        jsonb_build_object('unit', 'percent', 'have', coalesce(v_rate, 0), 'need', 90)
      )
    ),
    jsonb_build_object(
      'code', 'hours_100',
      'earned', (coalesce(v_approved, 0) >= 100),
      'measures', jsonb_build_array(
        jsonb_build_object('unit', 'hours', 'have', coalesce(v_approved, 0), 'need', 100)
      )
    ),
    jsonb_build_object(
      'code', 'hours_50',
      'earned', (coalesce(v_approved, 0) >= 50),
      'measures', jsonb_build_array(
        jsonb_build_object('unit', 'hours', 'have', coalesce(v_approved, 0), 'need', 50)
      )
    ),
    jsonb_build_object(
      'code', 'active_member',
      'earned', (coalesce(v_activities, 0) >= 3),
      'measures', jsonb_build_array(
        jsonb_build_object('unit', 'activities', 'have', coalesce(v_activities, 0), 'need', 3)
      )
    )
  );
end $$;

revoke all on function app.my_badges() from public;
grant execute on function app.my_badges() to authenticated;

-- ---------------------------------------------------------------- the member's activities

/**
 * The activities of the member's own unit: what is coming, and what has just happened.
 *
 * `draft` and `cancelled` are not shown — a draft is not announced yet and a cancelled activity is not something to
 * plan around. A member's own registration state comes from `activity_registrations`.
 */
create or replace function app.my_activities(p_limit int default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_member members%rowtype;
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_member from members m where m.user_id = v_user order by m.created_at limit 1;
  if not found then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.starts_at desc)
      from (
        select a.id, a.title_ar, a.title_en, a.kind, a.starts_at, a.ends_at, a.location,
               a.status::text as status,
               ar.state::text as registration_state
          from activities a
          left join activity_registrations ar on ar.activity_id = a.id and ar.member_id = v_member.id
         where a.organization_id = v_member.organization_id
           and a.status in ('approved', 'open', 'closed')
           and (a.unit_id is null or a.unit_id = v_member.unit_id)
         order by a.starts_at desc
         limit v_limit
      ) x
  ), '[]'::jsonb);
end $$;

revoke all on function app.my_activities(int) from public;
grant execute on function app.my_activities(int) to authenticated;

-- ---------------------------------------------------------------- the page

/**
 * Everything the member's own page draws, in one read.
 *
 * One round trip, one identity, one place where "my row" is defined. The profile, the attendance totals and the
 * recent meetings, the service hours, the live announcements of the organisation, the unit's activities and the
 * badges. Any screen in the portal reads this and shows the part it needs, so the header's numbers and the section's
 * numbers are the same numbers.
 */
create or replace function app.my_member_home(p_limit int default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_member members%rowtype;
  v_limit int := least(greatest(coalesce(p_limit, 12), 1), 100);
  v_att record;
  v_svc record;
  v_profile jsonb;
  v_recent jsonb;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_member from members m where m.user_id = v_user order by m.created_at limit 1;
  if not found then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  select t.* into v_att from app.my_attendance_totals() t;
  select s.* into v_svc from app.my_service_totals() s;

  select jsonb_build_object(
           'id', m.id,
           'scoutCode', m.scout_code,
           'firstNameAr', m.first_name_ar,
           'lastNameAr', m.last_name_ar,
           'firstNameEn', m.first_name_en,
           'lastNameEn', m.last_name_en,
           'gender', m.gender::text,
           'birthDate', m.birth_date,
           'joinedOn', m.joined_on,
           'status', m.status::text,
           'stageCode', st.code,
           'stageNameAr', st.name_ar,
           'stageNameEn', st.name_en,
           'unitId', u.id,
           'unitCode', u.code,
           'unitNameAr', u.name_ar,
           'unitNameEn', u.name_en,
           'sectionNameAr', s.name_ar,
           'organizationId', m.organization_id,
           'school', m.school,
           'guardians', coalesce((
             select jsonb_agg(jsonb_build_object('name', g.full_name, 'relation', mg.relation, 'primary', mg.is_primary)
                              order by mg.is_primary desc, g.full_name)
               from member_guardians mg
               join guardians g on g.id = mg.guardian_id
              where mg.member_id = m.id
           ), '[]'::jsonb)
         )
    into v_profile
    from members m
    join scout_stages st on st.id = m.stage_id
    join units u on u.id = m.unit_id
    join organizational_sections s on s.id = u.section_id
   where m.id = v_member.id;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.starts_at desc), '[]'::jsonb)
    into v_recent
    from (
      select mt.id, mt.title_ar, mt.title_en, mt.starts_at, mt.place,
             a.state::text as state, a.reason
        from meetings mt
        left join attendance a on a.meeting_id = mt.id and a.member_id = v_member.id
       where mt.unit_id = v_member.unit_id
         and mt.starts_at <= now()
         and (v_member.joined_on is null or mt.starts_at::date >= v_member.joined_on)
       order by mt.starts_at desc
       limit v_limit
    ) x;

  return jsonb_build_object(
    'member', v_profile,
    'attendance', jsonb_build_object(
      'meetings', coalesce(v_att.meetings, 0),
      'present', coalesce(v_att.present, 0),
      'late', coalesce(v_att.late, 0),
      'absent', coalesce(v_att.absent, 0),
      'excused', coalesce(v_att.excused, 0),
      'ratePercent', v_att.rate_percent,
      'recent', v_recent
    ),
    'service', jsonb_build_object(
      'approvedHours', coalesce(v_svc.approved_hours, 0),
      'pendingHours', coalesce(v_svc.pending_hours, 0),
      'rejectedCount', coalesce(v_svc.rejected_count, 0),
      'recent', coalesce((
        select jsonb_agg(row_to_json(y)::jsonb order by y.served_on desc)
          from (
            select cs.id, cs.served_on, cs.hours, cs.service_kind::text as kind, cs.state::text as state,
                   cs.description, cs.supervisor
              from community_service cs
             where cs.member_id = v_member.id
             order by cs.served_on desc
             limit v_limit
          ) y
      ), '[]'::jsonb)
    ),
    'announcements', coalesce((
      select jsonb_agg(row_to_json(z)::jsonb order by z.publish_on desc)
        from (
          select an.id, an.title_ar, an.title_en, an.body_ar, an.body_en, an.publish_on, an.expires_on
            from app.my_announcements(v_member.organization_id) an
           limit 3
        ) z
    ), '[]'::jsonb),
    'activities', app.my_activities(v_limit),
    'badges', app.my_badges()
  );
end $$;

revoke all on function app.my_member_home(int) from public;
grant execute on function app.my_member_home(int) to authenticated;

-- ---------------------------------------------------------------- public wrappers
-- Invoker rights: the identity stays the session's, and every rule above still runs inside the definer function.

create or replace function public.my_portal()
returns text
language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.my_portal() $$;

create or replace function public.my_member_home(p_limit int default 12)
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.my_member_home(p_limit) $$;

create or replace function public.my_activities(p_limit int default 50)
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.my_activities(p_limit) $$;

create or replace function public.my_badges()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.my_badges() $$;

revoke all on function public.my_portal() from public, anon;
revoke all on function public.my_member_home(int) from public, anon;
revoke all on function public.my_activities(int) from public, anon;
revoke all on function public.my_badges() from public, anon;
grant execute on function public.my_portal() to authenticated;
grant execute on function public.my_member_home(int) to authenticated;
grant execute on function public.my_activities(int) to authenticated;
grant execute on function public.my_badges() to authenticated;
