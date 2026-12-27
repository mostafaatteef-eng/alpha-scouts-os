-- 0057_org_create_section.sql — creating a section, the one part of the structure the product could not make.
--
-- `create_unit` and `archive_section` existed; nothing created a section. The unit form asks for a section and a stage
-- as required fields, so with no section in the database the form could not be submitted at all — the application
-- could not be started from its own interface. This is the missing piece, in the same shape as `create_unit`:
-- the code is validated, the permission is asked in the database, a duplicate is refused, and the audit entry is
-- written in the same transaction.
--
-- Nothing else is added: archiving a section already exists, and editing one is a separate decision that has not been
-- asked for.

create or replace function app.create_section(
  p_organization uuid,
  p_code text,
  p_name_ar text,
  p_name_en text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
  v_code text := lower(btrim(coalesce(p_code, '')));
begin
  if not app.has_permission('organization.create') then
    raise exception 'not allowed to create a section' using errcode = '42501';
  end if;

  if v_code = '' then
    raise exception 'a section needs a code' using errcode = '22023';
  end if;
  -- The same shape a unit's code has: lower-case letters, digits and dashes, because a code appears in URLs, in
  -- reports and in the seeds, and a code with a space in it becomes three different identifiers downstream.
  if v_code !~ '^[a-z0-9-]{2,24}$' then
    raise exception 'a section code is 2 to 24 lower-case letters, digits or dashes' using errcode = '22023';
  end if;

  if nullif(btrim(coalesce(p_name_ar, '')), '') is null then
    raise exception 'a section needs an Arabic name' using errcode = '22023';
  end if;

  if not exists (select 1 from organizations o where o.id = p_organization) then
    raise exception 'unknown organization' using errcode = '22023';
  end if;

  if exists (select 1 from organizational_sections s where s.organization_id = p_organization and s.code = v_code) then
    raise exception 'a section with the code % already exists', v_code using errcode = '22023';
  end if;

  insert into organizational_sections (organization_id, code, name_ar, name_en)
  values (p_organization, v_code, btrim(p_name_ar), coalesce(nullif(btrim(p_name_en), ''), btrim(p_name_ar)))
  returning id into v_id;

  perform app.audit_write('organization.section_created', 'organizational_sections', v_id, 'create', 'success',
    jsonb_build_object('organization_id', p_organization, 'code', v_code), 'internal');

  return v_id;
end $$;

revoke all on function app.create_section(uuid, text, text, text) from public;
grant execute on function app.create_section(uuid, text, text, text) to authenticated;

-- The browser calls one named thing per operation, through the same thin invoker wrapper the other writes use.
create or replace function public.create_section(p_organization uuid, p_code text, p_name_ar text, p_name_en text)
returns uuid language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.create_section(p_organization, p_code, p_name_ar, p_name_en)
$$;

revoke all on function public.create_section(uuid, text, text, text) from public;
grant execute on function public.create_section(uuid, text, text, text) to authenticated;
