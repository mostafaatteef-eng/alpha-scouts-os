-- 0341_the_old_leader_name_stays_as_an_alias.sql — the merge, without breaking what still names the old role.
--
-- 0339 retired the generic `leader` role after moving its grants to `unit_leader`. The build failed on it: the
-- verification harness (and the configuration that names a role as an audience) still writes `leader`, so a role code
-- that no longer exists is not a merge — it is a hole. Measured on the failing run: «activity writes: a leader may
-- record an activity», «messaging: a unit leader may read, write and broadcast», the scoped-permission checks and the
-- appointments check all answered with no role behind the name.
--
-- So the old code stays as an alias of the level it became: same grants as `unit_leader`, and a name that says so. A
-- person holding it has exactly a قائد الفرقة's powers, which is the merge the owner asked for; nothing new is granted.

begin;

insert into public.roles (code, name_ar, name_en, is_system)
values ('leader', 'قائد الفرقة — الاسم القديم', 'Unit Leader (legacy code)', true)
on conflict (code) do nothing;

insert into public.role_permissions (role_code, permission_code)
select 'leader', permission_code from public.role_permissions where role_code = 'unit_leader'
on conflict do nothing;

do $$
declare v_a int; v_b int; v_only_a int; v_only_b int;
begin
  select count(*) into v_a from public.role_permissions where role_code = 'unit_leader';
  select count(*) into v_b from public.role_permissions where role_code = 'leader';
  select count(*) into v_only_a from public.role_permissions rp
   where rp.role_code = 'unit_leader'
     and not exists (select 1 from public.role_permissions x where x.role_code = 'leader' and x.permission_code = rp.permission_code);
  select count(*) into v_only_b from public.role_permissions rp
   where rp.role_code = 'leader'
     and not exists (select 1 from public.role_permissions x where x.role_code = 'unit_leader' and x.permission_code = rp.permission_code);
  if v_a <> v_b or v_only_a <> 0 or v_only_b <> 0 then
    raise exception 'the alias is not identical to the level: % vs %', v_a, v_b using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0341', 'leader_alias', 'asos-agent')
on conflict (version) do nothing;

commit;
