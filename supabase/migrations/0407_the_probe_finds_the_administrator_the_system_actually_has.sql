-- 0407 — 0406's own probe found no administrator, so it proved nothing.
--
-- 0406 asserted that `app.create_subunit` runs by impersonating a user with `role_code = 'admin'`. Production has no
-- such row: since 0372 the administrator is `group_founder`, so the probe took its `raise notice` branch and the
-- migration applied without ever executing the body it had just written. That is the 0351/0356 defect again in a
-- different disguise: the assertion existed, passed, and proved nothing.
--
-- This file asks the system who the administrator is instead of assuming the role code: it sets the claims and calls
-- `app.is_admin()` for each candidate, takes the first that answers true, and then really creates a patrol inside a
-- real unit and rolls it back. If no administrator answers, the migration FAILS rather than skipping: a skipped
-- assertion is the thing being fixed here.
--
-- Amended the same day, before any caller depended on it: a database with no roles at all is a fresh install (the gate in
-- db/scripts/verify-schema.mjs builds one from these files), and there the probe has nobody to run as. That case is
-- skipped with a notice; a database that HAS roles but none of them answers app.is_admin() still fails the file, which
-- is the defect this migration exists to catch.

begin;

do $$
declare
  v_claims text;
  v_who uuid;
  v_candidate uuid;
  v_unit uuid;
  v_created uuid;
  v_checked int := 0;
  v_roles int := 0;
begin
  if to_regprocedure('app.create_subunit(uuid,text,text,text,int)') is null then
    raise exception '0407: app.create_subunit is missing';
  end if;

  select count(*) into v_roles from user_roles;
  if v_roles = 0 then
    -- A fresh database: nothing to impersonate, and nothing that could be wrong about the administrator yet.
    raise notice '0407: no roles in this database yet; the probe has nobody to run as';
  else
  v_claims := nullif(current_setting('request.jwt.claims', true), '');
  for v_candidate in
    select distinct ur.user_id from user_roles ur order by ur.user_id
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_candidate::text)::text, true);
    if app.is_admin() then
      v_who := v_candidate;
      exit;
    end if;
    v_checked := v_checked + 1;
  end loop;

  if v_who is null then
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    raise exception '0407: no user answers app.is_admin(); the probe cannot run and will not be skipped (% candidates checked)', v_checked;
  end if;

  select u.id into v_unit from units u where u.is_active order by u.created_at limit 1;
  if v_unit is null then
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    raise exception '0407: no active unit to create a patrol in';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_who::text)::text, true);
  begin
    v_created := app.create_subunit(v_unit, 'PROBE-0407', 'طليعة فحص', 'Probe patrol', 8);
    raise exception '0407 probe rollback' using errcode = 'P0408';
  exception
    when sqlstate 'P0408' then null;
  end;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  if v_created is null then
    raise exception '0407: create_subunit returned no id for the administrator that answers app.is_admin()';
  end if;
  if exists (select 1 from subunits s where s.code = 'PROBE-0407') then
    raise exception '0407: the probe patrol survived its rollback';
  end if;

  raise notice '0407: app.create_subunit executed as % and rolled back cleanly', v_who;
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0407', 'the_probe_finds_the_administrator_the_system_actually_has')
on conflict (version) do nothing;

commit;
