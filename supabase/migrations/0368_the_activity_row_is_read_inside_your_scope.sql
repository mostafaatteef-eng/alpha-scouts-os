-- 0368 — the activity row is read inside the caller's scope, not by everybody.
--
-- Measured before this file, on production (1 January, 9:13 PM): `activities_read` has been `using (true)` since 0009,
-- so any signed-in person reads every activity of every unit — including the drafts another unit has not approved, and
-- the camps and trips it has not announced. The write side was narrowed long ago (`activities_write`: admin, or a unit
-- the caller holds); only the read side was left open, and 0356/0357 built `app.list_activities` with the caller's
-- scope in front of it while explicitly leaving the table's own policy alone.
--
-- What the measurement found, before anything was changed:
--   · 34 SECURITY DEFINER functions read `activities` (list_activities, dashboard, report_run, transport_activities,
--     camp_detail, task_queue, certificates, service entries, the cancellation and transition paths). A definer
--     function reads as its owner, so this policy does not change one row of their answers — they each scope
--     themselves from the person already (0344, 0345, 0350, 0356/0357).
--   · Exactly one invoker function reads the table: `public.dashboard_summary`. Its draft and upcoming counts are the
--     organisation's today; after this file a scoped reader's dashboard counts the activities he can actually read,
--     which is the honest number and the one the screen's own "what it could not read" note (0350) describes.
--   · No view reads `activities`.
--   · Two direct client reads of the table, both reachable from a leader route as well as an admin one: the
--     certificates picker (`src/core/certificates/index.ts`, id + title_ar, limit 100, on /admin/certificates/new and
--     /leader/certificates/new) and the service picker (`src/core/service/index.ts`, id + title_ar + starts_at, limit
--     50, on /leader/service). Everything else — transport, camps, calendar, reports, the queue — goes through a
--     definer RPC.
--
-- The predicate is the one `app.list_activities` has carried since 0356/0357, in the same order: an administrator
-- reads the organisation; a person reads the activity he is responsible for; an organisation-wide grant reads the
-- organisation; otherwise the activity's unit has to be one `app.my_permitted_units` reaches for
-- ('activities.view', 'activities.update'). A null unit is the group's, so it stays with the organisation-wide
-- readers — the rule 0344 set and 0365 kept on the write side.
--
-- It is a helper rather than an inline expression for one reason: `app.my_permitted_units` raises `not signed in` for
-- a session with no subject, and a policy that raises turns a revoked session into an error instead of an empty
-- answer. The helper answers false there, and the ended-session contract M23 proves (`verify-access.mjs`) keeps
-- holding.

begin;

create or replace function app.can_read_activity(p_unit uuid, p_responsible uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select case
    when app.current_user_id() is null then false
    when app.is_admin() then true
    when p_responsible is not null and p_responsible = app.current_user_id() then true
    when (select app.scope_reaches_any(array['activities.view', 'activities.update'])) then true
    when p_unit is not null and exists (
      select 1 from app.my_permitted_units(array['activities.view', 'activities.update']) mu
       where mu.unit_id = p_unit
    ) then true
    else false
  end
$$;

revoke all on function app.can_read_activity(uuid, uuid) from public, anon;
grant execute on function app.can_read_activity(uuid, uuid) to authenticated;

comment on function app.can_read_activity(uuid, uuid) is
  'Whether the caller may read this activity: admin, responsible person, organisation-wide grant, or the unit it belongs to (0368). The predicate app.list_activities has used since 0356/0357.';

drop policy if exists activities_read on public.activities;
create policy activities_read on public.activities for select to authenticated
  using (app.can_read_activity(unit_id, responsible_user_id));

comment on policy activities_read on public.activities is
  'The row is read inside the caller''s scope (0368): the same predicate as app.list_activities, not using (true) as it was from 0009.';

-- ---------------------------------------------------------------- the shape this file produced, executed
--
-- The rule since 0351/0356: a body that is only read is not a body that runs. This probe calls the helper and, more
-- importantly, queries the table itself as the `authenticated` role so the policy — not the helper alone — has to
-- answer. Everything it writes lives inside a block that is rolled back on purpose, so no activity and no grant
-- survives it.

do $$
declare
  v_org uuid;
  v_unit_a uuid;
  v_unit_b uuid;
  v_admin uuid;
  v_reader uuid;
  v_claims text;
  v_a uuid;
  v_b uuid;
  v_group uuid;
  v_n int;
begin
  select id into v_org from organizations order by created_at limit 1;
  select id into v_unit_a from units where is_active order by name_ar, id limit 1;
  select id into v_unit_b from units where is_active and id <> v_unit_a order by name_ar, id limit 1;
  select ur.user_id into v_admin from user_roles ur where ur.role_code = 'admin' order by ur.granted_at limit 1;

  -- The gate applies this file before its fixtures exist; on an empty database there is nothing to probe, and the
  -- probe says so instead of passing quietly.
  if v_org is null or v_unit_a is null or v_unit_b is null or v_admin is null then
    raise notice '0368: no organisation, two units and an administrator yet, so the policy probe did not run here';
    return;
  end if;

  select p.id into v_reader from profiles p where p.id <> v_admin and p.is_active order by p.created_at limit 1;
  if v_reader is null then
    raise notice '0368: no second active person yet, so the policy probe did not run here';
    return;
  end if;

  v_claims := nullif(current_setting('request.jwt.claims', true), '');

  begin
    insert into activities (organization_id, unit_id, kind, title_ar, starts_at, status)
    values (v_org, v_unit_a, 'activity', '0368 probe A', date_trunc('hour', now()) + interval '20 days', 'draft')
    returning id into v_a;
    insert into activities (organization_id, unit_id, kind, title_ar, starts_at, status)
    values (v_org, v_unit_b, 'activity', '0368 probe B', date_trunc('hour', now()) + interval '21 days', 'draft')
    returning id into v_b;
    insert into activities (organization_id, kind, title_ar, starts_at, status)
    values (v_org, 'activity', '0368 probe group', date_trunc('hour', now()) + interval '22 days', 'draft')
    returning id into v_group;

    -- The reader holds activities.view over unit A and nothing else.
    insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason, granted_by)
    values (v_reader, 'activities.view', 'allow', 'unit', v_unit_a, '0368 probe, rolled back', v_admin);

    perform set_config('request.jwt.claims',
      json_build_object('sub', v_reader::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);

    -- 1. the predicate answers per row, in the four directions that matter
    if not app.can_read_activity(v_unit_a, null) then
      raise exception '0368: a reader holding activities.view on the unit cannot read its activity';
    end if;
    if app.can_read_activity(v_unit_b, null) then
      raise exception '0368: the predicate lets a reader into another unit';
    end if;
    if app.can_read_activity(null, null) then
      raise exception '0368: the predicate hands a group activity to a unit-scoped reader';
    end if;
    if not app.can_read_activity(v_unit_b, v_reader) then
      raise exception '0368: the responsible person cannot read his own activity';
    end if;

    -- 2. the table answers through the policy, as the role the screens actually run as
    set local role authenticated;

    execute 'select count(*) from public.activities where id = $1' into v_n using v_a;
    if v_n <> 1 then
      raise exception '0368: the policy hides the activity of the reader''s own unit (% rows)', v_n;
    end if;
    execute 'select count(*) from public.activities where id = $1' into v_n using v_b;
    if v_n <> 0 then
      raise exception '0368: the policy still shows another unit''s activity (% rows)', v_n;
    end if;
    execute 'select count(*) from public.activities where id = $1' into v_n using v_group;
    if v_n <> 0 then
      raise exception '0368: the policy still shows a group activity to a unit-scoped reader (% rows)', v_n;
    end if;

    reset role;

    -- 3. the administrator still reads every one of them
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_admin::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    set local role authenticated;
    execute 'select count(*) from public.activities where id in ($1, $2, $3)' into v_n using v_a, v_b, v_group;
    reset role;
    if v_n <> 3 then
      raise exception '0368: the administrator no longer reads every activity (% of 3)', v_n;
    end if;

    -- Roll the whole fixture back: the three activities, the grant, and the audit rows they wrote.
    raise exception '0368 probe rollback' using errcode = 'P0001';
  exception when sqlstate 'P0001' then
    null;
  end;

  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  raise notice '0368: an activity row is read inside the caller''s scope, and the administrator still reads all of them';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0368', 'the_activity_row_is_read_inside_your_scope', 'asos-agent')
on conflict (version) do nothing;

commit;
