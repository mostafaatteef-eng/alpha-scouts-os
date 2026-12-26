-- 0011_authorization.sql — the authorization model on top of the RBAC tables.
-- Precedence, highest first:
--   1. an explicit DENY override (permission, user, optional scope, not expired)
--   2. an explicit ALLOW override
--   3. an active delegation
--   4. a role permission in the user's role set
-- Explicit deny beats everything, including the administration role: that is how
-- "technical administrators get no unrestricted access to medical or safeguarding
-- records by default" is enforced as a rule rather than a convention.

create type app.permission_effect as enum ('allow','deny');

create table permission_overrides (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  permission_code text not null references permissions(code) on delete cascade,
  effect app.permission_effect not null,
  scope_type app.scope_type not null default 'organization',
  scope_id uuid,
  reason text not null,
  granted_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  constraint overrides_scope_ck check (
    (scope_type = 'organization' and scope_id is null) or
    (scope_type <> 'organization' and scope_id is not null)
  )
);

create unique index permission_overrides_unique on permission_overrides
  (user_id, permission_code, effect, scope_type, coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table delegations (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references profiles(id) on delete cascade,
  to_user_id uuid not null references profiles(id) on delete cascade,
  role_code text not null references roles(code),
  scope_type app.scope_type not null default 'organization',
  scope_id uuid,
  reason text not null,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint delegations_not_self check (from_user_id <> to_user_id),
  constraint delegations_window_ck check (ends_at > starts_at),
  constraint delegations_scope_ck check (
    (scope_type = 'organization' and scope_id is null) or
    (scope_type <> 'organization' and scope_id is not null)
  )
);

create index delegations_to_idx on delegations (to_user_id, ends_at);

-- The single authority every policy and server action asks.
create or replace function app.has_permission(p_permission text, p_scope uuid default null)
returns boolean
language sql stable security definer set search_path = public, app as $$
  with me as (select app.current_user_id() as uid),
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
      and (ur.expires_on is null or ur.expires_on >= current_date)
      and (ur.scope_type = 'organization' or p_scope is null or ur.scope_id = p_scope)
  )
  select case
    when exists (select 1 from denied) then false
    when exists (select 1 from allowed_override) then true
    when exists (select 1 from delegated) then true
    when exists (select 1 from via_role) then true
    else false
  end
$$;

-- Health and safeguarding are denied to the administration role by default.
-- An explicit allow override for a named person is the only way in.
create or replace function app.can_read_sensitive(p_member uuid)
returns boolean
language sql stable security definer set search_path = public, app as $$
  select app.has_permission('safeguarding.read', null) and app.can_access_member(p_member)
$$;

create or replace function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

alter table permission_overrides enable row level security;
alter table delegations enable row level security;

create policy overrides_read on permission_overrides for select to authenticated
  using (user_id = app.current_user_id() or app.is_admin());
create policy overrides_write on permission_overrides for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy delegations_read on delegations for select to authenticated
  using (to_user_id = app.current_user_id() or from_user_id = app.current_user_id() or app.is_admin());
create policy delegations_write on delegations for all to authenticated
  using (from_user_id = app.current_user_id() or app.is_admin())
  with check (from_user_id = app.current_user_id() or app.is_admin());

-- 0010 granted on the tables that existed then; grant on the new ones here.
grant select, insert, update, delete on permission_overrides, delegations to authenticated;

grant execute on function app.has_permission(text, uuid) to authenticated;
grant execute on function app.can_read_sensitive(uuid) to authenticated;
