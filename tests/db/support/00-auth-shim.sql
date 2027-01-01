-- 00-auth-shim.sql — TEST ONLY.
-- Supabase projects provide auth.users(id) managed by GoTrue. PGlite does not,
-- so the test harness creates a minimal stand-in with the shape our migrations
-- depend on. This file is never applied to a real Supabase project.

create schema if not exists auth;

-- The two columns GoTrue keeps that this project's functions write: the password hash a reset sets, and the metadata
-- that carries `must_change_password`. Without them the gate cannot exercise the reset path at all, which is how a
-- reset that could never find its account stayed green.
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  encrypted_password text,
  raw_user_meta_data jsonb,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
end $$;
