-- 0031_org_structure_writes.sql — creating, archiving and moving parts of the organisation.
--
-- Two rules live in the database, not in the screen, because a screen can be bypassed by calling the
-- API directly:
--
--   1. A part of the organisation is archived, never deleted. The foreign keys already refuse a delete
--      while anything still points at it (`members.unit_id` is `on delete restrict`,
--      `units.section_id` is `on delete restrict`), and this migration adds the archive state that
--      makes archiving the real operation. An archived unit leaves the active tree and stays in the
--      record, with its history and its people.
--   2. Moving a unit to another section changes who can see whom. It is one function that writes the
--      audit entry in the same transaction: the reason and the person who did it are not optional, and
--      members are untouched — their own rows do not change, only the unit they sit in.
--
-- Sections gain `is_active` (units and subunits already had it), so all three levels archive the same way.

alter table organizational_sections add column if not exists is_active boolean not null default true;

-- Archiving and moving are separate acts from editing, so they get separate permissions:
--   organization.archive — take a part of the organisation out of operation, keeping its record
--   organization.assign  — change where a unit sits, which changes who can see whom
-- Both exist in the catalogue; only the administrator holds them today. Widening that is an
-- organisational decision recorded in IMPLEMENTATION_STATUS.md, not something a migration decides.
insert into role_permissions (role_code, permission_code) values
  ('admin', 'organization.archive'),
  ('admin', 'organization.assign')
on conflict do nothing;

-- ---------------------------------------------------------------- creating

create or replace function app.create_unit(
  p_section uuid,
  p_stage uuid,
  p_code text,
  p_name_ar text,
  p_name_en text,
  p_capacity int default 40
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
  v_section_org uuid;
  v_stage_org uuid;
begin
  if not app.has_permission('organization.create') then
    raise exception 'not allowed to create a unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_code, '')), '') is null then
    raise exception 'a unit needs a code' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_name_ar, '')), '') is null then
    raise exception 'a unit needs an Arabic name' using errcode = '22023';
  end if;

  select organization_id into v_section_org from organizational_sections where id = p_section;
  if v_section_org is null then
    raise exception 'unknown section' using errcode = '22023';
  end if;
  select organization_id into v_stage_org from scout_stages where id = p_stage;
  if v_stage_org is null or v_stage_org <> v_section_org then
    -- a stage from another organisation would create a unit nobody can see
    raise exception 'the stage does not belong to this organisation' using errcode = '22023';
  end if;

  insert into units (section_id, stage_id, code, name_ar, name_en, capacity)
  values (p_section, p_stage, btrim(p_code), btrim(p_name_ar), coalesce(nullif(btrim(p_name_en), ''), btrim(p_name_ar)), p_capacity)
  returning id into v_id;

  perform app.audit_write('organization.unit_created', 'units', v_id, 'create', 'success',
    jsonb_build_object('section_id', p_section, 'stage_id', p_stage, 'code', btrim(p_code)), 'internal');
  return v_id;
end $$;

revoke all on function app.create_unit(uuid, uuid, text, text, text, int) from public;
grant execute on function app.create_unit(uuid, uuid, text, text, text, int) to authenticated;

-- ---------------------------------------------------------------- archiving

create or replace function app.archive_unit(p_unit uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_members int;
  v_subunits int;
begin
  if not app.has_permission('organization.archive') then
    raise exception 'not allowed to archive a unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'archiving a unit needs a reason' using errcode = '22023';
  end if;

  select count(*) into v_members from members where unit_id = p_unit and status in ('applicant', 'active');
  if v_members > 0 then
    -- archiving would leave active members in a unit that no longer appears anywhere
    raise exception 'this unit still holds % active members; move them first', v_members using errcode = '22023';
  end if;

  select count(*) into v_subunits from subunits where unit_id = p_unit and is_active;
  if v_subunits > 0 then
    raise exception 'this unit still has % active subunits; archive them first', v_subunits using errcode = '22023';
  end if;

  update units set is_active = false where id = p_unit;
  if not found then
    raise exception 'unknown unit' using errcode = '22023';
  end if;

  perform app.audit_write('organization.unit_archived', 'units', p_unit, 'archive', 'success',
    jsonb_build_object('reason', btrim(p_reason)), 'internal');
end $$;

create or replace function app.restore_unit(p_unit uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.has_permission('organization.update') then
    raise exception 'not allowed to restore a unit' using errcode = '42501';
  end if;
  update units set is_active = true where id = p_unit;
  if not found then
    raise exception 'unknown unit' using errcode = '22023';
  end if;
  perform app.audit_write('organization.unit_restored', 'units', p_unit, 'restore', 'success', null, 'internal');
end $$;

create or replace function app.archive_section(p_section uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_units int;
begin
  if not app.has_permission('organization.archive') then
    raise exception 'not allowed to archive a section' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'archiving a section needs a reason' using errcode = '22023';
  end if;

  select count(*) into v_units from units where section_id = p_section and is_active;
  if v_units > 0 then
    raise exception 'this section still has % active units; archive or move them first', v_units using errcode = '22023';
  end if;

  update organizational_sections set is_active = false where id = p_section;
  if not found then
    raise exception 'unknown section' using errcode = '22023';
  end if;

  perform app.audit_write('organization.section_archived', 'organizational_sections', p_section, 'archive', 'success',
    jsonb_build_object('reason', btrim(p_reason)), 'internal');
end $$;

revoke all on function app.archive_unit(uuid, text) from public;
revoke all on function app.restore_unit(uuid) from public;
revoke all on function app.archive_section(uuid, text) from public;
grant execute on function app.archive_unit(uuid, text) to authenticated;
grant execute on function app.restore_unit(uuid) to authenticated;
grant execute on function app.archive_section(uuid, text) to authenticated;

-- ---------------------------------------------------------------- moving

create or replace function app.move_unit(p_unit uuid, p_section uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_from uuid;
  v_from_org uuid;
  v_to_org uuid;
  v_members int;
begin
  if not app.has_permission('organization.assign') then
    raise exception 'not allowed to move a unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    -- a move changes who can see which members; "why" is the part that cannot be reconstructed later
    raise exception 'moving a unit needs a reason' using errcode = '22023';
  end if;

  select section_id into v_from from units where id = p_unit;
  if v_from is null then
    raise exception 'unknown unit' using errcode = '22023';
  end if;
  if v_from = p_section then
    raise exception 'the unit is already in this section' using errcode = '22023';
  end if;

  select organization_id into v_from_org from organizational_sections where id = v_from;
  select organization_id into v_to_org from organizational_sections where id = p_section;
  if v_to_org is null then
    raise exception 'unknown section' using errcode = '22023';
  end if;
  if v_to_org <> v_from_org then
    raise exception 'a unit cannot move to another organisation' using errcode = '22023';
  end if;

  select count(*) into v_members from members where unit_id = p_unit;

  update units set section_id = p_section where id = p_unit;

  -- members are not touched: their row keeps pointing at the same unit, and the unit now sits
  -- elsewhere. The count is recorded so the audit shows the blast radius of the move.
  perform app.audit_write('organization.unit_moved', 'units', p_unit, 'move', 'success',
    jsonb_build_object('from_section', v_from, 'to_section', p_section, 'reason', btrim(p_reason),
                       'members_affected', v_members), 'internal');
end $$;

revoke all on function app.move_unit(uuid, uuid, text) from public;
grant execute on function app.move_unit(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------- reading the structure for the chart

create or replace function app.org_chart(p_organization uuid)
returns table (
  section_id uuid,
  section_code text,
  section_name_ar text,
  section_name_en text,
  section_active boolean,
  stage_id uuid,
  stage_name_ar text,
  stage_name_en text,
  unit_id uuid,
  unit_code text,
  unit_name_ar text,
  unit_name_en text,
  unit_capacity smallint,
  unit_active boolean,
  active_members int,
  subunit_count int
)
language sql
stable
-- Invoker: row level security decides what this user may see, exactly as it does for the tree.
set search_path = pg_catalog, public, app
as $$
  select s.id, s.code, s.name_ar, s.name_en, s.is_active,
         st.id, st.name_ar, st.name_en,
         u.id, u.code, u.name_ar, u.name_en, u.capacity, u.is_active,
         coalesce((select count(*) from members m where m.unit_id = u.id and m.status = 'active'), 0)::int,
         coalesce((select count(*) from subunits su where su.unit_id = u.id and su.is_active), 0)::int
  from organizational_sections s
  join units u on u.section_id = s.id
  join scout_stages st on st.id = u.stage_id
  where s.organization_id = p_organization
  order by s.sort_order, s.code, st.sort_order, u.code
$$;

revoke all on function app.org_chart(uuid) from public;
-- the public wrapper is invoker, so the caller needs execute here too
grant execute on function app.org_chart(uuid) to authenticated;

create or replace function public.org_chart(p_organization uuid)
returns table (
  section_id uuid, section_code text, section_name_ar text, section_name_en text, section_active boolean,
  stage_id uuid, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  unit_capacity int, unit_active boolean, active_members int, subunit_count int
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select c.section_id, c.section_code, c.section_name_ar, c.section_name_en, c.section_active,
         c.stage_id, c.stage_name_ar, c.stage_name_en,
         c.unit_id, c.unit_code, c.unit_name_ar, c.unit_name_en,
         c.unit_capacity::int, c.unit_active, c.active_members, c.subunit_count
  from app.org_chart(p_organization) c
$$;

revoke all on function public.org_chart(uuid) from public;
revoke all on function public.org_chart(uuid) from anon, service_role;
grant execute on function public.org_chart(uuid) to authenticated;

-- Public wrappers for the write paths, so the browser calls one named thing per operation.
create or replace function public.create_unit(p_section uuid, p_stage uuid, p_code text, p_name_ar text, p_name_en text, p_capacity int default 40)
returns uuid language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.create_unit(p_section, p_stage, p_code, p_name_ar, p_name_en, p_capacity)
$$;

create or replace function public.archive_unit(p_unit uuid, p_reason text)
returns void language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.archive_unit(p_unit, p_reason)
$$;

create or replace function public.restore_unit(p_unit uuid)
returns void language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.restore_unit(p_unit)
$$;

create or replace function public.archive_section(p_section uuid, p_reason text)
returns void language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.archive_section(p_section, p_reason)
$$;

create or replace function public.move_unit(p_unit uuid, p_section uuid, p_reason text)
returns void language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.move_unit(p_unit, p_section, p_reason)
$$;

revoke all on function public.create_unit(uuid, uuid, text, text, text, int) from public;
revoke all on function public.archive_unit(uuid, text) from public;
revoke all on function public.restore_unit(uuid) from public;
revoke all on function public.archive_section(uuid, text) from public;
revoke all on function public.move_unit(uuid, uuid, text) from public;

revoke all on function public.create_unit(uuid, uuid, text, text, text, int) from anon, service_role;
revoke all on function public.archive_unit(uuid, text) from anon, service_role;
revoke all on function public.restore_unit(uuid) from anon, service_role;
revoke all on function public.archive_section(uuid, text) from anon, service_role;
revoke all on function public.move_unit(uuid, uuid, text) from anon, service_role;

grant execute on function public.create_unit(uuid, uuid, text, text, text, int) to authenticated;
grant execute on function public.archive_unit(uuid, text) to authenticated;
grant execute on function public.restore_unit(uuid) to authenticated;
grant execute on function public.archive_section(uuid, text) to authenticated;
grant execute on function public.move_unit(uuid, uuid, text) to authenticated;
