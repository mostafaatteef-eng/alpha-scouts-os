-- 0349_the_unit_leader_reads_the_appointments_of_his_unit.sql
-- ASOS-04-024, back from Phase 04's second walk: `#/leader/appointments` as a unit leader answers «تعذّر تحميل
-- التعيينات». Both reads refuse him with 42501 — `app.list_appointments` asks `organization.view` with no scope and
-- `app.list_people` asks it on the organisation — and 0293 answered that by hiding the tab instead of widening the door,
-- writing that a leader managing his unit's appointments is a product decision with its own permission code.
--
-- That decision has since been made by the owner, and it is on the record twice: «ايوة» on «هل قائد الوحدة يعيّن
-- مساعديه بنفسه؟» and «يفضل موجود عنده إضافة وتعديل العضو» (0305, which restored `organization.assign` at the leader's
-- own unit, derived from the live post). So the door opens here, and only as far as that decision: a caller who holds
-- `organization.assign` somewhere reads the appointments and the people of the units he holds it in, and nothing else.
--
-- The organisation-wide reader is untouched: `admin` and `organization.view` on the organisation still see every row.
-- A caller with neither still gets 42501 — the refusal is the same sentence it was, so 0293's tab rule keeps its answer
-- for an account that holds nothing.

begin;

create or replace function app.list_appointments(p_organization uuid, p_include_ended boolean default false)
returns table (appointment_id uuid, profile_id uuid, person_name_ar text, person_name_en text,
               position_code text, position_title_ar text, position_title_en text, role_code text,
               scope_type app.scope_type, scope_id uuid, scope_name_ar text, scope_name_en text,
               starts_on date, ends_on date, is_active boolean, ended_reason text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org_level boolean;
begin
  v_org_level := app.is_admin() or app.has_permission('organization.view', p_organization);
  if not v_org_level and not app.has_permission('organization.assign', null) then
    raise exception 'not allowed to read the appointments of this organisation' using errcode = '42501';
  end if;

  return query
    select lp.id, lp.user_id, p.full_name_ar, p.full_name_en,
           pd.code, pd.title_ar, pd.title_en, pd.role_code,
           case when lp.unit_id is not null then 'unit'::app.scope_type
                when lp.section_id is not null then 'section'::app.scope_type
                else 'organization'::app.scope_type end,
           coalesce(lp.unit_id, lp.section_id),
           coalesce(u.name_ar, s.name_ar, o.name_ar),
           coalesce(u.name_en, s.name_en, o.name_en),
           lp.starts_on, lp.ends_on,
           (lp.ended_at is null
            and lp.starts_on <= app.cairo_today()
            and (lp.ends_on is null or lp.ends_on >= app.cairo_today())),
           lp.ended_reason
    from leadership_positions lp
    join profiles p on p.id = lp.user_id
    left join position_definitions pd on pd.id = lp.position_definition_id
    left join units u on u.id = lp.unit_id
    left join organizational_sections s on s.id = coalesce(lp.section_id, u.section_id)
    join organizations o on o.id = coalesce(pd.organization_id, s.organization_id)
    where o.id = p_organization
      -- The unit reader sees the posts of the units he appoints in, and no other post.
      and (v_org_level
           or (lp.unit_id is not null and app.has_permission('organization.assign', lp.unit_id)))
      and (p_include_ended or lp.ends_on is null or lp.ends_on >= app.cairo_today())
    order by (lp.ended_at is null and (lp.ends_on is null or lp.ends_on >= app.cairo_today())) desc, lp.starts_on desc;
end;
$$;

comment on function app.list_appointments(uuid, boolean) is
  'The appointments of one organisation with the state the data supports (0035, 0292). An organisation-wide reader sees '
  'all of them; a unit leader sees the posts of the units he holds organization.assign in (0349).';

revoke all on function app.list_appointments(uuid, boolean) from public;
grant execute on function app.list_appointments(uuid, boolean) to authenticated;

create or replace function app.list_people(p_organization uuid)
returns table (profile_id uuid, name_ar text, name_en text, account_status text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org_level boolean;
begin
  v_org_level := app.is_admin() or app.has_permission('organization.view', p_organization);
  if not v_org_level and not app.has_permission('organization.assign', null) then
    raise exception 'not allowed to read the people of this organisation' using errcode = '42501';
  end if;

  return query
    select distinct p.id, p.full_name_ar, p.full_name_en, coalesce(a.status::text, 'none')
      from profiles p
      left join accounts a on a.user_id = p.id
     where p.is_active
       and (
         exists (select 1 from members m where m.user_id = p.id and m.organization_id = p_organization)
         or exists (
           select 1 from user_roles ur
           where ur.user_id = p.id
             and (
               ur.scope_type = 'organization'
               or ur.scope_id in (select id from organizational_sections where organization_id = p_organization)
               or ur.scope_id in (
                 select u.id from units u
                 join organizational_sections s on s.id = u.section_id
                 where s.organization_id = p_organization
               )
             )
         )
       )
       -- The unit reader gets the people who hold something in the units he appoints in.
       and (v_org_level
            or exists (
              select 1 from user_roles ur2
               where ur2.user_id = p.id
                 and ur2.scope_type = 'unit'
                 and app.has_permission('organization.assign', ur2.scope_id)
            ))
     order by p.full_name_ar;
end;
$$;

comment on function app.list_people(uuid) is
  'The people one organisation may appoint (0035, 0287, 0288). A unit leader gets the people who hold a post in the units '
  'he holds organization.assign in (0349), not the whole organisation.';

revoke all on function app.list_people(uuid) from public;
grant execute on function app.list_people(uuid) to authenticated;

-- The file asserts what it just wrote: both reads carry the unit branch, and neither lost the organisation-wide one.
do $$
declare
  v_appointments text;
  v_people text;
begin
  select p.prosrc into v_appointments from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'list_appointments';
  select p.prosrc into v_people from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'list_people';

  if v_appointments is null or v_people is null then
    raise exception '0349: one of the two reads is missing after the replace';
  end if;
  if v_appointments not like '%organization.assign%' or v_people not like '%organization.assign%' then
    raise exception '0349: a read did not get the unit-leader branch';
  end if;
  if v_appointments not like '%organization.view%' or v_people not like '%organization.view%' then
    raise exception '0349: a read lost its organisation-wide branch';
  end if;
  raise notice '0349: both reads carry the unit branch and keep the organisation one';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0349', 'the_unit_leader_reads_the_appointments_of_his_unit')
on conflict (version) do nothing;

commit;
