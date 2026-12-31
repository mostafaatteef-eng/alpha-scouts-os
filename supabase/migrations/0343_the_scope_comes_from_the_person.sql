-- 0343_the_scope_comes_from_the_person.sql — one way to ask "which units may this person see for this permission".
--
-- Measured on 2026-12-31: `app.report_run`, `app.attendance_rates`, `app.unit_distribution`, `app.consent_register`,
-- `app.activity_roster` and `app.camp_detail` all gate on `has_permission(<perm>, null)` — "in any scope" — and then
-- take the scope from the caller: a unit filter the client chooses, or an id the client passes. A holder restricted to
-- one unit read the whole organisation's attendance, arrears, consents and rosters.
--
-- The repair is one predicate used everywhere: the scope comes from the person, the client's filter intersects it, and
-- a row that belongs to no unit is shown only to someone whose permission reaches the whole organisation. These three
-- functions are that predicate; the reads follow in the next migration.

begin;

/** The units this person's permission covers. Empty when it covers none. */
create or replace function app.permitted_unit_ids(p_permission text)
returns setof uuid
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select u.unit_id from app.my_permitted_units(array[p_permission]) u
$$;

revoke all on function app.permitted_unit_ids(text) from public;
grant execute on function app.permitted_unit_ids(text) to authenticated;

/** Whether the permission reaches the whole organisation (an organisation-scope grant, or the administrator). */
create or replace function app.scope_reaches_organisation(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin() or exists (
    select 1 from app.my_permission_scopes() s
     where s.permission_code = p_permission and s.scope_type = 'organization')
$$;

revoke all on function app.scope_reaches_organisation(text) from public;
grant execute on function app.scope_reaches_organisation(text) to authenticated;

/**
 * May this person see a row that belongs to `p_unit`?
 *
 * A row with no unit — a member not yet placed in a unit, an activity that belongs to the group rather than a unit —
 * belongs to nobody in particular, so it is shown only to the person whose permission covers the organisation. That is
 * the owner's rule of 2026-12-31: not dropped from the organisation's own screen, never shown to a restricted one.
 */
create or replace function app.scope_allows_unit(p_permission text, p_unit uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select case
           when p_unit is null then app.scope_reaches_organisation(p_permission)
           else p_unit in (select app.permitted_unit_ids(p_permission))
         end
$$;

revoke all on function app.scope_allows_unit(text, uuid) from public;
grant execute on function app.scope_allows_unit(text, uuid) to authenticated;

/** The same question as a set, for a read that filters a table: `where m.unit_id in (select * from app.scope_units(..))`. */
create or replace function app.scope_units(p_permission text)
returns table (unit_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.permitted_unit_ids(p_permission)
$$;

revoke all on function app.scope_units(text) from public;
grant execute on function app.scope_units(text) to authenticated;

do $$
declare v_n int;
begin
  if to_regprocedure('app.permitted_unit_ids(text)') is null
     or to_regprocedure('app.scope_reaches_organisation(text)') is null
     or to_regprocedure('app.scope_allows_unit(text,uuid)') is null
     or to_regprocedure('app.scope_units(text)') is null then
    raise exception 'one of the four scope functions is missing' using errcode = '55000';
  end if;
  select count(*) into v_n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname in ('permitted_unit_ids','scope_reaches_organisation','scope_allows_unit','scope_units')
     and p.prosecdef;
  if v_n <> 4 then
    raise exception 'the scope functions are not all security definer: %', v_n using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0343', 'scope_comes_from_the_person', 'asos-agent')
on conflict (version) do nothing;

commit;
