-- 0283_admission_conversion_rules.sql — the conversion carries the refusals the direct form carried.
--
-- 0281's `decide_admission` created the member and let the triggers catch what was wrong. The triggers do catch it, but
-- a trigger's refusal is a sentence the office cannot act on: "not allowed" sends a person back to the developer,
-- where "the unit is full, code X, capacity 12" sends them to the right desk. The direct form had those codes
-- (`members_save`, 0059/0124); with the form closing they have to live where members are now made.
--
-- Three rules, each with its own code and its own parameters:
--   * the stage and the unit must agree — `unit_not_in_stage`, naming both codes;
--   * the unit must have a place — `unit_full`, naming the unit and its capacity;
--   * the gender must fit the stage and the unit — `gender_not_stage`, `gender_not_unit`.
--
-- And one thing that is not a refusal: **the guardian phone is normalised before it is matched.** `members_save`
-- stores `01099887766` as `+201099887766`; a counter record that stored what was typed would create a second guardian
-- row for the same parent, and a family with two children would appear as two unrelated families. The normalisation is
-- copied from 0124 character for character, so the two paths cannot drift.

create or replace function app.decide_admission(
  p_application uuid,
  p_decision app.admission_decision,
  p_reason text,
  p_stage uuid default null,
  p_unit uuid default null)
returns table (member_id uuid, membership_number text)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  a public.admission_applications%rowtype;
  v_number text;
  v_member uuid;
  v_guardian uuid;
  v_stage public.scout_stages%rowtype;
  v_unit public.units%rowtype;
  v_phone text;
  v_taken int;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not app.can_review_admissions() then
    raise exception 'not permitted to decide an application' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'a decision needs a reason' using errcode = '23502';
  end if;

  select * into a from public.admission_applications where id = p_application for update;
  if not found then
    raise exception 'unknown application' using errcode = '23503';
  end if;
  if a.status in ('accepted', 'rejected', 'withdrawn') then
    raise exception 'this application is already %', a.status using errcode = '23505';
  end if;

  if p_decision = 'rejected' then
    update public.admission_applications set status = 'rejected', decided_at = now() where id = a.id;
    insert into public.admission_decisions (application_id, decision, decided_by, reason)
    values (a.id, 'rejected', app.current_user_id(), btrim(p_reason));
    member_id := null; membership_number := null;
    return next;
    return;
  end if;

  -- ---------------------------------------------------------------- placement, with a code a person can act on
  select * into v_stage from public.scout_stages st
   where st.id = coalesce(p_stage, a.requested_stage_id) and st.organization_id = a.organization_id;
  if not found then
    perform app.save_problem('stage_required');
  end if;

  select u.* into v_unit from public.units u
    join public.organizational_sections s on s.id = u.section_id
   where u.id = coalesce(p_unit, a.requested_unit_id) and s.organization_id = a.organization_id;
  if not found then
    perform app.save_problem('unit_required');
  end if;

  if v_unit.stage_id <> v_stage.id then
    perform app.save_problem('unit_not_in_stage', jsonb_build_object('unit', v_unit.code, 'stage', v_stage.code));
  end if;
  if v_stage.gender <> 'mixed' and v_stage.gender::text <> a.gender::text then
    perform app.save_problem('gender_not_stage', jsonb_build_object('stage', v_stage.code));
  end if;
  if v_unit.gender is not null and v_unit.gender <> 'mixed' and v_unit.gender::text <> a.gender::text then
    perform app.save_problem('gender_not_unit', jsonb_build_object('unit', v_unit.code));
  end if;

  select count(*) into v_taken from public.members m where m.unit_id = v_unit.id and m.status = 'active';
  if v_taken >= v_unit.capacity then
    perform app.save_problem('unit_full', jsonb_build_object('unit', v_unit.code, 'capacity', v_unit.capacity::text));
  end if;

  -- ---------------------------------------------------------------- the number, then the member
  v_number := app.issue_membership_number(a.organization_id);

  insert into public.members (
    organization_id, scout_code, first_name_ar, father_name_ar, grandfather_name_ar, last_name_ar,
    first_name_en, last_name_en, gender, birth_date, stage_id, unit_id, status, joined_on, school, is_synthetic
  ) values (
    a.organization_id, v_number, a.first_name_ar, a.father_name_ar, a.grandfather_name_ar, a.last_name_ar,
    a.first_name_en, a.last_name_en, a.gender, a.birth_date, v_stage.id, v_unit.id, 'active', current_date, a.school,
    a.is_synthetic
  )
  returning id into v_member;

  -- ---------------------------------------------------------------- the guardian, normalised to one form
  v_phone := regexp_replace(a.guardian_phone, '[\s\-()]', '', 'g');
  v_phone := translate(v_phone, '٠١٢٣٤٥٦٧٨٩', '0123456789');
  if v_phone ~ '^0\d{9,10}$' then
    v_phone := '+20' || substr(v_phone, 2);
  end if;
  if v_phone !~ '^\+?[0-9]{8,15}$' then
    perform app.save_problem('guardian_phone_invalid');
  end if;

  select g.id into v_guardian from public.guardians g
   where g.phone = v_phone or g.phone = a.guardian_phone
   order by g.created_at limit 1;
  if v_guardian is null then
    insert into public.guardians (full_name, phone, email)
    values (a.guardian_name, v_phone, a.guardian_email)
    returning id into v_guardian;
  end if;
  insert into public.member_guardians (member_id, guardian_id, relation, is_primary)
  values (v_member, v_guardian, a.guardian_relation, true)
  on conflict do nothing;

  insert into public.member_document_links (
    member_id, kind, description, external_url, document_date, expires_on, created_by, updated_by
  )
  select v_member, d.kind, d.description, d.external_url, d.document_date, d.expires_on,
         app.current_user_id(), app.current_user_id()
    from public.admission_documents d
   where d.application_id = a.id and d.archived_at is null;

  -- The member's own creation event. `members_save` wrote `members.created` itself; with the door moved, the event is
  -- written where the member is made, so the audit reads the same whichever path created the record.
  perform app.audit_write(
    'members.created', 'members', v_member, 'create', 'success',
    jsonb_build_object('source', 'admission', 'application', a.reference, 'unit', v_unit.code, 'stage', v_stage.code),
    'internal');

  update public.admission_applications set status = 'accepted', decided_at = now() where id = a.id;
  insert into public.admission_decisions (application_id, decision, decided_by, reason, member_id, membership_number)
  values (a.id, 'accepted', app.current_user_id(), btrim(p_reason), v_member, v_number);

  member_id := v_member;
  membership_number := v_number;
  return next;
end $$;

revoke all on function app.decide_admission(uuid, app.admission_decision, text, uuid, uuid) from public, anon;
grant execute on function app.decide_admission(uuid, app.admission_decision, text, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- one phone form, from the counter on
-- The office types what the parent says: `01099887766`, `0109 988 7766`, `٠١٠٩٩٨٨٧٧٦٦`. One form is stored, the same
-- one `members_save` produces, so the queue, the guardian row and the parent portal cannot each hold a different
-- spelling of the same person. The trigger runs before the table's phone check, so a spaced number is normalised and
-- then judged, not refused for its spaces.
create or replace function app.admission_normalise_phone()
returns trigger
language plpgsql
set search_path = pg_catalog, public, app
as $$
begin
  new.guardian_phone := regexp_replace(new.guardian_phone, '[\s\-()]', '', 'g');
  new.guardian_phone := translate(new.guardian_phone, '٠١٢٣٤٥٦٧٨٩', '0123456789');
  if new.guardian_phone ~ '^0\d{9,10}$' then
    new.guardian_phone := '+20' || substr(new.guardian_phone, 2);
  end if;
  return new;
end $$;

create trigger admission_applications_phone
  before insert or update of guardian_phone on public.admission_applications
  for each row execute function app.admission_normalise_phone();

-- ---------------------------------------------------------------- the counter's refusals, as codes
-- 0281 raised plain sentences for a missing name or guardian. The office needs the same shape the form had: a code the
-- interface turns into a sentence in the reader's language, with the field named. `app.save_problem` is 0059's.
create or replace function app.record_admission(p_payload jsonb, p_organization uuid default null)
returns table (application_id uuid, reference text)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
  v_ref text;
  v_status app.admission_status;
  v_org uuid;
  v_gender text;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('applications.create', null)) then
    raise exception 'not permitted to record an application' using errcode = '42501';
  end if;

  v_org := coalesce(p_organization, app.current_organization_id());
  if v_org is null or not exists (select 1 from organizations o where o.id = v_org) then
    perform app.save_problem('organization_required');
  end if;

  if coalesce(btrim(p_payload ->> 'first_name_ar'), '') = '' then perform app.save_problem('first_name_required'); end if;
  if coalesce(btrim(p_payload ->> 'father_name_ar'), '') = '' then perform app.save_problem('father_name_required'); end if;
  if coalesce(btrim(p_payload ->> 'last_name_ar'), '') = '' then perform app.save_problem('last_name_required'); end if;
  if coalesce(btrim(p_payload ->> 'guardian_name'), '') = '' then perform app.save_problem('guardian_name_required'); end if;
  if coalesce(btrim(p_payload ->> 'guardian_phone'), '') = '' then perform app.save_problem('guardian_phone_required'); end if;
  if coalesce(btrim(p_payload ->> 'guardian_relation'), '') = '' then perform app.save_problem('guardian_relation_required'); end if;
  if coalesce(p_payload ->> 'birth_date', '') = '' then perform app.save_problem('birth_date_required'); end if;

  v_gender := coalesce(p_payload ->> 'gender', '');
  if v_gender = '' then perform app.save_problem('gender_required'); end if;

  -- A status other than `received` at creation would carry a decided_at no decision row backs.
  v_status := coalesce(nullif(p_payload ->> 'status', '')::app.admission_status, 'received');
  if v_status <> 'received' then
    raise exception 'an application is recorded as received; a decision is recorded separately' using errcode = '23514';
  end if;

  v_ref := 'APP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('app.admission_reference_seq')::text, 4, '0');

  insert into public.admission_applications (
    organization_id, reference, first_name_ar, father_name_ar, grandfather_name_ar, last_name_ar,
    first_name_en, last_name_en, gender, birth_date, school, requested_stage_id, requested_unit_id,
    guardian_name, guardian_relation, guardian_phone, guardian_email, notes,
    is_synthetic, created_by, updated_by
  ) values (
    v_org, v_ref,
    btrim(p_payload ->> 'first_name_ar'),
    btrim(p_payload ->> 'father_name_ar'),
    nullif(btrim(coalesce(p_payload ->> 'grandfather_name_ar', '')), ''),
    btrim(p_payload ->> 'last_name_ar'),
    nullif(btrim(coalesce(p_payload ->> 'first_name_en', '')), ''),
    nullif(btrim(coalesce(p_payload ->> 'last_name_en', '')), ''),
    v_gender::app.gender,
    (p_payload ->> 'birth_date')::date,
    nullif(btrim(coalesce(p_payload ->> 'school', '')), ''),
    nullif(p_payload ->> 'requested_stage_id', '')::uuid,
    nullif(p_payload ->> 'requested_unit_id', '')::uuid,
    btrim(p_payload ->> 'guardian_name'),
    btrim(p_payload ->> 'guardian_relation'),
    btrim(p_payload ->> 'guardian_phone'),
    nullif(btrim(coalesce(p_payload ->> 'guardian_email', '')), ''),
    nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
    coalesce((p_payload ->> 'is_synthetic')::boolean, false),
    app.current_user_id(), app.current_user_id()
  )
  returning id into v_id;

  application_id := v_id;
  reference := v_ref;
  return next;
end $$;

revoke all on function app.record_admission(jsonb, uuid) from public, anon;
grant execute on function app.record_admission(jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------- the door closes on the client
-- `public.members_save` is what a screen calls; `app.members_save` behind it keeps editing a member. Creation through
-- this door is refused with a code the interface turns into a sentence, and the message names the caller it refuses so
-- a log reader can tell this apart from a permission refusal: the answer is not "you may not", it is "not here".
create or replace function public.members_save(p_organization uuid, p_member jsonb, p_member_id uuid default null)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public, app
as $$
begin
  if p_member_id is null and coalesce(p_member ->> 'member_id', '') = '' then
    -- Raised here rather than through `app.save_problem`: this function runs with the caller's rights, and the problem
    -- raiser is not theirs to call. The shape is the same: 22023, a code, an empty parameter object.
    raise exception using errcode = '22023', message = 'member_creation_via_admission', detail = '{}';
  end if;
  return app.members_save(p_organization, p_member, p_member_id);
end $$;

revoke all on function public.members_save(uuid, jsonb, uuid) from public, anon;
grant execute on function public.members_save(uuid, jsonb, uuid) to authenticated;

comment on function public.members_save(uuid, jsonb, uuid) is
  'Edits an existing member. Creation is refused (member_creation_via_admission): a member row comes from an approved admission, or from import.';
-- Records itself, so the drift gate can see it and the harness proves the row exists.
insert into supabase_migrations.schema_migrations (version, name)
values ('0283', 'admission_conversion_rules')
on conflict (version) do nothing;
