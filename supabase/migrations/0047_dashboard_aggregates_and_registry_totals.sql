-- Correct registry totals without raising the bounded page size.
create or replace function app.search_members(
  p_organization uuid,
  p_query text default null,
  p_stage uuid default null,
  p_unit uuid default null,
  p_status app.member_status default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  member_id uuid, scout_code text, full_name_ar text, full_name_en text,
  gender app.gender, birth_date date, status app.member_status,
  stage_code text, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  is_synthetic boolean, total_count int
)
language sql stable security invoker set search_path = public, app as $registry$
  with matched as (
    select m.*,
           st.code as st_code, st.name_ar as st_ar, st.name_en as st_en,
           u.code as un_code, u.name_ar as un_ar, u.name_en as un_en
    from members m
    join scout_stages st on st.id = m.stage_id
    join units u on u.id = m.unit_id
    where m.organization_id = p_organization
      and (p_stage is null or m.stage_id = p_stage)
      and (p_unit is null or m.unit_id = p_unit)
      and (p_status is null or m.status = p_status)
      and (
        nullif(btrim(coalesce(p_query, '')), '') is null
        or m.scout_code ilike '%' || btrim(p_query) || '%'
        or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || btrim(p_query) || '%'
        or coalesce(m.first_name_en || ' ' || m.last_name_en, '') ilike '%' || btrim(p_query) || '%'
      )
  )
  select member_id, scout_code, full_name_ar, full_name_en, gender, birth_date, status,
         st_code, st_ar, st_en, unit_id, un_code, un_ar, un_en, is_synthetic,
         (select count(*)::int from matched)
  from (
    select m.id as member_id, m.scout_code,
           (m.first_name_ar || ' ' || m.last_name_ar) as full_name_ar,
           nullif(btrim(coalesce(m.first_name_en, '') || ' ' || coalesce(m.last_name_en, '')), '') as full_name_en,
           m.gender, m.birth_date, m.status,
           m.st_code, m.st_ar, m.st_en, m.unit_id, m.un_code, m.un_ar, m.un_en, m.is_synthetic
    from matched m
    order by m.first_name_ar, m.last_name_ar, m.scout_code
    limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(coalesce(p_offset, 0), 0)
  ) page
$registry$;


-- Separate count supports an empty out-of-range page without inventing zero.
create or replace function public.count_members(
  p_organization uuid, p_query text default null, p_status text default null
) returns integer language sql stable security invoker set search_path = public, app as $$
  select count(*)::int
  from members m join scout_stages st on st.id=m.stage_id join units u on u.id=m.unit_id
  where m.organization_id=p_organization
    and (p_status is null or m.status=p_status::app.member_status)
    and (nullif(btrim(coalesce(p_query,'')), '') is null
      or m.scout_code ilike '%' || btrim(p_query) || '%'
      or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || btrim(p_query) || '%'
      or coalesce(m.first_name_en || ' ' || m.last_name_en, '') ilike '%' || btrim(p_query) || '%')
$$;
revoke all on function public.count_members(uuid,text,text) from public, anon, service_role;
grant execute on function public.count_members(uuid,text,text) to authenticated;

-- One aggregate response, no member identity, guardian phone, or birth date.
-- All underlying reads preserve invoker RLS, including registration counts.
create or replace function public.dashboard_summary(p_organization uuid)
returns jsonb language sql stable security invoker set search_path = public, app as $$
  with member_groups as (
    select s.id, s.name_ar, s.name_en, s.sort_order,
           count(*)::int as total,
           count(*) filter (where m.status='active')::int as active
    from members m join scout_stages s on s.id=m.stage_id join units u on u.id=m.unit_id
    where m.organization_id=p_organization
    group by s.id,s.name_ar,s.name_en,s.sort_order
  ), upcoming as (
    select a.id,a.title_ar,a.title_en,a.status,a.starts_at,a.capacity
    from activities a
    where a.organization_id=p_organization and a.starts_at>=now()
      and a.status in ('approved','open','closed')
  ), next_five as (
    select a.*, (select count(*)::int from activity_registrations r
      where r.activity_id=a.id and r.state in ('registered','attended')) as registered
    from upcoming a order by a.starts_at,a.id limit 5
  )
  select jsonb_build_object(
    'memberTotal',coalesce((select sum(total) from member_groups),0),
    'activeTotal',coalesce((select sum(active) from member_groups),0),
    'stages',coalesce((select jsonb_agg(jsonb_build_object('id',id,'nameAr',name_ar,'nameEn',name_en,'count',active) order by sort_order,id) from member_groups where active>0),'[]'::jsonb),
    'upcomingTotal',(select count(*)::int from upcoming),
    'upcoming',coalesce((select jsonb_agg(jsonb_build_object('activityId',id,'titleAr',title_ar,'titleEn',title_en,'status',status,'startsAt',starts_at,'capacity',capacity,'registered',registered) order by starts_at,id) from next_five),'[]'::jsonb),
    'draftTotal',(select count(*)::int from activities where organization_id=p_organization and status='draft'),
    'applicationTotal',(select count(*)::int from applications where organization_id=p_organization and status='submitted')
  )
$$;
revoke all on function public.dashboard_summary(uuid) from public, anon, service_role;
grant execute on function public.dashboard_summary(uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0047','dashboard_aggregates_and_registry_totals','asos-agent',now())
on conflict (version) do nothing;
