-- 0059_members_save.sql — adding a member and editing one, from the screen.
--
-- The registry could read and search; nothing in the product could write a member except an approved application and
-- the import. The screen needs both halves: the values a form starts from (`app.member_for_edit`) and one function that
-- writes a new member or an existing one (`app.members_save`).
--
-- Two rules shape it:
--   * **A refusal is a code.** The function raises with `message` = a code and `detail` = its parameters as JSON, so
--     the interface writes the sentence (`members.save.problem.*`). A wording change is not a migration.
--   * **The database decides, the function explains.** Placement, capacity and gender rules are already triggers
--     (`app.check_member_placement`). This function asks the same questions first so the screen can name the field,
--     and lets the trigger be the enforcement: if the two ever disagree, the trigger wins and the write fails.
--
-- The membership number is issued here, not typed: `app.issue_membership_number` marks the transaction so the guard on
-- `members` accepts exactly the number it allocated. An existing member's number never changes (0015).

-- ---------------------------------------------------------------- refusals as codes

create or replace function app.save_problem(p_code text, p_params jsonb default '{}'::jsonb)
returns void
language plpgsql
as $$
begin
  raise exception using errcode = '22023', message = p_code, detail = coalesce(p_params, '{}'::jsonb)::text;
end $$;

revoke all on function app.save_problem(text, jsonb) from public;

-- ---------------------------------------------------------------- what the form starts from

create or replace function app.member_for_edit(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_body jsonb;
begin
  if not (app.is_admin() or app.has_permission('members.view', null)) then
    raise exception 'not allowed to read a member' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'member_id', m.id,
    'scout_code', m.scout_code,
    'first_name_ar', m.first_name_ar,
    'last_name_ar', m.last_name_ar,
    'first_name_en', m.first_name_en,
    'last_name_en', m.last_name_en,
    'gender', m.gender::text,
    'birth_date', to_char(m.birth_date, 'YYYY-MM-DD'),
    'stage_id', m.stage_id,
    'unit_id', m.unit_id,
    'status', m.status::text,
    'joined_on', to_char(m.joined_on, 'YYYY-MM-DD'),
    'school', m.school,
    'notes', m.notes,
    'guardian_name', g.full_name,
    'guardian_phone', g.phone,
    'guardian_email', g.email,
    'guardian_relation', mg.relation
  )
  into v_body
  from members m
  left join member_guardians mg on mg.member_id = m.id and mg.is_primary
  left join guardians g on g.id = mg.guardian_id
  where m.id = p_member
  limit 1;

  if v_body is null then
    perform app.save_problem('member_not_found');
  end if;
  return v_body;
end $$;

revoke all on function app.member_for_edit(uuid) from public;
grant execute on function app.member_for_edit(uuid) to authenticated;

-- ---------------------------------------------------------------- the write

create or replace function app.members_save(
  p_organization uuid,
  p_member jsonb,
  p_member_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_first_ar text;
  v_last_ar text;
  v_first_en text;
  v_last_en text;
  v_gender text;
  v_birth text;
  v_stage_id uuid;
  v_unit_id uuid;
  v_status text;
  v_joined text;
  v_school text;
  v_notes text;
  v_code text;
  v_guardian text;
  v_phone text;
  v_relation text;
  v_email text;
  v_stage scout_stages%rowtype;
  v_unit units%rowtype;
  v_member members%rowtype;
  v_taken int;
  v_guardian_id uuid;
  v_created boolean := false;
begin
  if p_member is null or jsonb_typeof(p_member) <> 'object' then
    perform app.save_problem('member_missing');
  end if;

  if p_member_id is null then
    if not (app.is_admin() or app.has_permission('members.create', null)) then
      raise exception 'not allowed to create a member' using errcode = '42501';
    end if;
  else
    if not (app.is_admin() or app.has_permission('members.update', null)) then
      raise exception 'not allowed to edit a member' using errcode = '42501';
    end if;
    select * into v_member from members where id = p_member_id and organization_id = p_organization;
    if not found then
      perform app.save_problem('member_not_found');
    end if;
  end if;

  v_first_ar := btrim(coalesce(p_member ->> 'first_name_ar', ''));
  v_last_ar := btrim(coalesce(p_member ->> 'last_name_ar', ''));
  v_first_en := nullif(btrim(coalesce(p_member ->> 'first_name_en', '')), '');
  v_last_en := nullif(btrim(coalesce(p_member ->> 'last_name_en', '')), '');
  v_gender := lower(btrim(coalesce(p_member ->> 'gender', '')));
  v_birth := btrim(coalesce(p_member ->> 'birth_date', ''));
  v_stage_id := nullif(btrim(coalesce(p_member ->> 'stage_id', '')), '')::uuid;
  v_unit_id := nullif(btrim(coalesce(p_member ->> 'unit_id', '')), '')::uuid;
  v_status := lower(btrim(coalesce(p_member ->> 'status', '')));
  v_joined := btrim(coalesce(p_member ->> 'joined_on', ''));
  v_school := nullif(btrim(coalesce(p_member ->> 'school', '')), '');
  v_notes := nullif(btrim(coalesce(p_member ->> 'notes', '')), '');
  v_code := btrim(coalesce(p_member ->> 'scout_code', ''));
  v_guardian := btrim(coalesce(p_member ->> 'guardian_name', ''));
  v_phone := btrim(coalesce(p_member ->> 'guardian_phone', ''));
  v_relation := btrim(coalesce(p_member ->> 'guardian_relation', ''));
  v_email := nullif(btrim(coalesce(p_member ->> 'guardian_email', '')), '');

  if v_first_ar = '' then perform app.save_problem('first_name_required'); end if;
  if v_last_ar = '' then perform app.save_problem('last_name_required'); end if;

  if v_gender in ('ذكر', 'male', 'm') then v_gender := 'male';
  elsif v_gender in ('أنثى', 'انثى', 'female', 'f') then v_gender := 'female';
  else perform app.save_problem('gender_invalid');
  end if;

  if v_birth = '' then
    perform app.save_problem('birth_date_required');
  elsif v_birth !~ '^\d{4}-\d{2}-\d{2}$' then
    perform app.save_problem('birth_date_format');
  else
    begin
      perform v_birth::date;
    exception when others then
      perform app.save_problem('birth_date_invalid');
    end;
  end if;

  if v_joined <> '' and v_joined !~ '^\d{4}-\d{2}-\d{2}$' then
    perform app.save_problem('joined_on_format');
  end if;

  if v_status = '' then
    v_status := case when p_member_id is null then 'applicant' else v_member.status::text end;
  elsif v_status not in ('applicant', 'active', 'suspended', 'alumni', 'withdrawn') then
    perform app.save_problem('status_unknown', jsonb_build_object('status', v_status));
  end if;

  if v_stage_id is null then perform app.save_problem('stage_required'); end if;
  select * into v_stage from scout_stages where id = v_stage_id and organization_id = p_organization;
  if not found then perform app.save_problem('stage_not_found'); end if;

  if v_unit_id is null then perform app.save_problem('unit_required'); end if;
  select * into v_unit from units u
    join organizational_sections s on s.id = u.section_id
    where u.id = v_unit_id and s.organization_id = p_organization;
  if not found then perform app.save_problem('unit_not_found'); end if;

  if v_unit.stage_id <> v_stage.id then
    perform app.save_problem('unit_not_in_stage', jsonb_build_object('unit', v_unit.code, 'stage', v_stage.code));
  end if;
  if v_stage.gender <> 'mixed' and v_stage.gender::text <> v_gender then
    perform app.save_problem('gender_not_stage', jsonb_build_object('stage', v_stage.code));
  end if;
  if v_unit.gender is not null and v_unit.gender <> 'mixed' and v_unit.gender::text <> v_gender then
    perform app.save_problem('gender_not_unit', jsonb_build_object('unit', v_unit.code));
  end if;

  -- The number is the registry's, not the form's. A number typed on an existing member is ignored, and the trigger in
  -- 0015 refuses a change to it: an issued number that can be edited is a number that cannot be quoted.
  if p_member_id is null and v_code <> '' then
    if v_code !~ '^[A-Za-z0-9][A-Za-z0-9-]{1,19}$' then
      perform app.save_problem('scout_code_format');
    end if;
    if exists (select 1 from members m where m.organization_id = p_organization and lower(m.scout_code) = lower(v_code)) then
      perform app.save_problem('scout_code_taken', jsonb_build_object('code', v_code));
    end if;
  end if;

  -- Capacity is a rule with a consequence: a unit of twelve does not take a thirteenth active member. The trigger
  -- enforces it; asking here is what lets the screen say which unit is full.
  if v_status = 'active' then
    select count(*) into v_taken from members m
      where m.unit_id = v_unit.id and m.status = 'active' and m.id is distinct from p_member_id;
    if v_taken >= v_unit.capacity then
      perform app.save_problem('unit_full', jsonb_build_object('unit', v_unit.code, 'capacity', v_unit.capacity::text));
    end if;
  end if;

  -- A guardian is optional, but half a guardian is not: a name with no number, or a number with no name.
  if v_guardian <> '' or v_phone <> '' then
    if v_guardian = '' then perform app.save_problem('guardian_name_required'); end if;
    if v_phone = '' then perform app.save_problem('guardian_phone_required'); end if;
    if v_relation = '' then perform app.save_problem('guardian_relation_required'); end if;
  end if;
  if v_phone <> '' then
    v_phone := regexp_replace(v_phone, '[\s\-()]', '', 'g');
    v_phone := translate(v_phone, '٠١٢٣٤٥٦٧٨٩', '0123456789');
    if v_phone ~ '^0\d{9,10}$' then
      v_phone := '+20' || substr(v_phone, 2);
    end if;
    if v_phone !~ '^\+?[0-9]{8,15}$' then
      perform app.save_problem('guardian_phone_invalid');
    end if;
  end if;

  if p_member_id is null then
    insert into members (organization_id, scout_code, first_name_ar, last_name_ar, first_name_en, last_name_en,
                         gender, birth_date, stage_id, unit_id, status, joined_on, school, notes)
    values (p_organization,
            case when v_code <> '' then v_code else app.issue_membership_number(p_organization) end,
            v_first_ar, v_last_ar, v_first_en, v_last_en,
            v_gender::app.gender, v_birth::date, v_stage.id, v_unit.id,
            v_status::app.member_status, nullif(v_joined, '')::date, v_school, v_notes)
    returning * into v_member;
    v_created := true;
  else
    update members m set
      first_name_ar = v_first_ar,
      last_name_ar = v_last_ar,
      first_name_en = v_first_en,
      last_name_en = v_last_en,
      gender = v_gender::app.gender,
      birth_date = v_birth::date,
      stage_id = v_stage.id,
      unit_id = v_unit.id,
      status = v_status::app.member_status,
      joined_on = nullif(v_joined, '')::date,
      school = v_school,
      notes = v_notes
    where m.id = p_member_id
    returning * into v_member;
  end if;

  -- One guardian per phone number: two children of one parent share the parent, not two copies of them.
  if v_guardian = '' and v_phone = '' and p_member_id is not null then
    -- The form cleared the guardian: the link goes, the person stays. Removing the guardian row itself could take a
    -- parent away from a sibling who is still in the unit.
    delete from member_guardians mg where mg.member_id = v_member.id;
  end if;
  if v_guardian <> '' and v_phone <> '' then
    select g.id into v_guardian_id from guardians g where g.phone = v_phone limit 1;
    if v_guardian_id is null then
      insert into guardians (full_name, phone, email)
      values (v_guardian, v_phone, v_email)
      returning id into v_guardian_id;
    else
      update guardians g set full_name = v_guardian, email = coalesce(v_email, g.email) where g.id = v_guardian_id;
    end if;

    delete from member_guardians mg where mg.member_id = v_member.id;
    insert into member_guardians (member_id, guardian_id, relation, is_primary)
    values (v_member.id, v_guardian_id, v_relation, true);
  end if;

  perform app.audit_write(
    case when v_created then 'members.created' else 'members.updated' end,
    'members', v_member.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'scout_code', v_member.scout_code,
                       'unit', v_unit.code, 'stage', v_stage.code, 'status', v_status),
    'internal');

  return jsonb_build_object('member_id', v_member.id, 'scout_code', v_member.scout_code, 'created', v_created);
end $$;

revoke all on function app.members_save(uuid, jsonb, uuid) from public;
grant execute on function app.members_save(uuid, jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------- public wrappers
-- The browser calls one named thing per operation. Invoker rights, so row level security still decides what is visible.

create or replace function public.member_for_edit(p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.member_for_edit(p_member)
$$;

create or replace function public.members_save(p_organization uuid, p_member jsonb, p_member_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.members_save(p_organization, p_member, p_member_id)
$$;

revoke all on function public.member_for_edit(uuid) from public;
revoke all on function public.members_save(uuid, jsonb, uuid) from public;
revoke all on function public.member_for_edit(uuid) from anon;
revoke all on function public.members_save(uuid, jsonb, uuid) from anon;
grant execute on function public.member_for_edit(uuid) to authenticated;
grant execute on function public.members_save(uuid, jsonb, uuid) to authenticated;
