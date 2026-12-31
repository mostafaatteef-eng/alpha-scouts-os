-- 0340_the_assistant_carries_the_unit_leaders_grants.sql — the owner's correction, 31 Dec 2026.
--
-- 0339 gave مساعد قائد الفرقة the unit leader's `.view` permissions only, on the owner's earlier words («يشوف زي قائد
-- الفرقة … من غير اعتماد ولا حذف»). He then said «ايوة» to the assistant holding the unit leader's set **بالحرف** —
-- so this file makes the two sets equal, and the approval stays out of both hands because `activities.approve` is not
-- in the unit leader's set either (it is held by `admin` and `gsl` only).
--
-- Written as a set difference rather than a list: whatever `unit_leader` holds today, the assistant holds, and the
-- assertion below fails if the two sets differ by a single code.

begin;

insert into public.role_permissions (role_code, permission_code)
select 'assistant_unit_leader', permission_code
  from public.role_permissions
 where role_code = 'unit_leader'
on conflict do nothing;

do $$
declare v_l4 int; v_l5 int; v_only4 int; v_only5 int;
begin
  select count(*) into v_l4 from public.role_permissions where role_code = 'unit_leader';
  select count(*) into v_l5 from public.role_permissions where role_code = 'assistant_unit_leader';
  select count(*) into v_only4 from public.role_permissions rp
    where rp.role_code = 'unit_leader'
      and not exists (select 1 from public.role_permissions x where x.role_code = 'assistant_unit_leader' and x.permission_code = rp.permission_code);
  select count(*) into v_only5 from public.role_permissions rp
    where rp.role_code = 'assistant_unit_leader'
      and not exists (select 1 from public.role_permissions x where x.role_code = 'unit_leader' and x.permission_code = rp.permission_code);

  if v_only4 <> 0 or v_only5 <> 0 or v_l4 <> v_l5 then
    raise exception 'the two levels are not equal: L4 %, L5 %, only in L4 %, only in L5 %', v_l4, v_l5, v_only4, v_only5
      using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0340', 'assistant_equals_unit_leader', 'asos-agent')
on conflict (version) do nothing;

commit;
