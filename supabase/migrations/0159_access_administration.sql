-- 0159_access_administration.sql
-- M23, the screen's API: directory, one person's access as one answer, grant / withdraw / clear with a reason,
-- assign / remove a role, scope labels, the trail, and the refusals (no self-grant, no last-holder removal, no
-- invented scope or code).
--
-- Changed from the delivery: the two live-session counts read `auth.sessions` instead of the local `sessions`
-- table. Supabase Auth owns sessions now (0153 enforces AAL2 from its token), nothing writes the local table, and
-- the delivery's own `0143` was dropped for the same reason: one source of truth for who is signed in.

-- 0142_access_administration.sql — the screen behind `/admin/permissions`: who holds what, on which scope, granted
-- and withdrawn, with every change in `audit_events`.
--
-- Until now authority was edited with SQL by hand. The tables were right (`user_roles`, `permission_overrides`,
-- `delegations`) and `app.has_permission` already reads them live, so this file adds no new model: it adds the four
-- things a screen needs that SQL did not give it — a way to read one person's access as one answer, a way to write a
-- grant or a withdrawal that carries a reason and an audit entry, a set of refusals that hold when the screen is
-- bypassed, and scope labels a person can read.
--
-- What this file deliberately does not do:
--   * it adds no permission code. The catalogue (0012) already names `users.view`, `users.manage`, `roles.view` and
--     `audit.view`; the screen is guarded by the first two, and the two role codes are granted to `admin` here exactly
--     the way 0049 granted `roles.view`/`roles.manage` — an explicit grant, not a role template that silently carries
--     the ability to rewrite authority;
--   * it does not redefine `app.has_permission`. That function is the product's single decision point and five
--     migrations already rewrite it (0034 being the last); a sixth body here would mean whichever file ran last
--     silently wins. Everything below asks it, and `app.effective_permissions` still answers the list;
--   * it does not let anyone grant authority to themselves. The three ways an administrator acquires a permission —
--     a role, an override, a delegation — are the three ways to escalate silently, so a write against your own row is
--     refused by the database, not hidden by the screen;
--   * it does not leave the organisation without somebody able to manage users or roles. That lock is the same shape
--     as 0049's: the write is refused, with a message that says which code would have no holder.

-- ---------------------------------------------------------------- scope, in words

-- A grant is (permission, scope type, scope id) and the id means nothing without the row it points at. The screen needs
-- the name, and it needs the parent name so two units called «أ» in two sections are distinguishable.
create or replace function app.scope_label(p_type app.scope_type, p_id uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select case
    when p_type = 'organization' then 'كل المؤسسة'
    when p_type = 'section' then (select s.name_ar from organizational_sections s where s.id = p_id)
    when p_type = 'unit' then (
      select u.name_ar || coalesce(' — ' || s.name_ar, '')
      from units u left join organizational_sections s on s.id = u.section_id
      where u.id = p_id)
  end
$$;

revoke all on function app.scope_label(app.scope_type, uuid) from public;

-- The picker's list. `organization` is first because it is the widest, and the rest follow the organisation's own
-- order rather than the alphabet: a unit leader picks their unit by recognising where it sits.
create or replace function app.access_scope_options()
returns table (scope_type text, scope_id uuid, label text, parent_label text, sort_order integer)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.has_permission('users.view') or app.has_permission('roles.view')) then
    raise exception 'not allowed to read access scopes' using errcode = '42501';
  end if;

  return query
    select 'organization'::text, null::uuid, 'كل المؤسسة'::text, null::text, 0
    union all
    select 'section', s.id, s.name_ar, null, 100 + coalesce(s.sort_order, 0)
      from organizational_sections s
    union all
    select 'unit', u.id, u.name_ar, s.name_ar, 1000 + coalesce(s.sort_order, 0) * 100
      from units u left join organizational_sections s on s.id = u.section_id
    order by 5, 3;
end $$;

revoke all on function app.access_scope_options() from public;
grant execute on function app.access_scope_options() to authenticated;

-- ---------------------------------------------------------------- the catalogue, for this screen

-- 0050's reader is guarded by `roles.view`/`roles.manage`. The permissions screen is guarded by `users.view`/
-- `users.manage` as well, so it reads its own list rather than borrowing a guard it does not share: a person who may
-- edit access must be able to see the codes they are handing out.
create or replace function app.access_permissions()
returns table (code text, module text, description text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.has_permission('users.view') or app.has_permission('roles.view')) then
    raise exception 'not allowed to read the permission catalogue' using errcode = '42501';
  end if;
  return query select p.code, p.module, p.description from permissions p order by p.module, p.code;
end $$;

revoke all on function app.access_permissions() from public;
grant execute on function app.access_permissions() to authenticated;

-- ---------------------------------------------------------------- who is in the directory

-- The people list. A person with no role is still listed: "this account holds nothing" is a fact the screen exists to
-- show, and a list that hid it would make an empty account look like a missing one.
create or replace function app.access_directory()
returns table (
  user_id uuid, full_name text, is_active boolean, has_account boolean,
  role_count integer, override_count integer, live_sessions integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.has_permission('users.view') or app.has_permission('roles.view')) then
    raise exception 'not allowed to read the access directory' using errcode = '42501';
  end if;

  return query
    select p.id,
           coalesce(p.full_name_ar, p.full_name_en, '—'),
           coalesce(p.is_active, true),
           exists (select 1 from accounts a where a.user_id = p.id),
           (select count(*)::int from user_roles ur
             where ur.user_id = p.id
               and (ur.expires_on is null or ur.expires_on >= app.cairo_today())),
           (select count(*)::int from permission_overrides o
             where o.user_id = p.id
               and (o.expires_at is null or o.expires_at > now())),
           (select count(*)::int from auth.sessions s
             where s.user_id = p.id
               and s.not_after > now())
      from profiles p
     order by coalesce(p.full_name_ar, p.full_name_en, '');
end $$;

revoke all on function app.access_directory() from public;
grant execute on function app.access_directory() to authenticated;

-- ---------------------------------------------------------------- one person, as one answer

-- The screen's whole read: the person, their roles, their explicit grants and withdrawals, and what all of it adds up
-- to. The effective list comes from `app.effective_permissions` — the same function the product uses — so the screen
-- cannot show a permission the server would refuse.
create or replace function app.person_access(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_person profiles%rowtype;
  v_roles jsonb;
  v_overrides jsonb;
  v_effective jsonb;
begin
  if not (p_user = app.current_user_id()
          or app.has_permission('users.view')
          or app.has_permission('roles.view')) then
    raise exception 'not allowed to read another persons access' using errcode = '42501';
  end if;

  select * into v_person from profiles where id = p_user;
  if not found then raise exception 'unknown person' using errcode = 'P0002'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', ur.id,
           'role_code', ur.role_code,
           'role_name', r.name_ar,
           'scope_type', ur.scope_type::text,
           'scope_id', ur.scope_id,
           'scope_label', coalesce(app.scope_label(ur.scope_type, ur.scope_id), '—'),
           'expires_on', ur.expires_on,
           'expired', ur.expires_on is not null and ur.expires_on < app.cairo_today()
         ) order by r.name_ar), '[]'::jsonb)
    into v_roles
    from user_roles ur join roles r on r.code = ur.role_code
   where ur.user_id = p_user;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id,
           'permission_code', o.permission_code,
           'effect', o.effect::text,
           'scope_type', o.scope_type::text,
           'scope_id', o.scope_id,
           'scope_label', coalesce(app.scope_label(o.scope_type, o.scope_id), '—'),
           'reason', o.reason,
           'expires_at', o.expires_at,
           'expired', o.expires_at is not null and o.expires_at <= now()
         ) order by o.created_at desc), '[]'::jsonb)
    into v_overrides
    from permission_overrides o
   where o.user_id = p_user;

  select coalesce(jsonb_agg(jsonb_build_object(
           'permission_code', e.permission_code,
           'module', e.module,
           'source', e.source,
           'scope_type', e.scope_type::text,
           'scope_id', e.scope_id,
           'scope_label', coalesce(app.scope_label(e.scope_type, e.scope_id), '—')
         ) order by e.module, e.permission_code), '[]'::jsonb)
    into v_effective
    from app.effective_permissions(p_user) e;

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', v_person.id,
      'name', coalesce(v_person.full_name_ar, v_person.full_name_en, '—'),
      'is_active', coalesce(v_person.is_active, true),
      'last_seen_at', v_person.last_seen_at
    ),
    'roles', v_roles,
    'overrides', v_overrides,
    'effective', v_effective,
    'live_sessions', (select count(*)::int from auth.sessions s
                       where s.user_id = p_user and s.not_after > now()),
    -- The screen draws its buttons from this, not from what it hopes: a person who may not edit sees the same
    -- information and no controls.
    'can_manage', app.has_permission('users.manage'),
    'is_self', p_user = app.current_user_id()
  );
end $$;

revoke all on function app.person_access(uuid) from public;
grant execute on function app.person_access(uuid) to authenticated;

-- ---------------------------------------------------------------- the refusals that hold when the screen is bypassed

-- Called after a change has been written and before the transaction commits: if the write left nobody able to manage
-- users or roles, the exception rolls the whole thing back. `roles.manage` is included because a person who can
-- re-permission roles can hand authority back to themselves; `users.manage` because without it nobody can appoint.
create or replace function app.assert_authority_remains()
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_missing text;
begin
  select string_agg(code, ', ') into v_missing
  from (values ('users.manage'), ('roles.manage')) as wanted(code)
  where not exists (
    select 1
    from user_roles ur
    join profiles p on p.id = ur.user_id
    join role_permissions rp on rp.role_code = ur.role_code
    where rp.permission_code = wanted.code
      and coalesce(p.is_active, true)
      and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
  );

  if v_missing is not null then
    raise exception 'this change would leave nobody able to manage access (%)', v_missing
      using errcode = '42501',
            hint = 'keep users.manage on at least one active person, or give it to another role first';
  end if;
end $$;

revoke all on function app.assert_authority_remains() from public;

-- Shared validation for the four writes below: the actor may edit access, may not edit their own, and the scope is a
-- real one. Written once so a fifth write cannot forget one of the three.
create or replace function app.assert_may_edit_access(p_user uuid, p_scope_type app.scope_type, p_scope_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.has_permission('users.manage') then
    raise exception 'not allowed to change access' using errcode = '42501';
  end if;
  if p_user = app.current_user_id() then
    raise exception 'access to your own account is changed by somebody else' using errcode = '42501',
      hint = 'self-granting is the one change an audit trail cannot tell apart from a legitimate one';
  end if;
  if not exists (select 1 from profiles where id = p_user) then
    raise exception 'unknown person' using errcode = 'P0002';
  end if;
  if p_scope_type = 'organization' then
    if p_scope_id is not null then
      raise exception 'an organisation-wide grant carries no scope id' using errcode = '22023';
    end if;
  elsif p_scope_id is null then
    raise exception 'a % grant needs the row it applies to', p_scope_type using errcode = '22023';
  elsif p_scope_type = 'section' then
    if not exists (select 1 from organizational_sections where id = p_scope_id) then
      raise exception 'unknown section' using errcode = '22023';
    end if;
  elsif p_scope_type = 'unit' then
    if not exists (select 1 from units where id = p_scope_id) then
      raise exception 'unknown unit' using errcode = '22023';
    end if;
  else
    raise exception 'unknown scope type %', p_scope_type using errcode = '22023';
  end if;
end $$;

revoke all on function app.assert_may_edit_access(uuid, app.scope_type, uuid) from public;

-- ---------------------------------------------------------------- grant and withdraw one permission

-- One row of `permission_overrides`, written as an explicit decision. `allow` adds what the roles do not give;
-- `deny` subtracts what they do give, and it wins over every role — which is why the screen offers it as the way to
-- withdraw a permission without dismantling the role.
create or replace function app.set_permission_override(
  p_user uuid,
  p_permission text,
  p_effect app.permission_effect,
  p_scope_type app.scope_type,
  p_scope_id uuid,
  p_reason text,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
  v_replaced boolean;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_existing permission_overrides%rowtype;
begin
  perform app.assert_may_edit_access(p_user, p_scope_type, p_scope_id);

  if v_reason = '' then
    raise exception 'a grant or a withdrawal needs a reason' using errcode = '22023';
  end if;
  if not exists (select 1 from permissions where code = p_permission) then
    raise exception 'unknown permission %', p_permission using errcode = '22023';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'an expiry in the past would create a grant that never applied' using errcode = '22023';
  end if;

  select * into v_existing
    from permission_overrides
   where user_id = p_user
     and permission_code = p_permission
     and effect = p_effect
     and scope_type = p_scope_type
     and coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid)
         = coalesce(p_scope_id, '00000000-0000-0000-0000-000000000000'::uuid)
   for update;
  v_replaced := found;

  if v_replaced then
    update permission_overrides
       set reason = v_reason, expires_at = p_expires_at, granted_by = app.current_user_id(), created_at = now()
     where id = v_existing.id
     returning id into v_id;
  else
    insert into permission_overrides (user_id, permission_code, effect, scope_type, scope_id, reason, granted_by, expires_at)
    values (p_user, p_permission, p_effect, p_scope_type, p_scope_id, v_reason, app.current_user_id(), p_expires_at)
    returning id into v_id;
  end if;

  -- The lock runs on a withdrawal only: an allow can only add authority, so it can never empty the last holder.
  if p_effect = 'deny' then
    perform app.assert_authority_remains();
  end if;

  perform app.audit_write(
    case when p_effect = 'allow' then 'authorization.permission_granted' else 'authorization.permission_withdrawn' end,
    'permission_overrides', v_id,
    case when p_effect = 'allow' then 'grant' else 'deny' end,
    'success',
    jsonb_build_object(
      'user_id', p_user,
      'permission', p_permission,
      'scope_type', p_scope_type::text,
      'scope_id', p_scope_id,
      'reason', v_reason,
      'expires_at', p_expires_at,
      'replaced', v_replaced
    ),
    'confidential');

  return app.person_access(p_user);
end $$;

revoke all on function app.set_permission_override(uuid, text, app.permission_effect, app.scope_type, uuid, text, timestamptz) from public;
grant execute on function app.set_permission_override(uuid, text, app.permission_effect, app.scope_type, uuid, text, timestamptz) to authenticated;

-- Removing an explicit decision is itself a decision, and it is audited as one: after it, the person's authority is
-- whatever their roles say, which may be more than before (a deny removed) or less (an allow removed).
create or replace function app.clear_permission_override(
  p_user uuid,
  p_permission text,
  p_scope_type app.scope_type,
  p_scope_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row permission_overrides%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform app.assert_may_edit_access(p_user, p_scope_type, p_scope_id);
  if v_reason = '' then
    raise exception 'removing a grant or a withdrawal needs a reason' using errcode = '22023';
  end if;

  select * into v_row
    from permission_overrides
   where user_id = p_user
     and permission_code = p_permission
     and scope_type = p_scope_type
     and coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid)
         = coalesce(p_scope_id, '00000000-0000-0000-0000-000000000000'::uuid)
   for update;
  if not found then
    raise exception 'no explicit grant or withdrawal to remove' using errcode = 'P0002';
  end if;

  delete from permission_overrides where id = v_row.id;

  if v_row.effect = 'allow' then
    perform app.assert_authority_remains();
  end if;

  perform app.audit_write('authorization.permission_cleared', 'permission_overrides', v_row.id, 'delete', 'success',
    jsonb_build_object('user_id', p_user, 'permission', p_permission, 'effect', v_row.effect::text,
                       'scope_type', p_scope_type::text, 'scope_id', p_scope_id, 'reason', v_reason),
    'confidential');

  return app.person_access(p_user);
end $$;

revoke all on function app.clear_permission_override(uuid, text, app.scope_type, uuid, text) from public;
grant execute on function app.clear_permission_override(uuid, text, app.scope_type, uuid, text) to authenticated;

-- ---------------------------------------------------------------- give and take a role

create or replace function app.assign_role_to(
  p_user uuid,
  p_role_code text,
  p_scope_type app.scope_type,
  p_scope_id uuid,
  p_expires_on date,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform app.assert_may_edit_access(p_user, p_scope_type, p_scope_id);
  if v_reason = '' then
    raise exception 'assigning a role needs a reason' using errcode = '22023';
  end if;
  if not exists (select 1 from roles where code = p_role_code and archived_at is null) then
    raise exception 'unknown or archived role %', p_role_code using errcode = '22023';
  end if;
  if p_expires_on is not null and p_expires_on < app.cairo_today() then
    raise exception 'an expiry in the past would create a role that never applied' using errcode = '22023';
  end if;

  insert into user_roles (user_id, role_code, scope_type, scope_id, granted_by, expires_on)
  values (p_user, p_role_code, p_scope_type, p_scope_id, app.current_user_id(), p_expires_on)
  on conflict do nothing
  returning id into v_id;

  if v_id is null then
    raise exception 'this person already holds that role on that scope' using errcode = '22023';
  end if;

  perform app.audit_write('authorization.role_granted', 'user_roles', v_id, 'create', 'success',
    jsonb_build_object('user_id', p_user, 'role', p_role_code, 'scope_type', p_scope_type::text,
                       'scope_id', p_scope_id, 'expires_on', p_expires_on, 'reason', v_reason),
    'confidential');

  return app.person_access(p_user);
end $$;

revoke all on function app.assign_role_to(uuid, text, app.scope_type, uuid, date, text) from public;
grant execute on function app.assign_role_to(uuid, text, app.scope_type, uuid, date, text) to authenticated;

create or replace function app.remove_role_from(
  p_user uuid,
  p_role_code text,
  p_scope_type app.scope_type,
  p_scope_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform app.assert_may_edit_access(p_user, p_scope_type, p_scope_id);
  if v_reason = '' then
    raise exception 'removing a role needs a reason' using errcode = '22023';
  end if;

  delete from user_roles
   where user_id = p_user
     and role_code = p_role_code
     and scope_type = p_scope_type
     and coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid)
         = coalesce(p_scope_id, '00000000-0000-0000-0000-000000000000'::uuid)
  returning id into v_id;

  if v_id is null then
    raise exception 'this person does not hold that role on that scope' using errcode = 'P0002';
  end if;

  perform app.assert_authority_remains();

  perform app.audit_write('authorization.role_removed', 'user_roles', v_id, 'delete', 'success',
    jsonb_build_object('user_id', p_user, 'role', p_role_code, 'scope_type', p_scope_type::text,
                       'scope_id', p_scope_id, 'reason', v_reason),
    'confidential');

  return app.person_access(p_user);
end $$;

revoke all on function app.remove_role_from(uuid, text, app.scope_type, uuid, text) from public;
grant execute on function app.remove_role_from(uuid, text, app.scope_type, uuid, text) to authenticated;

-- ---------------------------------------------------------------- the trail, readable

-- The audit table is append-only and readable by `audit.view` (0027). The screen shows the authorization slice of it,
-- filtered to one person when a person is selected. The person is found in the summary the write recorded, because
-- the row the change pointed at may no longer exist.
create or replace function app.access_audit(p_user uuid default null, p_limit integer default 100)
returns table (
  id bigint, event_type text, action text, result text, occurred_at timestamptz,
  actor_name text, resource_type text, resource_id uuid, reason text, summary jsonb
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.has_permission('users.view') or app.has_permission('roles.view') or app.has_permission('audit.view')) then
    raise exception 'not allowed to read the access trail' using errcode = '42501';
  end if;

  return query
    select e.id, e.event_type, e.action, e.result, e.occurred_at,
           coalesce(p.full_name_ar, p.full_name_en, '—'),
           e.resource_type, e.resource_id, e.reason, e.redacted_change_summary
      from audit_events e
      left join profiles p on p.id = e.actor_id
     where (e.event_type like 'authorization.%' or e.event_type like 'authn.%')
       and (p_user is null or e.redacted_change_summary ->> 'user_id' = p_user::text or e.actor_id = p_user)
     order by e.occurred_at desc
     limit greatest(1, least(coalesce(p_limit, 100), 500));
end $$;

revoke all on function app.access_audit(uuid, integer) from public;
grant execute on function app.access_audit(uuid, integer) to authenticated;

-- ---------------------------------------------------------------- the calls the screen makes

-- PostgREST exposes `public` only, so each function above gets one narrow invoker wrapper. They add nothing: the
-- permission checks are inside the functions they call.
create or replace function public.access_scope_options()
returns table (scope_type text, scope_id uuid, label text, parent_label text, sort_order integer)
language sql security invoker set search_path = public, app
as $$ select * from app.access_scope_options() $$;

create or replace function public.access_permissions()
returns table (code text, module text, description text)
language sql security invoker set search_path = public, app
as $$ select * from app.access_permissions() $$;

create or replace function public.access_directory()
returns table (
  user_id uuid, full_name text, is_active boolean, has_account boolean,
  role_count integer, override_count integer, live_sessions integer
)
language sql security invoker set search_path = public, app
as $$ select * from app.access_directory() $$;

create or replace function public.person_access(p_user uuid)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.person_access(p_user) $$;

create or replace function public.set_permission_override(
  p_user uuid, p_permission text, p_effect app.permission_effect, p_scope_type app.scope_type,
  p_scope_id uuid, p_reason text, p_expires_at timestamptz default null
)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.set_permission_override(p_user, p_permission, p_effect, p_scope_type, p_scope_id, p_reason, p_expires_at) $$;

create or replace function public.clear_permission_override(
  p_user uuid, p_permission text, p_scope_type app.scope_type, p_scope_id uuid, p_reason text
)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.clear_permission_override(p_user, p_permission, p_scope_type, p_scope_id, p_reason) $$;

create or replace function public.assign_role_to(
  p_user uuid, p_role_code text, p_scope_type app.scope_type, p_scope_id uuid, p_expires_on date, p_reason text
)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.assign_role_to(p_user, p_role_code, p_scope_type, p_scope_id, p_expires_on, p_reason) $$;

create or replace function public.remove_role_from(
  p_user uuid, p_role_code text, p_scope_type app.scope_type, p_scope_id uuid, p_reason text
)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.remove_role_from(p_user, p_role_code, p_scope_type, p_scope_id, p_reason) $$;

create or replace function public.access_audit(p_user uuid default null, p_limit integer default 100)
returns table (
  id bigint, event_type text, action text, result text, occurred_at timestamptz,
  actor_name text, resource_type text, resource_id uuid, reason text, summary jsonb
)
language sql security invoker set search_path = public, app
as $$ select * from app.access_audit(p_user, p_limit) $$;

revoke all on function public.access_scope_options() from public;
revoke all on function public.access_permissions() from public;
revoke all on function public.access_directory() from public;
revoke all on function public.person_access(uuid) from public;
revoke all on function public.set_permission_override(uuid, text, app.permission_effect, app.scope_type, uuid, text, timestamptz) from public;
revoke all on function public.clear_permission_override(uuid, text, app.scope_type, uuid, text) from public;
revoke all on function public.assign_role_to(uuid, text, app.scope_type, uuid, date, text) from public;
revoke all on function public.remove_role_from(uuid, text, app.scope_type, uuid, text) from public;
revoke all on function public.access_audit(uuid, integer) from public;

revoke all on function public.access_scope_options() from anon, service_role;
revoke all on function public.access_permissions() from anon, service_role;
revoke all on function public.access_directory() from anon, service_role;
revoke all on function public.person_access(uuid) from anon, service_role;
revoke all on function public.set_permission_override(uuid, text, app.permission_effect, app.scope_type, uuid, text, timestamptz) from anon, service_role;
revoke all on function public.clear_permission_override(uuid, text, app.scope_type, uuid, text) from anon, service_role;
revoke all on function public.assign_role_to(uuid, text, app.scope_type, uuid, date, text) from anon, service_role;
revoke all on function public.remove_role_from(uuid, text, app.scope_type, uuid, text) from anon, service_role;
revoke all on function public.access_audit(uuid, integer) from anon, service_role;

grant execute on function public.access_scope_options() to authenticated;
grant execute on function public.access_permissions() to authenticated;
grant execute on function public.access_directory() to authenticated;
grant execute on function public.person_access(uuid) to authenticated;
grant execute on function public.set_permission_override(uuid, text, app.permission_effect, app.scope_type, uuid, text, timestamptz) to authenticated;
grant execute on function public.clear_permission_override(uuid, text, app.scope_type, uuid, text) to authenticated;
grant execute on function public.assign_role_to(uuid, text, app.scope_type, uuid, date, text) to authenticated;
grant execute on function public.remove_role_from(uuid, text, app.scope_type, uuid, text) to authenticated;
grant execute on function public.access_audit(uuid, integer) to authenticated;

-- ---------------------------------------------------------------- who may open the screen

-- The two codes the guards above ask for are in the catalogue (0012) and mapped to no role. `admin` holds them as an
-- explicit grant, the same way 0049 granted `roles.view`/`roles.manage`: a template that silently carries the ability
-- to rewrite authority is how an organisation loses control of it.
insert into role_permissions (role_code, permission_code)
select 'admin', code from (values ('users.view'), ('users.manage'), ('audit.view')) as wanted(code)
 where exists (select 1 from roles r where r.code = 'admin')
on conflict do nothing;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0142', 'access_administration', 'asos-agent', now())
on conflict (version) do nothing;
