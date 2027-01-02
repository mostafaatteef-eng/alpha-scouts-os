-- 0374 — the catalogue loses the archive that never had an action.
--
-- The owner's decision, 2 January 2027, on the last permission that no role held: `applications.archive`. Measured
-- before this file, on production: the catalogue held 142 permissions, admin 141, group_founder 141, and the single
-- one missing from both was `applications.archive`.
--
-- Where it came from: 0281 published five permissions for the admission module and then granted the administrator four
-- of them, leaving `applications.archive` out of the grant list without a reason written anywhere — the comment there
-- explains only why a unit leader gets nothing. So it was an omission in a list, not a rule.
--
-- Why it goes rather than gets granted: the action behind it does not exist. `app.admission_capabilities()` returned an
-- `archive` flag, the client reads it into `AdmissionCapabilities.archive`, and nothing in the product archives an
-- application — no function, no RPC, no button (`src/app/pages/Admission*.tsx` never reads the flag). A permission that
-- promises an action nothing implements is the shape 0370 and 0371 removed 108 of; this is the last one.
--
-- The capability answer changes with it: a flag whose permission no longer exists would still be true for an
-- administrator through `is_admin()`, and a screen that ever grows an archive button would then show it dead. The key
-- is removed from the answer, so the client's field is false for everybody and any future button stays hidden until an
-- action exists and a permission is published for it.

begin;

create or replace function app.admission_capabilities()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'view',    app.can_view_admissions(),
    'create',  (app.is_admin() or app.has_permission('applications.create', null)),
    'decide',  app.can_review_admissions()
  );
end $$;

revoke all on function app.admission_capabilities() from public;
grant execute on function app.admission_capabilities() to authenticated;

comment on function app.admission_capabilities() is
  'What the admission screen may offer: view, create, decide (0281). The archive flag went with the permission in 0374, '
  'because no action stood behind it.';

-- ---------------------------------------------------------------- the removal, with its arithmetic
do $$
declare
  v_codes text[] := array['applications.archive'];
  v_before int;
  v_after int;
  v_grants int;
  v_answer jsonb;
  v_claims text;
  v_admin uuid;
begin
  select count(*) into v_before from permissions;

  if not exists (select 1 from permissions where code = 'applications.archive') then
    raise exception '0374: applications.archive is not in the catalogue; this file assumed it was' using errcode = '55000';
  end if;

  select count(*) into v_grants from emergency_access_grants where permission_code = any (v_codes);
  if v_grants > 0 then
    raise exception '0374: % emergency access grant(s) name the permission this file removes', v_grants using errcode = '55000';
  end if;

  delete from permissions where code = any (v_codes);

  select count(*) into v_after from permissions;
  if v_after <> v_before - 1 then
    raise exception '0374: removed % of 1, leaving % instead of %', v_before - v_after, v_after, v_before - 1 using errcode = '55000';
  end if;
  if exists (select 1 from permissions where code = any (v_codes)) then
    raise exception '0374: the permission is still in the catalogue' using errcode = '55000';
  end if;
  if exists (select 1 from role_permissions where permission_code = any (v_codes)) then
    raise exception '0374: a role still carries the permission this file removed' using errcode = '55000';
  end if;

  -- The capability answer, executed rather than read: an administrator must no longer be offered an archive.
  select ur.user_id into v_admin from user_roles ur where ur.role_code in ('admin', 'group_founder') order by ur.granted_at limit 1;
  if v_admin is not null then
    v_claims := nullif(current_setting('request.jwt.claims', true), '');
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_admin::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v_answer := app.admission_capabilities();
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    if v_answer ? 'archive' then
      raise exception '0374: the admission screen still offers archive after the permission went (%)', v_answer;
    end if;
    if not (v_answer ? 'view') then
      raise exception '0374: the admission screen lost its other capabilities (%)', v_answer;
    end if;
  end if;

  raise notice '0374: applications.archive removed; % permissions left in the catalogue', v_after;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0374', 'the_catalogue_loses_the_archive_without_an_action', 'asos-agent')
on conflict (version) do nothing;

commit;
