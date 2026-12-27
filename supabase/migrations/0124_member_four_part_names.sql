-- 0124_member_four_part_names.sql
-- Arabic member names are four required parts: first, father, grandfather and family.
-- English name parts remain optional. Existing data is preserved; missing parts are never fabricated.
alter table public.members add column if not exists father_name_ar text, add column if not exists grandfather_name_ar text, add column if not exists father_name_en text, add column if not exists grandfather_name_en text;
create index if not exists members_full_name_search_idx on public.members using gin (to_tsvector('simple'::regconfig, coalesce(first_name_ar,'') || ' ' || coalesce(father_name_ar,'') || ' ' || coalesce(grandfather_name_ar,'') || ' ' || coalesce(last_name_ar,'')));
create or replace function app.member_for_edit(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_body jsonb;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'member_id', m.id,
    'scout_code', m.scout_code,
    'first_name_ar', m.first_name_ar,
    'father_name_ar', m.father_name_ar,
    'grandfather_name_ar', m.grandfather_name_ar,
    'last_name_ar', m.last_name_ar,
    'first_name_en', m.first_name_en,
    'father_name_en', m.father_name_en,
    'grandfather_name_en', m.grandfather_name_en,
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
  from public.members m
  left join public.member_guardians mg
    on mg.member_id = m.id and mg.is_primary
  left join public.guardians g
    on g.id = mg.guardian_id
  where m.id = p_member
    and (
      app.is_admin()
      or app.can_access_member(m.id)
      or m.unit_id in (select unit_id from app.member_registry_units())
    )
  limit 1;

  if v_body is null then
    perform app.save_problem('member_not_found');
  end if;

  return v_body;
end $$;
revoke all on function app.member_for_edit(uuid) from public;
grant execute on function app.member_for_edit(uuid) to authenticated;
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
  v_father_ar text;
  v_grandfather_ar text;
  v_last_ar text;
  v_first_en text;
  v_father_en text;
  v_grandfather_en text;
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
  v_father_ar := btrim(coalesce(p_member ->> 'father_name_ar', ''));
  v_grandfather_ar := btrim(coalesce(p_member ->> 'grandfather_name_ar', ''));
  v_last_ar := btrim(coalesce(p_member ->> 'last_name_ar', ''));
  v_first_en := nullif(btrim(coalesce(p_member ->> 'first_name_en', '')), '');
  v_father_en := nullif(btrim(coalesce(p_member ->> 'father_name_en', '')), '');
  v_grandfather_en := nullif(btrim(coalesce(p_member ->> 'grandfather_name_en', '')), '');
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
  if v_father_ar = '' then perform app.save_problem('father_name_required'); end if;
  if v_grandfather_ar = '' then perform app.save_problem('grandfather_name_required'); end if;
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
    insert into members (organization_id, scout_code, first_name_ar, father_name_ar, grandfather_name_ar, last_name_ar,
                         first_name_en, father_name_en, grandfather_name_en, last_name_en,
                         gender, birth_date, stage_id, unit_id, status, joined_on, school, notes)
    values (p_organization,
            case when v_code <> '' then v_code else app.issue_membership_number(p_organization) end,
            v_first_ar, v_father_ar, v_grandfather_ar, v_last_ar,
            v_first_en, v_father_en, v_grandfather_en, v_last_en,
            v_gender::app.gender, v_birth::date, v_stage.id, v_unit.id,
            v_status::app.member_status, nullif(v_joined, '')::date, v_school, v_notes)
    returning * into v_member;
    v_created := true;
  else
    update members m set
      first_name_ar = v_first_ar,
      father_name_ar = v_father_ar,
      grandfather_name_ar = v_grandfather_ar,
      last_name_ar = v_last_ar,
      first_name_en = v_first_en,
      father_name_en = v_father_en,
      grandfather_name_en = v_grandfather_en,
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
create or replace function app.search_members(
  p_organization uuid,
  p_query text default null,
  p_stage uuid default null,
  p_unit uuid default null,
  p_status app.member_status default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  member_id uuid, scout_code text, full_name_ar text, full_name_en text,
  gender app.gender, birth_date date, status app.member_status,
  stage_code text, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  is_synthetic boolean, total_count int
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_all boolean := app.is_admin();
  v_units uuid[];
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(array_agg(u.unit_id), '{}'::uuid[]) into v_units from app.member_registry_units() u;

  return query
  with matched as (
    select m.*,
           st.code as st_code, st.name_ar as st_ar, st.name_en as st_en,
           u.code as un_code, u.name_ar as un_ar, u.name_en as un_en
      from members m
      join scout_stages st on st.id = m.stage_id
      join units u on u.id = m.unit_id
     where m.organization_id = p_organization
       and (v_all or m.unit_id = any (v_units) or app.can_access_member(m.id))
       and (p_stage is null or m.stage_id = p_stage)
       and (p_unit is null or m.unit_id = p_unit)
       and (p_status is null or m.status = p_status)
       and (
         nullif(btrim(coalesce(p_query, '')), '') is null
         or m.scout_code ilike '%' || btrim(p_query) || '%'
         or concat_ws(' ', m.first_name_ar, m.father_name_ar, m.grandfather_name_ar, m.last_name_ar) ilike '%' || btrim(p_query) || '%'
         or nullif(concat_ws(' ', nullif(btrim(m.first_name_en), ''), nullif(btrim(m.father_name_en), ''), nullif(btrim(m.grandfather_name_en), ''), nullif(btrim(m.last_name_en), '')), '') ilike '%' || btrim(p_query) || '%'
       )
  )
  select m.member_id, m.scout_code, m.full_name_ar, m.full_name_en, m.gender, m.birth_date, m.status,
         m.st_code, m.st_ar, m.st_en, m.unit_id, m.un_code, m.un_ar, m.un_en, m.is_synthetic,
         (select count(*)::int from matched)
    from (
      select m.id as member_id, m.scout_code,
             concat_ws(' ', m.first_name_ar, m.father_name_ar, m.grandfather_name_ar, m.last_name_ar) as full_name_ar,
             nullif(concat_ws(' ', nullif(btrim(m.first_name_en), ''), nullif(btrim(m.father_name_en), ''), nullif(btrim(m.grandfather_name_en), ''), nullif(btrim(m.last_name_en), '')), '') as full_name_en,
             m.gender, m.birth_date, m.status,
             m.st_code, m.st_ar, m.st_en, m.unit_id, m.un_code, m.un_ar, m.un_en, m.is_synthetic
        from matched m
       order by m.last_name_ar, m.grandfather_name_ar, m.father_name_ar, m.first_name_ar, m.scout_code
       limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(coalesce(p_offset, 0), 0)
    ) m;
end $$;
revoke all on function app.search_members(uuid, text, uuid, uuid, app.member_status, integer, integer) from public;
grant execute on function app.search_members(uuid, text, uuid, uuid, app.member_status, integer, integer) to authenticated;
create or replace function app.count_members(p_organization uuid, p_query text default null, p_status text default null)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_all boolean := app.is_admin();
  v_units uuid[];
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(array_agg(u.unit_id), '{}'::uuid[]) into v_units from app.member_registry_units() u;

  return (
    select count(*)::int
      from members m
     where m.organization_id = p_organization
       and (v_all or m.unit_id = any (v_units) or app.can_access_member(m.id))
       and (p_status is null or m.status = p_status::app.member_status)
       and (
         nullif(btrim(coalesce(p_query, '')), '') is null
         or m.scout_code ilike '%' || btrim(p_query) || '%'
         or concat_ws(' ', m.first_name_ar, m.father_name_ar, m.grandfather_name_ar, m.last_name_ar) ilike '%' || btrim(p_query) || '%'
         or nullif(concat_ws(' ', nullif(btrim(m.first_name_en), ''), nullif(btrim(m.father_name_en), ''), nullif(btrim(m.grandfather_name_en), ''), nullif(btrim(m.last_name_en), '')), '') ilike '%' || btrim(p_query) || '%'
       )
  );
end $$;
revoke all on function app.count_members(uuid, text, text) from public;
grant execute on function app.count_members(uuid, text, text) to authenticated;
create or replace function app.member_card(p_member uuid)
returns table (
  member_id uuid, scout_code text, full_name_ar text, full_name_en text,
  gender app.gender, birth_date date, status app.member_status, joined_on date,
  stage_code text, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  is_synthetic boolean, guardians jsonb
)
language sql stable as $$
  select m.id, m.scout_code,
         concat_ws(' ', m.first_name_ar, m.father_name_ar, m.grandfather_name_ar, m.last_name_ar),
         nullif(concat_ws(' ', nullif(btrim(m.first_name_en), ''), nullif(btrim(m.father_name_en), ''), nullif(btrim(m.grandfather_name_en), ''), nullif(btrim(m.last_name_en), '')), ''),
         m.gender, m.birth_date, m.status, m.joined_on,
         st.code, st.name_ar, st.name_en,
         u.id, u.code, u.name_ar, u.name_en, m.is_synthetic,
         coalesce((
           select jsonb_agg(jsonb_build_object('name', g.full_name, 'relation', mg.relation, 'primary', mg.is_primary)
                            order by mg.is_primary desc, g.full_name)
           from member_guardians mg join guardians g on g.id = mg.guardian_id
           where mg.member_id = m.id
         ), '[]'::jsonb)
  from members m
  join scout_stages st on st.id = m.stage_id
  join units u on u.id = m.unit_id
  where m.id = p_member
$$;
grant execute on function app.member_card(uuid) to authenticated;
create or replace function app.members_import_validate(p_organization uuid, p_rows jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row jsonb;
  v_index int := 1;
  v_row_no int;
  v_errors jsonb := '[]'::jsonb;
  v_clean jsonb := '[]'::jsonb;
  v_first_ar text;
  v_father_ar text;
  v_grandfather_ar text;
  v_last_ar text;
  v_gender text;
  v_birth text;
  v_stage text;
  v_section text;
  v_unit text;
  v_status text;
  v_joined text;
  v_code text;
  v_guardian text;
  v_phone text;
  v_relation text;
  v_stage_row scout_stages%rowtype;
  v_stage_ok boolean := false;
  v_unit_row units%rowtype;
  v_section_id uuid;
  v_problems jsonb := '[]'::jsonb;
  v_key text;
  v_seen text[] := array[]::text[];
  v_capacity_used jsonb := '{}'::jsonb;
  v_status_counts jsonb := '{"active":0,"applicant":0,"suspended":0,"alumni":0,"withdrawn":0}'::jsonb;
begin
  if p_rows is null or coalesce(jsonb_typeof(p_rows), 'missing') <> 'array' then
    raise exception 'an import needs an array of rows' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    raise exception 'the file has no rows' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 1000 then
    raise exception 'an import is at most 1000 rows; this file has %', jsonb_array_length(p_rows) using errcode = '22023';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_index := v_index + 1;
    v_row_no := v_index;
    v_problems := '[]'::jsonb;

    v_first_ar := btrim(coalesce(v_row ->> 'first_name_ar', ''));
    v_father_ar := btrim(coalesce(v_row ->> 'father_name_ar', ''));
    v_grandfather_ar := btrim(coalesce(v_row ->> 'grandfather_name_ar', ''));
    v_last_ar := btrim(coalesce(v_row ->> 'last_name_ar', ''));
    v_gender := lower(btrim(coalesce(v_row ->> 'gender', '')));
    v_birth := btrim(coalesce(v_row ->> 'birth_date', ''));
    v_stage := lower(btrim(coalesce(v_row ->> 'stage_code', '')));
    v_section := lower(btrim(coalesce(v_row ->> 'section_code', '')));
    v_unit := btrim(coalesce(v_row ->> 'unit_code', ''));
    v_status := lower(btrim(coalesce(v_row ->> 'status', '')));
    v_joined := btrim(coalesce(v_row ->> 'joined_on', ''));
    v_code := btrim(coalesce(v_row ->> 'scout_code', ''));
    v_guardian := btrim(coalesce(v_row ->> 'guardian_name', ''));
    v_phone := btrim(coalesce(v_row ->> 'guardian_phone', ''));
    v_relation := btrim(coalesce(v_row ->> 'guardian_relation', ''));

    if v_first_ar = '' then v_problems := v_problems || app.import_problem('first_name_required'); end if;
    if v_father_ar = '' then v_problems := v_problems || app.import_problem('father_name_required'); end if;
    if v_grandfather_ar = '' then v_problems := v_problems || app.import_problem('grandfather_name_required'); end if;
    if v_last_ar = '' then v_problems := v_problems || app.import_problem('last_name_required'); end if;

    -- gender: the two words the sheet may use, in either language
    if v_gender in ('ذكر', 'male', 'm') then v_gender := 'male';
    elsif v_gender in ('أنثى', 'انثى', 'female', 'f') then v_gender := 'female';
    else v_problems := v_problems || app.import_problem('gender_invalid'); end if;

    -- dates: ISO only. `05/03/2027` is two different dates depending on who wrote it, and a guessed birth date is
    -- worse than a refused row.
    if v_birth = '' then
      v_problems := v_problems || app.import_problem('birth_date_required');
    elsif v_birth !~ '^\d{4}-\d{2}-\d{2}$' then
      v_problems := v_problems || app.import_problem('birth_date_format');
    else
      begin
        perform v_birth::date;
      exception when others then
        v_problems := v_problems || app.import_problem('birth_date_invalid');
      end;
    end if;

    if v_joined <> '' and v_joined !~ '^\d{4}-\d{2}-\d{2}$' then
      v_problems := v_problems || app.import_problem('joined_on_format');
    end if;

    if v_status = '' then
      v_status := 'active';
    elsif v_status not in ('applicant', 'active', 'suspended', 'alumni', 'withdrawn') then
      v_problems := v_problems || app.import_problem('status_unknown', jsonb_build_object('status', v_status));
    end if;

    -- the structure, by code
    select * into v_stage_row from scout_stages st
      where st.organization_id = p_organization and st.code = v_stage limit 1;
    v_stage_ok := found;
    if not v_stage_ok then
      v_problems := v_problems || app.import_problem('stage_not_found', jsonb_build_object('stage', nullif(v_stage, '')));
    end if;

    select s.id into v_section_id from organizational_sections s
      where s.organization_id = p_organization and s.code = v_section limit 1;
    if v_section_id is null then
      v_problems := v_problems || app.import_problem('section_not_found', jsonb_build_object('section', nullif(v_section, '')));
    else
      select * into v_unit_row from units u
        where u.section_id = v_section_id and u.code = v_unit limit 1;
      if not found then
        v_problems := v_problems || app.import_problem('unit_not_in_section', jsonb_build_object('unit', nullif(v_unit, ''), 'section', nullif(v_section, '')));
      else
        -- the same three questions the members trigger asks, asked here so the preview can answer them
        if v_stage_ok and v_unit_row.stage_id <> v_stage_row.id then
          v_problems := v_problems || app.import_problem('stage_not_unit_stage', jsonb_build_object('stage', nullif(v_stage, ''), 'unit', nullif(v_unit, '')));
        end if;
        if v_stage_row.gender <> 'mixed' and v_stage_row.gender::text <> v_gender then
          v_problems := v_problems || app.import_problem('gender_not_stage', jsonb_build_object('stage', nullif(v_stage, '')));
        end if;
        if v_unit_row.gender is not null and v_unit_row.gender <> 'mixed' and v_unit_row.gender::text <> v_gender then
          v_problems := v_problems || app.import_problem('gender_not_unit', jsonb_build_object('unit', nullif(v_unit, '')));
        end if;
      end if;
    end if;

    -- a number typed in the sheet is kept; an empty one is allocated at the write, not here
    if v_code <> '' and v_code !~ '^[A-Za-z0-9][A-Za-z0-9-]{1,19}$' then
      v_problems := v_problems || app.import_problem('scout_code_format');
    elsif v_code <> '' and exists (
      select 1 from members m where m.organization_id = p_organization and lower(m.scout_code) = lower(v_code)) then
      v_problems := v_problems || app.import_problem('scout_code_taken', jsonb_build_object('code', nullif(v_code, '')));
    end if;

    -- The guardian is optional: a member can exist without one, and a file without a phone column is not refused. What
    -- is refused is half a guardian — a name with no number to reach them on, or a number with no name.
    if v_guardian <> '' or v_phone <> '' then
      if v_guardian = '' then v_problems := v_problems || app.import_problem('guardian_name_required'); end if;
      if v_phone = '' then v_problems := v_problems || app.import_problem('guardian_phone_required'); end if;
      if v_relation = '' then v_problems := v_problems || app.import_problem('guardian_relation_required'); end if;
    end if;
    if v_phone <> '' then
      v_phone := regexp_replace(v_phone, '[\s\-()]', '', 'g');
      v_phone := translate(v_phone, '٠١٢٣٤٥٦٧٨٩', '0123456789');
      if v_phone ~ '^0\d{9,10}$' then
        v_phone := '+20' || substr(v_phone, 2);
      end if;
      if v_phone !~ '^\+?[0-9]{8,15}$' then
        v_problems := v_problems || app.import_problem('guardian_phone_invalid');
      end if;
    end if;

    -- a duplicate inside the file, or one that is already in the registry: the same child twice is the mistake this
    -- catches before it is written, so pressing the button twice cannot add the same person twice.
    v_key := lower(v_first_ar || '|' || v_father_ar || '|' || v_grandfather_ar || '|' || v_last_ar || '|' || v_birth);
    if v_key = any(v_seen) then
      v_problems := v_problems || app.import_problem('duplicate_in_file', jsonb_build_object('name', concat_ws(' ', v_first_ar, v_father_ar, v_grandfather_ar, v_last_ar)));
    else
      v_seen := v_seen || v_key;
      if v_birth ~ '^\d{4}-\d{2}-\d{2}$' and exists (
        select 1 from members m
        where m.organization_id = p_organization
          and lower(m.first_name_ar) = lower(v_first_ar)
          and lower(coalesce(m.father_name_ar, '')) = lower(v_father_ar)
          and lower(coalesce(m.grandfather_name_ar, '')) = lower(v_grandfather_ar)
          and lower(m.last_name_ar) = lower(v_last_ar)
          and m.birth_date = v_birth::date) then
        v_problems := v_problems || app.import_problem('member_exists', jsonb_build_object('name', concat_ws(' ', v_first_ar, v_father_ar, v_grandfather_ar, v_last_ar)));
      end if;
    end if;

    -- capacity, counting the rows of this same file: thirty rows into five free places is a preview answer
    if v_unit_row.id is not null and v_status = 'active' then
      v_capacity_used := jsonb_set(
        v_capacity_used,
        array[v_unit_row.id::text],
        to_jsonb(coalesce((v_capacity_used ->> v_unit_row.id::text)::int, 0) + 1)
      );
    end if;

    if jsonb_array_length(v_problems) = 0 then
      v_clean := v_clean || jsonb_build_array(jsonb_build_object(
        'row', v_row_no,
        'first_name_ar', v_first_ar,
        'father_name_ar', v_father_ar,
        'grandfather_name_ar', v_grandfather_ar,
        'last_name_ar', v_last_ar,
        'first_name_en', nullif(btrim(coalesce(v_row ->> 'first_name_en', '')), ''),
        'father_name_en', nullif(btrim(coalesce(v_row ->> 'father_name_en', '')), ''),
        'grandfather_name_en', nullif(btrim(coalesce(v_row ->> 'grandfather_name_en', '')), ''),
        'last_name_en', nullif(btrim(coalesce(v_row ->> 'last_name_en', '')), ''),
        'gender', v_gender,
        'birth_date', v_birth,
        'stage_id', case when v_stage_ok then v_stage_row.id else null end,
        'section_code', v_section,
        'unit_id', v_unit_row.id,
        'scout_code', nullif(v_code, ''),
        'joined_on', nullif(v_joined, ''),
        'status', v_status,
        'school', nullif(btrim(coalesce(v_row ->> 'school', '')), ''),
        'notes', nullif(btrim(coalesce(v_row ->> 'notes', '')), ''),
        'guardian_name', v_guardian,
        'guardian_phone', v_phone,
        'guardian_relation', v_relation,
        'guardian_email', nullif(btrim(coalesce(v_row ->> 'guardian_email', '')), '')
      ));
      v_status_counts := jsonb_set(v_status_counts, array[v_status], to_jsonb(coalesce((v_status_counts ->> v_status)::int, 0) + 1));
    else
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', v_row_no, 'problems', v_problems));
    end if;
  end loop;

  return jsonb_build_object(
    'rows', jsonb_array_length(p_rows),
    'valid', jsonb_array_length(v_clean),
    'invalid', jsonb_array_length(v_errors),
    'errors', v_errors,
    'clean', v_clean,
    'status_counts', v_status_counts,
    'capacity', v_capacity_used
  );
end $$;
revoke all on function app.members_import_validate(uuid, jsonb) from public;
grant execute on function app.members_import_validate(uuid, jsonb) to authenticated;
create or replace function app.members_import_commit(p_organization uuid, p_rows jsonb, p_filename text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_check jsonb;
  v_clean jsonb;
  v_batch uuid;
  v_row jsonb;
  v_member uuid;
  v_guardian uuid;
  v_guardians int := 0;
  v_actor uuid := app.current_user_id();
  v_used jsonb;
  v_unit units%rowtype;
begin
  if not app.has_permission('members.create') then
    raise exception 'not allowed to import members' using errcode = '42501';
  end if;

  v_check := app.members_import_validate(p_organization, p_rows);
  if (v_check ->> 'invalid')::int > 0 then
    -- The whole file or nothing: the first refused row is named, and the preview holds the rest.
    raise exception 'the file has % refused row(s); the first is row %',
      (v_check ->> 'invalid')::int, (v_check -> 'errors' -> 0 ->> 'row') using errcode = '22023';
  end if;
  v_clean := v_check -> 'clean';

  -- Capacity is checked again with the unit locked, because the preview counted the file, not the world.
  for v_row in select * from jsonb_array_elements(v_clean) loop
    if (v_row ->> 'status') = 'active' then
      select * into v_unit from units where id = (v_row ->> 'unit_id')::uuid for update;
      if (select count(*) from members m where m.unit_id = v_unit.id and m.status = 'active') >= v_unit.capacity then
        raise exception 'unit % is full (% of %)', v_unit.code, v_unit.capacity, v_unit.capacity using errcode = '22023';
      end if;
    end if;
  end loop;

  insert into member_imports (organization_id, filename, row_count, created_by)
  values (p_organization, nullif(btrim(coalesce(p_filename, '')), ''), jsonb_array_length(p_rows), v_actor)
  returning id into v_batch;

  for v_row in select * from jsonb_array_elements(v_clean) loop
    insert into members (
      organization_id, scout_code, first_name_ar, father_name_ar, grandfather_name_ar, last_name_ar,
      first_name_en, father_name_en, grandfather_name_en, last_name_en,
      gender, birth_date, stage_id, unit_id, status, joined_on, school, notes
    ) values (
      p_organization,
      coalesce(v_row ->> 'scout_code', app.next_membership_number(p_organization)),
      v_row ->> 'first_name_ar',
      v_row ->> 'father_name_ar',
      v_row ->> 'grandfather_name_ar',
      v_row ->> 'last_name_ar',
      v_row ->> 'first_name_en',
      v_row ->> 'father_name_en',
      v_row ->> 'grandfather_name_en',
      v_row ->> 'last_name_en',
      (v_row ->> 'gender')::app.gender,
      (v_row ->> 'birth_date')::date,
      (v_row ->> 'stage_id')::uuid,
      (v_row ->> 'unit_id')::uuid,
      (v_row ->> 'status')::app.member_status,
      nullif(v_row ->> 'joined_on', '')::date,
      v_row ->> 'school',
      v_row ->> 'notes'
    ) returning id into v_member;

    v_guardian := null;
    if nullif(btrim(coalesce(v_row ->> 'guardian_name', '')), '') is not null then
      -- One family is one guardian: the same number twice in a file is two children of the same parent, not two
      -- guardians, so an existing row with that number is reused.
      select g.id into v_guardian from guardians g where g.phone = v_row ->> 'guardian_phone' limit 1;
      if v_guardian is null then
        insert into guardians (full_name, phone, email)
        values (v_row ->> 'guardian_name', v_row ->> 'guardian_phone', v_row ->> 'guardian_email')
        returning id into v_guardian;
        v_guardians := v_guardians + 1;
      end if;

      insert into member_guardians (member_id, guardian_id, relation, is_primary)
      values (v_member, v_guardian, v_row ->> 'guardian_relation', true);
    end if;

    insert into member_import_rows (import_id, member_id, guardian_id) values (v_batch, v_member, v_guardian);
  end loop;

  update member_imports set inserted_count = (select count(*) from member_import_rows r where r.import_id = v_batch),
    guardian_count = v_guardians
  where id = v_batch;

  perform app.audit_write('members.imported', 'member_imports', v_batch, 'create', 'success',
    jsonb_build_object('organization_id', p_organization, 'rows', jsonb_array_length(p_rows),
      'inserted', jsonb_array_length(v_clean), 'guardians', v_guardians), 'internal');

  return jsonb_build_object(
    'import_id', v_batch,
    'inserted', jsonb_array_length(v_clean),
    'guardians', v_guardians,
    'status_counts', v_check -> 'status_counts'
  );
end $$;
revoke all on function app.members_import_commit(uuid, jsonb, text) from public;
grant execute on function app.members_import_commit(uuid, jsonb, text) to authenticated;
comment on column public.members.father_name_ar is 'Second part of the Arabic four-part member name.';
comment on column public.members.grandfather_name_ar is 'Third part of the Arabic four-part member name.';
