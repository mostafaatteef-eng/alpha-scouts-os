-- 0030_activation_candidates.sql — who may be given a code, and why not when they may not.
--
-- The generation screen must never guess eligibility in the browser: the same rule has to decide what
-- the screen lists and what the database accepts. It lives here once, and `app.issue_activation_code`
-- (0029) refuses anything this list would not have shown.
--
-- Rules, in the order they are reported:
--   1. the member's stage must allow an account (`scout_stages.min_age >= 10`; younger scouts are
--      held by a guardian account, not their own),
--   2. the member must not already have an account (`members.user_id is null`),
--   3. the member must be an applicant or an active member — alumni, suspended and withdrawn are not
--      issued codes.
-- A member with a live code is still listed: issuing again is the "new code" control, and the screen
-- says a code already exists so the operator knows they are replacing it.

create or replace function app.activation_candidates(
  p_organization uuid,
  p_stage uuid default null,
  p_unit uuid default null,
  p_query text default null,
  p_limit int default 500,
  p_offset int default 0
)
returns table (
  member_id uuid,
  scout_code text,
  full_name_ar text,
  full_name_en text,
  member_status app.member_status,
  stage_id uuid,
  stage_name_ar text,
  stage_name_en text,
  unit_id uuid,
  unit_name_ar text,
  unit_name_en text,
  eligible boolean,
  reason text,
  live_code_expires_at timestamptz,
  total_count int
)
language sql
stable
-- Invoker on purpose: row level security on `members` decides what this user can see, exactly as it
-- does for the registry list. A definer function here would leak members across organizations.
set search_path = pg_catalog, public, app
as $$
  with base as (
    select m.id, m.scout_code, m.first_name_ar, m.last_name_ar, m.first_name_en, m.last_name_en,
           m.status, m.user_id, m.stage_id, m.unit_id,
           st.name_ar as st_ar, st.name_en as st_en, st.min_age,
           u.name_ar as un_ar, u.name_en as un_en,
           (select max(c.expires_at) from activation_codes c
             where c.member_id = m.id and c.state = 'issued') as live_expires
    from members m
    join scout_stages st on st.id = m.stage_id
    join units u on u.id = m.unit_id
    where m.organization_id = p_organization
      and (p_stage is null or m.stage_id = p_stage)
      and (p_unit is null or m.unit_id = p_unit)
      and (
        nullif(btrim(coalesce(p_query, '')), '') is null
        or m.scout_code ilike '%' || btrim(p_query) || '%'
        or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || btrim(p_query) || '%'
        or coalesce(m.first_name_en || ' ' || m.last_name_en, '') ilike '%' || btrim(p_query) || '%'
      )
  ), judged as (
    select b.*,
           case
             when b.min_age < 10 then 'too_young'
             when b.user_id is not null then 'has_account'
             when b.status not in ('applicant', 'active') then 'status'
             else 'ok'
           end as verdict
    from base b
  )
  select id, scout_code,
         (first_name_ar || ' ' || last_name_ar),
         nullif(btrim(coalesce(first_name_en, '') || ' ' || coalesce(last_name_en, '')), ''),
         status, stage_id, st_ar, st_en, unit_id, un_ar, un_en,
         verdict = 'ok', verdict, live_expires,
         count(*) over ()::int
  from judged
  order by (verdict = 'ok') desc, scout_code
  limit greatest(p_limit, 1) offset greatest(p_offset, 0)
$$;

revoke all on function app.activation_candidates(uuid, uuid, uuid, text, int, int) from public;
-- The public wrapper below is `security invoker`, so the caller needs execute on this inner function
-- as well. Without this grant the screen works in the harness (which runs as the owner) and fails on a
-- real database with 403 — which is exactly what happened on the remote.
grant execute on function app.activation_candidates(uuid, uuid, uuid, text, int, int) to authenticated;

-- The screen's read. Authenticated only: an anonymous caller has no organization to list.
create or replace function public.activation_candidates(
  p_organization uuid,
  p_stage uuid default null,
  p_unit uuid default null,
  p_query text default null,
  p_limit int default 500,
  p_offset int default 0
)
returns table (
  member_id uuid,
  scout_code text,
  full_name_ar text,
  full_name_en text,
  member_status text,
  stage_id uuid,
  stage_name_ar text,
  stage_name_en text,
  unit_id uuid,
  unit_name_ar text,
  unit_name_en text,
  eligible boolean,
  reason text,
  live_code_expires_at timestamptz,
  total_count int
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select c.member_id, c.scout_code, c.full_name_ar, c.full_name_en, c.member_status::text,
         c.stage_id, c.stage_name_ar, c.stage_name_en, c.unit_id, c.unit_name_ar, c.unit_name_en,
         c.eligible, c.reason, c.live_code_expires_at, c.total_count
  from app.activation_candidates(p_organization, p_stage, p_unit, p_query, p_limit, p_offset) c
$$;

-- The function reads `activation_codes` to report a live code, and the table had a policy but no
-- SELECT grant: a policy decides which rows, a grant decides whether the role may touch the table at
-- all. Both are needed, and the missing grant is the second 403 found on the remote.
grant select on public.activation_codes to authenticated;

revoke all on function public.activation_candidates(uuid, uuid, uuid, text, int, int) from public;
revoke all on function public.activation_candidates(uuid, uuid, uuid, text, int, int) from anon, service_role;
grant execute on function public.activation_candidates(uuid, uuid, uuid, text, int, int) to authenticated;
