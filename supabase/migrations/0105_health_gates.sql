-- 0105_health_gates.sql — M17: who may read a health record, who may write one, and what the screens are told.
--
-- 0083 left one gate, `app.can_touch_health(member)`, which asked for the **safety role** and for `can_access_member`.
-- Two things were wrong with that as the module's only door:
--
--   * a role is not a permission. The catalogue has carried `health.view`, `.create`, `.update` and `.manage` since
--     0012, and `0039` grants them to the safety role — but a permission the owner later gives to a leader, a
--     delegate, an override or an appointment had no effect, because the function never asked the catalogue;
--   * `can_access_member` answers "is this member in my unit", which is the wrong question for the officer who holds
--     health at organisation scope and is exactly the person the register exists for.
--
-- So the gates now read the permission catalogue, scoped to the member's own unit: `has_permission('health.view',
-- <the member's unit>)` is true for an organisation-wide grant and for a grant on that unit, and false for a grant on
-- another unit. That is the same expression the rest of the product uses (0059, AGENTS.md §10: `is_admin() or
-- has_permission(...)`), so a code no role holds can never be the only way in, and the administrator is never locked
-- out of the register.
--
-- `can_touch_health` keeps its name and its meaning for the table policies 0009 wrote: it is the read gate. The write
-- gate is its own function, because "may read a child's allergies" and "may change them" are not the same authority and
-- the module needs both answers separately.
--
-- Idempotent: `create or replace` and guarded policy drops.

-- ---------------------------------------------------------------- the read gate

create or replace function app.can_read_health(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin()
      or app.has_permission('health.view',   (select m.unit_id from public.members m where m.id = p_member))
      or app.has_permission('health.update', (select m.unit_id from public.members m where m.id = p_member))
      or app.has_permission('health.manage', (select m.unit_id from public.members m where m.id = p_member))
$$;

revoke all on function app.can_read_health(uuid) from public;
grant execute on function app.can_read_health(uuid) to authenticated;

-- ---------------------------------------------------------------- the write gate

create or replace function app.can_write_health(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin()
      or app.has_permission('health.update', (select m.unit_id from public.members m where m.id = p_member))
      or app.has_permission('health.manage', (select m.unit_id from public.members m where m.id = p_member))
$$;

revoke all on function app.can_write_health(uuid) from public;
grant execute on function app.can_write_health(uuid) to authenticated;

-- ---------------------------------------------------------------- the reporting gate
--
-- The owner's decision of 2026-12-27 separates two authorities this module had run together:
--
--   * **recording an incident** — «حصلت إصابة، وده اللي عملناه» — belongs to the leader who is with the unit when it
--     happens, at that member's unit: `health.create`;
--   * **reading and writing the medical record** belongs to the safety officer: `health.view` / `health.update`.
--
-- So `health.create` is in this gate and in neither of the two above. A unit leader holding it records what happened and
-- still cannot open a child's allergies; the officer reads and manages the file. That split is why there are three
-- functions and not one.
--
-- Note for the owner: the `leader` role template does not hold `health.create` today (0012 granted health only to
-- `safety`). The gate is ready for the grant; the grant itself is the owner's decision, not a migration's.

create or replace function app.can_report_incident(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin()
      or app.has_permission('health.create', (select m.unit_id from public.members m where m.id = p_member))
      or app.has_permission('health.update', (select m.unit_id from public.members m where m.id = p_member))
      or app.has_permission('health.manage', (select m.unit_id from public.members m where m.id = p_member))
$$;

revoke all on function app.can_report_incident(uuid) from public;
grant execute on function app.can_report_incident(uuid) to authenticated;

-- ---------------------------------------------------------------- 0083's gate, now the read gate
--
-- The name is kept because 0009's `health_read` policy and 0083's functions call it. Its body changes: the safety role
-- is no longer the answer, the permission is.

create or replace function app.can_touch_health(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.can_read_health(p_member)
$$;

revoke all on function app.can_touch_health(uuid) from public;
grant execute on function app.can_touch_health(uuid) to authenticated;

-- ---------------------------------------------------------------- the policies, rebuilt on the new gates
--
-- 0009 wrote `health_write` as `for all` on the read gate, which made "may read" and "may change" one question. Both
-- policies are dropped and written again: read on the read gate, write on the write gate. A client still cannot read
-- the columns usefully — they are ciphertext — but the boundary now says what it means.

drop policy if exists health_read on member_health;
create policy health_read on member_health for select to authenticated
  using (app.can_read_health(member_id));

drop policy if exists health_write on member_health;
create policy health_write on member_health for all to authenticated
  using (app.can_write_health(member_id)) with check (app.can_write_health(member_id));

-- The register's own table: readable through the policy so that a future report function cannot be the only reader,
-- and only for a member the caller may read. Writes have no policy at all — the definer function in 0107 is the only
-- way a row is created, so the ciphertext is never produced by a client.
drop policy if exists health_incidents_read on health_incidents;
create policy health_incidents_read on health_incidents for select to authenticated
  using (app.can_report_incident(member_id) or app.can_read_health(member_id));

-- ---------------------------------------------------------------- what the screens are told
--
-- The health area answers for itself, the way the store does (0067): the two questions its screens ask, named for the
-- action rather than for a permission code, so the day the rule changes it changes here and no screen is edited.

create or replace function app.health_capabilities()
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
    -- read a member's medical record
    'view',   (app.is_admin()
               or app.has_permission('health.view', null)
               or app.has_permission('health.update', null)
               or app.has_permission('health.manage', null)),
    -- write a member's medical record
    'write',  (app.is_admin()
               or app.has_permission('health.update', null)
               or app.has_permission('health.manage', null)),
    -- record an incident, and read the register of the members this account may reach
    'report', (app.is_admin()
               or app.has_permission('health.create', null)
               or app.has_permission('health.update', null)
               or app.has_permission('health.manage', null))
  );
end $$;

revoke all on function app.health_capabilities() from public;
grant execute on function app.health_capabilities() to authenticated;

create or replace function public.health_capabilities()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.health_capabilities()
$$;

revoke all on function public.health_capabilities() from public, anon;
grant execute on function public.health_capabilities() to authenticated;
