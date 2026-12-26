-- 0005_programme.sql — meetings, attendance, activities, registrations, consents,
-- badges, skills, curricula, community service

create table meetings (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id) on delete cascade,
  title_ar text not null,
  title_en text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  place text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  constraint meetings_window_ck check (ends_at is null or ends_at > starts_at)
);

create index meetings_unit_start_idx on meetings (unit_id, starts_at desc);

create table attendance (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references meetings(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  state app.attendance_state not null,
  reason text,
  recorded_by uuid references profiles(id),
  recorded_at timestamptz not null default now(),
  corrected_from app.attendance_state,
  unique (meeting_id, member_id)
);

create index attendance_member_idx on attendance (member_id, recorded_at desc);

create table activities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  unit_id uuid references units(id) on delete set null,
  kind text not null,
  title_ar text not null,
  title_en text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  location text,
  capacity smallint check (capacity is null or capacity > 0),
  cost_minor integer not null default 0 check (cost_minor >= 0),
  status app.activity_status not null default 'draft',
  responsible_user_id uuid references profiles(id),
  created_at timestamptz not null default now(),
  constraint activities_window_ck check (ends_at is null or ends_at >= starts_at)
);

create index activities_status_idx on activities (status, starts_at);

create table consents (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members(id) on delete cascade,
  kind app.consent_kind not null,
  activity_id uuid references activities(id) on delete cascade,
  text_version text not null,
  granted_by_guardian_id uuid not null references guardians(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  ip inet,
  unique (member_id, kind, activity_id, text_version)
);

create table activity_registrations (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activities(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  state app.registration_state not null default 'registered',
  consent_id uuid references consents(id),
  registered_at timestamptz not null default now(),
  unique (activity_id, member_id)
);

create table badges (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  stage_id uuid references scout_stages(id) on delete set null,
  code text not null,
  name_ar text not null,
  name_en text,
  requirements jsonb not null default '{}'::jsonb,
  unique (organization_id, code)
);

create table member_badges (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members(id) on delete cascade,
  badge_id uuid not null references badges(id) on delete cascade,
  status app.award_status not null default 'pending',
  evidence text,
  awarded_by uuid references profiles(id),
  awarded_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text,
  unique (member_id, badge_id)
);

create table skills (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text,
  unique (organization_id, code)
);

create table curricula (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references scout_stages(id) on delete cascade,
  title_ar text not null,
  title_en text,
  version text not null default '1.0',
  is_active boolean not null default true,
  unique (stage_id, version)
);

create table curriculum_items (
  id uuid primary key default gen_random_uuid(),
  curriculum_id uuid not null references curricula(id) on delete cascade,
  skill_id uuid references skills(id) on delete set null,
  title_ar text not null,
  title_en text,
  sort_order int not null default 0
);

create table community_service (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members(id) on delete cascade,
  activity_id uuid references activities(id) on delete set null,
  hours numeric(5,2) not null check (hours > 0 and hours <= 500),
  supervisor text not null,
  description text,
  verified_by uuid references profiles(id),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
