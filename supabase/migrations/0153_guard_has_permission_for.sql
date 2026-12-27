-- 0153_guard_has_permission_for.sql
-- Close direct authenticated RPC access to another person's permission verdict.
-- 0049 exposed this SECURITY DEFINER function to every authenticated user. The
-- explain_permission RPC has a screen-level guard, but that does not protect direct
-- PostgREST calls to app.has_permission_for.
--
-- Preserve the simulator's intended access contract: a person may query their own
-- permission; roles.view / roles.manage holders may query another person's permission.
-- No table or authorization data is changed by this migration.

create or replace function app.has_permission_for(
  p_user_id uuid,
  p_permission text,
  p_scope uuid default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_caller uuid := app.current_user_id();
begin
  if v_caller is not null
     and p_user_id <> v_caller
     and not app.has_permission('roles.view')
     and not app.has_permission('roles.manage') then
    raise exception 'not allowed to inspect another persons permission' using errcode = '42501';
  end if;

  return (
    with active_override as (
      select o.effect
      from permission_overrides o
      where o.user_id = p_user_id
        and o.permission_code = p_permission
        and (o.expires_at is null or o.expires_at > now())
        and (o.scope_type = 'organization' or p_scope is null or o.scope_id = p_scope)
    ),
    denied as (select 1 from active_override where effect = 'deny'),
    allowed_override as (select 1 from active_override where effect = 'allow'),
    delegated as (
      select 1
      from delegations d
      where d.to_user_id = p_user_id
        and d.revoked_at is null
        and now() between d.starts_at and d.ends_at
        and (d.scope_type = 'organization' or p_scope is null or d.scope_id = p_scope)
        and exists (
          select 1 from role_permissions rp
          where rp.role_code = d.role_code and rp.permission_code = p_permission
        )
    ),
    via_role as (
      select 1
      from user_roles ur
      join role_permissions rp on rp.role_code = ur.role_code
      where ur.user_id = p_user_id
        and rp.permission_code = p_permission
        and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
        and (ur.scope_type = 'organization' or p_scope is null or ur.scope_id = p_scope)
    ),
    via_appointment as (
      select 1
      from leadership_positions lp
      join position_definitions pd on pd.id = lp.position_definition_id
      join role_permissions rp on rp.role_code = pd.role_code
      where lp.user_id = p_user_id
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
      when exists (select 1 from denied) then false
      when exists (select 1 from allowed_override) then true
      when exists (select 1 from delegated) then true
      when exists (select 1 from via_role) then true
      when exists (select 1 from via_appointment) then true
      else false
    end
  );
end
$$;

revoke all on function app.has_permission_for(uuid, text, uuid) from public;
grant execute on function app.has_permission_for(uuid, text, uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0153', 'guard_has_permission_for', 'asos-agent', now())
on conflict (version) do nothing;
