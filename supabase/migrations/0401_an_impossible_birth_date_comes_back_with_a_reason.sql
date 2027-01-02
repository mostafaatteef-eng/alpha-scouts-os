-- 0401_an_impossible_birth_date_comes_back_with_a_reason.sql
--
-- The intake screen let a birth date of 1990 through, and the row was refused by `admission_birth_ck` (0281), which
-- answers with a constraint name; the screen could not turn that into a sentence and showed «تعذّر إتمام العملية.
-- حاول مرة أخرى.» The person filling the form had no way to know which field was wrong.
--
-- Measured on production before this file: `app.record_admission` with a 1990 birth date raised
-- `admission_birth_ck` (23514) and wrote nothing; the same payload with 2014 wrote `APP-2027-0007`. So the function
-- works and the write path was never closed — the defect was the missing reason.
--
-- The rule the table already enforces is asked here first, under a problem code the screen can name
-- (`birth_date_invalid` for a date that is not a date, `birth_date_out_of_range` for one outside the window). The
-- constraint stays where it is: this is a guard in front of it, not a replacement.
--
-- The body is 0283's, re-issued rather than edited: 0283 is applied and immutable. And the file executes what it
-- produced instead of reading its text: it calls the function with the impossible date and asserts the named refusal
-- comes back, which runs the whole body without writing a row.

begin;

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
  v_birth date;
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

  -- 0401: the date has to be one the table will accept, and the refusal has to be a sentence the screen can show.
  -- `admission_birth_ck` (0281) refuses a date at or before 1990-01-01 or not in the past, but a check constraint
  -- answers with its own name and the screen turned that into «تعذّر إتمام العملية». The same rule is asked here
  -- first, under a problem code, so the reason reaches the person filling the form.
  begin
    v_birth := (p_payload ->> 'birth_date')::date;
  exception when others then
    perform app.save_problem('birth_date_invalid');
  end;
  if v_birth <= date '1990-01-01' or v_birth >= app.cairo_today() then
    perform app.save_problem('birth_date_out_of_range', jsonb_build_object('after', '1990-01-01', 'before', app.cairo_today()));
  end if;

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

do $$
declare
  v_claims text;
  v_owner uuid;
  v_org uuid;
  v_code text;
  v_payload jsonb;
begin
  select ur.user_id into v_owner from user_roles ur where ur.role_code in ('admin', 'group_founder') order by ur.granted_at limit 1;
  select id into v_org from organizations order by created_at limit 1;

  if v_owner is null or v_org is null then
    raise notice '0401: nothing to execute against yet; the body was replaced and will run on first use';
    return;
  end if;

  v_claims := nullif(current_setting('request.jwt.claims', true), '');
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner::text)::text, true);

  v_payload := jsonb_build_object(
    'first_name_ar', 'فحص', 'father_name_ar', 'فحص', 'last_name_ar', 'فحص',
    'gender', 'male', 'birth_date', '1990-01-01',
    'guardian_name', 'فحص', 'guardian_relation', 'أب', 'guardian_phone', '01000000000');

  begin
    perform * from public.record_admission(v_payload, v_org);
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    raise exception '0401: a 1990 birth date was accepted; the guard is not in the path';
  exception
    when sqlstate '22023' then
      get stacked diagnostics v_code = message_text;
      perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
      if v_code <> 'birth_date_out_of_range' then
        raise exception '0401: the refusal came back as «%», not as a named birth-date problem', v_code;
      end if;
  end;

  raise notice '0401: an impossible birth date comes back as birth_date_out_of_range, and nothing was written';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0401', 'an_impossible_birth_date_comes_back_with_a_reason', 'asos-agent')
on conflict (version) do nothing;

commit;
