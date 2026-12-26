-- 0020_public_rpc_wrappers.sql — the five functions the admin screens call, published in public.
--
-- PostgREST exposes only the `public` schema. The interface calls app.org_tree, app.search_members,
-- app.pending_applications, app.submit_application and app.decide_application; with no wrapper in
-- public, every administrative screen failed at the call layer. Exposing `app` would publish every
-- helper to every client, so the fix is five narrow wrappers.
--
-- SECURITY INVOKER, deliberately, and this is the load-bearing part of this migration:
--   * app.search_members and app.pending_applications are plain SQL functions that rely on row
--     level security to decide what the caller may see. A SECURITY DEFINER wrapper would run them
--     as the owner, bypass RLS, and a unit leader would read the whole organisation — children's
--     records in a system with safeguarding obligations. These wrappers therefore carry the
--     caller's identity through unchanged.
--   * app.submit_application and app.decide_application are already SECURITY DEFINER inside `app`
--     (they must be: they allocate numbers and write decisions in one transaction) and each checks
--     the caller's permission itself before doing anything. The wrapper adds no privilege of its
--     own; it only makes the function reachable. Their definer behaviour is unchanged and intended,
--     which is why the wrapper can stay invoker.
--
-- Execute is granted to `authenticated` only, and revoked from PUBLIC (a new function is executable
-- by PUBLIC until revoked), anon, and service_role. Enum columns are returned as text so the
-- exposed schema carries no dependency on the unexposed `app` types.

-- ---------------------------------------------------------------- org_tree (read, RLS applies)
create or replace function public.org_tree(p_organization uuid)
returns table (
  section_id uuid, section_code text, section_name_ar text, section_name_en text,
  section_synthetic boolean,
  stage_id uuid, stage_code text, stage_name_ar text, stage_name_en text, stage_gender text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text, unit_gender text,
  unit_capacity smallint, unit_active boolean, unit_synthetic boolean, parent_unit_id uuid,
  active_members int, subunits int, capacity_left int
)
language sql
stable
security invoker
set search_path = public, app
as $$
  select t.section_id, t.section_code, t.section_name_ar, t.section_name_en, t.section_synthetic,
         t.stage_id, t.stage_code, t.stage_name_ar, t.stage_name_en, t.stage_gender::text,
         t.unit_id, t.unit_code, t.unit_name_ar, t.unit_name_en, t.unit_gender::text,
         t.unit_capacity, t.unit_active, t.unit_synthetic, t.parent_unit_id,
         t.active_members, t.subunits, t.capacity_left
  from app.org_tree(p_organization) t
$$;

-- ---------------------------------------------------------------- search_members (read, RLS applies)
create or replace function public.search_members(
  p_organization uuid,
  p_query text default null,
  p_stage uuid default null,
  p_unit uuid default null,
  p_status text default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  member_id uuid, scout_code text, full_name_ar text, full_name_en text,
  gender text, birth_date date, status text,
  stage_code text, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  is_synthetic boolean, total_count int
)
language sql
stable
security invoker
set search_path = public, app
as $$
  select s.member_id, s.scout_code, s.full_name_ar, s.full_name_en,
         s.gender::text, s.birth_date, s.status::text,
         s.stage_code, s.stage_name_ar, s.stage_name_en,
         s.unit_id, s.unit_code, s.unit_name_ar, s.unit_name_en,
         s.is_synthetic, s.total_count
  from app.search_members(
    p_organization, p_query, p_stage, p_unit, p_status::app.member_status, p_limit, p_offset
  ) s
$$;

-- ---------------------------------------------------------------- pending_applications (read, RLS applies)
create or replace function public.pending_applications(
  p_organization uuid,
  p_status text default 'submitted'
)
returns table (
  application_id uuid, reference text, full_name_ar text, gender text, birth_date date,
  requested_stage_ar text, requested_unit_ar text, guardian_name text, guardian_phone text,
  status text, submitted_at timestamptz, is_synthetic boolean,
  decision text, decided_at timestamptz, decided_by_name text, decision_reason text
)
language sql
stable
security invoker
set search_path = public, app
as $$
  select a.application_id, a.reference, a.full_name_ar, a.gender::text, a.birth_date,
         a.requested_stage_ar, a.requested_unit_ar, a.guardian_name, a.guardian_phone,
         a.status::text, a.submitted_at, a.is_synthetic,
         a.decision, a.decided_at, a.decided_by_name, a.decision_reason
  from app.pending_applications(p_organization, p_status::app.application_status) a
$$;

-- ---------------------------------------------------------------- submit_application (write, permission checked inside)
create or replace function public.submit_application(p_organization uuid, p_payload jsonb)
returns table (application_id uuid, reference text)
language sql
security invoker
set search_path = public, app
as $$
  select * from app.submit_application(p_organization, p_payload)
$$;

-- ---------------------------------------------------------------- decide_application (write, permission checked inside)
create or replace function public.decide_application(
  p_application uuid,
  p_decision text,
  p_reason text
)
returns table (member_id uuid, membership_number text)
language sql
security invoker
set search_path = public, app
as $$
  select * from app.decide_application(p_application, p_decision::app.application_decision, p_reason)
$$;

-- ---------------------------------------------------------------- privileges
revoke all on function public.org_tree(uuid) from public;
revoke all on function public.search_members(uuid, text, uuid, uuid, text, int, int) from public;
revoke all on function public.pending_applications(uuid, text) from public;
revoke all on function public.submit_application(uuid, jsonb) from public;
revoke all on function public.decide_application(uuid, text, text) from public;

revoke all on function public.org_tree(uuid) from anon, service_role;
revoke all on function public.search_members(uuid, text, uuid, uuid, text, int, int) from anon, service_role;
revoke all on function public.pending_applications(uuid, text) from anon, service_role;
revoke all on function public.submit_application(uuid, jsonb) from anon, service_role;
revoke all on function public.decide_application(uuid, text, text) from anon, service_role;

grant execute on function public.org_tree(uuid) to authenticated;
grant execute on function public.search_members(uuid, text, uuid, uuid, text, int, int) to authenticated;
grant execute on function public.pending_applications(uuid, text) to authenticated;
grant execute on function public.submit_application(uuid, jsonb) to authenticated;
grant execute on function public.decide_application(uuid, text, text) to authenticated;

comment on function public.org_tree(uuid) is
  'Wrapper for app.org_tree. SECURITY INVOKER: row level security decides what the caller sees.';
comment on function public.search_members(uuid, text, uuid, uuid, text, int, int) is
  'Wrapper for app.search_members. SECURITY INVOKER on purpose: RLS scopes the registry per caller.';
comment on function public.pending_applications(uuid, text) is
  'Wrapper for app.pending_applications. SECURITY INVOKER: RLS scopes the queue per caller.';
comment on function public.submit_application(uuid, jsonb) is
  'Wrapper for app.submit_application. The implementation is SECURITY DEFINER and checks permission itself.';
comment on function public.decide_application(uuid, text, text) is
  'Wrapper for app.decide_application. The implementation is SECURITY DEFINER and checks permission itself.';
