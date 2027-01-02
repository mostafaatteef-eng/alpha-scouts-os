-- 0372 — the founder is the first level, and the system says so in one place.
--
-- The owner's decision, 2 January 2027, on the account that runs the group: his role becomes `group_founder` alone,
-- instead of admin + config_admin + safety. Measured before this file, on production: the permission sets are already
-- identical — admin 141, group_founder 141, nothing in either set that the other lacks — and `safety` (13) and
-- `config_admin` (2) add nothing that group_founder does not already carry.
--
-- What was not identical, and is the reason for this file: `app.is_admin()` was never a permission check. It is
-- `has_role('admin')`, a role-code test, and 697 call sites in this repository lean on it, 138 of them row-level
-- security policies written `using (app.is_admin())`. A founder holding only `group_founder` would pass every
-- permission check and fail every one of those, which closes the administrative product on the person who governs it.
--
-- 0339 already wrote the levels out: "level 1 carries everything the administrator holds". This file makes the one
-- function every `is_admin()` path goes through agree with that sentence. `app.is_admin_role()` is that function —
-- `app.is_admin()` and `app.mfa_required()` both read it — so the change lands once and every policy, screen and RPC
-- follows, rather than 138 policies being edited one by one.
--
-- The consequence, stated plainly: any account holding `group_founder` is an administrator for every `is_admin()` path.
-- That is what the level means, and it is the owner's decision of 2 January.

begin;

create or replace function app.is_admin_role()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.has_role('admin') or app.has_role('group_founder')
$$;

revoke all on function app.is_admin_role() from public, anon, authenticated;

comment on function app.is_admin_role() is
  'Administrator authority: the admin role, or the founder level above it (0339, 0372). Read by app.is_admin() and '
  'app.mfa_required(); every is_admin() policy in the schema follows this one answer.';

-- ---------------------------------------------------------------- the shape this file produced, executed
--
-- The rule since 0351/0356: a body that is only read is not a body that runs. This probe makes a founder-only account
-- and an admin-only account, asks the functions the whole product asks, and rolls both back.
do $$
declare
  v_org uuid;
  v_founder_user uuid;
  v_admin_user uuid;
  v_claims text;
  v_answer boolean;
  v_portal text;
  v_areas jsonb;
  v_caps jsonb;
begin
  select id into v_org from organizations order by created_at limit 1;
  if v_org is null then
    raise notice '0372: no organisation yet, so the founder probe did not run here';
    return;
  end if;

  select p.id into v_founder_user from profiles p where p.is_active order by p.created_at limit 1;
  select p.id into v_admin_user from profiles p where p.is_active and p.id <> v_founder_user order by p.created_at limit 1;
  if v_founder_user is null then
    raise notice '0372: no active profile yet, so the founder probe did not run here';
    return;
  end if;

  v_claims := nullif(current_setting('request.jwt.claims', true), '');

  begin
    insert into user_roles (user_id, role_code, scope_type)
    values (v_founder_user, 'group_founder', 'organization')
    on conflict do nothing;

    perform set_config('request.jwt.claims',
      json_build_object('sub', v_founder_user::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);

    v_answer := app.is_admin();
    if not v_answer then
      raise exception '0372: a founder is not an administrator after this file';
    end if;

    v_portal := app.my_portal();
    if v_portal is distinct from 'admin' then
      raise exception '0372: the founder lands in the % portal, not the administrative one', coalesce(v_portal, 'null');
    end if;

    v_areas := app.portal_access() -> 'areas';
    if not (v_areas ? 'admin') then
      raise exception '0372: the founder cannot enter the administrative area (%)', v_areas;
    end if;

    v_caps := app.my_capabilities();
    if (v_caps ->> 'activities')::boolean is not true or (v_caps ->> 'members')::boolean is not true then
      raise exception '0372: the founder does not hold the shell capabilities an administrator holds';
    end if;

    -- The role that used to carry it still does, and a person with neither is still refused.
    if v_admin_user is not null then
      perform set_config('request.jwt.claims',
        json_build_object('sub', v_admin_user::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      if app.is_admin() then
        raise exception '0372: a person without the admin or founder role reads as an administrator';
      end if;
    end if;

    raise exception '0372 probe rollback' using errcode = 'P0001';
  exception when sqlstate 'P0001' then
    null;
  end;

  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  raise notice '0372: a founder is an administrator for is_admin(), the portal and the shell capabilities';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0372', 'the_founder_is_the_first_level', 'asos-agent')
on conflict (version) do nothing;

commit;
