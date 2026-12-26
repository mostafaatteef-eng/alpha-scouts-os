-- 0051 — custom fields on an activity: defined as published configuration, stored as values, checked by the database.
--
-- The decision behind this file: a field definition is behaviour, so it lives in the configuration store (0043) as
-- `domain = 'activity'`, `config_key = 'fields'`, with the same draft → publish → version → rollback path as the
-- activity types. A second way to configure the same product is how an organisation ends up with two answers.
--
-- What that buys, and what the rules below protect:
--   * A value is stored against the definition that was published when it was written, and it is never rewritten or
--     deleted when the definition changes. Editing the form does not edit history.
--   * A field that is disabled or removed stops being required and stops being accepted on a new save, and its old
--     values stay readable.
--   * A field that becomes required does not fail an activity that was already written without it: required is a
--     rule for the moment of writing, not a rule retroactively applied to the archive.
--
-- This migration adds. It does not redefine `app.validate_config_payload`, `app.propose_configuration` or any
-- authorization function; it wraps them.

-- ---------------------------------------------------------------- where a value lives

alter table activities add column if not exists custom_fields jsonb not null default '{}'::jsonb;

comment on column activities.custom_fields is
  'Values of the published activity fields, keyed by field code. Never rewritten when a definition changes.';

-- A value is a map of code → scalar (or array of scalars, for a multi choice). Refusing the shape here means the
-- validators below never have to defend against a nested object.
alter table activities drop constraint if exists activities_custom_fields_shape;
alter table activities add constraint activities_custom_fields_shape
  check (coalesce(jsonb_typeof(custom_fields), 'missing') = 'object');

-- ---------------------------------------------------------------- the definition, as published

/**
 * The published field definitions, as the array the form renders.
 *
 * It reads `config_value`, which already answers "the active version, or nothing", so an unpublished draft is not
 * visible to the form and not accepted by the validator. No definition at all returns an empty array: a product with
 * no custom fields is a valid product.
 */
create or replace function app.activity_fields()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(app.config_value('activity', 'fields') -> 'items', '[]'::jsonb)
$$;

revoke all on function app.activity_fields() from public;
grant execute on function app.activity_fields() to authenticated;

/** The enabled subset: what a new save may write and what the form draws. */
create or replace function app.activity_fields_enabled()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(f), '[]'::jsonb)
  from jsonb_array_elements(app.activity_fields()) as f
  where coalesce(f -> 'enabled', 'true'::jsonb) <> 'false'::jsonb
$$;

revoke all on function app.activity_fields_enabled() from public;
grant execute on function app.activity_fields_enabled() to authenticated;

-- ---------------------------------------------------------------- the definition is a field list, not any list

/**
 * The shape of one field definition, checked before it can be stored as a version.
 *
 * The generic list validator in 0043 checks `code`, `label_ar`, `sort` and `enabled` — the shape every list shares.
 * This adds the part only a field has: a type from a closed set, options for the two that need them, and the two
 * booleans. `required` is a fact about the definition, so it is checked here, once, rather than guessed at save time.
 */
create or replace function app.validate_field_definitions(p_payload jsonb)
returns void
language plpgsql
immutable
as $$
declare
  v_field jsonb;
  v_code text;
  v_type text;
  v_option jsonb;
  v_option_values text[] := '{}';
  v_count integer := 0;
begin
  -- The same rule 0043 states: a condition that can be NULL is written so that NULL refuses.
  if p_payload is null or coalesce(jsonb_typeof(p_payload), 'missing') <> 'object'
     or not (p_payload ? 'items') or coalesce(jsonb_typeof(p_payload -> 'items'), 'missing') <> 'array' then
    raise exception 'the activity fields need an "items" array' using errcode = '22023';
  end if;

  for v_field in select * from jsonb_array_elements(p_payload -> 'items') loop
    v_count := v_count + 1;

    if coalesce(jsonb_typeof(v_field), 'missing') <> 'object' then
      raise exception 'every field definition must be an object' using errcode = '22023';
    end if;

    if not (v_field ? 'code') or coalesce(jsonb_typeof(v_field -> 'code'), 'missing') <> 'string' then
      raise exception 'every field needs a code as text' using errcode = '22023';
    end if;
    v_code := v_field ->> 'code';
    if v_code !~ '^[a-z][a-z0-9_]*$' then
      raise exception 'a field code must be lowercase letters, digits and underscores, starting with a letter: %', v_code
        using errcode = '22023';
    end if;

    if not (v_field ? 'label_ar') or coalesce(jsonb_typeof(v_field -> 'label_ar'), 'missing') <> 'string'
       or btrim(v_field ->> 'label_ar') = '' then
      raise exception 'the field % needs an Arabic label', v_code using errcode = '22023';
    end if;

    if not (v_field ? 'type') or coalesce(jsonb_typeof(v_field -> 'type'), 'missing') <> 'string' then
      raise exception 'the field % needs a type', v_code using errcode = '22023';
    end if;
    v_type := v_field ->> 'type';
    if v_type not in ('text', 'number', 'select', 'boolean', 'date', 'file') then
      raise exception 'unknown field type for %: %', v_code, v_type using errcode = '22023';
    end if;

    if v_field ? 'required' and coalesce(jsonb_typeof(v_field -> 'required'), 'missing') <> 'boolean' then
      raise exception 'required of % must be true or false', v_code using errcode = '22023';
    end if;
    if v_field ? 'enabled' and coalesce(jsonb_typeof(v_field -> 'enabled'), 'missing') <> 'boolean' then
      raise exception 'enabled of % must be true or false', v_code using errcode = '22023';
    end if;

    -- A select without options cannot be filled in, and a text field with options is a definition that lies.
    if v_type = 'select' then
      if not (v_field ? 'options') or coalesce(jsonb_typeof(v_field -> 'options'), 'missing') <> 'array'
         or jsonb_array_length(v_field -> 'options') = 0 then
        raise exception 'the select field % needs at least one option', v_code using errcode = '22023';
      end if;
      v_option_values := '{}';
      for v_option in select * from jsonb_array_elements(v_field -> 'options') loop
        if coalesce(jsonb_typeof(v_option), 'missing') <> 'string' or btrim(v_option #>> '{}') = '' then
          raise exception 'every option of % must be a non-empty string', v_code using errcode = '22023';
        end if;
        if (v_option #>> '{}') = any(v_option_values) then
          raise exception 'the option % appears twice in %', v_option #>> '{}', v_code using errcode = '22023';
        end if;
        v_option_values := v_option_values || (v_option #>> '{}');
      end loop;
    elsif v_field ? 'options' then
      raise exception 'only a select field takes options: %', v_code using errcode = '22023';
    end if;
  end loop;

  if v_count = 0 then
    raise exception 'a field list needs at least one field' using errcode = '22023';
  end if;

  -- The generic validator runs last, so a payload that fails the field rules never reaches the store.
  perform app.validate_config_payload('list', p_payload);
end $$;

revoke all on function app.validate_field_definitions(jsonb) from public;

-- ---------------------------------------------------------------- proposing a field list

/**
 * Proposing a change to the fields is proposing a change to configuration: same permission, same audit, same
 * versioning, same publish step. This wrapper only adds the field-specific validation before delegating.
 */
create or replace function app.propose_activity_fields(p_payload jsonb, p_change_reason text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  perform app.validate_field_definitions(p_payload);
  return app.propose_configuration('activity', 'fields', p_payload, p_change_reason, 'list');
end $$;

revoke all on function app.propose_activity_fields(jsonb, text) from public;
grant execute on function app.propose_activity_fields(jsonb, text) to authenticated;

create or replace function public.propose_activity_fields(p_payload jsonb, p_change_reason text)
returns uuid language sql security invoker set search_path = public, app
as $$ select app.propose_activity_fields(p_payload, p_change_reason) $$;

revoke all on function public.propose_activity_fields(jsonb, text) from public;
grant execute on function public.propose_activity_fields(jsonb, text) to authenticated;

-- ---------------------------------------------------------------- a value is checked against the definition

/**
 * Checks a set of values against the published definitions.
 *
 * `p_existing` is what the row already holds. It exists for one reason: a value whose field was removed or disabled
 * must survive a later save untouched. That is the only case in which a key that is not in the published definition
 * is accepted, and it is accepted only if the value is byte-identical to the stored one — so the path cannot be used
 * to write a value nobody defined.
 */
create or replace function app.validate_activity_custom_fields(p_values jsonb, p_existing jsonb, p_require_filled boolean default true)
returns void
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  v_fields jsonb := app.activity_fields_enabled();
  v_key text;
  v_value jsonb;
  v_field jsonb;
  v_type text;
  v_options jsonb;
begin
  if p_values is null or coalesce(jsonb_typeof(p_values), 'missing') <> 'object' then
    raise exception 'activity custom fields must be a JSON object' using errcode = '22023';
  end if;

  for v_key, v_value in select * from jsonb_each(p_values) loop
    select f into v_field from jsonb_array_elements(v_fields) as f where f ->> 'code' = v_key;

    if v_field is null then
      -- Not in the published set. Either it is a value carried over from an older definition — allowed, unchanged —
      -- or it is a key nobody defined, which is refused rather than stored as data the form cannot explain.
      if p_existing is not null and p_existing ? v_key and p_existing -> v_key = v_value then
        continue;
      end if;
      raise exception 'the field % is not in the published activity fields', v_key using errcode = '22023';
    end if;

    -- An explicit null means "cleared", which is a real answer for every type. It is only refused when the field is
    -- required, and only here, at the moment of writing.
    if coalesce(jsonb_typeof(v_value), 'missing') = 'null' then
      if p_require_filled and coalesce((v_field -> 'required')::text, 'false')::boolean then
        raise exception 'the field % is required', v_key using errcode = '22023';
      end if;
      continue;
    end if;

    v_type := v_field ->> 'type';

    if v_type = 'text' and coalesce(jsonb_typeof(v_value), 'missing') <> 'string' then
      raise exception 'the field % takes text', v_key using errcode = '22023';
    elsif v_type = 'number' and coalesce(jsonb_typeof(v_value), 'missing') <> 'number' then
      raise exception 'the field % takes a number', v_key using errcode = '22023';
    elsif v_type = 'boolean' and coalesce(jsonb_typeof(v_value), 'missing') <> 'boolean' then
      raise exception 'the field % takes true or false', v_key using errcode = '22023';
    elsif v_type = 'date' then
      if coalesce(jsonb_typeof(v_value), 'missing') <> 'string' then
        raise exception 'the field % takes a date as text', v_key using errcode = '22023';
      end if;
      begin
        perform (v_value #>> '{}')::date;
      exception when others then
        raise exception 'the field % takes a date as YYYY-MM-DD', v_key using errcode = '22023';
      end;
    elsif v_type = 'select' then
      v_options := v_field -> 'options';
      if coalesce(jsonb_typeof(v_value), 'missing') <> 'string'
         or not (v_options ? (v_value #>> '{}')) then
        raise exception 'the field % takes one of its published options', v_key using errcode = '22023';
      end if;
    elsif v_type = 'file' then
      -- A file field stores the storage path, not the bytes: the row is a record, the bucket is the file.
      if coalesce(jsonb_typeof(v_value), 'missing') <> 'string' or btrim(v_value #>> '{}') = '' then
        raise exception 'the field % takes a stored file path', v_key using errcode = '22023';
      end if;
    end if;
  end loop;

  -- Required fields must be present and not null, but only when this write is the write that fills the form. A draft
  -- row that exists before the form was reached is not an incomplete form, and creating one must not need every
  -- required field: that is the difference between "saved" and "ready".
  if p_require_filled then
  for v_field in select * from jsonb_array_elements(v_fields) loop
    if coalesce((v_field -> 'required')::text, 'false')::boolean then
      if not (p_values ? (v_field ->> 'code')) then
        raise exception 'the field % is required', v_field ->> 'code' using errcode = '22023';
      end if;
    end if;
  end loop;
  end if;
end $$;

revoke all on function app.validate_activity_custom_fields(jsonb, jsonb, boolean) from public;
grant execute on function app.validate_activity_custom_fields(jsonb, jsonb, boolean) to authenticated;

-- ---------------------------------------------------------------- the trigger that makes it true

/**
 * The check runs when the values are written, not when the row is touched.
 *
 * That distinction is the whole of rule 5: a field that becomes required must not make an old activity unsaveable
 * when somebody edits its title. So an update that leaves `custom_fields` alone is not validated at all, and an
 * insert is validated against the definitions published at that moment.
 */
create or replace function app.check_activity_custom_fields()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  -- The trigger owns the shape: a value of the wrong type, or a key nobody defined, is wrong however it arrives.
  -- Required is not enforced here, because a row is created before the form is filled.
  if tg_op = 'INSERT' then
    perform app.validate_activity_custom_fields(new.custom_fields, '{}'::jsonb, false);
    return new;
  end if;

  if new.custom_fields is distinct from old.custom_fields then
    perform app.validate_activity_custom_fields(new.custom_fields, old.custom_fields, false);
  end if;
  return new;
end $$;

revoke all on function app.check_activity_custom_fields() from public;

drop trigger if exists activities_custom_fields_check on activities;
create trigger activities_custom_fields_check
  before insert or update of custom_fields on activities
  for each row execute function app.check_activity_custom_fields();

-- ---------------------------------------------------------------- what the form reads

/** The definitions and their current values in one answer, so the form is one call and cannot see a half state. */
create or replace function public.activity_custom_fields(p_activity_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_values jsonb := '{}'::jsonb;
begin
  if not (app.has_permission('activities.view') or app.has_permission('activities.create')) then
    raise exception 'not allowed to read activity fields' using errcode = '42501';
  end if;

  if p_activity_id is not null then
    select coalesce(custom_fields, '{}'::jsonb) into v_values from activities where id = p_activity_id;
    if not found then
      raise exception 'unknown activity' using errcode = 'P0002';
    end if;
  end if;

  return jsonb_build_object(
    'fields', app.activity_fields_enabled(),
    -- Every stored value, including those whose field is gone: readable history, not a form control.
    'values', v_values
  );
end $$;

revoke all on function public.activity_custom_fields(uuid) from public;
grant execute on function public.activity_custom_fields(uuid) to authenticated;

-- ---------------------------------------------------------------- writing the values

/**
 * The values are written by their own call, with the same rule the draft editor has: a draft, by someone allowed to
 * create activities. It is a separate function rather than a parameter on `update_activity_draft` because a draft
 * editor that can drop a field it did not understand is exactly how a value disappears.
 *
 * `p_values` is the whole map, not a patch: a cleared field is an explicit null, and a field left out is a field
 * cleared — the validator above decides which of those the definition allows.
 */
create or replace function app.set_activity_custom_fields(p_activity uuid, p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_status app.activity_status;
  v_after jsonb;
begin
  if not (app.is_admin() or app.has_permission('activities.create', null)) then
    raise exception 'not permitted to edit an activity' using errcode = '42501';
  end if;

  select a.status into v_status from activities a where a.id = p_activity;
  if v_status is null then
    raise exception 'activity not found' using errcode = 'P0002';
  end if;
  if v_status <> 'draft' then
    raise exception 'only a draft can be edited this way; % is %', p_activity, v_status using errcode = '22023';
  end if;

  -- The setter is the moment the form is filled, so this is where "required" is a rule. The trigger below checks the
  -- shape for every write; this checks the form.
  perform app.validate_activity_custom_fields(
    coalesce(p_values, '{}'::jsonb),
    (select coalesce(a.custom_fields, '{}'::jsonb) from activities a where a.id = p_activity),
    true);

  update activities set custom_fields = coalesce(p_values, '{}'::jsonb) where id = p_activity
  returning custom_fields into v_after;

  return v_after;
end $$;

revoke all on function app.set_activity_custom_fields(uuid, jsonb) from public;
grant execute on function app.set_activity_custom_fields(uuid, jsonb) to authenticated;

create or replace function public.set_activity_custom_fields(p_activity uuid, p_values jsonb)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.set_activity_custom_fields(p_activity, p_values) $$;

revoke all on function public.set_activity_custom_fields(uuid, jsonb) from public;
grant execute on function public.set_activity_custom_fields(uuid, jsonb) to authenticated;
