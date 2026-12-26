-- 0045 — a rollback says where it came from, and the words are the person's own.
--
-- 0043 wrote the origin into the reason as English prose: `rollback to revision 3: <reason>`. That text is
-- shown to an Arabic-speaking administrator in a history table, and it is the one string on that screen that
-- did not come from the interface's own wording. A database should store facts; a sentence belongs to the
-- interface, which knows the language.
--
-- So: the origin becomes a column (`restored_from_version_id`), and `change_reason` holds only what the
-- person typed. Existing rows keep their text — history is not rewritten — and the origin they already state
-- in prose is read out of it once, by `app.backfill_rollback_origin()`, so the screen can say the same thing
-- in Arabic or in English from the structure.

alter table configuration_versions
  add column if not exists restored_from_version_id uuid references configuration_versions(id);

comment on column configuration_versions.restored_from_version_id is
  'The version this one was restored from, when it was created by a rollback. NULL for ordinary revisions.';

create index if not exists configuration_versions_restored_idx
  on configuration_versions (restored_from_version_id) where restored_from_version_id is not null;

-- ---------------------------------------------------------------- the backfill, as a function so it is testable

create or replace function app.backfill_rollback_origin()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_filled integer := 0;
begin
  -- Only the exact shape 0043 produced, and only where the target can be proved:
  --   * the revision number is matched as text, so a long number in a reason can never overflow an int;
  --   * the target must be an earlier revision of the same definition;
  --   * the target's payload must be identical, because a restore copies the payload and nothing else.
  -- A reason that starts with the prefix but does not satisfy all three stays unlinked: a wrong link is worse
  -- than no link, and the row still reads correctly — the old prefix is stripped on the way out.
  with legacy as (
    select v.id, v.definition_id, v.revision, v.payload,
           substring(v.change_reason from '^rollback to revision ([0-9]{1,6}): ') as target_text
    from configuration_versions v
    where v.restored_from_version_id is null
      and v.change_reason ~ '^rollback to revision [0-9]{1,6}: '
  ), resolved as (
    select l.id as source_id, t.id as target_id
    from legacy l
    join configuration_versions t
      on t.definition_id = l.definition_id
     and t.revision::text = l.target_text
     and t.revision < l.revision
     and t.payload = l.payload
  )
  update configuration_versions v
     set restored_from_version_id = r.target_id
    from resolved r
   where v.id = r.source_id;

  get diagnostics v_filled = row_count;
  return v_filled;
end $$;

revoke all on function app.backfill_rollback_origin() from public;

select app.backfill_rollback_origin();

-- ---------------------------------------------------------------- rollback stores the reason as typed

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

  select * into v_target from configuration_versions
   where id = p_target_version_id and definition_id = p_definition_id;
  if not found then
    raise exception 'that version does not belong to this configuration' using errcode = '22023';
  end if;

  select coalesce(max(revision), 0) + 1 into v_revision
  from configuration_versions where definition_id = p_definition_id;

  insert into configuration_versions
    (definition_id, revision, payload, status, change_reason, author_id, restored_from_version_id)
  values
    (p_definition_id, v_revision, v_target.payload, 'validated', btrim(p_reason), app.current_user_id(),
     p_target_version_id)
  returning id into v_new;

  perform app.audit_write('configuration.restored', 'configuration_versions', v_new, 'create', 'success',
    jsonb_build_object('definition', p_definition_id, 'revision', v_revision,
                       'restored_from_revision', v_target.revision), 'internal');

  perform app.publish_configuration(v_new);
  return v_new;
end $$;

revoke all on function app.rollback_configuration(uuid, uuid, text) from public;
grant execute on function app.rollback_configuration(uuid, uuid, text) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0045', 'rollback_reason_and_origin', 'asos-agent', now())
on conflict (version) do nothing;
