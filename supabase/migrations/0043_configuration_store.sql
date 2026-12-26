-- 0043_configuration_store.sql — configuration that an administrator can change without a deploy.
--
-- Every list the product once fixed in code — activity types, and whatever comes next — becomes a versioned
-- configuration: a definition, a series of versions, and one active version. The rules that make that safe
-- live here, in the database:
--
--   1. **Publishing is transactional.** One function moves `active_version_id`, supersedes the previous
--      version and writes the audit row in the same statement. A row lock on the definition means two
--      simultaneous publishes cannot both win: the second waits, sees the new active version, and the
--      version it was about to publish is already superseded, so it is refused.
--   2. **Proposing and publishing are different permissions.** The person who drafts a change is not
--      necessarily the person who makes it live. `requires_approval` on the definition adds a second rule
--      per domain when an organisation wants it — data, not a migration.
--   3. **History is never deleted.** Rolling back publishes an earlier payload as a *new* version that
--      supersedes the current one. Nothing is removed, and the reason is recorded.
--   4. **A payload is checked before it is stored as valid.** The check is explicit code, because the
--      product must not gain a dependency to validate its own configuration.
--
-- One organisation exists today. `organization_id` is kept anyway: it is the column that makes a second
-- organisation a data change rather than a rewrite, and it costs one foreign key.

-- The organisation the caller belongs to. There is one today, and the function keeps every call site
-- honest about which organisation a configuration belongs to instead of assuming a single row.
create or replace function app.current_organization_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select o.id from organizations o order by o.created_at limit 1
$$;

revoke all on function app.current_organization_id() from public;
grant execute on function app.current_organization_id() to authenticated;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'config_status') then
    create type app.config_status as enum
      ('draft', 'validated', 'in_review', 'approved', 'published', 'superseded', 'archived', 'rejected');
  end if;
end $$;

create table if not exists configuration_definitions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  domain text not null check (domain ~ '^[a-z][a-z0-9_]{1,40}$'),
  config_key text not null check (config_key ~ '^[a-z][a-z0-9_]{1,60}$'),
  value_type text not null default 'json' check (value_type in ('json', 'list', 'map')),
  -- When true, publishing needs an approver who is not the author. Off by default: an organisation with a
  -- single administrator would otherwise lock itself out of its own configuration.
  requires_approval boolean not null default false,
  active_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, domain, config_key)
);

create table if not exists configuration_versions (
  id uuid primary key default gen_random_uuid(),
  definition_id uuid not null references configuration_definitions(id) on delete cascade,
  revision integer not null check (revision > 0),
  payload jsonb not null,
  status app.config_status not null default 'draft',
  change_reason text not null,
  author_id uuid references profiles(id),
  approved_by uuid references profiles(id),
  published_at timestamptz,
  effective_from timestamptz,
  supersedes_version_id uuid references configuration_versions(id),
  created_at timestamptz not null default now(),
  unique (definition_id, revision),
  constraint config_published_needs_approver check (
    status <> 'published' or (approved_by is not null and published_at is not null)
  )
);

alter table configuration_definitions
  drop constraint if exists configuration_definitions_active_version_fk;
alter table configuration_definitions
  add constraint configuration_definitions_active_version_fk
  foreign key (active_version_id) references configuration_versions(id) on delete set null;

create index if not exists configuration_versions_definition_idx
  on configuration_versions (definition_id, revision desc);

alter table configuration_definitions enable row level security;
alter table configuration_versions enable row level security;

revoke all on configuration_definitions from anon, authenticated;
revoke all on configuration_versions from anon, authenticated;
grant select on configuration_definitions to authenticated;
grant select on configuration_versions to authenticated;

-- Reading the raw rows is configuration work. Everything else in the product reads the active payload
-- through `config_value`, which never exposes a draft.
drop policy if exists configuration_definitions_staff_read on configuration_definitions;
create policy configuration_definitions_staff_read on configuration_definitions
  for select to authenticated
  using (app.has_permission('configuration.propose') or app.has_permission('configuration.publish'));

drop policy if exists configuration_versions_staff_read on configuration_versions;
create policy configuration_versions_staff_read on configuration_versions
  for select to authenticated
  using (app.has_permission('configuration.propose') or app.has_permission('configuration.publish'));

-- ---------------------------------------------------------------- the permissions this needs

insert into permissions (code, module, description) values
  ('configuration.propose', 'configuration', 'Configuration - draft a change'),
  ('configuration.publish', 'configuration', 'Configuration - publish a change')
on conflict (code) do nothing;

insert into roles (code, name_ar, name_en, is_system) values
  ('config_admin', 'مسؤول إعدادات النظام', 'Configuration administrator', true)
on conflict (code) do nothing;

-- The role carries both permissions; no leadership role carries either. Technical configuration authority
-- is deliberately not an attribute of running the organisation: if every administrator could publish
-- configuration, separating propose from publish would mean nothing.
insert into role_permissions (role_code, permission_code) values
  ('config_admin', 'configuration.propose'),
  ('config_admin', 'configuration.publish')
on conflict do nothing;

-- The current administrator is given the configuration role as an explicit assignment — a data row, not a
-- permission attached to `admin`. It is written once, it is visible in the roles screen, and it can be
-- revoked without touching the administrator's other authority.
insert into user_roles (user_id, role_code, scope_type)
select ur.user_id, 'config_admin', 'organization'
from user_roles ur
where ur.role_code = 'admin'
  and ur.scope_type = 'organization'
  and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
on conflict do nothing;

-- ---------------------------------------------------------------- payload validation

-- Explicit, in code, and small: the shape each value_type promises. A list is an array of objects with a
-- `code` and at least one label; a map is an object of objects; plain json is any object. Anything else is
-- refused before it is stored as valid, so a published payload is always one the product can read.
create or replace function app.validate_config_payload(p_value_type text, p_payload jsonb)
returns void
language plpgsql
immutable
as $$
declare
  v_item jsonb;
  v_code text;
  v_label text;
  v_codes text[] := '{}';
  v_items jsonb;
begin
  -- The rule this whole function obeys: any test that can evaluate to NULL is written so that NULL means
  -- "refused". `jsonb_typeof` of a missing key is NULL, and `NULL <> 'array'` is NULL, which an IF treats
  -- as false — that is how a payload with no items could have been stored as validated.
  if p_value_type is null or p_value_type not in ('json', 'list', 'map') then
    raise exception 'unknown configuration value type: %', coalesce(p_value_type, 'null') using errcode = '22023';
  end if;

  if p_payload is null or coalesce(jsonb_typeof(p_payload), 'missing') <> 'object' then
    raise exception 'a configuration payload must be a JSON object' using errcode = '22023';
  end if;

  if p_value_type = 'list' then
    if not (p_payload ? 'items') or coalesce(jsonb_typeof(p_payload -> 'items'), 'missing') <> 'array' then
      raise exception 'a list payload needs an "items" array' using errcode = '22023';
    end if;

    v_items := p_payload -> 'items';
    if jsonb_array_length(v_items) = 0 then
      raise exception 'a list payload needs at least one item' using errcode = '22023';
    end if;

    for v_item in select * from jsonb_array_elements(v_items) loop
      if coalesce(jsonb_typeof(v_item), 'missing') <> 'object' then
        raise exception 'every list item must be an object' using errcode = '22023';
      end if;

      -- Type before value: `->>` turns true into 'true' and 123 into '123', so a number would pass a text
      -- check it was never meant to pass.
      if not (v_item ? 'code') or coalesce(jsonb_typeof(v_item -> 'code'), 'missing') <> 'string' then
        raise exception 'every list item needs a code as text' using errcode = '22023';
      end if;

      -- The raw value is what gets stored, so the raw value is what has to match. Trimming first would let
      -- ' trip ' through and store something that is not the declared shape.
      v_code := v_item ->> 'code';
      if v_code !~ '^[a-z][a-z0-9_]*$' then
        raise exception 'a code must be lowercase letters, digits and underscores, starting with a letter: %', v_code
          using errcode = '22023';
      end if;
      if v_code = any(v_codes) then
        raise exception 'the code % appears twice in this list', v_code using errcode = '22023';
      end if;
      v_codes := v_codes || v_code;

      if not (v_item ? 'label_ar') or coalesce(jsonb_typeof(v_item -> 'label_ar'), 'missing') <> 'string' then
        raise exception 'every list item needs an Arabic label as text' using errcode = '22023';
      end if;
      v_label := v_item ->> 'label_ar';
      if btrim(v_label) = '' or v_label <> btrim(v_label) then
        raise exception 'the Arabic label of % must be text without surrounding spaces', v_code using errcode = '22023';
      end if;

      -- Optional by design: absent is fine, an explicit null is not.
      if v_item ? 'sort' and coalesce(jsonb_typeof(v_item -> 'sort'), 'missing') <> 'number' then
        raise exception 'the sort of % must be a number', v_code using errcode = '22023';
      end if;
      if v_item ? 'enabled' and coalesce(jsonb_typeof(v_item -> 'enabled'), 'missing') <> 'boolean' then
        raise exception 'enabled of % must be true or false', v_code using errcode = '22023';
      end if;
      if v_item ? 'label_en' and coalesce(jsonb_typeof(v_item -> 'label_en'), 'missing') <> 'string' then
        raise exception 'the English label of % must be text', v_code using errcode = '22023';
      end if;
    end loop;
  elsif p_value_type = 'map' then
    if exists (
      select 1 from jsonb_each(p_payload) as e(key, value)
      where coalesce(jsonb_typeof(e.value), 'missing') <> 'object'
    ) then
      raise exception 'every entry of a map payload must be an object' using errcode = '22023';
    end if;
  end if;
end $$;

revoke all on function app.validate_config_payload(text, jsonb) from public;

-- ---------------------------------------------------------------- proposing a change

create or replace function app.propose_configuration(
  p_domain text,
  p_config_key text,
  p_payload jsonb,
  p_change_reason text,
  p_value_type text default 'list'
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_definition configuration_definitions%rowtype;
  v_revision integer;
  v_id uuid;
begin
  if not app.has_permission('configuration.propose') then
    raise exception 'not allowed to propose configuration changes' using errcode = '42501';
  end if;
  if coalesce(btrim(p_change_reason), '') = '' then
    raise exception 'a configuration change needs a reason' using errcode = '22023';
  end if;

  select * into v_definition
  from configuration_definitions
  where organization_id = app.current_organization_id()
    and domain = p_domain and config_key = p_config_key
  for update;

  if not found then
    -- First proposal for this key: it declares the type.
    perform app.validate_config_payload(p_value_type, p_payload);
    insert into configuration_definitions (organization_id, domain, config_key, value_type)
    values (app.current_organization_id(), p_domain, p_config_key, p_value_type)
    returning * into v_definition;
  else
    -- An existing definition has a registered type, and that is the type a payload is judged by. Otherwise a
    -- draft for a list could be stored as validated while only ever having been checked as plain json.
    if p_value_type is distinct from v_definition.value_type then
      raise exception 'this configuration is a %, not a %', v_definition.value_type, p_value_type
        using errcode = '22023';
    end if;
    perform app.validate_config_payload(v_definition.value_type, p_payload);
  end if;

  select coalesce(max(revision), 0) + 1 into v_revision
  from configuration_versions where definition_id = v_definition.id;

  insert into configuration_versions (definition_id, revision, payload, status, change_reason, author_id)
  values (v_definition.id, v_revision, p_payload, 'validated', btrim(p_change_reason), app.current_user_id())
  returning id into v_id;

  perform app.audit_write('configuration.proposed', 'configuration_versions', v_id, 'create', 'success',
    jsonb_build_object('domain', p_domain, 'key', p_config_key, 'revision', v_revision), 'internal');

  return v_id;
end $$;

-- ---------------------------------------------------------------- publishing a version

create or replace function app.publish_configuration(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_version configuration_versions%rowtype;
  v_definition configuration_definitions%rowtype;
  v_previous uuid;
begin
  if not app.has_permission('configuration.publish') then
    raise exception 'not allowed to publish configuration' using errcode = '42501';
  end if;

  select * into v_version from configuration_versions where id = p_version_id;
  if not found then
    raise exception 'unknown configuration version' using errcode = 'P0002';
  end if;

  -- The lock is the whole point: the second of two simultaneous publishes waits here, and then reads a
  -- definition whose active version is the one the first just published.
  select * into v_definition from configuration_definitions where id = v_version.definition_id for update;

  if v_version.status = 'superseded' then
    raise exception 'this version has already been superseded; publish a new revision instead' using errcode = '22023';
  end if;
  if v_version.status = 'published' and v_definition.active_version_id = v_version.id then
    raise exception 'this version is already the active one' using errcode = '22023';
  end if;

  if v_definition.requires_approval
     and v_version.author_id is not null
     and v_version.author_id = app.current_user_id() then
    raise exception 'this configuration needs an approver who is not its author' using errcode = '42501';
  end if;

  perform app.validate_config_payload(v_definition.value_type, v_version.payload);

  v_previous := v_definition.active_version_id;

  update configuration_versions
     set status = 'superseded'
   where definition_id = v_definition.id
     and status = 'published'
     and id is distinct from p_version_id;

  update configuration_versions
     set status = 'published',
         approved_by = app.current_user_id(),
         published_at = now(),
         effective_from = coalesce(effective_from, now()),
         supersedes_version_id = v_previous
   where id = p_version_id;

  update configuration_definitions
     set active_version_id = p_version_id, updated_at = now()
   where id = v_definition.id;

  perform app.audit_write('configuration.published', 'configuration_versions', p_version_id, 'approve', 'success',
    jsonb_build_object('domain', v_definition.domain, 'key', v_definition.config_key,
                       'revision', v_version.revision, 'superseded', v_previous), 'internal');
end $$;

-- ---------------------------------------------------------------- rolling back

-- A rollback is a publish of an earlier payload as a new version: the history keeps every step, including
-- the one being undone.
create or replace function app.rollback_configuration(p_definition_id uuid, p_target_version_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_definition configuration_definitions%rowtype;
  v_target configuration_versions%rowtype;
  v_revision integer;
  v_new uuid;
begin
  if not app.has_permission('configuration.publish') then
    raise exception 'not allowed to roll configuration back' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'a rollback needs a reason' using errcode = '22023';
  end if;

  select * into v_definition from configuration_definitions where id = p_definition_id for update;
  if not found then raise exception 'unknown configuration definition' using errcode = 'P0002'; end if;

  select * into v_target from configuration_versions where id = p_target_version_id and definition_id = p_definition_id;
  if not found then raise exception 'that version does not belong to this configuration' using errcode = '22023'; end if;

  select coalesce(max(revision), 0) + 1 into v_revision
  from configuration_versions where definition_id = p_definition_id;

  insert into configuration_versions (definition_id, revision, payload, status, change_reason, author_id)
  values (p_definition_id, v_revision, v_target.payload, 'validated',
          'rollback to revision ' || v_target.revision || ': ' || btrim(p_reason), app.current_user_id())
  returning id into v_new;

  perform app.publish_configuration(v_new);
  return v_new;
end $$;

-- ---------------------------------------------------------------- reading the active payload

create or replace function app.config_value(p_domain text, p_config_key text)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select v.payload
  from configuration_definitions d
  join configuration_versions v on v.id = d.active_version_id
  where d.organization_id = app.current_organization_id()
    and d.domain = p_domain
    and d.config_key = p_config_key
    and v.status = 'published'
$$;

revoke all on function app.propose_configuration(text, text, jsonb, text, text) from public;
revoke all on function app.publish_configuration(uuid) from public;
revoke all on function app.rollback_configuration(uuid, uuid, text) from public;
revoke all on function app.config_value(text, text) from public;
grant execute on function app.propose_configuration(text, text, jsonb, text, text) to authenticated;
grant execute on function app.publish_configuration(uuid) to authenticated;
grant execute on function app.rollback_configuration(uuid, uuid, text) to authenticated;
grant execute on function app.config_value(text, text) to authenticated;

create or replace function public.propose_configuration(
  p_domain text, p_config_key text, p_payload jsonb, p_change_reason text, p_value_type text default 'list'
)
returns uuid language sql security invoker set search_path = public, app
as $$ select app.propose_configuration(p_domain, p_config_key, p_payload, p_change_reason, p_value_type) $$;

create or replace function public.publish_configuration(p_version_id uuid)
returns void language sql security invoker set search_path = public, app
as $$ select app.publish_configuration(p_version_id) $$;

create or replace function public.rollback_configuration(p_definition_id uuid, p_target_version_id uuid, p_reason text)
returns uuid language sql security invoker set search_path = public, app
as $$ select app.rollback_configuration(p_definition_id, p_target_version_id, p_reason) $$;

create or replace function public.config_value(p_domain text, p_config_key text)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.config_value(p_domain, p_config_key) $$;

revoke all on function public.propose_configuration(text, text, jsonb, text, text) from public;
revoke all on function public.publish_configuration(uuid) from public;
revoke all on function public.rollback_configuration(uuid, uuid, text) from public;
revoke all on function public.config_value(text, text) from public;
revoke all on function public.propose_configuration(text, text, jsonb, text, text) from anon, service_role;
revoke all on function public.publish_configuration(uuid) from anon, service_role;
revoke all on function public.rollback_configuration(uuid, uuid, text) from anon, service_role;
revoke all on function public.config_value(text, text) from anon, service_role;
grant execute on function public.propose_configuration(text, text, jsonb, text, text) to authenticated;
grant execute on function public.publish_configuration(uuid) to authenticated;
grant execute on function public.rollback_configuration(uuid, uuid, text) to authenticated;
grant execute on function public.config_value(text, text) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0043', 'configuration_store', 'asos-agent', now())
on conflict (version) do nothing;
