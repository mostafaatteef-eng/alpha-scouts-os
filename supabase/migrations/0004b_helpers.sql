-- 0004b_helpers.sql — scope helpers used by the RLS policies.
-- They reference user_roles, leadership_positions, members, member_guardians and
-- guardians, so they are created after those tables exist: PostgreSQL validates
-- a SQL function body at creation time.

create or replace function app.has_role(p_role text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = app.current_user_id() and ur.role_code = p_role
  )
$$;

create or replace function app.is_admin() returns boolean
language sql stable as $$
  select app.has_role('admin')
$$;

-- Can the current user act on this unit? (admin: all; leader: assigned unit or its descendants)
create or replace function app.can_access_unit(p_unit uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select app.is_admin() or exists (
    select 1 from public.user_roles ur
    where ur.user_id = app.current_user_id()
      and ur.scope_type = 'unit' and ur.scope_id = p_unit
  ) or exists (
    select 1 from public.leadership_positions lp
    where lp.unit_id = p_unit and lp.user_id = app.current_user_id()
      and (lp.ends_on is null or lp.ends_on >= current_date)
  )
$$;

-- Can the current user see this member? admin; leader of the member's unit;
-- the member themselves; a guardian linked to the member.
create or replace function app.can_access_member(p_member uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select app.is_admin()
    or exists (select 1 from public.members m where m.id = p_member and m.user_id = app.current_user_id())
    or exists (select 1 from public.members m where m.id = p_member and app.can_access_unit(m.unit_id))
    or exists (
      select 1 from public.member_guardians mg
      join public.guardians g on g.id = mg.guardian_id
      where mg.member_id = p_member and g.user_id = app.current_user_id()
    )
$$;

