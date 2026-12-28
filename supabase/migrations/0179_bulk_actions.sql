-- 0179 — the bulk paths. (The delivery numbered this 0171; 0171 was already spent on the staff login code, so the
-- file is renumbered here and nothing inside depends on the number.)
--
-- Forty members are entered one at a time today: a guardian linked, a unit assigned, a consent recorded, a medical
-- form typed, a subscription opened. Each of those is a form that takes one member, so an office with a hundred new
-- scouts does the same thing a hundred times and the hundredth is where the mistake lives.
--
-- Five functions, one shape, one rule: **a batch is all or nothing.** Each function validates every row before it
-- writes any, and the first bad row raises. The raise aborts the statement, so a batch with one unknown member leaves
-- the database exactly as it was — there is no state in which "most of it" happened. That refusal is the database's,
-- not the screen's: the screen cannot talk itself past it, and the test proves it by calling the function directly.
--
-- The error is machine-readable so a screen can name the row instead of saying "something failed":
--   message = a stable code, detail = jsonb {"row": n, "member": "<uuid>"}.
--   22023 invalid_parameter_value, 42501 insufficient_privilege, 23505 unique_violation.

-- ---------------------------------------------------------------- helpers

-- Every member in the batch must exist, be active, and be in one organisation. Raises on the first that is not,
-- naming its position, so the office can find the row it has to fix.
create or replace function app.bulk_assert_members(p_members uuid[])
returns uuid[]
language plpgsql
security definer
set search_path = public, app, extensions
as $$
declare
  v_ids uuid[];
  v_bad record;
  v_pos int;
begin
  if p_members is null or cardinality(p_members) = 0 then
    raise exception using errcode = '22023', message = 'bulk_empty', detail = '{"row":0}';
  end if;
  -- A member named twice is one member: a batch may not apply twice because a screen sent a duplicate.
  select array_agg(distinct m) into v_ids from unnest(p_members) m;

  for v_pos in 1 .. cardinality(v_ids) loop
    select m.id, m.status into v_bad from members m where m.id = v_ids[v_pos];
    if not found then
      raise exception using errcode = '22023', message = 'bulk_member_not_found',
        detail = jsonb_build_object('row', v_pos, 'member', v_ids[v_pos])::text;
    end if;
    if v_bad.status not in ('active', 'applicant') then
      raise exception using errcode = '22023', message = 'bulk_member_not_active',
        detail = jsonb_build_object('row', v_pos, 'member', v_ids[v_pos], 'status', v_bad.status::text)::text;
    end if;
  end loop;
  return v_ids;
end;
$$;

-- ---------------------------------------------------------------- 1. the list that starts it: who has no guardian

create or replace function app.members_without_guardian(p_unit uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, app, extensions
as $$
declare
  v_rows jsonb;
begin
  if not (app.has_permission('members.view', p_unit) or app.has_permission('members.view')) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb order by r.stage_name_ar, r.full_name_ar), '[]'::jsonb)
  into v_rows
  from (
    select m.id as member_id, m.scout_code,
           coalesce(m.first_name_ar, '') || ' ' || coalesce(m.last_name_ar, '') as full_name_ar,
           s.name_ar as stage_name_ar,
           u.name_ar as unit_name_ar,
           m.status::text as status
    from members m
    join scout_stages s on s.id = m.stage_id
    join units u on u.id = m.unit_id
    where m.status in ('active', 'applicant')
      and (p_unit is null or m.unit_id = p_unit)
      -- A member counts as having a guardian only when a guardian row is actually linked to them. An application
      -- carrying a guardian's name in a notes field is not a link.
      and not exists (select 1 from member_guardians mg where mg.member_id = m.id)
  ) r;
  return v_rows;
end;
$$;

-- ---------------------------------------------------------------- 2. unit assignment

create or replace function app.bulk_assign_unit(p_members uuid[], p_unit uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, app, extensions
as $$
declare
  v_ids uuid[];
  v_stage uuid;
  v_moved int;
begin
  if not app.has_permission('members.update', p_unit) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  select stage_id into v_stage from units where id = p_unit;
  if not found then
    raise exception using errcode = '22023', message = 'bulk_unit_not_found', detail = jsonb_build_object('unit', p_unit)::text;
  end if;

  v_ids := app.bulk_assert_members(p_members);

  -- The stage follows the unit, so a member may only be moved into a unit of their own stage. Moving a Cub into the
  -- Scouts' unit is the mistake this refuses, and it refuses the whole batch rather than the one row.
  if exists (select 1 from members m where m.id = any(v_ids) and m.stage_id <> v_stage) then
    raise exception using errcode = '22023', message = 'bulk_member_wrong_stage',
      detail = (select jsonb_build_object('row', i, 'member', m.id)::text
                from unnest(v_ids) with ordinality as t(id, i) join members m on m.id = t.id
                where m.stage_id <> v_stage order by i limit 1);
  end if;

  update members set unit_id = p_unit, updated_at = now() where id = any(v_ids);
  get diagnostics v_moved = row_count;
  return jsonb_build_object('applied', v_moved, 'unit', p_unit);
end;
$$;

-- ---------------------------------------------------------------- 3. guardians: link an existing one to many members

create or replace function app.bulk_link_guardian(p_guardian uuid, p_members uuid[], p_relation text, p_is_primary boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, app, extensions
as $$
declare
  v_ids uuid[];
  v_applied int := 0;
  v_id uuid;
begin
  if not app.has_permission('guardians.update') then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if not exists (select 1 from guardians where id = p_guardian) then
    raise exception using errcode = '22023', message = 'bulk_guardian_not_found', detail = jsonb_build_object('guardian', p_guardian)::text;
  end if;
  if coalesce(btrim(p_relation), '') = '' then
    raise exception using errcode = '22023', message = 'bulk_relation_required', detail = '{"row":0}';
  end if;

  v_ids := app.bulk_assert_members(p_members);

  foreach v_id in array v_ids loop
    -- Asking for this guardian to be primary demotes whoever held that place, in the same statement, so the batch never
    -- leaves a member with two primaries or with none.
    if coalesce(p_is_primary, false) then
      update member_guardians set is_primary = false
      where member_id = v_id and guardian_id <> p_guardian and is_primary;
    end if;
    insert into member_guardians (member_id, guardian_id, relation, is_primary)
    values (v_id, p_guardian, btrim(p_relation),
            coalesce(p_is_primary, false) or not exists (select 1 from member_guardians mg where mg.member_id = v_id and mg.is_primary))
    on conflict (member_id, guardian_id) do update set relation = excluded.relation, is_primary = excluded.is_primary;
    v_applied := v_applied + 1;
  end loop;
  return jsonb_build_object('applied', v_applied, 'guardian', p_guardian);
end;
$$;

-- ---------------------------------------------------------------- 4. guardians: create one per member, with a code

-- The owner's decision: a guardian is identified by a code the office generates, not by a phone number. So `phone`
-- stops being required and `code` carries the identity. The generated code is stable and unique; the office can hand
-- it out on a card without collecting anyone's number.
alter table guardians alter column phone drop not null;
alter table guardians add column if not exists code text;
create unique index if not exists guardians_code_uq on guardians (lower(code)) where code is not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'guardians_identity_ck') then
    alter table guardians add constraint guardians_identity_ck check (phone is not null or code is not null);
  end if;
end $$;

create or replace function app.bulk_create_guardians(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, app, extensions
as $$
declare
  v_row jsonb;
  v_i int := 0;
  v_member uuid;
  v_name text;
  v_phone text;
  v_code text;
  v_guardian uuid;
  v_ids uuid[] := '{}';
  v_applied int := 0;
begin
  if not app.has_permission('guardians.update') then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception using errcode = '22023', message = 'bulk_empty', detail = '{"row":0}';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_member := (v_row ->> 'member')::uuid;
    v_ids := v_ids || v_member;
  end loop;
  -- Validate the whole batch before writing anything: the member list is checked once, and the names once.
  perform app.bulk_assert_members(v_ids);

  v_i := 0;
  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_member := (v_row ->> 'member')::uuid;
    v_name := btrim(coalesce(v_row ->> 'name', ''));
    v_phone := nullif(btrim(coalesce(v_row ->> 'phone', '')), '');
    if v_name = '' then
      raise exception using errcode = '22023', message = 'bulk_name_required',
        detail = jsonb_build_object('row', v_i, 'member', v_member)::text;
    end if;
    if v_phone is not null and v_phone !~ '^\+?[0-9]{8,15}$' then
      raise exception using errcode = '22023', message = 'bulk_phone_invalid',
        detail = jsonb_build_object('row', v_i, 'member', v_member)::text;
    end if;
    -- The code: six digits, unique, generated here so two offices cannot hand out the same one.
    loop
      v_code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');
      exit when not exists (select 1 from guardians g where g.code = v_code);
    end loop;

    insert into guardians (full_name, phone, code) values (v_name, v_phone, v_code)
    returning id into v_guardian;
    -- `member_guardians_one_primary` allows one primary guardian per member. A new guardian becomes primary only
    -- when the member has none, so a second guardian added by a batch is a second contact and not a silent demotion.
    insert into member_guardians (member_id, guardian_id, relation, is_primary)
    values (v_member, v_guardian, coalesce(nullif(btrim(coalesce(v_row ->> 'relation', '')), ''), 'ولي أمر'),
            not exists (select 1 from member_guardians mg where mg.member_id = v_member and mg.is_primary))
    on conflict (member_id, guardian_id) do nothing;
    v_applied := v_applied + 1;
  end loop;
  return jsonb_build_object('applied', v_applied);
end;
$$;

-- ---------------------------------------------------------------- 5. consents

-- A consent is granted by a guardian, so a member with no guardian cannot have one recorded. That refusal is the
-- reason the missing-guardian list above exists: fix the link, then record the consent for the batch.
create or replace function app.bulk_record_consent(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, app, extensions
as $$
declare
  v_row jsonb;
  v_i int := 0;
  v_member uuid;
  v_kind app.consent_kind;
  v_version text;
  v_activity uuid;
  v_guardian uuid;
  v_ids uuid[] := '{}';
  v_applied int := 0;
begin
  if not app.has_permission('consent.create') then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception using errcode = '22023', message = 'bulk_empty', detail = '{"row":0}';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_ids := v_ids || (v_row ->> 'member')::uuid;
  end loop;
  perform app.bulk_assert_members(v_ids);

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_member := (v_row ->> 'member')::uuid;
    v_version := nullif(btrim(coalesce(v_row ->> 'textVersion', '')), '');
    if v_version is null then
      raise exception using errcode = '22023', message = 'bulk_text_version_required',
        detail = jsonb_build_object('row', v_i, 'member', v_member)::text;
    end if;
    v_kind := (v_row ->> 'kind')::app.consent_kind;
    v_activity := nullif(coalesce(v_row ->> 'activity', ''), '')::uuid;

    select mg.guardian_id into v_guardian
    from member_guardians mg where mg.member_id = v_member
    order by mg.is_primary desc limit 1;
    if v_guardian is null then
      raise exception using errcode = '22023', message = 'bulk_member_no_guardian',
        detail = jsonb_build_object('row', v_i, 'member', v_member)::text;
    end if;

    insert into consents (member_id, kind, activity_id, text_version, granted_by_guardian_id)
    values (v_member, v_kind, v_activity, v_version, v_guardian)
    on conflict (member_id, kind, activity_id, text_version)
    do update set revoked_at = null, granted_at = now(), granted_by_guardian_id = excluded.granted_by_guardian_id;
    v_applied := v_applied + 1;
  end loop;
  return jsonb_build_object('applied', v_applied);
end;
$$;

-- ---------------------------------------------------------------- 6. medical records

-- The ciphertext is produced on the client, one payload per member: allergies are not the same for two children, so a
-- batch carries a payload each. The function only decides whether the whole batch lands.
create or replace function app.bulk_upsert_health(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, app, extensions
as $$
declare
  v_row jsonb;
  v_i int := 0;
  v_member uuid;
  v_ids uuid[] := '{}';
  v_applied int := 0;
begin
  if not app.has_permission('health.update') then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception using errcode = '22023', message = 'bulk_empty', detail = '{"row":0}';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_ids := v_ids || (v_row ->> 'member')::uuid;
  end loop;
  perform app.bulk_assert_members(v_ids);

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_member := (v_row ->> 'member')::uuid;
    if coalesce(v_row ->> 'allergies', '') = '' and coalesce(v_row ->> 'conditions', '') = ''
       and coalesce(v_row ->> 'medication', '') = '' and coalesce(v_row ->> 'emergencyContact', '') = '' then
      raise exception using errcode = '22023', message = 'bulk_health_empty_row',
        detail = jsonb_build_object('row', v_i, 'member', v_member)::text;
    end if;

    insert into member_health (member_id, allergies_enc, conditions_enc, medication_enc, emergency_contact_enc, updated_by)
    values (v_member,
            decode(nullif(v_row ->> 'allergies', ''), 'base64'),
            decode(nullif(v_row ->> 'conditions', ''), 'base64'),
            decode(nullif(v_row ->> 'medication', ''), 'base64'),
            decode(nullif(v_row ->> 'emergencyContact', ''), 'base64'),
            auth.uid())
    on conflict (member_id) do update set
      allergies_enc = coalesce(excluded.allergies_enc, member_health.allergies_enc),
      conditions_enc = coalesce(excluded.conditions_enc, member_health.conditions_enc),
      medication_enc = coalesce(excluded.medication_enc, member_health.medication_enc),
      emergency_contact_enc = coalesce(excluded.emergency_contact_enc, member_health.emergency_contact_enc),
      updated_by = excluded.updated_by,
      updated_at = now();
    v_applied := v_applied + 1;
  end loop;
  return jsonb_build_object('applied', v_applied);
end;
$$;

-- ---------------------------------------------------------------- 7. subscriptions

create or replace function app.bulk_subscribe(p_plan uuid, p_members uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, app, extensions
as $$
declare
  v_ids uuid[];
  v_plan subscription_plans;
  v_id uuid;
  v_applied int := 0;
  v_pos int;
begin
  if not app.has_permission('finance.create') then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  select * into v_plan from subscription_plans where id = p_plan;
  if not found then
    raise exception using errcode = '22023', message = 'bulk_plan_not_found', detail = jsonb_build_object('plan', p_plan)::text;
  end if;
  if not v_plan.is_active or v_plan.archived_at is not null then
    raise exception using errcode = '22023', message = 'bulk_plan_inactive', detail = jsonb_build_object('plan', p_plan)::text;
  end if;

  v_ids := app.bulk_assert_members(p_members);

  -- One subscription per member per year. A member who already has one is the row that stops the batch, named.
  for v_pos in 1 .. cardinality(v_ids) loop
    if exists (select 1 from member_subscriptions ms
               where ms.member_id = v_ids[v_pos] and ms.membership_year_id = v_plan.membership_year_id) then
      raise exception using errcode = '23505', message = 'bulk_member_already_subscribed',
        detail = jsonb_build_object('row', v_pos, 'member', v_ids[v_pos])::text;
    end if;
  end loop;

  foreach v_id in array v_ids loop
    insert into member_subscriptions (member_id, membership_year_id, plan_id, unit_id,
                                      list_amount_minor, discount_minor, amount_minor, created_by)
    select v_id, v_plan.membership_year_id, v_plan.id, m.unit_id,
           v_plan.list_amount_minor, 0, v_plan.list_amount_minor, auth.uid()
    from members m where m.id = v_id;
    v_applied := v_applied + 1;
  end loop;
  return jsonb_build_object('applied', v_applied, 'plan', p_plan);
end;
$$;

-- ---------------------------------------------------------------- grants

revoke all on function app.bulk_assert_members(uuid[]) from public;
revoke all on function app.members_without_guardian(uuid) from public;
revoke all on function app.bulk_assign_unit(uuid[], uuid) from public;
revoke all on function app.bulk_link_guardian(uuid, uuid[], text, boolean) from public;
revoke all on function app.bulk_create_guardians(jsonb) from public;
revoke all on function app.bulk_record_consent(jsonb) from public;
revoke all on function app.bulk_upsert_health(jsonb) from public;
revoke all on function app.bulk_subscribe(uuid, uuid[]) from public;

grant execute on function app.members_without_guardian(uuid) to authenticated;
grant execute on function app.bulk_assign_unit(uuid[], uuid) to authenticated;
grant execute on function app.bulk_link_guardian(uuid, uuid[], text, boolean) to authenticated;
grant execute on function app.bulk_create_guardians(jsonb) to authenticated;
grant execute on function app.bulk_record_consent(jsonb) to authenticated;
grant execute on function app.bulk_upsert_health(jsonb) to authenticated;
grant execute on function app.bulk_subscribe(uuid, uuid[]) to authenticated;

comment on function app.bulk_assign_unit(uuid[], uuid) is
  'Moves a batch of members into one unit, all or nothing. Refuses a member whose stage does not match the unit, and names the row.';
comment on function app.members_without_guardian(uuid) is
  'The members with no guardian link, for the bulk link that follows. A name in a notes field is not a link.';
