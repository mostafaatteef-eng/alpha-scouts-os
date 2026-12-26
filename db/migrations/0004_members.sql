-- 0004_members.sql — members, guardians, guardian links, health records, documents

create table members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  scout_code text not null,
  user_id uuid references profiles(id) on delete set null,
  first_name_ar text not null,
  last_name_ar text not null,
  first_name_en text,
  last_name_en text,
  gender app.gender not null,
  birth_date date not null,
  stage_id uuid not null references scout_stages(id) on delete restrict,
  unit_id uuid not null references units(id) on delete restrict,
  status app.member_status not null default 'applicant',
  joined_on date,
  school text,
  photo_path text,
  national_id_enc bytea,
  notes text,
  is_synthetic boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, scout_code),
  constraint members_birth_ck check (birth_date > date '1990-01-01' and birth_date < current_date)
);

create index members_unit_idx on members (unit_id, status);
create index members_stage_idx on members (stage_id);
create index members_name_idx on members using gin (to_tsvector('simple', coalesce(first_name_ar,'') || ' ' || coalesce(last_name_ar,'')));
create index members_synthetic_idx on members (is_synthetic);

create table guardians (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete set null,
  full_name text not null,
  phone text not null,
  email text,
  created_at timestamptz not null default now(),
  constraint guardians_contact_ck check (phone ~ '^\+?[0-9]{8,15}$')
);

create table member_guardians (
  member_id uuid not null references members(id) on delete cascade,
  guardian_id uuid not null references guardians(id) on delete cascade,
  relation text not null,
  is_primary boolean not null default false,
  primary key (member_id, guardian_id)
);

create index member_guardians_guardian_idx on member_guardians (guardian_id);

create table member_health (
  member_id uuid primary key references members(id) on delete cascade,
  allergies_enc bytea,
  conditions_enc bytea,
  medication_enc bytea,
  emergency_contact_enc bytea,
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  owner_type app.document_owner not null,
  owner_id uuid not null,
  kind text not null,
  storage_path text not null unique,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 26214400),
  sha256 text,
  uploaded_by uuid references profiles(id),
  expires_on date,
  retention_until date,
  created_at timestamptz not null default now()
);

create index documents_owner_idx on documents (owner_type, owner_id);

create trigger members_touch before update on members
  for each row execute function app.touch_updated_at();
