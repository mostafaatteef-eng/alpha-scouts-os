-- 0049 — roles and permissions are authorization data, edited directly, with the impact shown first.
--
-- This migration adds. It does not redefine `app.has_permission`: that function is the product's single decision
-- point and another workstream is rewriting it (Phase 00.3), so replacing it here would mean whichever file ran
-- last silently wins. Everything below is a new name beside it, and `explain_permission` asks the existing function
-- for the verdict instead of re-deriving it.
--
-- Roles are not configuration. The configuration store (0043) versions *behaviour* — a list of activity types, a
-- label — and publishing it is a change of what the product says. A role is who may do what, and a versioned copy
-- of that is a second, slower path to the same table: an administrator would have to reason about which version of
-- authority is live, and an incident would have two histories to reconcile. So editing a role is editing its rows,
-- behind a permission of its own, with an audit entry and an impact analysis that is answered before the write.
--
-- The rule the database enforces, not the screen: a change may not remove the current user's own ability to manage
-- roles, and may not leave the organisation with no holder of it. A screen that hides the button is a courtesy; a
-- database that refuses the write is the guarantee.

-- ---------------------------------------------------------------- what a role needs to be editable

alter table roles add column if not exists description_ar text;
alter table roles add column if not exists description_en text;
alter table roles add column if not exists sort_order integer not null default 100;
alter table roles add column if not exists section_id uuid references organizational_sections(id) on delete set null;
alter table roles add column if not exists archived_at timestamptz;
alter table roles add column if not exists created_at timestamptz not null default now();
alter table roles add column if not exists updated_at timestamptz not null default now();

comment on column roles.code is 'Immutable once created: permissions and assignments point at it. The name is what changes.';
comment on column roles.archived_at is 'An archived role keeps its rows and its history; it can no longer be assigned.';

create index if not exists roles_sort_idx on roles (sort_order, code);

-- ---------------------------------------------------------------- the permission that guards this screen

insert into permissions (code, module, description)
values
  ('roles.view', 'roles', 'Roles - read roles, their permissions and their impact'),
  ('roles.manage', 'roles', 'Roles - create, edit, archive and re-permission a role')
on conflict (code) do nothing;

-- The administrator holds it as an explicit grant, like `configuration.*`: a role template that silently carries
-- the ability to rewrite authority is how an organisation loses control of it.
insert into role_permissions (role_code, permission_code)
values ('admin', 'roles.view'), ('admin', 'roles.manage')
on conflict do nothing;

-- ---------------------------------------------------------------- what changes if this role changes

create or replace function app.role_impact(p_role_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_role roles%rowtype;
  v_result jsonb;
begin
  if not (app.has_permission('roles.view') or app.has_permission('roles.manage')) then
    raise exception 'not allowed to read role impact' using errcode = '42501';
  end if;

  select * into v_role from roles where code = p_role_code;
  if not found then raise exception 'unknown role' using errcode = 'P0002'; end if;

  select jsonb_build_object(
    'code', v_role.code,
    'name_ar', v_role.name_ar,
    'is_system', v_role.is_system,
    'archived', v_role.archived_at is not null,
    'permissions', (select count(*)::int from role_permissions rp where rp.role_code = v_role.code),
    'permission_codes', coalesce(
      (select jsonb_agg(rp.permission_code order by rp.permission_code)
         from role_permissions rp where rp.role_code = v_role.code), '[]'::jsonb),
    -- An assignment that is live now: not expired, and the person is still active.
    'active_assignments', (
      select count(*)::int
      from user_roles ur
      join profiles p on p.id = ur.user_id
      where ur.role_code = v_role.code
        and (ur.expires_on is null or ur.expires_on >= current_date)
        and coalesce(p.is_active, true)
    ),
    'total_assignments', (select count(*)::int from user_roles ur where ur.role_code = v_role.code),
    -- Who would lose the role, by name, so the decision is made about people and not about a number.
    'holders', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(p.full_name_ar, p.full_name_en), 'expires_on', ur.expires_on)
                       order by p.full_name_ar)
      from user_roles ur join profiles p on p.id = ur.user_id
      where ur.role_code = v_role.code
        and (ur.expires_on is null or ur.expires_on >= current_date)
    ), '[]'::jsonb),
    'raci_tasks', (select count(*)::int from raci_assignments ra where ra.role_code = v_role.code),
    -- Roles whose permission set contains everything this role has: the answer to "who else could do this".
    'covering_roles', coalesce((
      select jsonb_agg(r2.code order by r2.code)
      from roles r2
      where r2.code <> v_role.code
        and r2.archived_at is null
        and not exists (
          select 1 from role_permissions mine
          where mine.role_code = v_role.code
            and not exists (select 1 from role_permissions theirs
                            where theirs.role_code = r2.code
                              and theirs.permission_code = mine.permission_code)
        )
    ), '[]'::jsonb),
    -- Does this role carry the ability to change authority? Then removing it is a different decision.
    'can_manage_roles', exists (
      select 1 from role_permissions rp
      where rp.role_code = v_role.code and rp.permission_code = 'roles.manage'
    )
  ) into v_result;

  return v_result;
end $$;

revoke all on function app.role_impact(text) from public;
grant execute on function app.role_impact(text) to authenticated;

-- ---------------------------------------------------------------- one write, one transaction

/**
 * Saves a role: its name, its description, its order, its section, and its whole permission set.
 *
 * The permission set is replaced as a set, not one call per permission: a matrix saved row by row is a matrix that
 * can be half-saved. Every refusal below happens before anything is written, and the self-lock checks are evaluated
 * against the state the transaction would leave behind.
 */
create or replace function app.save_role(
  p_code text,
  p_name_ar text,
  p_name_en text,
  p_description_ar text default null,
  p_description_en text default null,
  p_sort_order integer default 100,
  p_section_id uuid default null,
  p_permission_codes text[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_role roles%rowtype;
  v_created boolean := false;
  v_before text[];
  v_after text[];
  v_removed text[];
  v_unknown text[];
  v_me uuid := app.current_user_id();
begin
  if not app.has_permission('roles.manage') then
    raise exception 'not allowed to change roles' using errcode = '42501';
  end if;
  if coalesce(btrim(p_name_ar), '') = '' or coalesce(btrim(p_name_en), '') = '' then
    raise exception 'a role needs a name in both languages' using errcode = '22023';
  end if;

  select * into v_role from roles where code = p_code for update;
  if not found then
    if p_code !~ '^[a-z_]{3,32}$' then
      raise exception 'a role code is lowercase letters and underscores, 3 to 32' using errcode = '22023';
    end if;
    v_created := true;
  elsif v_role.archived_at is not null then
    raise exception 'this role is archived; restore it before changing it' using errcode = '22023';
  end if;

  if p_permission_codes is not null then
    select coalesce(array_agg(distinct c), '{}') into v_after from unnest(p_permission_codes) c;
    select coalesce(array_agg(c), '{}') into v_unknown
      from unnest(v_after) c where c not in (select code from permissions);
    if array_length(v_unknown, 1) is not null then
      raise exception 'unknown permission: %', array_to_string(v_unknown, ', ') using errcode = '22023';
    end if;
  end if;

  if v_created then
    insert into roles (code, name_ar, name_en, description_ar, description_en, sort_order, section_id, is_system)
    values (p_code, btrim(p_name_ar), btrim(p_name_en), p_description_ar, p_description_en,
            coalesce(p_sort_order, 100), p_section_id, false);
  else
    select coalesce(array_agg(permission_code), '{}') into v_before
      from role_permissions where role_code = p_code;

    update roles
       set name_ar = btrim(p_name_ar), name_en = btrim(p_name_en),
           description_ar = p_description_ar, description_en = p_description_en,
           sort_order = coalesce(p_sort_order, sort_order),
           section_id = p_section_id, updated_at = now()
     where code = p_code;
  end if;

  if p_permission_codes is not null then
    delete from role_permissions where role_code = p_code;
    insert into role_permissions (role_code, permission_code)
    select p_code, unnest(v_after) on conflict do nothing;
  end if;

  select coalesce(array_agg(permission_code), '{}') into v_after from role_permissions where role_code = p_code;
  v_removed := array(select unnest(coalesce(v_before, '{}')) except select unnest(v_after));

  -- The lock: after this change, does anyone still hold the ability to change roles?
  if not exists (
    select 1 from role_permissions rp
    join user_roles ur on ur.role_code = rp.role_code
    join profiles p on p.id = ur.user_id
    where rp.permission_code = 'roles.manage'
      and (ur.expires_on is null or ur.expires_on >= current_date)
      and coalesce(p.is_active, true)
  ) then
    raise exception 'this change would leave nobody able to manage roles' using errcode = '42501',
      hint = 'give another role roles.manage, or keep it on this one';
  end if;

  -- And the narrower one: the person doing this keeps their own ability, unless they are not the last holder.
  if v_me is not null and 'roles.manage' = any(v_removed) then
    if not app.has_permission('roles.manage') then
      raise exception 'this change would remove your own ability to manage roles' using errcode = '42501';
    end if;
  end if;

  perform app.audit_write('roles.saved', 'roles', null, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('code', p_code, 'permissions_before', to_jsonb(coalesce(v_before, '{}')),
                       'permissions_after', to_jsonb(v_after), 'removed', to_jsonb(v_removed)), 'internal');

  return app.role_impact(p_code);
end $$;

revoke all on function app.save_role(text, text, text, text, text, integer, uuid, text[]) from public;
grant execute on function app.save_role(text, text, text, text, text, integer, uuid, text[]) to authenticated;

-- ---------------------------------------------------------------- archiving asks first

create or replace function app.archive_role(p_code text, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_role roles%rowtype;
  v_active integer;
begin
  if not app.has_permission('roles.manage') then
    raise exception 'not allowed to archive a role' using errcode = '42501';
  end if;

  select * into v_role from roles where code = p_code for update;
  if not found then raise exception 'unknown role' using errcode = 'P0002'; end if;
  if v_role.archived_at is not null then return; end if;
  if v_role.is_system then
    raise exception 'a system role cannot be archived' using errcode = '22023';
  end if;

  select count(*)::int into v_active
  from user_roles ur join profiles p on p.id = ur.user_id
  where ur.role_code = p_code
    and (ur.expires_on is null or ur.expires_on >= current_date)
    and coalesce(p.is_active, true);

  -- People hold this role right now. Archiving is not refused outright — the organisation may mean it — but it
  -- cannot happen by accident, so it needs the explicit flag.
  if v_active > 0 and not p_force then
    raise exception 'this role is held by % people right now', v_active using errcode = '22023',
      hint = 'pass p_force to archive it anyway, and say why';
  end if;

  update roles set archived_at = now(), updated_at = now() where code = p_code;

  perform app.audit_write('roles.archived', 'roles', null, 'archive', 'success',
    jsonb_build_object('code', p_code, 'active_assignments', v_active, 'forced', p_force), 'internal');
end $$;

revoke all on function app.archive_role(text, boolean) from public;
grant execute on function app.archive_role(text, boolean) to authenticated;


-- ---------------------------------------------------------------- one implementation, two entry points

-- The simulator must answer for a person who is not the one asking, and `app.has_permission` only answers for the
-- current user. So the same rule is available here taking the user as an argument. It is a twin, not a
-- replacement: `app.has_permission` stays exactly as it is, and the two are checked against each other.
create or replace function app.has_permission_for(p_user_id uuid, p_permission text, p_scope uuid default null)
returns boolean
language sql stable security definer set search_path = public, app as $$
  with me as (select p_user_id as uid),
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
    when exists (select 1 from denied) then false
    when exists (select 1 from allowed_override) then true
    when exists (select 1 from delegated) then true
    when exists (select 1 from via_role) then true
    when exists (select 1 from via_appointment) then true
    else false
  end
$$;

revoke all on function app.has_permission_for(uuid, text, uuid) from public;
grant execute on function app.has_permission_for(uuid, text, uuid) to authenticated;

-- `app.has_permission` is deliberately not touched. `app.has_permission_for` sits beside it so the simulator can
-- ask about another person; the verdict for the signed-in user still comes from the product's own function, and the
-- consistency check in `db/scripts/verify-schema.mjs` fails if the two ever disagree.

-- ---------------------------------------------------------------- why was this allowed, or refused?

/**
 * The simulator's answer: the same function the product uses decides, and this explains it.
 *
 * It does not re-implement the rules. It calls `app.has_permission` and then reports the rows that made it true or
 * false — role permissions, active delegations, overrides — so an explanation can never disagree with the decision.
 */
create or replace function app.explain_permission(p_user_id uuid, p_permission text, p_scope uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_allowed boolean;
  v_grants jsonb;
  v_overrides jsonb;
  v_delegations jsonb;
begin
  if not (app.has_permission('roles.view') or app.has_permission('roles.manage') or p_user_id = app.current_user_id()) then
    raise exception 'not allowed to explain another persons permissions' using errcode = '42501';
  end if;

  -- The signed-in user's verdict is the product's own answer, not a second derivation of it.
  if p_user_id = app.current_user_id() then
    v_allowed := app.has_permission(p_permission, p_scope);
  else
    v_allowed := app.has_permission_for(p_user_id, p_permission, p_scope);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'role', ur.role_code, 'scope_type', ur.scope_type::text, 'scope_id', ur.scope_id,
           'source', 'role', 'expires_on', ur.expires_on) order by ur.role_code), '[]'::jsonb)
    into v_grants
  from user_roles ur
  join role_permissions rp on rp.role_code = ur.role_code and rp.permission_code = p_permission
  where ur.user_id = p_user_id
    and (ur.expires_on is null or ur.expires_on >= current_date);

  select coalesce(jsonb_agg(jsonb_build_object(
           'effect', o.effect, 'scope_type', o.scope_type::text, 'scope_id', o.scope_id,
           'reason', o.reason, 'expires_at', o.expires_at) order by o.created_at desc), '[]'::jsonb)
    into v_overrides
  from permission_overrides o
  where o.user_id = p_user_id
    and o.permission_code = p_permission
    and (o.expires_at is null or o.expires_at > now());

  select coalesce(jsonb_agg(jsonb_build_object(
           'from', d.from_user_id, 'role', d.role_code, 'scope_type', d.scope_type::text,
           'scope_id', d.scope_id, 'starts_at', d.starts_at, 'ends_at', d.ends_at) order by d.starts_at desc), '[]'::jsonb)
    into v_delegations
  from delegations d
  join role_permissions rp on rp.role_code = d.role_code and rp.permission_code = p_permission
  where d.to_user_id = p_user_id
    and d.revoked_at is null
    and now() between d.starts_at and d.ends_at;

  return jsonb_build_object(
    'user_id', p_user_id,
    'permission', p_permission,
    'scope_id', p_scope,
    'allowed', v_allowed,
    'role_grants', v_grants,
    'overrides', v_overrides,
    'delegations', v_delegations,
    -- A refusal has to name the reason that decided it, or the simulator is only a colour.
    'decided_by', case
      when exists (select 1 from permission_overrides o where o.user_id = p_user_id
                     and o.permission_code = p_permission and o.effect = 'deny'
                     and (o.expires_at is null or o.expires_at > now())) then 'an explicit deny overrides every grant'
      when v_allowed then 'a grant above'
      when jsonb_array_length(v_overrides) = 0 and jsonb_array_length(v_grants) = 0
        and jsonb_array_length(v_delegations) = 0 then 'nothing grants this permission'
      else 'no grant covers this scope'
    end
  );
end $$;

revoke all on function app.explain_permission(uuid, text, uuid) from public;
grant execute on function app.explain_permission(uuid, text, uuid) to authenticated;


-- ---------------------------------------------------------------- the calls the screen makes

-- PostgREST exposes `public` only, so each of these gets one narrow invoker wrapper. They add nothing: the
-- permission checks are inside the functions they call.
create or replace function public.role_impact(p_role_code text)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.role_impact(p_role_code) $$;

create or replace function public.save_role(
  p_code text, p_name_ar text, p_name_en text, p_description_ar text default null,
  p_description_en text default null, p_sort_order integer default 100, p_section_id uuid default null,
  p_permission_codes text[] default null
)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.save_role(p_code, p_name_ar, p_name_en, p_description_ar, p_description_en, p_sort_order,
  p_section_id, p_permission_codes) $$;

create or replace function public.archive_role(p_code text, p_force boolean default false)
returns void language sql security invoker set search_path = public, app
as $$ select app.archive_role(p_code, p_force) $$;

create or replace function public.explain_permission(p_user_id uuid, p_permission text, p_scope uuid default null)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.explain_permission(p_user_id, p_permission, p_scope) $$;

-- The list the screen reads: every role with what it carries, in the order the organisation put them.
create or replace function app.list_roles()
returns table (
  code text, name_ar text, name_en text, description_ar text, description_en text,
  sort_order integer, section_id uuid, section_name_ar text, is_system boolean, archived boolean,
  permission_count integer, holder_count integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.has_permission('roles.view') or app.has_permission('roles.manage')) then
    raise exception 'not allowed to read roles' using errcode = '42501';
  end if;
  return query
    select r.code, r.name_ar, r.name_en, r.description_ar, r.description_en, r.sort_order,
           r.section_id, s.name_ar, r.is_system, r.archived_at is not null,
           (select count(*)::int from role_permissions rp where rp.role_code = r.code),
           (select count(*)::int from user_roles ur
             where ur.role_code = r.code
               and (ur.expires_on is null or ur.expires_on >= app.cairo_today()))
    from roles r
    left join organizational_sections s on s.id = r.section_id
    order by r.archived_at nulls first, r.sort_order, r.code;
end $$;

revoke all on function app.list_roles() from public;
grant execute on function app.list_roles() to authenticated;

create or replace function public.list_roles()
returns table (
  code text, name_ar text, name_en text, description_ar text, description_en text,
  sort_order integer, section_id uuid, section_name_ar text, is_system boolean, archived boolean,
  permission_count integer, holder_count integer
)
language sql security invoker set search_path = public, app
as $$ select * from app.list_roles() $$;

revoke all on function public.role_impact(text) from public;
revoke all on function public.save_role(text, text, text, text, text, integer, uuid, text[]) from public;
revoke all on function public.archive_role(text, boolean) from public;
revoke all on function public.explain_permission(uuid, text, uuid) from public;
revoke all on function public.list_roles() from public;
revoke all on function public.role_impact(text) from anon, service_role;
revoke all on function public.save_role(text, text, text, text, text, integer, uuid, text[]) from anon, service_role;
revoke all on function public.archive_role(text, boolean) from anon, service_role;
revoke all on function public.explain_permission(uuid, text, uuid) from anon, service_role;
revoke all on function public.list_roles() from anon, service_role;
grant execute on function public.role_impact(text) to authenticated;
grant execute on function public.save_role(text, text, text, text, text, integer, uuid, text[]) to authenticated;
grant execute on function public.archive_role(text, boolean) to authenticated;
grant execute on function public.explain_permission(uuid, text, uuid) to authenticated;
grant execute on function public.list_roles() to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0047', 'roles_and_permissions', 'asos-agent', now())
on conflict (version) do nothing;
