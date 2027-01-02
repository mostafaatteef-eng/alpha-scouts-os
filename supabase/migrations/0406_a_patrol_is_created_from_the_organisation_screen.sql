begin;

create or replace function app.create_subunit(
  p_unit uuid,
  p_code text,
  p_name_ar text,
  p_name_en text,
  p_capacity int default 8
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
  v_org uuid;
  v_type uuid;
begin
  if not app.has_permission('organization.create') then
    raise exception 'not allowed to create a patrol' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_code, '')), '') is null then
    raise exception 'a patrol needs a code' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_name_ar, '')), '') is null then
    raise exception 'a patrol needs an Arabic name' using errcode = '22023';
  end if;
  if p_capacity is null or p_capacity < 1 or p_capacity > 100 then
    raise exception 'a patrol holds between 1 and 100 scouts' using errcode = '22023';
  end if;

  select s.organization_id into v_org
    from units u
    join organizational_sections s on s.id = u.section_id
   where u.id = p_unit and u.is_active;
  if v_org is null then
    raise exception 'unknown or archived unit' using errcode = '22023';
  end if;

  select t.id into v_type
    from subunit_types t
   where t.organization_id = v_org and t.code = 'patrol'
   order by t.created_at
   limit 1;
  if v_type is null then
    raise exception 'this organisation has no patrol type' using errcode = '22023';
  end if;

  if exists (select 1 from subunits s where s.unit_id = p_unit and s.code = btrim(p_code)) then
    raise exception 'this unit already has a patrol with that code' using errcode = '22023';
  end if;

  insert into subunits (unit_id, subunit_type_id, code, name_ar, name_en, capacity, is_active, is_synthetic)
  values (
    p_unit, v_type, btrim(p_code), btrim(p_name_ar),
    coalesce(nullif(btrim(p_name_en), ''), btrim(p_name_ar)),
    p_capacity, true, false
  )
  returning id into v_id;

  perform app.audit_write('organization.subunit_created', 'subunits', v_id, 'create', 'success',
    jsonb_build_object('unit_id', p_unit, 'code', btrim(p_code), 'capacity', p_capacity), 'internal');
  return v_id;
end $$;

revoke all on function app.create_subunit(uuid, text, text, text, int) from public;
grant execute on function app.create_subunit(uuid, text, text, text, int) to authenticated;

create or replace function public.create_subunit(
  p_unit uuid,
  p_code text,
  p_name_ar text,
  p_name_en text,
  p_capacity int default 8
)
returns uuid
language sql
security invoker
set search_path = pg_catalog, public, app
as $$ select app.create_subunit(p_unit, p_code, p_name_ar, p_name_en, p_capacity) $$;

revoke all on function public.create_subunit(uuid, text, text, text, int) from public;
revoke all on function public.create_subunit(uuid, text, text, text, int) from anon, service_role;
grant execute on function public.create_subunit(uuid, text, text, text, int) to authenticated;

do $$
declare
  v_probe uuid;
  v_unit uuid;
  v_created uuid;
  v_claims text;
  v_ran boolean := false;
begin
  if to_regprocedure('app.create_subunit(uuid,text,text,text,int)') is null then
    raise exception '0406: app.create_subunit was not created';
  end if;
  if to_regprocedure('public.create_subunit(uuid,text,text,text,int)') is null then
    raise exception '0406: the public wrapper was not created';
  end if;

  select ur.user_id into v_probe from user_roles ur where ur.role_code = 'admin' order by ur.granted_at limit 1;
  select u.id into v_unit from units u where u.is_active order by u.created_at limit 1;

  if v_probe is not null and v_unit is not null then
    v_claims := nullif(current_setting('request.jwt.claims', true), '');
    perform set_config('request.jwt.claims', json_build_object('sub', v_probe::text)::text, true);
    begin
      v_created := app.create_subunit(v_unit, 'PROBE-0406', 'طليعة فحص', 'Probe patrol', 8);
      v_ran := v_created is not null;
      raise exception '0406 probe rollback' using errcode = 'P0406';
    exception
      when sqlstate 'P0406' then
        null;
    end;
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

    if not v_ran then
      raise exception '0406: create_subunit returned no id';
    end if;
    if exists (select 1 from subunits s where s.code = 'PROBE-0406') then
      raise exception '0406: the probe patrol survived its rollback';
    end if;
  else
    raise notice '0406: no administrator or no unit to probe with; the body was not executed here';
  end if;

  raise notice '0406: a patrol can be created from a unit, and the body runs';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0406', 'a_patrol_is_created_from_the_organisation_screen')
on conflict (version) do nothing;

commit;
