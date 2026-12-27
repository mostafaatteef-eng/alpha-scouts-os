-- 0152_member_portal_four_part_names.sql
-- Carry the four-part member identity introduced by 0124 into the member's own portal.
-- This changes only the shape of the caller's own JSON record; it adds no broader read and accepts no member id.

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
           'fatherNameAr', m.father_name_ar,
           'grandfatherNameAr', m.grandfather_name_ar,
           'lastNameAr', m.last_name_ar,
           'firstNameEn', m.first_name_en,
           'fatherNameEn', m.father_name_en,
           'grandfatherNameEn', m.grandfather_name_en,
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

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0152', 'member_portal_four_part_names', 'asos-agent', now())
on conflict (version) do nothing;
