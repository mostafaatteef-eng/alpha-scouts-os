-- 0398 — the appointments tab answers the door 0349 opened.
--
-- 0349 widened `app.list_appointments` and `app.list_people` so a caller holding `organization.assign` in a unit reads
-- the appointments and the people of that unit. Nothing could reach it: 0293 had made the shell's `appointments` key
-- answer `organization.view`, so a unit leader saw no tab, and typing the address was refused by the router's gate
-- before the widened functions were ever called. 0349 was written for exactly this role and no role could reach it.
--
-- The fix is the seam, not the door: `appointments` answers what the two functions ask — organization.view anywhere, or
-- organization.assign in any unit. The read helpers already expand a scope to its units (`app.my_permitted_units`), so
-- the seam asks the same helper instead of re-deriving the rule, and a leader with a post in one unit sees the tab and
-- the appointments of that unit and no other.
--
-- The old function is kept under its own name and the new one is the chain's next link, so nothing earlier is rewritten.

begin;

alter function app.my_capabilities() rename to my_capabilities_before_0398;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.my_capabilities_before_0398()
         || jsonb_build_object(
              'appointments', (app.is_admin()
                               or app.has_permission('organization.view', null)
                               or exists (select 1 from app.my_permitted_units(array['organization.assign']))))
$$;

comment on function app.my_capabilities() is
  'The areas one account holds, for the shell. `appointments` answers what its two functions ask (0349): '
  'organization.view anywhere, or organization.assign in a unit (0398).';

revoke all on function app.my_capabilities() from public, anon;
grant execute on function app.my_capabilities() to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0398', 'a_unit_leader_reaches_his_units_appointments', 'asos-agent')
on conflict (version) do nothing;

commit;
