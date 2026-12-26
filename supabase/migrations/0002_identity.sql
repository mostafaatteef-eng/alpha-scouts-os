-- 0002_identity.sql — profiles, roles, permissions, scoped role assignments
-- profiles.id references auth.users(id), which Supabase owns. Tests create a
-- minimal auth.users shim (tests/db/support/00-auth-shim.sql) to stand in for it.

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name_ar text not null,
  full_name_en text,
  phone text,
  locale text not null default 'ar' check (locale in ('ar','en')),
  is_active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table roles (
  code text primary key check (code ~ '^[a-z_]{3,32}$'),
  name_ar text not null,
  name_en text not null,
  is_system boolean not null default true
);

create table permissions (
  code text primary key check (code ~ '^[a-z0-9_]{3,64}$'),
  module text not null,
  description text
);

create table role_permissions (
  role_code text not null references roles(code) on delete cascade,
  permission_code text not null references permissions(code) on delete cascade,
  primary key (role_code, permission_code)
);

create table user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  role_code text not null references roles(code),
  scope_type app.scope_type not null default 'organization',
  scope_id uuid,
  granted_by uuid references profiles(id),
  granted_at timestamptz not null default now(),
  expires_on date,
  constraint user_roles_scope_ck check (
    (scope_type = 'organization' and scope_id is null) or
    (scope_type <> 'organization' and scope_id is not null)
  )
);

create unique index user_roles_unique on user_roles (user_id, role_code, scope_type, coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index user_roles_user_idx on user_roles (user_id);

create trigger profiles_touch before update on profiles
  for each row execute function app.touch_updated_at();
