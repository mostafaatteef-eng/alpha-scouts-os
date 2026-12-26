-- 0014_organization_module.sql — the organisational module (M02).
--
-- Structure only. No organization, no stage, no unit, no position is inserted
-- here: the remote project was migrated structure-only on purpose, and the
-- reference data the owner must confirm lives in supabase/seed.sql. Development
-- examples live in supabase/seed/dev-synthetic.sql and every row they create is
-- flagged is_synthetic.
--
-- The official organisation chart and the RACI document have not been supplied
-- (BLOCKERS.md B-18), and fifteen position codes have no published definition.
-- This module therefore models the hierarchy as configuration the owner fills in,
-- and makes "never invent a reporting line" a database constraint instead of a
-- promise: an undefined position code cannot carry a title, a level, or a parent.

-- ---------------------------------------------------------------- stage gender
-- البراعم is one shared stage, so a stage is not always single-gender.
create type app.stage_gender as enum ('male','female','mixed');
alter table scout_stages alter column gender type app.stage_gender
  using gender::text::app.stage_gender;

-- ---------------------------------------------------------------- seasons
create table scout_seasons (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9-]{2,24}$'),
  name_ar text not null,
  name_en text not null,
  starts_on date not null,
  ends_on date not null,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code),
  constraint seasons_window_ck check (ends_on > starts_on)
);

-- Exactly one current season per organization.
create unique index scout_seasons_one_current on scout_seasons (organization_id) where is_current;

-- ---------------------------------------------------------------- subunits
-- الطلائع / السداسيات / الرهوط are configuration, not an enum: a new group type
-- must not require a migration.
create table subunit_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9-]{2,24}$'),
  name_ar text,
  name_en text,
  min_size smallint not null default 4 check (min_size between 1 and 100),
  max_size smallint not null default 8 check (max_size between 1 and 100),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (organization_id, code),
  constraint subunit_types_size_ck check (max_size >= min_size)
);

create table subunits (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id) on delete cascade,
  subunit_type_id uuid not null references subunit_types(id) on delete restrict,
  code text not null,
  name_ar text,
  name_en text,
  capacity smallint not null default 8 check (capacity between 1 and 100),
  is_active boolean not null default true,
  is_synthetic boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (unit_id, code)
);

create index subunits_unit_idx on subunits (unit_id);
create index subunits_type_idx on subunits (subunit_type_id);

-- ---------------------------------------------------------------- unit columns
alter table organizational_sections add column is_synthetic boolean not null default false;
alter table units add column gender app.stage_gender;               -- null: inherits the stage
alter table units add column is_synthetic boolean not null default false;
alter table units add column notes text;

-- ---------------------------------------------------------------- positions
create type app.position_level as enum ('organization','section','unit');

create table position_definitions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null check (code ~ '^[A-Z][A-Z0-9]{1,11}$'),
  level app.position_level,
  title_ar text,
  title_en text,
  is_defined boolean not null default false,
  definition_source text,
  reports_to_code text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code),
  constraint positions_no_self_report check (reports_to_code is null or reports_to_code <> code),
  -- A code with no published definition carries nothing but its code.
  constraint positions_undefined_ck check (
    is_defined
    or (level is null and title_ar is null and title_en is null
        and definition_source is null and reports_to_code is null)
  ),
  -- A defined position must say where its definition came from.
  constraint positions_defined_ck check (
    not is_defined
    or (level is not null and title_ar is not null and title_en is not null
        and definition_source is not null)
  )
);

create index positions_org_idx on position_definitions (organization_id, sort_order);

-- Appointments. A post may sit at organization, section or unit level; a free-form
-- appointment (no catalogue entry) stays possible but is required to name its title,
-- and is reported as unclassified.
alter table leadership_positions alter column unit_id drop not null;
alter table leadership_positions add column section_id uuid references organizational_sections(id) on delete cascade;
alter table leadership_positions add column position_definition_id uuid references position_definitions(id) on delete restrict;
alter table leadership_positions add column is_synthetic boolean not null default false;
alter table leadership_positions add constraint leadership_scope_ck check (not (unit_id is not null and section_id is not null));
alter table leadership_positions add constraint leadership_titled_ck check (position_definition_id is not null or title_ar is not null);

create index leadership_positions_section_idx on leadership_positions (section_id);

-- One current holder per catalogued post in a given scope.
create unique index leadership_one_current_holder on leadership_positions
  (coalesce(unit_id, section_id, '00000000-0000-0000-0000-000000000000'::uuid), position_definition_id)
  where ends_on is null and position_definition_id is not null;

-- ---------------------------------------------------------------- rules
-- 1. A unit's parent must be in the same section, and the chain must not loop.
create or replace function app.check_unit_hierarchy() returns trigger
language plpgsql as $$
declare v_parent_section uuid; v_cycle boolean;
begin
  if new.parent_unit_id is null then return new; end if;
  if new.parent_unit_id = new.id then
    raise exception 'a unit cannot be its own parent' using errcode = '23514';
  end if;
  select section_id into v_parent_section from units where id = new.parent_unit_id;
  if v_parent_section is null then
    raise exception 'parent unit does not exist' using errcode = '23503';
  end if;
  if v_parent_section <> new.section_id then
    raise exception 'a unit and its parent must belong to the same section' using errcode = '23514';
  end if;
  with recursive chain as (
    select id, parent_unit_id from units where id = new.parent_unit_id
    union all
    select u.id, u.parent_unit_id from units u join chain c on u.id = c.parent_unit_id
  )
  select exists (select 1 from chain where id = new.id) into v_cycle;
  if v_cycle then
    raise exception 'this parent would create a cycle in the unit hierarchy' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger units_hierarchy before insert or update of parent_unit_id on units
  for each row execute function app.check_unit_hierarchy();

-- 2. A unit's gender must agree with its stage.
create or replace function app.check_unit_gender() returns trigger
language plpgsql as $$
declare v_stage app.stage_gender;
begin
  select gender into v_stage from scout_stages where id = new.stage_id;
  if v_stage is null then
    raise exception 'unit stage does not exist' using errcode = '23503';
  end if;
  if new.gender is not null and v_stage <> 'mixed' and new.gender <> v_stage then
    raise exception 'stage is %, a unit in it cannot be %', v_stage, new.gender using errcode = '23514';
  end if;
  return new;
end $$;

create trigger units_gender before insert or update of gender, stage_id on units
  for each row execute function app.check_unit_gender();

-- 3. Member placement: stage, gender and capacity, enforced in the database.
--    The unit row is locked before counting, so two concurrent enrollments into
--    the last place cannot both succeed.
create or replace function app.check_member_placement() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare v_unit units%rowtype; v_stage_gender app.stage_gender; v_taken int;
begin
  select * into v_unit from units where id = new.unit_id;
  if not found then
    raise exception 'member unit does not exist' using errcode = '23503';
  end if;
  select gender into v_stage_gender from scout_stages where id = new.stage_id;
  if v_unit.stage_id <> new.stage_id then
    raise exception 'unit % belongs to a different stage', v_unit.code using errcode = '23514';
  end if;
  if v_stage_gender <> 'mixed' and v_stage_gender::text <> new.gender::text then
    raise exception 'stage % is %, the member is %', v_unit.code, v_stage_gender, new.gender using errcode = '23514';
  end if;
  if v_unit.gender is not null and v_unit.gender <> 'mixed' and v_unit.gender::text <> new.gender::text then
    raise exception 'unit % admits % only', v_unit.code, v_unit.gender using errcode = '23514';
  end if;
  if new.status = 'active' then
    perform 1 from units where id = new.unit_id for update;
    select count(*) into v_taken from members
      where unit_id = new.unit_id and status = 'active' and id <> new.id;
    if v_taken >= v_unit.capacity then
      raise exception 'unit % is full (% of %)', v_unit.code, v_taken, v_unit.capacity using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

create trigger members_placement before insert or update of unit_id, stage_id, status, gender on members
  for each row execute function app.check_member_placement();

-- 4. A catalogued appointment must match its position's level.
create or replace function app.check_position_appointment() returns trigger
language plpgsql as $$
declare v_level app.position_level;
begin
  if new.position_definition_id is null then return new; end if;
  select level into v_level from position_definitions where id = new.position_definition_id;
  if v_level is null then
    raise exception 'this position has no confirmed definition; it cannot be appointed yet'
      using errcode = '23514';
  end if;
  if (v_level = 'unit' and new.unit_id is null)
     or (v_level = 'section' and new.section_id is null)
     or (v_level = 'organization' and (new.unit_id is not null or new.section_id is not null)) then
    raise exception 'appointment scope does not match the position level %', v_level using errcode = '23514';
  end if;
  return new;
end $$;

create trigger leadership_position_scope before insert or update on leadership_positions
  for each row execute function app.check_position_appointment();

-- ---------------------------------------------------------------- read models
-- Invoker rights on purpose: row level security still decides what is visible.
create or replace function app.org_tree(p_organization uuid)
returns table (
  section_id uuid, section_code text, section_name_ar text, section_name_en text,
  section_synthetic boolean,
  stage_id uuid, stage_code text, stage_name_ar text, stage_name_en text, stage_gender app.stage_gender,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text, unit_gender app.stage_gender,
  unit_capacity smallint, unit_active boolean, unit_synthetic boolean, parent_unit_id uuid,
  active_members int, subunits int, capacity_left int
)
language sql stable as $$
  select s.id, s.code, s.name_ar, s.name_en, s.is_synthetic,
         st.id, st.code, st.name_ar, st.name_en, st.gender,
         u.id, u.code, u.name_ar, u.name_en, u.gender,
         u.capacity, u.is_active, u.is_synthetic, u.parent_unit_id,
         (select count(*)::int from members m where m.unit_id = u.id and m.status = 'active'),
         (select count(*)::int from subunits sb where sb.unit_id = u.id and sb.is_active),
         u.capacity - (select count(*)::int from members m where m.unit_id = u.id and m.status = 'active')
  from organizational_sections s
  join units u on u.section_id = s.id
  join scout_stages st on st.id = u.stage_id
  where s.organization_id = p_organization
  order by s.sort_order, s.code, st.sort_order, st.code, u.code
$$;

create or replace function app.unit_capacity_left(p_unit uuid)
returns int language sql stable as $$
  select u.capacity - (select count(*)::int from members m where m.unit_id = u.id and m.status = 'active')
  from units u where u.id = p_unit
$$;

-- ---------------------------------------------------------------- import
-- Bulk unit import with server-side validation. Each row is its own subtransaction:
-- a bad row is reported and skipped, the good rows land. Nothing is trusted from
-- the client except codes and names.
create or replace function app.import_units(p_organization uuid, p_rows jsonb)
returns table (row_no int, unit_code text, outcome text, message text)
language plpgsql security definer set search_path = public, app as $$
declare r jsonb; i int := 0; v_section uuid; v_stage uuid; v_parent uuid;
begin
  if not (app.is_admin() or app.has_permission('organization.create', null)) then
    raise exception 'not permitted to import the organization structure' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'import payload must be a JSON array' using errcode = '22023';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      if coalesce(r->>'code', '') = '' then
        raise exception 'row has no code' using errcode = '23502';
      end if;
      select sec.id into v_section from organizational_sections sec
        where sec.organization_id = p_organization and sec.code = (r->>'section');
      if v_section is null then
        raise exception 'unknown section code %', coalesce(nullif(r->>'section',''), '(missing)');
      end if;
      select stg.id into v_stage from scout_stages stg
        where stg.organization_id = p_organization and stg.code = (r->>'stage')
          and (nullif(r->>'gender','') is null or stg.gender::text = (r->>'gender'));
      if v_stage is null then
        raise exception 'unknown stage code %', coalesce(nullif(r->>'stage',''), '(missing)');
      end if;
      v_parent := null;
      if nullif(r->>'parent','') is not null then
        select un.id into v_parent from units un where un.section_id = v_section and un.code = (r->>'parent');
        if v_parent is null then
          raise exception 'unknown parent unit code %', r->>'parent';
        end if;
      end if;
      insert into units (section_id, stage_id, parent_unit_id, code, name_ar, name_en, capacity, gender, is_synthetic)
      values (
        v_section, v_stage, v_parent, r->>'code',
        coalesce(nullif(r->>'name_ar',''), r->>'code'),
        coalesce(nullif(r->>'name_en',''), nullif(r->>'name_ar',''), r->>'code'),
        coalesce(nullif(r->>'capacity','')::int, 40),
        nullif(r->>'unit_gender','')::app.stage_gender,
        coalesce((r->>'synthetic')::boolean, true)
      );
      row_no := i; unit_code := r->>'code'; outcome := 'created'; message := null; return next;
    exception when others then
      row_no := i; unit_code := r->>'code'; outcome := 'rejected'; message := sqlerrm; return next;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------- triggers
create trigger scout_seasons_touch before update on scout_seasons
  for each row execute function app.touch_updated_at();
create trigger subunits_touch before update on subunits
  for each row execute function app.touch_updated_at();
create trigger position_definitions_touch before update on position_definitions
  for each row execute function app.touch_updated_at();

create trigger leadership_positions_audit after insert or update or delete on leadership_positions
  for each row execute function app.audit_row();
create trigger position_definitions_audit after insert or update or delete on position_definitions
  for each row execute function app.audit_row();
create trigger subunits_audit after insert or update or delete on subunits
  for each row execute function app.audit_row();
create trigger units_audit after insert or update or delete on units
  for each row execute function app.audit_row();

-- ---------------------------------------------------------------- row level security
alter table scout_seasons enable row level security;
alter table subunit_types enable row level security;
alter table subunits enable row level security;
alter table position_definitions enable row level security;

create policy seasons_read on scout_seasons for select to authenticated using (true);
create policy seasons_write on scout_seasons for all to authenticated
  using (app.is_admin() or app.has_permission('organization.manage', null))
  with check (app.is_admin() or app.has_permission('organization.manage', null));

create policy subunit_types_read on subunit_types for select to authenticated using (true);
create policy subunit_types_write on subunit_types for all to authenticated
  using (app.is_admin() or app.has_permission('organization.manage', null))
  with check (app.is_admin() or app.has_permission('organization.manage', null));

create policy subunits_read on subunits for select to authenticated
  using (app.can_access_unit(unit_id));
create policy subunits_write on subunits for all to authenticated
  using (app.can_access_unit(unit_id)) with check (app.can_access_unit(unit_id));

create policy positions_read on position_definitions for select to authenticated using (true);
create policy positions_write on position_definitions for all to authenticated
  using (app.is_admin() or app.has_permission('organization.manage', null))
  with check (app.is_admin() or app.has_permission('organization.manage', null));

grant select, insert, update, delete on scout_seasons, subunit_types, subunits, position_definitions to authenticated;
grant execute on function app.org_tree(uuid) to authenticated;
grant execute on function app.unit_capacity_left(uuid) to authenticated;
grant execute on function app.import_units(uuid, jsonb) to authenticated;
