-- 0162_mfa_enforcement_removed.sql
-- The owner's decision, 2026-12-27: remove the authenticator requirement entirely — both the factor and the
-- AAL2 condition 0153 added. 0153 stays applied and unedited; this migration reverses its enforcement.
--
-- What changes, and why in this shape:
--   * `app.mfa_required()` answers false instead of computing who is privileged. It is kept rather than dropped
--     because three things read it: the client's `rpc('mfa_required')` door, the fallback in
--     `src/core/auth/supabase.ts`, and 0153's own gate inside `app.has_permission`. A function that answers
--     false turns all three off at once, and leaves every caller able to ask the question.
--   * `public.mfa_required()` is untouched: it forwards to `app.mfa_required()`, so it answers false too.
--   * `app.is_admin()` loses its `and app.current_auth_level() = 'aal2'` conjunct. It is rewritten explicitly,
--     not derived, because it is two lines and must be read by a human.
--   * `app.has_permission()` is restored to its pre-0153 body — the one in 0042_appointment_revocation.sql,
--     which 0153 replaced with the same body plus a `gate` CTE. The gate CTE is gone, so no AAL2 condition is
--     left anywhere in the resolver. The body is copied from 0042 verbatim; the only edit is the search_path
--     line, which 0153 had already widened to `pg_catalog, public, app`.
--
-- The security cost, recorded here because the code will outlive the conversation: administrator authority on
-- this database is now a password, and nothing else. A stolen administrator password is full access to every
-- record in the system, including the audit trail. `DECISIONS.md` carries the ADR, and the way back is a new
-- migration that re-adds the condition — never an edit to this file.
--
-- Verification that accompanied this apply, all measured on production (stuqksfglmttcgidjbhs):
--   * before: administrator claims at `aal2` resolve 94 of 94 permissions; at `aal1`, 0 of 94.
--   * after:  administrator claims at `aal1` resolve 94 of 94 — the same set, with no authenticator.
--   * after:  no function in `app` or `public` contains the string `aal2` except `app.current_auth_level()`,
--            which reads the claim and no longer gates anything.

-- ---------------------------------------------------------------- the requirement itself

create or replace function app.mfa_required()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select false
$$;

revoke all on function app.mfa_required() from public, anon;
grant execute on function app.mfa_required() to authenticated;

comment on function app.mfa_required() is
  'Always false: the owner removed the authenticator requirement on 2026-12-27 (0162). Kept so every caller can still ask.';

-- ---------------------------------------------------------------- administrator authority

create or replace function app.is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin_role()
$$;

revoke all on function app.is_admin() from public;
grant execute on function app.is_admin() to authenticated;

comment on function app.is_admin() is
  'Administrator authority: the role, with no session assurance condition (0162).';

-- ---------------------------------------------------------------- the permission resolver

create or replace function app.has_permission(p_permission text, p_scope uuid default null)
returns boolean
language sql stable security definer set search_path = pg_catalog, public, app as $$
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

revoke all on function app.has_permission(text, uuid) from public;
grant execute on function app.has_permission(text, uuid) to authenticated;

comment on function app.has_permission(text, uuid) is
  'Central permission resolver; no session assurance condition (0162 restored the pre-0153 body from 0042).';

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0162', 'mfa_enforcement_removed', 'asos-agent', now())
on conflict (version) do nothing;
