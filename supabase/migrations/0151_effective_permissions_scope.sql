-- 0151_effective_permissions_scope.sql — `app.effective_permissions(uuid)` answered for anybody, to anybody.
--
-- The hole, and it is live: 0012 created the function with `grant execute ... to authenticated` and no guard at all.
-- It takes a user id and returns that person's whole permission list with the scope of each one. So any signed-in
-- account — a scout, a guardian, an activity helper — could read the access map of every other account in the
-- organisation, including the administrator's. That is not a display detail: it is a map of who can be attacked for
-- which permission, and it predates M23 by fourteen migrations.
--
-- The fix has two halves, and both are needed:
--
--   1. **The public function asks who is calling.** Your own permissions: always. Somebody else's: only an
--      administrator, or a holder of `audit.view` — the code the catalogue already gives to reading what people did,
--      which is the same information one step removed. Anything else is `42501`.
--   2. **The computation moves behind a name that is not callable.** M23's `/admin/permissions` screen shows one
--      person's effective list and is guarded by `users.view`/`roles.view`; if it called the guarded function it would
--      be refused for an access manager who is not an administrator. So the body keeps a name of its own
--      (`app.effective_permissions_for`), execute is revoked from every client role, and the screen's own function —
--      which has its own guard — is the only caller.
--
-- What this file does not do: it does not touch `app.has_permission_for(uuid, text, uuid)`, which has the same shape of
-- problem (it answers "does this person hold this permission" for any signed-in caller) and is the same kind of
-- finding. It is named here so it is not lost, and it needs its own decision: `explain_permission` uses it, and so does
-- the roles simulator, so narrowing it means deciding which screen may ask about another person.
--
-- Idempotent: two `create or replace` functions and their grants. No table, no row, no data change.

-- ---------------------------------------------------------------- the computation, under a name clients cannot reach

create or replace function app.effective_permissions_for(p_user uuid)
returns table (permission_code text, module text, source text, scope_type app.scope_type, scope_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  with denied as (
    select o.permission_code from permission_overrides o
    where o.user_id = p_user and o.effect = 'deny'
      and (o.expires_at is null or o.expires_at > now())
  ),
  allowed as (
    select o.permission_code, 'override'::text as source, o.scope_type, o.scope_id
    from permission_overrides o
    where o.user_id = p_user and o.effect = 'allow'
      and (o.expires_at is null or o.expires_at > now())
  ),
  delegated as (
    select rp.permission_code, 'delegation'::text as source, d.scope_type, d.scope_id
    from delegations d
    join role_permissions rp on rp.role_code = d.role_code
    where d.to_user_id = p_user and d.revoked_at is null
      and now() between d.starts_at and d.ends_at
  ),
  roled as (
    select rp.permission_code, 'role:' || ur.role_code as source, ur.scope_type, ur.scope_id
    from user_roles ur
    join role_permissions rp on rp.role_code = ur.role_code
    where ur.user_id = p_user and (ur.expires_on is null or ur.expires_on >= current_date)
  )
  select u.permission_code, p.module, u.source, u.scope_type, u.scope_id
  from (select * from allowed union all select * from delegated union all select * from roled) u
  join permissions p on p.code = u.permission_code
  where u.permission_code not in (select permission_code from denied)
$$;

revoke all on function app.effective_permissions_for(uuid) from public;
revoke all on function app.effective_permissions_for(uuid) from anon, authenticated;
-- `service_role` too: nothing on the server side needs this list for an arbitrary person, and a role that bypasses
-- row level security should not be handed a map of everybody's access by a convenience grant.
revoke all on function app.effective_permissions_for(uuid) from service_role;

-- ---------------------------------------------------------------- the function clients call, with a guard

create or replace function app.effective_permissions(p_user uuid)
returns table (permission_code text, module text, source text, scope_type app.scope_type, scope_id uuid)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_caller uuid := app.current_user_id();
begin
  -- Your own list is yours. No caller at all means the database itself — a migration, the verification harness, a
  -- service-role function — and that is not a person reading somebody else's map.
  --
  -- `v_caller is null` cannot be reached by a browser: execute is revoked from `anon` below, and an authenticated
  -- token always carries a `sub`.
  if v_caller is not null
     and p_user <> v_caller
     and not app.is_admin()
     and not app.has_permission('audit.view') then
    raise exception 'not allowed to read another persons permissions' using errcode = '42501',
      hint = 'ask for your own list, or hold audit.view';
  end if;

  return query select * from app.effective_permissions_for(p_user);
end $$;

revoke all on function app.effective_permissions(uuid) from public;
revoke all on function app.effective_permissions(uuid) from anon;
grant execute on function app.effective_permissions(uuid) to authenticated;

--
-- ----------------------------------------------------------------------------------------------------------------
-- Delivered as one file, applied in two steps, and here is why.
--
-- The third block of the delivery rewrites `app.person_access(uuid)`, which arrives with M23's `0142` and reads
-- `app.scope_label(...)`, which also arrives with `0142`. Neither exists in this tree yet, so that block cannot be
-- applied here: it would create a function whose body names a function the database does not have, and M23's `0142`
-- would then replace it again and put the guarded call back — undoing this fix the moment it was made.
--
-- The hole is live, so the two blocks that close it are applied now. The screen half (`app.person_access` calling
-- `app.effective_permissions_for` directly) is applied in the same change that brings `0142` in, not later than it.
-- ----------------------------------------------------------------------------------------------------------------

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0151', 'effective_permissions_scope', 'asos-agent', now())
on conflict (version) do nothing;
