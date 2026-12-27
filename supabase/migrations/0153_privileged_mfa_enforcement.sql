-- 0153_privileged_mfa_enforcement.sql
-- Require a Supabase Auth AAL2 session for administrators and accounts with finance permissions.
-- The factor itself is managed by Supabase Auth; the legacy public.mfa_factors table is not used as an authenticator.

create or replace function app.current_auth_level()
returns text
language sql
stable
security definer
set search_path = pg_catalog, app
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal',
    'aal1'
  )
$$;

revoke all on function app.current_auth_level() from public, anon, authenticated;

create or replace function app.is_admin_role()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.has_role('admin')
$$;

revoke all on function app.is_admin_role() from public, anon, authenticated;

create or replace function app.mfa_required()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.current_user_id() is not null
    and (
      app.is_admin_role()
      or exists (
        select 1
          from user_roles ur
          join role_permissions rp on rp.role_code = ur.role_code
         where ur.user_id = app.current_user_id()
           and rp.permission_code like 'finance.%'
           and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
      )
      or exists (
        select 1
          from permission_overrides po
         where po.user_id = app.current_user_id()
           and po.effect = 'allow'
           and po.permission_code like 'finance.%'
           and (po.expires_at is null or po.expires_at > now())
      )
      or exists (
        select 1
          from delegations d
          join role_permissions rp on rp.role_code = d.role_code
         where d.to_user_id = app.current_user_id()
           and d.revoked_at is null
           and now() between d.starts_at and d.ends_at
           and rp.permission_code like 'finance.%'
      )
      or exists (
        select 1
          from leadership_positions lp
          join position_definitions pd on pd.id = lp.position_definition_id
          join role_permissions rp on rp.role_code = pd.role_code
         where lp.user_id = app.current_user_id()
           and lp.ended_at is null
           and lp.starts_on <= app.cairo_today()
           and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
           and rp.permission_code like 'finance.%'
      )
    )
$$;

revoke all on function app.mfa_required() from public, anon;
grant execute on function app.mfa_required() to authenticated;

create or replace function public.mfa_required()
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.mfa_required()
$$;

revoke all on function public.mfa_required() from public, anon;
grant execute on function public.mfa_required() to authenticated;

-- Preserve the existing function OIDs: RLS policies and SECURITY DEFINER routines depend on them.
-- An AAL1 session cannot satisfy an administrative or finance permission, even if the browser skips the MFA screen.
create or replace function app.is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin_role() and app.current_auth_level() = 'aal2'
$$;

create or replace function app.has_permission(p_permission text, p_scope uuid default null)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  with gate as (
    select not app.mfa_required() or app.current_auth_level() = 'aal2' as allowed
  ),
  me as (select app.current_user_id() as uid),
  active_override as (
    select o.effect
    from permission_overrides o, me
    where o.user_id = me.uid
      and o.permission_code = p_permission
      and (o.expires_at is null or o.expires_at > now())
      and (o.scope_type = 'organization' or p_scope is null or o.scope_id = p_scope)
  ),
  denied as (select 1 from active_override where effect = 'deny'),
  allowed_override as (select 1 from active_override where effect = 'allow'),
  delegated as (
    select 1 from delegations d, me
    where d.to_user_id = me.uid
      and d.revoked_at is null
      and now() between d.starts_at and d.ends_at
      and (d.scope_type = 'organization' or p_scope is null or d.scope_id = p_scope)
      and exists (
        select 1 from role_permissions rp
        where rp.role_code = d.role_code and rp.permission_code = p_permission
      )
  ),
  via_role as (
    select 1 from user_roles ur
    join role_permissions rp on rp.role_code = ur.role_code
    cross join me
    where ur.user_id = me.uid
      and rp.permission_code = p_permission
      and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
      and (ur.scope_type = 'organization' or p_scope is null or ur.scope_id = p_scope)
  ),
  via_appointment as (
    select 1
    from leadership_positions lp
    join position_definitions pd on pd.id = lp.position_definition_id
    join role_permissions rp on rp.role_code = pd.role_code
    cross join me
    where lp.user_id = me.uid
      and pd.role_code is not null
      and rp.permission_code = p_permission
      and lp.ended_at is null
      and lp.starts_on <= app.cairo_today()
      and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
      and (
        p_scope is null
        or (lp.unit_id is not null and lp.unit_id = p_scope)
        or (lp.section_id is not null and lp.section_id = p_scope)
        or (lp.unit_id is null and lp.section_id is null)
      )
  )
  select case
    when not (select allowed from gate) then false
    when exists (select 1 from denied) then false
    when exists (select 1 from allowed_override) then true
    when exists (select 1 from delegated) then true
    when exists (select 1 from via_role) then true
    when exists (select 1 from via_appointment) then true
    else false
  end
$$;

revoke all on function app.is_admin() from public;
grant execute on function app.is_admin() to authenticated;
revoke all on function app.has_permission(text, uuid) from public;
grant execute on function app.has_permission(text, uuid) to authenticated;

comment on function app.mfa_required() is
  'True for administrator accounts and any account with an active finance permission. Uses role, override and delegation rows independently of the current AAL.';
comment on function app.is_admin() is
  'Administrator authority is true only for a Supabase Auth AAL2 session.';
comment on function app.has_permission(text, uuid) is
  'Central permission resolver; privileged administrator and finance permissions require Supabase Auth AAL2.';

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0153', 'privileged_mfa_enforcement', 'asos-agent', now())
on conflict (version) do nothing;
