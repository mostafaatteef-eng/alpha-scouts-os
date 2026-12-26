-- 0003_organization.sql — sections, scout stages, units (with subunits), leadership positions

create table organizational_sections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (organization_id, code)
);

create table scout_stages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  gender app.gender not null,
  code text not null,
  name_ar text not null,
  name_en text not null,
  min_age smallint not null check (min_age between 4 and 25),
  max_age smallint not null check (max_age between 5 and 26),
  sort_order int not null default 0,
  unique (organization_id, gender, code),
  constraint scout_stages_age_ck check (max_age > min_age)
);

create table units (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references organizational_sections(id) on delete restrict,
  stage_id uuid not null references scout_stages(id) on delete restrict,
  parent_unit_id uuid references units(id) on delete restrict,
  code text not null,
  name_ar text not null,
  name_en text not null,
  capacity smallint not null default 40 check (capacity between 1 and 500),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (section_id, code),
  constraint units_no_self_parent check (parent_unit_id is null or parent_unit_id <> id)
);

create index units_section_idx on units (section_id);
create index units_stage_idx on units (stage_id);

create table leadership_positions (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  title_ar text not null,
  title_en text not null,
  starts_on date not null default current_date,
  ends_on date,
  created_at timestamptz not null default now(),
  constraint leadership_dates_ck check (ends_on is null or ends_on >= starts_on)
);

create index leadership_positions_unit_idx on leadership_positions (unit_id);
create index leadership_positions_user_idx on leadership_positions (user_id);

create trigger units_touch before update on units
  for each row execute function app.touch_updated_at();
