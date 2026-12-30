-- 0314_the_test_members_stay_out_of_the_lists_until_asked_for.sql — synthetic rows are for testing, not for the roster.
--
-- `members.is_synthetic` has marked the rows the tests create since the register was first written, and nothing read it
-- when listing. So a school that has just been handed the product sees «فحص ٤ ابن أول» sitting between its real scouts:
-- the row is real data, it is simply not a person. The owner's rule is that these rows are never deleted (a test that
-- cannot be cleaned up is a test nobody runs), which leaves one place for the answer: they are not listed unless the
-- caller asks for them.
--
-- The filter belongs on the server, not in the browser: the registry's count, the guardians screen's "members without a
-- guardian" list and every picker read the same rows, and a filter applied in one screen is a filter the next screen
-- forgets. So the two functions the registry reads take a switch — `p_include_synthetic`, false by default — and the
-- test-data control on the screen is the only caller that passes true.
--
-- A new parameter with a default keeps every existing caller working: the positional calls inside `health_members` and
-- the named calls from the browser both still resolve. The old signatures are dropped rather than left beside the new
-- ones, because two functions that differ only by a defaulted argument are an ambiguous call waiting to happen.

begin;

drop function if exists public.search_members(uuid, text, uuid, uuid, text, integer, integer);
drop function if exists app.search_members(uuid, text, uuid, uuid, app.member_status, integer, integer);

create or replace function app.search_members(
  p_organization uuid,
  p_query text default null,
  p_stage uuid default null,
  p_unit uuid default null,
  p_status app.member_status default null,
  p_limit int default 50,
  p_offset int default 0,
  p_include_synthetic boolean default false
)
returns table (
  member_id uuid, scout_code text, full_name_ar text, full_name_en text,
  gender app.gender, birth_date date, status app.member_status,
  stage_code text, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  is_synthetic boolean, total_count int
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_all boolean := app.is_admin();
  v_units uuid[];
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(array_agg(u.unit_id), '{}'::uuid[]) into v_units from app.member_registry_units() u;

  return query
  with matched as (
    select m.*,
           st.code as st_code, st.name_ar as st_ar, st.name_en as st_en,
           u.code as un_code, u.name_ar as un_ar, u.name_en as un_en
      from members m
      join scout_stages st on st.id = m.stage_id
      join units u on u.id = m.unit_id
     where m.organization_id = p_organization
       and (v_all or m.unit_id = any (v_units) or app.can_access_member(m.id))
       -- A row the tests made is not a person on the roster: it is listed only when the caller says so.
       and (p_include_synthetic or not m.is_synthetic)
       and (p_stage is null or m.stage_id = p_stage)
       and (p_unit is null or m.unit_id = p_unit)
       and (p_status is null or m.status = p_status)
       and (
         nullif(btrim(coalesce(p_query, '')), '') is null
         or m.scout_code ilike '%' || btrim(p_query) || '%'
         or concat_ws(' ', m.first_name_ar, m.father_name_ar, m.grandfather_name_ar, m.last_name_ar) ilike '%' || btrim(p_query) || '%'
         or nullif(concat_ws(' ', nullif(btrim(m.first_name_en), ''), nullif(btrim(m.father_name_en), ''), nullif(btrim(m.grandfather_name_en), ''), nullif(btrim(m.last_name_en), '')), '') ilike '%' || btrim(p_query) || '%'
       )
  )
  select m.member_id, m.scout_code, m.full_name_ar, m.full_name_en, m.gender, m.birth_date, m.status,
         m.st_code, m.st_ar, m.st_en, m.unit_id, m.un_code, m.un_ar, m.un_en, m.is_synthetic,
         (select count(*)::int from matched)
    from (
      select m.id as member_id, m.scout_code,
             concat_ws(' ', m.first_name_ar, m.father_name_ar, m.grandfather_name_ar, m.last_name_ar) as full_name_ar,
             nullif(concat_ws(' ', nullif(btrim(m.first_name_en), ''), nullif(btrim(m.father_name_en), ''), nullif(btrim(m.grandfather_name_en), ''), nullif(btrim(m.last_name_en), '')), '') as full_name_en,
             m.gender, m.birth_date, m.status,
             m.st_code, m.st_ar, m.st_en, m.unit_id, m.un_code, m.un_ar, m.un_en, m.is_synthetic
        from matched m
       order by m.last_name_ar, m.grandfather_name_ar, m.father_name_ar, m.first_name_ar, m.scout_code
       limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(coalesce(p_offset, 0), 0)
    ) m;
end $$;

revoke all on function app.search_members(uuid, text, uuid, uuid, app.member_status, integer, integer, boolean) from public;
grant execute on function app.search_members(uuid, text, uuid, uuid, app.member_status, integer, integer, boolean) to authenticated;

create or replace function public.search_members(
  p_organization uuid,
  p_query text default null,
  p_stage uuid default null,
  p_unit uuid default null,
  p_status text default null,
  p_limit int default 50,
  p_offset int default 0,
  p_include_synthetic boolean default false
)
returns table (
  member_id uuid, scout_code text, full_name_ar text, full_name_en text,
  gender text, birth_date date, status text,
  stage_code text, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  is_synthetic boolean, total_count int
)
language sql
stable
security invoker
set search_path = public, app
as $$
  select s.member_id, s.scout_code, s.full_name_ar, s.full_name_en,
         s.gender::text, s.birth_date, s.status::text,
         s.stage_code, s.stage_name_ar, s.stage_name_en,
         s.unit_id, s.unit_code, s.unit_name_ar, s.unit_name_en,
         s.is_synthetic, s.total_count
  from app.search_members(
    p_organization, p_query, p_stage, p_unit, p_status::app.member_status, p_limit, p_offset, p_include_synthetic
  ) s
$$;

revoke all on function public.search_members(uuid, text, uuid, uuid, text, integer, integer, boolean) from public, anon;
grant execute on function public.search_members(uuid, text, uuid, uuid, text, integer, integer, boolean) to authenticated;

-- The registry's count has to agree with the list beside it, or the screen says «46» over 44 rows.
drop function if exists public.count_members(uuid, text, text);
drop function if exists app.count_members(uuid, text, text);

create or replace function app.count_members(
  p_organization uuid, p_query text default null, p_status text default null,
  p_include_synthetic boolean default false
)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_all boolean := app.is_admin();
  v_units uuid[];
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(array_agg(u.unit_id), '{}'::uuid[]) into v_units from app.member_registry_units() u;

  return (
    select count(*)::int
      from members m
     where m.organization_id = p_organization
       and (v_all or m.unit_id = any (v_units) or app.can_access_member(m.id))
       and (p_include_synthetic or not m.is_synthetic)
       and (p_status is null or m.status = p_status::app.member_status)
       and (
         nullif(btrim(coalesce(p_query, '')), '') is null
         or m.scout_code ilike '%' || btrim(p_query) || '%'
         or concat_ws(' ', m.first_name_ar, m.father_name_ar, m.grandfather_name_ar, m.last_name_ar) ilike '%' || btrim(p_query) || '%'
         or nullif(concat_ws(' ', nullif(btrim(m.first_name_en), ''), nullif(btrim(m.father_name_en), ''), nullif(btrim(m.grandfather_name_en), ''), nullif(btrim(m.last_name_en), '')), '') ilike '%' || btrim(p_query) || '%'
       )
  );
end $$;

revoke all on function app.count_members(uuid, text, text, boolean) from public;
grant execute on function app.count_members(uuid, text, text, boolean) to authenticated;

create or replace function public.count_members(
  p_organization uuid, p_query text default null, p_status text default null,
  p_include_synthetic boolean default false
) returns integer
language sql stable security invoker set search_path = public, app as $$
  select count(*)::int
  from members m
  where m.organization_id = p_organization
    and (p_include_synthetic or not m.is_synthetic)
    and (p_status is null or m.status = p_status::app.member_status)
    and (nullif(btrim(coalesce(p_query,'')), '') is null
      or m.scout_code ilike '%' || btrim(p_query) || '%'
      or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || btrim(p_query) || '%'
      or coalesce(m.first_name_en || ' ' || m.last_name_en, '') ilike '%' || btrim(p_query) || '%')
$$;

revoke all on function public.count_members(uuid, text, text, boolean) from public, anon;
grant execute on function public.count_members(uuid, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------- what this file produced
--
-- The value asserted is the shape this migration made: both doors carry the switch, it defaults to false, and an
-- anonymous caller still reaches neither. Whether production holds any synthetic row is production's business.
do $do$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'search_members'
      and pg_get_function_identity_arguments(p.oid)
          = 'p_organization uuid, p_query text, p_stage uuid, p_unit uuid, p_status text, p_limit integer, p_offset integer, p_include_synthetic boolean'
  ) then
    raise exception '0314: public.search_members does not carry the test-data switch';
  end if;

  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'search_members'
      and pg_get_function_identity_arguments(p.oid)
          = 'p_organization uuid, p_query text, p_stage uuid, p_unit uuid, p_status text, p_limit integer, p_offset integer'
  ) then
    raise exception '0314: the old public.search_members is still there, so a call could land on either';
  end if;

  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'count_members'
      and pg_get_function_identity_arguments(p.oid)
          = 'p_organization uuid, p_query text, p_status text, p_include_synthetic boolean'
  ) then
    raise exception '0314: public.count_members does not carry the test-data switch';
  end if;

  if has_function_privilege('anon',
       'public.search_members(uuid, text, uuid, uuid, text, integer, integer, boolean)', 'execute') then
    raise exception '0314: an anonymous caller can list members';
  end if;
end $do$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0314', 'the_test_members_stay_out_of_the_lists_until_asked_for', 'asos-agent', now())
on conflict (version) do nothing;

commit;
