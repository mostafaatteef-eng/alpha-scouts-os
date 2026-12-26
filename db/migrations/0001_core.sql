-- 0001_core.sql — schemas, enums, helper functions, organization root, configuration
-- ASOS stage 1. Target: PostgreSQL 15+ (Supabase) and PGlite (tests).

create schema if not exists app;
comment on schema app is 'Application helper functions used by RLS policies and triggers';


-- ---------------------------------------------------------------- enums
create type app.gender as enum ('male','female');
create type app.member_status as enum ('applicant','active','suspended','alumni','withdrawn');
create type app.scope_type as enum ('organization','section','unit');
create type app.attendance_state as enum ('present','absent','excused','late');
create type app.activity_status as enum ('draft','approved','open','closed','cancelled');
create type app.registration_state as enum ('registered','waitlisted','cancelled','attended','no_show');
create type app.award_status as enum ('pending','approved','rejected','revoked');
create type app.account_kind as enum ('cash','bank','wallet');
create type app.ledger_direction as enum ('in','out');
create type app.budget_status as enum ('draft','approved','closed');
create type app.task_status as enum ('todo','in_progress','blocked','done','cancelled');
create type app.task_priority as enum ('low','normal','high','urgent');
create type app.raci as enum ('responsible','accountable','consulted','informed');
create type app.incident_severity as enum ('low','medium','high','critical');
create type app.consent_kind as enum ('participation','photography','medical','transport','data_processing');
create type app.document_owner as enum ('member','guardian','unit','activity','organization');
create type app.evaluation_status as enum ('draft','submitted','acknowledged');

-- ---------------------------------------------------------------- helpers
-- The JWT claim is set per request by Supabase; tests set it explicitly.
create or replace function app.current_user_id() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;

create or replace function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------- organization
create table organizations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9-]{3,32}$'),
  name_ar text not null,
  name_en text not null,
  timezone text not null default 'Africa/Cairo',
  currency char(3) not null default 'EGP' check (currency = 'EGP'),
  default_locale text not null default 'ar' check (default_locale in ('ar','en')),
  logo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table configuration (
  key text primary key check (key ~ '^[a-z0-9_.]{3,64}$'),
  value jsonb not null,
  description text,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create trigger configuration_touch before update on configuration
  for each row execute function app.touch_updated_at();
