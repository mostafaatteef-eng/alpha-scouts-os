-- 0082_leader_grants.sql — four decisions from the owner's review of the roles against «the system is for leaders».
--
-- The review found that the product's own rule was contradicted by its role templates: the group scout leader and the
-- membership commissioner could not register a member at all, and the programme commissioner could not see the
-- calendar they schedule into. Those are not design choices, they are grants that were never made.
--
--   1. `members.create` for `gsl`, `dgsl` and `membership` — the three roles that run the membership file. The "new
--      member" tab and the import both read this capability (`membersCreate`), so both were hidden from them.
--   2. `calendar.view` for `programme` — the role that plans the programme reads the calendar it plans into.
--   3. `membership` keeps the role and loses the half of its name that read like clerical work: «مفوض العضوية» only.
--   4. `activity_lead` stays as a limited delegation on one activity (attendance only), not a role — nothing changes
--      for it here, and it gains no calendar.
--
-- Also here, because both are dead weight the owner asked to clear:
--   5. `app.my_capabilities()` stops answering the dead `applications` key. 0077 removed the feature and 0076 is
--      applied, so the key cannot be dropped in place; a wrapper subtracts it and leaves every other key alone.
--   6. The two governance tabs (`configuration.view` → «حقول النشاط», `workflow.view` → «مسار النشاط») are held by no
--      functional role. If one ever does, this migration removes it: they are the administrator's publishing surface,
--      not a leader's daily work.
--
-- Nothing here drops a table or a row of business data. The only delete is on role grants, scoped to those two codes.

-- ---------------------------------------------------------------- 1. who may register a member

insert into role_permissions (role_code, permission_code)
select r.code, 'members.create'
  from (values ('gsl'), ('dgsl'), ('membership')) as r(code)
 where exists (select 1 from roles ro where ro.code = r.code)
   and exists (select 1 from permissions p where p.code = 'members.create')
on conflict do nothing;

-- ---------------------------------------------------------------- 2. the programme reads the calendar

insert into role_permissions (role_code, permission_code)
select 'programme', 'calendar.view'
 where exists (select 1 from roles ro where ro.code = 'programme')
   and exists (select 1 from permissions p where p.code = 'calendar.view')
on conflict do nothing;

-- ---------------------------------------------------------------- 3. the role's name

update roles
   set name_ar = 'مفوض العضوية'
 where code = 'membership'
   and name_ar = 'مفوض العضوية والشؤون الإدارية';

-- ---------------------------------------------------------------- 4. the capabilities answer, without the dead key
--
-- A wrapper, not a replacement body. Another migration (0081, the programme portal) widens the same function with a
-- rename-and-append, and a fixed body here would silently delete whatever it added — the answer would depend on which
-- migration ran last. The wrapper subtracts exactly one key from whatever the function answers, so every other key
-- survives no matter who added it or when.

do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'app' and p.proname = 'my_capabilities_pre0082') then
    -- Re-run: the base is already renamed, so only the wrapper is rebuilt.
    drop function if exists app.my_capabilities();
  else
    alter function app.my_capabilities() rename to my_capabilities_pre0082;
  end if;
end $$;

create function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$ select app.my_capabilities_pre0082() - 'applications' $$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;
-- The base answers for the wrapper, never for a client.
revoke all on function app.my_capabilities_pre0082() from public, anon, authenticated;

-- ---------------------------------------------------------------- 5. the governance tabs are the administrator's

do $$
declare
  v_removed text;
begin
  select string_agg(rp.role_code || ':' || rp.permission_code, ', ')
    into v_removed
  from role_permissions rp
  where rp.permission_code in ('configuration.view', 'workflow.view')
    and rp.role_code <> 'admin';

  if v_removed is not null then
    delete from role_permissions
     where permission_code in ('configuration.view', 'workflow.view')
       and role_code <> 'admin';
    raise notice '0082: removed governance grants from functional roles: %', v_removed;
  end if;
end $$;
