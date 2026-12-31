-- 0339_the_five_levels_of_the_group.sql — the owner's structure, in the roles the system already has.
--
-- The owner's decision, 31 Dec 2026, after the Phase 04 gate and the question «مين له حق فتح التسجيل»:
--
--   مؤسس المجموعة → قائد المجموعات → قائد المجموعة الكشفية / قائدة المجموعة الإرشادية → قائد الفرقة →
--   مساعد قائد الفرقة
--
-- Each level carries everything the level below carries. `app.has_permission` reads `role_permissions` through
-- `user_roles` and has no inheritance of its own (0011/0034), so the inheritance is written out here as the union of
-- the grants below it. A role that inherits silently would be a promise the database does not keep.
--
-- What was already there, measured on production before this file:
--   * `gsl` (قائد المجموعة الكشفية, 54) and `unit_leader` (قائد الفريق الكشفي, 12) are levels 3 and 4 already;
--   * `leader` (قائد, 28) is the generic staff role and is the same level as a unit leader — the owner's answer was
--     that it becomes «قائد الفرقة», so its grants move to `unit_leader` and the role goes. No account holds it;
--   * `dgsl` (نائب قائد المجموعة) stays a functional post, not a sixth level (the owner's answer, 31 Dec).
--
-- The assistant sees what the unit leader sees and nothing that writes: every `.view` permission of level 4, no
-- create/update/manage/approve/delete. That is the owner's words: «يشوف زي قائد الفرقة … من غير اعتماد ولا حذف».

begin;

-- ---------------------------------------------------------------- the five names
insert into public.roles (code, name_ar, name_en, is_system) values
  ('group_founder',         'مؤسس المجموعة',                              'Group Founder',         true),
  ('groups_leader',         'قائد المجموعات',                              'Groups Leader',         true),
  ('assistant_unit_leader', 'مساعد قائد الفرقة',                           'Assistant Unit Leader', true)
on conflict (code) do nothing;

update public.roles set name_ar = 'قائد المجموعة الكشفية / قائدة المجموعة الإرشادية' where code = 'gsl';
update public.roles set name_ar = 'قائد الفرقة' where code = 'unit_leader';

-- ---------------------------------------------------------------- `leader` is level 4, not a second role
do $$
declare v_accounts int;
begin
  select count(*) into v_accounts from public.user_roles where role_code = 'leader';
  if v_accounts > 0 then
    raise exception 'the generic leader role still has % account(s); move them to unit_leader before retiring it', v_accounts
      using errcode = '55000';
  end if;

  insert into public.role_permissions (role_code, permission_code)
  select 'unit_leader', permission_code from public.role_permissions where role_code = 'leader'
  on conflict do nothing;

  delete from public.role_permissions where role_code = 'leader';
  delete from public.roles where code = 'leader';
end $$;

-- ---------------------------------------------------------------- the inheritance, written out
-- Level 5: read-only mirror of level 4.
insert into public.role_permissions (role_code, permission_code)
select 'assistant_unit_leader', permission_code
  from public.role_permissions
 where role_code = 'unit_leader' and permission_code like '%.view'
on conflict do nothing;

-- Level 3: level 4 and everything under it.
insert into public.role_permissions (role_code, permission_code)
select 'gsl', permission_code
  from public.role_permissions
 where role_code in ('unit_leader', 'assistant_unit_leader')
on conflict do nothing;

-- Level 2: level 3, plus the deputy's functional grants (he keeps his own role, not a level).
insert into public.role_permissions (role_code, permission_code)
select 'groups_leader', permission_code
  from public.role_permissions
 where role_code in ('gsl', 'assistant_unit_leader', 'unit_leader', 'dgsl')
on conflict do nothing;

-- Level 1: everything the administrator holds.
insert into public.role_permissions (role_code, permission_code)
select 'group_founder', permission_code
  from public.role_permissions
 where role_code = 'admin'
on conflict do nothing;

-- ---------------------------------------------------------------- what this file produced
do $$
declare
  v_l1 int; v_l2 int; v_l3 int; v_l4 int; v_l5 int; v_leak int;
begin
  select count(*) into v_l1 from public.role_permissions where role_code = 'group_founder';
  select count(*) into v_l2 from public.role_permissions where role_code = 'groups_leader';
  select count(*) into v_l3 from public.role_permissions where role_code = 'gsl';
  select count(*) into v_l4 from public.role_permissions where role_code = 'unit_leader';
  select count(*) into v_l5 from public.role_permissions where role_code = 'assistant_unit_leader';

  if v_l5 = 0 then raise exception 'the assistant level came out empty' using errcode = '55000'; end if;
  if v_l4 <= v_l5 or v_l3 <= v_l4 or v_l2 <= v_l3 or v_l1 < v_l2 then
    raise exception 'the levels do not grow upwards: % % % % %', v_l1, v_l2, v_l3, v_l4, v_l5 using errcode = '55000';
  end if;

  -- the assistant never writes
  select count(*) into v_leak
    from public.role_permissions
   where role_code = 'assistant_unit_leader' and permission_code not like '%.view';
  if v_leak > 0 then
    raise exception 'the assistant level carries % non-read permission(s)', v_leak using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0339', 'five_levels', 'asos-agent')
on conflict (version) do nothing;

commit;
