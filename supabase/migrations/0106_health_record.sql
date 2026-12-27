-- 0106_health_record.sql — M17: the record read, the record write, and the two questions the screens ask about coverage.
--
-- 0083 built the ciphertext and the gate but never logged a read, and had no blood type. This file replaces both
-- functions and adds the two reads the module's screens are built on:
--
--   * **every read is recorded.** The owner's rule for this module is «الوصول بصلاحية صريحة، وكل قراءة تتسجل». A read
--     writes one row in `audit_events` (`health.record_read`) with who, when and whether a record existed — never what
--     it said. An incident register whose reads are invisible is a register nobody can be held to.
--   * **a blood type is validated, not typed freely.** The eight types are the only values the write accepts; anything
--     else is refused as a code the screen turns into a sentence, so the report never has to reconcile «O+» with «o
--     positive».
--   * **coverage is answered by the database.** "Who has no medical data" is a definition, and it is written once,
--     here: an active member with no row, or with a row whose five fields are all empty, has no medical data. The
--     screen prints the number the server computed and never counts rows of its own.
--
-- The three functions below share one builder, `app.health_record_json`, which holds no gate and writes no audit row:
-- the read gate and the audit belong to the read, the write gate to the write, and a write that returns the row it just
-- stored must not log a read nobody made.
--
-- Idempotent: every function is `create or replace`; nothing is dropped that a later migration might depend on.

-- ---------------------------------------------------------------- the shape of a record, built once

create or replace function app.health_record_json(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row member_health%rowtype;
  v_member record;
  v_key text;
begin
  select m.id, m.scout_code, m.first_name_ar, m.last_name_ar, m.first_name_en, m.last_name_en,
         u.name_ar as unit_name_ar, u.name_en as unit_name_en,
         s.name_ar as stage_name_ar, s.name_en as stage_name_en
    into v_member
    from members m
    join units u on u.id = m.unit_id
    join scout_stages s on s.id = m.stage_id
   where m.id = p_member;

  if not found then
    raise exception 'member_not_found' using errcode = '22023';
  end if;

  select * into v_row from member_health where member_id = p_member;

  -- The key is read once, before any decryption: a database with no key must fail here rather than answer a record with
  -- nulls in it, which a screen would print as "nothing recorded".
  if found and (v_row.allergies_enc is not null or v_row.conditions_enc is not null
                or v_row.medication_enc is not null or v_row.emergency_contact_name_enc is not null
                or v_row.emergency_contact_phone_enc is not null or v_row.blood_type_enc is not null) then
    v_key := app.enc_key();
  end if;

  return jsonb_build_object(
    'member_id', p_member,
    'recorded', found,
    'member', jsonb_build_object(
      'scout_code', v_member.scout_code,
      'first_name_ar', v_member.first_name_ar,
      'last_name_ar', v_member.last_name_ar,
      'first_name_en', v_member.first_name_en,
      'last_name_en', v_member.last_name_en,
      'unit_name_ar', v_member.unit_name_ar,
      'unit_name_en', v_member.unit_name_en,
      'stage_name_ar', v_member.stage_name_ar,
      'stage_name_en', v_member.stage_name_en
    ),
    'blood_type', case when v_row.blood_type_enc is null then null
                       else pgp_sym_decrypt(v_row.blood_type_enc, v_key) end,
    'allergies', case when v_row.allergies_enc is null then null
                      else pgp_sym_decrypt(v_row.allergies_enc, v_key) end,
    'conditions', case when v_row.conditions_enc is null then null
                       else pgp_sym_decrypt(v_row.conditions_enc, v_key) end,
    'medication', case when v_row.medication_enc is null then null
                       else pgp_sym_decrypt(v_row.medication_enc, v_key) end,
    'emergency_contact_name', case when v_row.emergency_contact_name_enc is null then null
                                   else pgp_sym_decrypt(v_row.emergency_contact_name_enc, v_key) end,
    'emergency_contact_phone', case when v_row.emergency_contact_phone_enc is null then null
                                    else pgp_sym_decrypt(v_row.emergency_contact_phone_enc, v_key) end,
    'updated_at', v_row.updated_at
  );
end $$;

revoke all on function app.health_record_json(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- the read

create or replace function app.member_health_read(p_member uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_answer jsonb;
begin
  if not app.can_read_health(p_member) then
    raise exception 'not allowed to read a health record' using errcode = '42501';
  end if;

  v_answer := app.health_record_json(p_member);

  -- The read is the event. The summary carries whether a record existed and nothing it contained: an audit log that
  -- repeats the medical text is a second copy of the data with a wider audience.
  perform app.audit_write(
    'health.record_read', 'member_health', p_member, 'read', 'success',
    jsonb_build_object('recorded', coalesce((v_answer ->> 'recorded')::boolean, false)),
    'highly_restricted');

  return v_answer;
end $$;

revoke all on function app.member_health_read(uuid) from public;
grant execute on function app.member_health_read(uuid) to authenticated;

-- ---------------------------------------------------------------- the write

create or replace function app.member_health_write(p_member uuid, p_record jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_key text;
  v_blank jsonb := coalesce(p_record, '{}'::jsonb);
  v_blood text := nullif(btrim(coalesce(v_blank ->> 'blood_type', '')), '');
  v_allergies text := nullif(btrim(coalesce(v_blank ->> 'allergies', '')), '');
  v_conditions text := nullif(btrim(coalesce(v_blank ->> 'conditions', '')), '');
  v_medication text := nullif(btrim(coalesce(v_blank ->> 'medication', '')), '');
  v_contact_name text := nullif(btrim(coalesce(v_blank ->> 'emergency_contact_name', '')), '');
  v_contact_phone text := nullif(btrim(coalesce(v_blank ->> 'emergency_contact_phone', '')), '');
begin
  if not app.can_write_health(p_member) then
    raise exception 'not allowed to write a health record' using errcode = '42501';
  end if;
  if not exists (select 1 from members where id = p_member) then
    raise exception 'member_not_found' using errcode = '22023';
  end if;

  -- The eight types, and nothing else. A refusal is a code (0059): the screen writes the sentence.
  if v_blood is not null and v_blood not in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') then
    perform app.save_problem('blood_type_invalid');
  end if;

  -- The phone is a number, not a sentence: digits, spaces, +, - and parentheses only. A phone that cannot be dialled is
  -- worse than a missing one, because the person reading it at an incident believes it is there.
  if v_contact_phone is not null and v_contact_phone !~ '^[0-9+()\-\s]{6,24}$' then
    perform app.save_problem('emergency_phone_invalid');
  end if;

  -- Read the key before writing: a database with no key must not accept a row it could never read back.
  v_key := app.enc_key();

  insert into member_health (member_id, blood_type_enc, allergies_enc, conditions_enc, medication_enc,
                             emergency_contact_name_enc, emergency_contact_phone_enc, updated_by, updated_at)
  values (
    p_member,
    case when v_blood is null then null else pgp_sym_encrypt(v_blood, v_key) end,
    case when v_allergies is null then null else pgp_sym_encrypt(v_allergies, v_key) end,
    case when v_conditions is null then null else pgp_sym_encrypt(v_conditions, v_key) end,
    case when v_medication is null then null else pgp_sym_encrypt(v_medication, v_key) end,
    case when v_contact_name is null then null else pgp_sym_encrypt(v_contact_name, v_key) end,
    case when v_contact_phone is null then null else pgp_sym_encrypt(v_contact_phone, v_key) end,
    app.current_user_id(),
    now()
  )
  on conflict (member_id) do update set
    blood_type_enc = excluded.blood_type_enc,
    allergies_enc = excluded.allergies_enc,
    conditions_enc = excluded.conditions_enc,
    medication_enc = excluded.medication_enc,
    emergency_contact_name_enc = excluded.emergency_contact_name_enc,
    emergency_contact_phone_enc = excluded.emergency_contact_phone_enc,
    updated_by = excluded.updated_by,
    updated_at = now();

  -- Which fields were written, never their values.
  perform app.audit_write(
    'health.record_written', 'member_health', p_member, 'update', 'success',
    jsonb_build_object('fields', (
      select coalesce(jsonb_agg(key order by key), '[]'::jsonb)
      from jsonb_object_keys(jsonb_build_object(
        'blood_type', v_blood, 'allergies', v_allergies, 'conditions', v_conditions,
        'medication', v_medication, 'emergency_contact_name', v_contact_name,
        'emergency_contact_phone', v_contact_phone)) as key
      where jsonb_build_object(
        'blood_type', v_blood, 'allergies', v_allergies, 'conditions', v_conditions,
        'medication', v_medication, 'emergency_contact_name', v_contact_name,
        'emergency_contact_phone', v_contact_phone) ->> key is not null)),
    'highly_restricted');

  return app.health_record_json(p_member);
end $$;

revoke all on function app.member_health_write(uuid, jsonb) from public;
grant execute on function app.member_health_write(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- public wrappers, invoker rights

create or replace function public.member_health_read(p_member uuid)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.member_health_read(p_member) $$;

create or replace function public.member_health_write(p_member uuid, p_record jsonb)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.member_health_write(p_member, p_record) $$;

revoke all on function public.member_health_read(uuid) from public, anon;
revoke all on function public.member_health_write(uuid, jsonb) from public, anon;
grant execute on function public.member_health_read(uuid) to authenticated;
grant execute on function public.member_health_write(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- who has no medical data

-- The definition of "has data", written once: an active member with no row, or a row whose five fields are all empty.
-- Counted over the members the caller may read, so the number above the list is the number of the list.
create or replace function app.health_coverage(p_organization uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_total integer;
  v_with integer;
  v_rows jsonb;
  v_limit integer := 500;
begin
  if not (app.is_admin()
          or app.has_permission('health.view', null)
          or app.has_permission('health.create', null)
          or app.has_permission('health.update', null)
          or app.has_permission('health.manage', null)) then
    raise exception 'not allowed to read health coverage' using errcode = '42501';
  end if;

  select count(*)::int,
         (count(*) filter (
           where exists (
             select 1 from member_health h
             where h.member_id = m.id
               and (h.blood_type_enc is not null or h.allergies_enc is not null or h.conditions_enc is not null
                    or h.medication_enc is not null or h.emergency_contact_name_enc is not null
                    or h.emergency_contact_phone_enc is not null)
           )
         ))::int
    into v_total, v_with
    from members m
   where m.organization_id = p_organization
     and m.status = 'active'
     and app.can_read_health(m.id);

  select coalesce(jsonb_agg(row_json order by sort_name), '[]'::jsonb)
    into v_rows
    from (
      select jsonb_build_object(
               'member_id', m.id,
               'scout_code', m.scout_code,
               'first_name_ar', m.first_name_ar,
               'last_name_ar', m.last_name_ar,
               'first_name_en', m.first_name_en,
               'last_name_en', m.last_name_en,
               'unit_name_ar', u.name_ar,
               'unit_name_en', u.name_en,
               'stage_name_ar', s.name_ar,
               'stage_name_en', s.name_en
             ) as row_json,
             coalesce(m.last_name_ar, '') || ' ' || coalesce(m.first_name_ar, '') as sort_name
        from members m
        join units u on u.id = m.unit_id
        join scout_stages s on s.id = m.stage_id
       where m.organization_id = p_organization
         and m.status = 'active'
         and app.can_read_health(m.id)
         and not exists (
           select 1 from member_health h
           where h.member_id = m.id
             and (h.blood_type_enc is not null or h.allergies_enc is not null or h.conditions_enc is not null
                  or h.medication_enc is not null or h.emergency_contact_name_enc is not null
                  or h.emergency_contact_phone_enc is not null)
         )
       order by sort_name
       limit v_limit
    ) missing;

  perform app.audit_write(
    'health.coverage_read', 'members', null, 'read', 'success',
    jsonb_build_object('total', v_total, 'with_record', v_with),
    'confidential');

  return jsonb_build_object(
    'members', v_total,
    'with_record', v_with,
    'missing', v_total - v_with,
    'rows', v_rows,
    'truncated', jsonb_array_length(v_rows) >= v_limit
  );
end $$;

revoke all on function app.health_coverage(uuid) from public;
grant execute on function app.health_coverage(uuid) to authenticated;

create or replace function public.health_coverage(p_organization uuid)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.health_coverage(p_organization) $$;

revoke all on function public.health_coverage(uuid) from public, anon;
grant execute on function public.health_coverage(uuid) to authenticated;

-- ---------------------------------------------------------------- the member picker
--
-- Names, codes and "has a record" — never a medical value. The flag is the same definition as the coverage count, so
-- the picker and the alert cannot disagree about who is missing.

create or replace function app.health_members(p_organization uuid, p_query text default null)
returns table (
  member_id uuid,
  scout_code text,
  first_name_ar text,
  last_name_ar text,
  first_name_en text,
  last_name_en text,
  unit_name_ar text,
  stage_name_ar text,
  has_record boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin()
          or app.has_permission('health.view', null)
          or app.has_permission('health.create', null)
          or app.has_permission('health.update', null)
          or app.has_permission('health.manage', null)) then
    raise exception 'not allowed to search members for health' using errcode = '42501';
  end if;

  return query
    select m.id, m.scout_code, m.first_name_ar, m.last_name_ar, m.first_name_en, m.last_name_en,
           u.name_ar, s.name_ar,
           exists (
             select 1 from member_health h
             where h.member_id = m.id
               and (h.blood_type_enc is not null or h.allergies_enc is not null or h.conditions_enc is not null
                    or h.medication_enc is not null or h.emergency_contact_name_enc is not null
                    or h.emergency_contact_phone_enc is not null)
           ) as has_record
      from members m
      join units u on u.id = m.unit_id
      join scout_stages s on s.id = m.stage_id
     where m.organization_id = p_organization
       and m.status = 'active'
       and app.can_read_health(m.id)
       and (
         nullif(btrim(coalesce(p_query, '')), '') is null
         or m.scout_code ilike '%' || btrim(p_query) || '%'
         or (coalesce(m.first_name_ar, '') || ' ' || coalesce(m.last_name_ar, '')) ilike '%' || btrim(p_query) || '%'
         or (coalesce(m.first_name_en, '') || ' ' || coalesce(m.last_name_en, '')) ilike '%' || btrim(p_query) || '%'
       )
     order by m.last_name_ar, m.first_name_ar
     limit 50;
end $$;

revoke all on function app.health_members(uuid, text) from public;
grant execute on function app.health_members(uuid, text) to authenticated;

create or replace function public.health_members(p_organization uuid, p_query text default null)
returns table (
  member_id uuid,
  scout_code text,
  first_name_ar text,
  last_name_ar text,
  first_name_en text,
  last_name_en text,
  unit_name_ar text,
  stage_name_ar text,
  has_record boolean
)
language sql security invoker set search_path = public, app
as $$ select * from app.health_members(p_organization, p_query) $$;

revoke all on function public.health_members(uuid, text) from public, anon;
grant execute on function public.health_members(uuid, text) to authenticated;
