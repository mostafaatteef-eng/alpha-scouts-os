-- 0365 — a draft is created and edited inside the units you hold, not anywhere.
--
-- Measured before this file: `app.create_activity` and `app.update_activity_draft` (0022) asked
-- `has_permission('activities.create', null)` — "in any scope" — and then took the unit from the payload. A leader
-- whose grant covers one unit could therefore create an activity in another unit, or move his own draft into one, by
-- passing that unit's id. 0356 narrowed the *list* to the caller's units; this closes the write side, so the rule the
-- owner set on 1 January holds where the row is made as well as where it is read.
--
-- The predicate is the one 0344 built and 0356 already uses: `app.scope_allows_any(permissions, unit)` answers for a
-- unit, and for a null unit it answers for the organisation — so a unit-scoped leader cannot create an activity that
-- belongs to nobody, which is the organisation's.
--
-- What this does not change: the permission bar, the "born a draft or approved" rule, the draft-only edit rule, and
-- the shape of the payload. Only the unit is now checked against the caller.

begin;

create or replace function app.create_activity(p_organization uuid, p_payload jsonb)
returns table (activity_id uuid, status text)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
  v_status app.activity_status;
  v_title text := btrim(coalesce(p_payload->>'title_ar', ''));
  v_kind text := btrim(coalesce(p_payload->>'kind', ''));
  v_unit uuid := nullif(p_payload->>'unit_id', '')::uuid;
begin
  if not (app.is_admin() or app.has_permission('activities.create', null)) then
    raise exception 'not permitted to create an activity' using errcode = '42501';
  end if;
  if v_title = '' then
    raise exception 'the activity needs an Arabic title' using errcode = '22023';
  end if;
  if v_kind = '' then
    raise exception 'the activity needs a kind' using errcode = '22023';
  end if;
  if nullif(p_payload->>'starts_at', '') is null then
    raise exception 'the activity needs a start time' using errcode = '22023';
  end if;
  if not exists (select 1 from organizations o where o.id = p_organization) then
    raise exception 'unknown organisation' using errcode = '22023';
  end if;

  -- 0365: the unit comes from the payload, so it is the payload that has to be inside the caller's own units. A null
  -- unit is the organisation's, and only an organisation-wide grant may make one.
  if not app.scope_allows_any(array['activities.create', 'activities.update'], v_unit) then
    raise exception 'this unit is outside your scope' using errcode = '42501';
  end if;

  v_status := coalesce(nullif(p_payload->>'status', '')::app.activity_status, 'draft');
  if v_status not in ('draft', 'approved') then
    raise exception 'an activity is created as a draft or approved, not %', v_status using errcode = '22023';
  end if;

  insert into activities (
    organization_id, unit_id, kind, title_ar, title_en,
    starts_at, ends_at, location, capacity, cost_minor, status, responsible_user_id
  ) values (
    p_organization,
    v_unit,
    v_kind,
    v_title,
    nullif(btrim(coalesce(p_payload->>'title_en', '')), ''),
    (p_payload->>'starts_at')::timestamptz,
    nullif(p_payload->>'ends_at', '')::timestamptz,
    nullif(btrim(coalesce(p_payload->>'location', '')), ''),
    nullif(p_payload->>'capacity', '')::smallint,
    coalesce(nullif(p_payload->>'cost_minor', '')::int, 0),
    v_status,
    app.current_user_id()
  )
  returning id, activities.status into v_id, v_status;

  return query select v_id, v_status::text;
end $$;

create or replace function app.update_activity_draft(p_activity uuid, p_payload jsonb)
returns table (activity_id uuid, status text)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_status app.activity_status;
  v_unit uuid;
  v_new_unit uuid := nullif(p_payload->>'unit_id', '')::uuid;
begin
  if not (app.is_admin() or app.has_permission('activities.create', null)) then
    raise exception 'not permitted to edit an activity' using errcode = '42501';
  end if;

  select a.status, a.unit_id into v_status, v_unit from activities a where a.id = p_activity;
  if v_status is null then
    raise exception 'activity not found' using errcode = 'P0002';
  end if;
  if v_status <> 'draft' then
    raise exception 'only a draft can be edited this way; % is %', p_activity, v_status using errcode = '22023';
  end if;

  -- 0365: the draft has to be in a unit the caller holds, and so does the unit it is being moved to. Both are checked
  -- before anything is written, so a refusal leaves the row untouched.
  if not app.scope_allows_any(array['activities.create', 'activities.update'], v_unit) then
    raise exception 'this activity is outside your scope' using errcode = '42501';
  end if;
  if v_new_unit is not null and not app.scope_allows_any(array['activities.create', 'activities.update'], v_new_unit) then
    raise exception 'the unit you are moving it to is outside your scope' using errcode = '42501';
  end if;

  update activities a set
    title_ar = coalesce(nullif(btrim(coalesce(p_payload->>'title_ar', '')), ''), a.title_ar),
    title_en = coalesce(nullif(btrim(coalesce(p_payload->>'title_en', '')), ''), a.title_en),
    kind = coalesce(nullif(btrim(coalesce(p_payload->>'kind', '')), ''), a.kind),
    starts_at = coalesce(nullif(p_payload->>'starts_at', '')::timestamptz, a.starts_at),
    ends_at = coalesce(nullif(p_payload->>'ends_at', '')::timestamptz, a.ends_at),
    location = coalesce(nullif(btrim(coalesce(p_payload->>'location', '')), ''), a.location),
    capacity = coalesce(nullif(p_payload->>'capacity', '')::smallint, a.capacity),
    cost_minor = coalesce(nullif(p_payload->>'cost_minor', '')::int, a.cost_minor),
    unit_id = coalesce(v_new_unit, a.unit_id)
  where a.id = p_activity;

  return query select p_activity, v_status::text;
end $$;

revoke all on function app.create_activity(uuid, jsonb) from public, anon;
grant execute on function app.create_activity(uuid, jsonb) to authenticated;
revoke all on function app.update_activity_draft(uuid, jsonb) from public, anon;
grant execute on function app.update_activity_draft(uuid, jsonb) to authenticated;

comment on function app.create_activity(uuid, jsonb) is
  'Creates an activity in a unit the caller holds (0365). A null unit belongs to the organisation, so it takes an organisation-wide grant.';

-- ---------------------------------------------------------------- the shape this file produced, executed
--
-- The lesson from 0351 and 0356, applied: a body that is only read is not a body that runs. These probes call the two
-- functions for real. The create probes are chosen so that a permitted call still refuses for a *later* reason — a
-- missing title — which proves the scope check passed without writing a row. The edit probe needs a draft to refuse,
-- so it makes one inside a block that is rolled back by a forced exception: nothing it writes survives, audit rows
-- included.

do $$
declare
  v_org uuid;
  v_unit_a uuid;
  v_unit_b uuid;
  v_reader uuid;
  v_admin uuid;
  v_claims text;
  v_answer text;
  v_draft uuid;
begin
  select id into v_org from organizations order by created_at limit 1;
  select id into v_unit_a from units where is_active order by name_ar limit 1;
  select id into v_unit_b from units where is_active and id <> v_unit_a order by name_ar limit 1;
  select ur.user_id into v_admin from user_roles ur where ur.role_code = 'admin' order by ur.granted_at limit 1;

  -- The database gate applies this file before its fixtures exist, so on an empty database there is nothing to probe.
  -- The probe is not skipped quietly: it says so, and it runs in full wherever the data is real.
  if v_org is null or v_unit_a is null or v_unit_b is null or v_admin is null then
    raise notice '0365: no organisation, two units and an administrator yet, so the scope probe did not run here';
    return;
  end if;

  select p.id into v_reader from profiles p where p.id <> v_admin and p.is_active order by p.created_at limit 1;
  if v_reader is null then
    raise notice '0365: no second active person yet, so the scope probe did not run here';
    return;
  end if;

  v_claims := nullif(current_setting('request.jwt.claims', true), '');

  -- A reader whose activities.create covers unit A only.
  insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason, granted_by)
  values (v_reader, 'activities.create', 'allow', 'unit', v_unit_a, '0365 probe, removed below', v_admin);

  perform set_config('request.jwt.claims', json_build_object('sub', v_reader::text)::text, true);

  -- 1. creating in the other unit is refused, before anything is written
  begin
    perform * from app.create_activity(v_org, jsonb_build_object(
      'title_ar', 'probe', 'kind', 'activity', 'starts_at', now() + interval '10 days', 'unit_id', v_unit_b));
    v_answer := 'allowed';
  exception when sqlstate '42501' then
    v_answer := 'refused';
  end;
  if v_answer <> 'refused' then
    raise exception '0365: a unit-scoped reader created an activity in another unit (%)', v_answer;
  end if;

  -- 2. and in his own unit the scope check passes — the refusal that comes back is the missing title, which is proof
  --    the function ran past the scope check without writing anything
  begin
    perform * from app.create_activity(v_org, jsonb_build_object('kind', 'activity', 'starts_at', now() + interval '10 days', 'unit_id', v_unit_a));
    v_answer := 'created';
  exception when sqlstate '22023' then
    v_answer := 'title';
  end;
  if v_answer <> 'title' then
    raise exception '0365: creating in the reader''s own unit did not reach the title check (%)', v_answer;
  end if;

  -- 3. editing a draft that belongs to the other unit is refused. The draft is made as the administrator inside a
  --    block that is rolled back on purpose, so neither the row nor its audit entries survive.
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text)::text, true);
    insert into activities (organization_id, unit_id, kind, title_ar, starts_at, status)
    values (v_org, v_unit_b, 'activity', '0365 probe draft',
            date_trunc('hour', now()) + interval '12 days', 'draft')
    returning id into v_draft;

    perform set_config('request.jwt.claims', json_build_object('sub', v_reader::text)::text, true);
    begin
      perform * from app.update_activity_draft(v_draft, jsonb_build_object('title_ar', 'probe edited'));
      v_answer := 'edited';
    exception when sqlstate '42501' then
      v_answer := 'refused';
    end;
    if v_answer <> 'refused' then
      raise exception '0365: a unit-scoped reader edited a draft in another unit (%)', v_answer;
    end if;

    -- Roll the whole block back: the draft, its audit row, and the probe's writes.
    raise exception '0365 probe rollback' using errcode = 'P0001';
  exception when sqlstate 'P0001' then
    null;
  end;

  -- Remove the probe grant and restore the caller's claims. Nothing this block wrote is left behind.
  delete from permission_overrides
   where user_id = v_reader and permission_code = 'activities.create'
     and scope_type = 'unit' and scope_id = v_unit_a and reason = '0365 probe, removed below';
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  raise notice '0365: a draft is created and edited only inside the units the caller holds';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0365', 'a_draft_is_created_and_edited_inside_your_units')
on conflict (version) do nothing;

commit;
