-- 0042_appointment_revocation.sql — ending an appointment takes effect now, and the permission list
-- finally sees appointments.
--
-- Two defects, both found on the deployed database:
--
-- 1. **Ending an appointment did not revoke it the same day.** `end_appointment` set
--    `ends_on = greatest(cairo_today() - 1, starts_on)`. For a post that began earlier that is yesterday,
--    which revokes today — but for a post that began *today* the greatest() keeps today's date, and the
--    holder kept the permission until tomorrow. A date cannot express "ends this instant"; `ended_at` can.
--    Ending sets it, and both permission paths ignore ended rows.
--
-- 2. **`my_permissions()` never saw an appointment.** It was a projection over `app.effective_permissions`,
--    which predates appointments and has no appointment branch: the server allowed `attendance.manage`
--    through `has_permission` while the screen was handed an empty list. The scoped read below is derived
--    from `has_permission` itself — the function the server uses — so the two cannot disagree.
--
-- `has_permission` and `end_appointment` are the versions from 0034 and 0035 with the `ended_at` condition
-- added, not a rewrite: 0037 and 0038 on this branch change data and privileges, not these functions.

alter table leadership_positions add column if not exists ended_at timestamptz;

-- ---------------------------------------------------------------- permissions follow the appointment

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
      -- a Cairo date, not the server's UTC date: an appointment that ends today still holds today
      and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
      and (ur.scope_type = 'organization' or p_scope is null or ur.scope_id = p_scope)
  ),
  -- An appointment is a role held in a scope for a period. The permission comes from the post's role,
  -- and it disappears the moment the appointment does: there is no second copy to clean up.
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
    when exists (select 1 from denied) then false
    when exists (select 1 from allowed_override) then true
    when exists (select 1 from delegated) then true
    when exists (select 1 from via_role) then true
    when exists (select 1 from via_appointment) then true
    else false
  end
$$;

-- ---------------------------------------------------------------- ending an appointment

create or replace function app.end_appointment(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_row leadership_positions%rowtype;
begin
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'ending an appointment needs a reason' using errcode = '22023';
  end if;

  select * into v_row from leadership_positions where id = p_id for update;
  if not found then raise exception 'unknown appointment' using errcode = '22023'; end if;

  if not app.can_assign(
    case when v_row.unit_id is not null then 'unit'::app.scope_type
         when v_row.section_id is not null then 'section'::app.scope_type
         else 'organization'::app.scope_type end,
    coalesce(v_row.unit_id, v_row.section_id)
  ) then
    raise exception 'not allowed to end an appointment in this scope' using errcode = '42501';
  end if;

  if v_row.starts_on > app.cairo_today() then
    -- a post that has not begun cannot "end": ending it would leave ends_on before starts_on. It is
    -- cancelled, and the cancellation is what the audit records.
    delete from leadership_positions where id = p_id;
    perform app.audit_write('organization.appointment_cancelled', 'leadership_positions', p_id, 'cancel', 'success',
      jsonb_build_object('reason', btrim(p_reason), 'starts_on', v_row.starts_on), 'internal');
    return;
  end if;

  update leadership_positions
     set ends_on = greatest(app.cairo_today() - 1, v_row.starts_on),
         ended_reason = btrim(p_reason),
         ended_at = now()
   where id = p_id;

  perform app.audit_write('organization.appointment_ended', 'leadership_positions', p_id, 'end', 'success',
    jsonb_build_object('reason', btrim(p_reason)), 'internal');
end $$;

-- ---------------------------------------------------------------- the scoped read, derived from has_permission

create or replace function app.my_permission_scopes()
returns table (permission_code text, scope_type app.scope_type, scope_id uuid, source text)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  with me as (select app.current_user_id() as uid),
  candidates as (
    select rp.permission_code, ur.scope_type, ur.scope_id, 'role'::text as source
    from user_roles ur
    join role_permissions rp on rp.role_code = ur.role_code
    cross join me
    where ur.user_id = me.uid
      and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
    union all
    select rp.permission_code,
           case when lp.unit_id is not null then 'unit'::app.scope_type
                when lp.section_id is not null then 'section'::app.scope_type
                else 'organization'::app.scope_type end,
           coalesce(lp.unit_id, lp.section_id),
           'appointment'::text
    from leadership_positions lp
    join position_definitions pd on pd.id = lp.position_definition_id
    join role_permissions rp on rp.role_code = pd.role_code
    cross join me
    where lp.user_id = me.uid
      and pd.role_code is not null
      and lp.ended_at is null
      and lp.starts_on <= app.cairo_today()
      and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
    union all
    select o.permission_code, o.scope_type, o.scope_id, 'override'::text
    from permission_overrides o cross join me
    where o.user_id = me.uid and o.effect = 'allow'
      and (o.expires_at is null or o.expires_at > now())
    union all
    select rp.permission_code, d.scope_type, d.scope_id, 'delegation'::text
    from delegations d
    join role_permissions rp on rp.role_code = d.role_code
    cross join me
    where d.to_user_id = me.uid and d.revoked_at is null and now() between d.starts_at and d.ends_at
  ),
  confirmed as (
    select distinct c.permission_code, c.scope_type, c.scope_id, c.source
    from candidates c
    where app.has_permission(c.permission_code, c.scope_id)
  ),
  covered as (
    select distinct permission_code from confirmed where scope_type = 'organization'
  )
  select permission_code, scope_type, scope_id, min(source)
  from confirmed
  where scope_type = 'organization' or permission_code not in (select permission_code from covered)
  group by permission_code, scope_type, scope_id
$$;

revoke all on function app.my_permission_scopes() from public;
grant execute on function app.my_permission_scopes() to authenticated;

create or replace function public.my_permission_scopes()
returns table (permission_code text, scope_type app.scope_type, scope_id uuid, source text)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select * from app.my_permission_scopes() $$;

revoke all on function public.my_permission_scopes() from public;
revoke all on function public.my_permission_scopes() from anon, service_role;
grant execute on function public.my_permission_scopes() to authenticated;

comment on function public.my_permission_scopes() is
  'The caller''s effective permissions with the scope each applies to. scope_type = organization means the whole organisation.';

-- "Do they hold this at all?" — asked explicitly, and answered from the scoped read, so it inherits the
-- appointment branch and the deny precedence instead of computing a second answer.
create or replace function app.has_permission_anywhere(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select exists (select 1 from app.my_permission_scopes() s where s.permission_code = p_permission)
$$;

revoke all on function app.has_permission_anywhere(text) from public;
grant execute on function app.has_permission_anywhere(text) to authenticated;

-- The flat list keeps its signature and now projects the scoped read, so it includes what an appointment
-- grants.
create or replace function app.my_permissions()
returns table (permission_code text)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$ select distinct s.permission_code from app.my_permission_scopes() s $$;

revoke all on function app.my_permissions() from public;
grant execute on function app.my_permissions() to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0042', 'appointment_revocation', 'asos-agent', now())
on conflict (version) do nothing;
