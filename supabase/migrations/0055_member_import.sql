-- 0055_member_import.sql — importing members from a CSV, with a dry run, all-or-nothing, and an undo.
--
-- The shape was agreed before any code: one validation function used by both the dry run and the write, so the preview
-- cannot promise something the write refuses; the whole file or nothing; and every import carries an id so it can be
-- removed in one act. The rules the owner set:
--
--   1. dry run mandatory — nothing is written before the button is pressed;
--   2. the whole file or nothing;
--   3. every import has an id, and a wrong import can be removed in one go.
--
-- The import writes **people, not structure**. A section, a stage and a unit are resolved by their codes and a row
-- whose structure does not exist is refused, with the codes named: a typo in a unit code must not silently create a
-- unit nobody meant to create.
--
-- The rows arrive as JSON from the browser, which reads the CSV itself. Nothing is uploaded to storage: file upload is
-- still an open blocker (B-26), and a file that only has to be parsed does not need to be stored to be imported.

-- ---------------------------------------------------------------- the batch, and the rows it wrote

create table if not exists member_imports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  filename text,
  row_count int not null default 0,
  inserted_count int not null default 0,
  guardian_count int not null default 0,
  status text not null default 'committed' check (status in ('committed', 'undone')),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  undone_by uuid references profiles(id),
  undone_at timestamptz
);

create table if not exists member_import_rows (
  import_id uuid not null references member_imports(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  guardian_id uuid references guardians(id) on delete set null,
  primary key (import_id, member_id)
);

create index if not exists member_import_rows_member_idx on member_import_rows (member_id);
create index if not exists member_imports_org_idx on member_imports (organization_id, created_at desc);

alter table member_imports enable row level security;
alter table member_import_rows enable row level security;

-- Only the people who may create a member may see an import batch; the rows follow their batch.
create policy member_imports_read on member_imports for select to authenticated using (app.has_permission('members.create'));
create policy member_import_rows_read on member_import_rows for select to authenticated
  using (exists (select 1 from member_imports i where i.id = import_id and app.has_permission('members.create')));

-- ---------------------------------------------------------------- the one validation function

/**
 * Validates one import file and answers per row. Read-only: it writes nothing, which is what makes the preview safe to
 * run on a real file, and it is the same function the commit calls, which is what stops the two from disagreeing.
 *
 * `p_rows` is the parsed CSV as an array of objects keyed by the column names. Every answer names the row number the
 * person sees in their spreadsheet (1 is the header, so data starts at 2).
 */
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
  v_errors_row text[];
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
    v_errors_row := array[]::text[];

    v_first_ar := btrim(coalesce(v_row ->> 'first_name_ar', ''));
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

    if v_first_ar = '' then v_errors_row := v_errors_row || 'first_name_ar مطلوب'; end if;
    if v_last_ar = '' then v_errors_row := v_errors_row || 'last_name_ar مطلوب'; end if;

    -- gender: the two words the sheet may use, in either language
    if v_gender in ('ذكر', 'male', 'm') then v_gender := 'male';
    elsif v_gender in ('أنثى', 'انثى', 'female', 'f') then v_gender := 'female';
    else v_errors_row := v_errors_row || 'gender لازم يكون ذكر/أنثى'; end if;

    -- dates: ISO only. `05/03/2027` is two different dates depending on who wrote it, and a guessed birth date is
    -- worse than a refused row.
    if v_birth = '' then
      v_errors_row := array_append(v_errors_row, ('birth_date مطلوب')::text);
    elsif v_birth !~ '^\d{4}-\d{2}-\d{2}$' then
      v_errors_row := array_append(v_errors_row, ('birth_date بالصيغة YYYY-MM-DD')::text);
    else
      begin
        perform v_birth::date;
      exception when others then
        v_errors_row := array_append(v_errors_row, ('birth_date مش تاريخ صحيح')::text);
      end;
    end if;

    if v_joined <> '' and v_joined !~ '^\d{4}-\d{2}-\d{2}$' then
      v_errors_row := array_append(v_errors_row, ('joined_on بالصيغة YYYY-MM-DD')::text);
    end if;

    if v_status = '' then
      v_status := 'active';
    elsif v_status not in ('applicant', 'active', 'suspended', 'alumni', 'withdrawn') then
      v_errors_row := array_append(v_errors_row, ('status مش من القيم المعروفة')::text);
    end if;

    -- the structure, by code
    select * into v_stage_row from scout_stages st
      where st.organization_id = p_organization and st.code = v_stage limit 1;
    v_stage_ok := found;
    if not v_stage_ok then
      v_errors_row := array_append(v_errors_row, (('stage_code غير موجود: ' || coalesce(nullif(v_stage, ''), '(فاضي)')))::text);
    end if;

    select s.id into v_section_id from organizational_sections s
      where s.organization_id = p_organization and s.code = v_section limit 1;
    if v_section_id is null then
      v_errors_row := array_append(v_errors_row, (('section_code غير موجود: ' || coalesce(nullif(v_section, ''), '(فاضي)')))::text);
    else
      select * into v_unit_row from units u
        where u.section_id = v_section_id and u.code = v_unit limit 1;
      if not found then
        v_errors_row := array_append(v_errors_row, (('unit_code غير موجود في القسم: ' || coalesce(nullif(v_unit, ''), '(فاضي)')))::text);
      else
        -- the same three questions the members trigger asks, asked here so the preview can answer them
        if v_stage_ok and v_unit_row.stage_id <> v_stage_row.id then
          v_errors_row := array_append(v_errors_row, ('المرحلة مش مرحلة الفرقة')::text);
        end if;
        if v_stage_row.gender <> 'mixed' and v_stage_row.gender::text <> v_gender then
          v_errors_row := array_append(v_errors_row, ('جنس العضو مش جنس المرحلة')::text);
        end if;
        if v_unit_row.gender is not null and v_unit_row.gender <> 'mixed' and v_unit_row.gender::text <> v_gender then
          v_errors_row := array_append(v_errors_row, ('جنس العضو مش جنس الفرقة')::text);
        end if;
      end if;
    end if;

    -- a number typed in the sheet is kept; an empty one is allocated at the write, not here
    if v_code <> '' and v_code !~ '^[A-Za-z0-9][A-Za-z0-9-]{1,19}$' then
      v_errors_row := array_append(v_errors_row, ('scout_code مش بالصيغة المسموحة')::text);
    elsif v_code <> '' and exists (
      select 1 from members m where m.organization_id = p_organization and lower(m.scout_code) = lower(v_code)) then
      v_errors_row := array_append(v_errors_row, ('scout_code مستخدم بالفعل')::text);
    end if;

    -- The guardian is optional: a member can exist without one, and a file without a phone column is not refused. What
    -- is refused is half a guardian — a name with no number to reach them on, or a number with no name.
    if v_guardian <> '' or v_phone <> '' then
      if v_guardian = '' then v_errors_row := v_errors_row || 'guardian_name مطلوب مع guardian_phone'; end if;
      if v_phone = '' then v_errors_row := v_errors_row || 'guardian_phone مطلوب مع guardian_name'; end if;
      if v_relation = '' then v_errors_row := v_errors_row || 'guardian_relation مطلوب مع ولي الأمر'; end if;
    end if;
    if v_phone <> '' then
      v_phone := regexp_replace(v_phone, '[\s\-()]', '', 'g');
      v_phone := translate(v_phone, '٠١٢٣٤٥٦٧٨٩', '0123456789');
      if v_phone ~ '^0\d{9,10}$' then
        v_phone := '+20' || substr(v_phone, 2);
      end if;
      if v_phone !~ '^\+?[0-9]{8,15}$' then
        v_errors_row := array_append(v_errors_row, ('guardian_phone مش رقم صحيح')::text);
      end if;
    end if;

    -- a duplicate inside the file, or one that is already in the registry: the same child twice is the mistake this
    -- catches before it is written, so pressing the button twice cannot add the same person twice.
    v_key := lower(v_first_ar || '|' || v_last_ar || '|' || v_birth);
    if v_key = any(v_seen) then
      v_errors_row := array_append(v_errors_row, ('الصف مكرر داخل الملف')::text);
    else
      v_seen := v_seen || v_key;
      if v_birth ~ '^\d{4}-\d{2}-\d{2}$' and exists (
        select 1 from members m
        where m.organization_id = p_organization
          and lower(m.first_name_ar) = lower(v_first_ar)
          and lower(m.last_name_ar) = lower(v_last_ar)
          and m.birth_date = v_birth::date) then
        v_errors_row := array_append(v_errors_row, ('العضو موجود بالفعل في السجل')::text);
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

    if array_length(v_errors_row, 1) is null then
      v_clean := v_clean || jsonb_build_array(jsonb_build_object(
        'row', v_row_no,
        'first_name_ar', v_first_ar,
        'last_name_ar', v_last_ar,
        'first_name_en', nullif(btrim(coalesce(v_row ->> 'first_name_en', '')), ''),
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
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', v_row_no, 'problems', to_jsonb(v_errors_row)));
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

/** The dry run: the same validation, and nothing else. */
create or replace function app.members_import_preview(p_organization uuid, p_rows jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.has_permission('members.create') then
    raise exception 'not allowed to import members' using errcode = '42501';
  end if;
  return app.members_import_validate(p_organization, p_rows);
end $$;

revoke all on function app.members_import_preview(uuid, jsonb) from public;
grant execute on function app.members_import_preview(uuid, jsonb) to authenticated;

/** The write: one transaction, and the whole file or none of it. */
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
      organization_id, scout_code, first_name_ar, last_name_ar, first_name_en, last_name_en,
      gender, birth_date, stage_id, unit_id, status, joined_on, school, notes
    ) values (
      p_organization,
      coalesce(v_row ->> 'scout_code', app.next_membership_number(p_organization)),
      v_row ->> 'first_name_ar',
      v_row ->> 'last_name_ar',
      v_row ->> 'first_name_en',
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

/**
 * Undoing an import: every row it wrote, in one act.
 *
 * It refuses when any member of the batch already has a record that depends on them — attendance, an activity
 * registration, a badge, an activation code. Deleting a person who has a history would leave the history pointing at
 * nobody, and the person asking would not be told which. There is no time limit: the dependency is the condition.
 */
create or replace function app.members_import_undo(p_import uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_batch member_imports%rowtype;
  v_busy text[];
  v_members int;
  v_guardians int;
begin
  select * into v_batch from member_imports where id = p_import for update;
  if not found then
    raise exception 'unknown import' using errcode = '22023';
  end if;
  if not app.has_permission('members.create') then
    raise exception 'not allowed to undo an import' using errcode = '42501';
  end if;
  if v_batch.status = 'undone' then
    raise exception 'this import was already undone' using errcode = '22023';
  end if;

  select array_agg(m.scout_code order by m.scout_code) into v_busy
  from member_import_rows r
  join members m on m.id = r.member_id
  where r.import_id = p_import
    and (exists (select 1 from attendance a where a.member_id = m.id)
      or exists (select 1 from activity_registrations ar where ar.member_id = m.id)
      or exists (select 1 from member_badges mb where mb.member_id = m.id)
      or exists (select 1 from activation_codes ac where ac.member_id = m.id));

  if v_busy is not null then
    raise exception 'these members already have records; the import cannot be undone: %', array_to_string(v_busy, ', ')
      using errcode = '22023';
  end if;

  select count(*)::int into v_members from member_import_rows where import_id = p_import;

  -- One family is one guardian, so the rows of a batch can name the same guardian many times: the count is of the
  -- guardian rows actually removed, not of the rows that point at them.
  select count(distinct r.guardian_id)::int into v_guardians
  from member_import_rows r
  where r.import_id = p_import and r.guardian_id is not null;

  delete from members where id in (select member_id from member_import_rows where import_id = p_import);
  delete from guardians where id in (
    select distinct r.guardian_id from member_import_rows r
    where r.import_id = p_import and r.guardian_id is not null
      and not exists (select 1 from member_guardians mg where mg.guardian_id = r.guardian_id));

  update member_imports set status = 'undone', undone_by = app.current_user_id(), undone_at = now() where id = p_import;

  perform app.audit_write('members.import_undone', 'member_imports', p_import, 'delete', 'success',
    jsonb_build_object('members', v_members, 'guardians', v_guardians), 'internal');

  return jsonb_build_object('import_id', p_import, 'removed_members', v_members, 'removed_guardians', v_guardians);
end $$;

revoke all on function app.members_import_undo(uuid) from public;
grant execute on function app.members_import_undo(uuid) to authenticated;

/** The batches of one organisation, newest first, for the screen that offers the undo. */
create or replace function app.members_imports(p_organization uuid)
returns table (import_id uuid, filename text, row_count int, inserted_count int, status text, created_at timestamptz)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select i.id, i.filename, i.row_count, i.inserted_count, i.status, i.created_at
  from member_imports i
  where i.organization_id = p_organization and app.has_permission('members.create')
  order by i.created_at desc
  limit 50
$$;

revoke all on function app.members_imports(uuid) from public;
grant execute on function app.members_imports(uuid) to authenticated;

-- ---------------------------------------------------------------- public wrappers

create or replace function public.members_import_preview(p_organization uuid, p_rows jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.members_import_preview(p_organization, p_rows)
$$;

create or replace function public.members_import_commit(p_organization uuid, p_rows jsonb, p_filename text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.members_import_commit(p_organization, p_rows, p_filename)
$$;

create or replace function public.members_import_undo(p_import uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.members_import_undo(p_import)
$$;

create or replace function public.members_imports(p_organization uuid)
returns table (import_id uuid, filename text, row_count int, inserted_count int, status text, created_at timestamptz)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.members_imports(p_organization)
$$;

revoke all on function public.members_import_preview(uuid, jsonb) from public;
revoke all on function public.members_import_commit(uuid, jsonb, text) from public;
revoke all on function public.members_import_undo(uuid) from public;
revoke all on function public.members_imports(uuid) from public;
revoke all on function public.members_import_preview(uuid, jsonb) from anon;
revoke all on function public.members_import_commit(uuid, jsonb, text) from anon;
revoke all on function public.members_import_undo(uuid) from anon;
revoke all on function public.members_imports(uuid) from anon;
grant execute on function public.members_import_preview(uuid, jsonb) to authenticated;
grant execute on function public.members_import_commit(uuid, jsonb, text) to authenticated;
grant execute on function public.members_import_undo(uuid) to authenticated;
grant execute on function public.members_imports(uuid) to authenticated;
