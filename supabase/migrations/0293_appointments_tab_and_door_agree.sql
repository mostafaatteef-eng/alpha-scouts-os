-- 0293_appointments_tab_and_door_agree.sql
-- ASOS-04-024, from Phase 04's walk of 1798550394024: `#/leader/appointments` is offered to a unit leader and answers
-- «تعذّر تحميل التعيينات» — both `list_appointments` and `list_people` refuse him with 42501, because they ask
-- `organization.view`, which a unit leader does not hold.
--
-- The defect is the disagreement, not the door. `MembersTabs` is drawn in both portals and writes
-- `to={`${base}/appointments`}` with capability `appointments`, so the shell offered a tab whose screen cannot load.
-- The area-tab rule is the one to keep: a tab whose area the account does not hold is not rendered at all.
--
-- So the capability answer changes and nothing else. `appointments` now answers what the functions ask —
-- `organization.view` (or admin) — and the tab disappears for a unit leader while the administrator keeps it. The door
-- is not widened: the appointments screen creates and ends appointments, which changes permissions, and a leader holds
-- `organization.assign` only through his own appointment (0038). A leader managing his own unit's appointments is a
-- product decision with its own permission code, not a hole in this one.
--
-- The chain stays as it is: this adds one key on top of `app.my_capabilities` exactly the way 0281 added `applications`,
-- so no earlier door function is rewritten and no rule inside it can go missing.

begin;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.my_capabilities_door_0281()
         || jsonb_build_object(
              'applications', (app.is_admin()
                               or app.has_permission('applications.view', null)
                               or app.has_permission('applications.create', null)))
         || jsonb_build_object(
              'appointments', (app.is_admin() or app.has_permission('organization.view', null)))
$$;

comment on function app.my_capabilities() is
  'The areas one account holds, for the shell. Each module may answer its own key; `appointments` answers what its two '
  'functions ask — organization.view — so the tab and the door agree (0293).';

revoke all on function app.my_capabilities() from public, anon;
grant execute on function app.my_capabilities() to authenticated;

do $$
declare
  v_src text;
begin
  select p.prosrc into v_src from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'my_capabilities';

  if v_src is null then raise exception 'app.my_capabilities does not exist after 0293'; end if;
  if v_src not like '%appointments%' or v_src not like '%organization.view%' then
    raise exception 'my_capabilities does not answer appointments on organization.view';
  end if;
  if v_src not like '%my_capabilities_door_0281%' then
    raise exception 'my_capabilities no longer reads the door chain 0281 left';
  end if;
  raise notice 'my_capabilities: appointments answers organization.view, the chain is intact';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0293', 'appointments_tab_and_door_agree')
on conflict (version) do nothing;

commit;
