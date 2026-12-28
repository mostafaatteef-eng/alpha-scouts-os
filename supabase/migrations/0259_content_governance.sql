-- 0259_content_governance.sql — Phase 03.1 §11: a text has a life, and the life is recorded.
--
-- What existed before this file: `configuration_versions` (0043) does exactly this shape for configuration — revision,
-- status, change reason, author, approver, published_at, effective_from, supersedes — and `curricula` has a `version`
-- string and `is_active`, nothing else. So the organisation already trusts a versioned workflow with a separation
-- between the person who proposes and the person who publishes; it just has no such thing for educational content,
-- and a curriculum text today can be edited by anybody who can write the row, with no record of what it said before.
--
-- This file adds the workflow the phase asks for — Draft → Technical Review → Educational Review → Approved →
-- Published → Archived — once, generically, so that the Promise and Law, the values, the competency dictionary, the
-- badge requirement text and the leader guides all move through the same gate instead of five copies of it.
--
-- Three decisions worth stating, because each one is a door that is hard to close later:
--
--   1. **The text lives in the version's payload, not in the item.** The item is the identity (kind, code, stage,
--      title); the version is what it said. That is what makes "this member was assessed against version 3" possible
--      without a second copy of every field.
--   2. **Approved content is frozen by a trigger, for everyone, including the administrator.** The rule is not
--      "only some people may edit approved text"; it is that approved text does not change. A correction is a new
--      revision that supersedes it, and the old one stays readable.
--   3. **A status cannot be moved by an update.** Transitions go through `app.transition_content`, which knows the
--      order and asks for the right permission at each step. A direct `update ... set status = 'published'` is
--      refused, so the workflow cannot be walked around by anybody holding a table grant.
--
-- On who holds the two permissions: `curriculum.review` and `curriculum.approve` were in the catalogue since 0012 and
-- held by **nobody** — the template grants only view/create/update, and the functional roles 0039 created hold
-- `curriculum.view` and `curriculum.manage`. A review queue nobody can approve from is worse than no queue, because
-- it looks like control. So this file grants both to the administrator explicitly (the same shape 0043 used for
-- configuration, and 0155 for badge approval) and creates an `educational_reviewer` role holding view, review and
-- approve, so the separation the phase intends — the technical reviewer is not the educational approver — is one
-- assignment away instead of one migration away.

-- ---------------------------------------------------------------- the item and its versions

create table if not exists content_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  kind text not null check (kind in (
    'promise_law',        -- §2: the promise, the law, the motto, the principles
    'value',              -- §3: the values library
    'competency',         -- §6/§7: the dictionary
    'objective_library',  -- §5: the suggested annual objectives
    'badge_requirement',  -- §9: badge and rank requirement text
    'leader_guide',       -- §9: the guides a leader reads
    'meeting_guide',
    'activity_card',
    'skill_card',
    'game',
    'song',
    'camp_guide',
    'safety_guide',
    'assessment_form',
    'community_project'
  )),
  code text not null check (code ~ '^[a-z0-9_.-]{3,80}$'),
  stage_id uuid references scout_stages(id),
  title_ar text not null,
  title_en text,
  current_version_id uuid,
  created_by uuid references profiles(id) default app.current_user_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table content_items is
  'The identity of a piece of educational content: what it is, which stage it belongs to, and which version is in '
  'force. The words live in content_item_versions.payload, so a version can be read exactly as it was.';
comment on column content_items.current_version_id is
  'The published version in force. Null until something is published: a Draft item is not "current", it is a draft.';
comment on column content_items.stage_id is
  'Null when the content is not stage-specific (a leader guide, the movement''s history). A stage-specific text has '
  'one item per stage, because the text itself differs.';

create unique index if not exists content_items_identity_idx
  on content_items (organization_id, kind, code, coalesce(stage_id, '00000000-0000-0000-0000-000000000000'::uuid));

create index if not exists content_items_kind_idx on content_items (organization_id, kind);

drop trigger if exists content_items_touch on content_items;
create trigger content_items_touch before update on content_items
  for each row execute function app.touch_updated_at();

create table if not exists content_item_versions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references content_items(id) on delete cascade,
  revision int not null check (revision > 0),
  status text not null default 'draft' check (status in (
    'draft', 'technical_review', 'educational_review', 'approved', 'published', 'archived'
  )),
  payload jsonb not null default '{}'::jsonb,
  change_reason text,
  author_id uuid references profiles(id) default app.current_user_id(),
  technical_reviewer_id uuid references profiles(id),
  educational_reviewer_id uuid references profiles(id),
  approver_id uuid references profiles(id),
  submitted_at timestamptz,
  technical_reviewed_at timestamptz,
  educational_reviewed_at timestamptz,
  approved_at timestamptz,
  published_at timestamptz,
  archived_at timestamptz,
  effective_from date,
  supersedes_id uuid references content_item_versions(id),
  created_at timestamptz not null default now(),
  unique (item_id, revision)
);

comment on table content_item_versions is
  'One row per revision of a piece of content, with its own state and the hands that moved it. `archived` means "no '
  'longer in force" — superseded by a later revision, or withdrawn — and it is never a deletion.';
comment on column content_item_versions.payload is
  'The content itself, as the type defines it. Frozen from the moment it is approved: a correction is a new revision.';
comment on column content_item_versions.effective_from is
  'The day a published version starts to apply. Published without a future date means it applies today, in Cairo days.';

create index if not exists content_item_versions_state_idx on content_item_versions (status, created_at desc);
create index if not exists content_item_versions_item_idx on content_item_versions (item_id, revision desc);

-- ---------------------------------------------------------------- the rules a version keeps

/**
 * A version's state moves through the function, its payload freezes when approved, and its identity never changes.
 *
 * The transition flag is transaction-local and set only by `app.transition_content`. Without it, a direct update that
 * changes the status is refused — including one by the administrator, because "approved" is a claim about a document,
 * not a permission level.
 */
create or replace function app.content_version_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_transition boolean := coalesce(current_setting('app.content_transition', true), '') = 'on';
begin
  if tg_op = 'DELETE' then
    if old.status in ('approved', 'published') then
      perform app.save_problem('content_version_undeletable');
    end if;
    return old;
  end if;

  if new.item_id <> old.item_id or new.revision <> old.revision then
    perform app.save_problem('content_version_identity_fixed');
  end if;

  if new.status <> old.status and not v_transition then
    perform app.save_problem('content_status_via_function');
  end if;

  -- Approved words do not change. The status may still move (published, archived) through the function; the payload
  -- may not.
  if old.status in ('approved', 'published', 'archived') and new.payload is distinct from old.payload then
    perform app.save_problem('content_approved_immutable');
  end if;

  return new;
end $$;

revoke all on function app.content_version_guard() from public;

drop trigger if exists content_item_versions_guard on content_item_versions;
create trigger content_item_versions_guard before update or delete on content_item_versions
  for each row execute function app.content_version_guard();

-- ---------------------------------------------------------------- the workflow

/**
 * Move a version to its next state, asking for the permission that state needs.
 *
 * The order is the phase's order, and the two backwards moves are refusals with a reason, not deletions: a version
 * that fails technical review goes back to draft and says why, and the draft is what the author edits next.
 */
create or replace function app.transition_content(
  p_version uuid,
  p_to text,
  p_reason text default null,
  p_effective_from date default null)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row content_item_versions%rowtype;
  v_item content_items%rowtype;
  v_prev content_item_versions%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_admin boolean := app.is_admin();
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into v_row from content_item_versions v where v.id = p_version for update;
  if not found then
    perform app.save_problem('content_version_not_found');
  end if;
  select * into v_item from content_items i where i.id = v_row.item_id;

  if p_to = v_row.status then
    perform app.save_problem('content_same_status');
  end if;

  -- Every status write below happens with this flag on. The trigger refuses a status change without it, so the
  -- workflow cannot be walked around by a direct update, whoever is signed in.
  perform set_config('app.content_transition', 'on', true);

  -- Each step names the permission it needs. `manage` is not a master key here: writing content is not approving it.
  if p_to = 'technical_review' then
    if not (v_admin or app.has_permission('curriculum.submit')) then
      perform app.save_problem('content_needs_submit');
    end if;
    if v_row.status <> 'draft' then
      perform app.save_problem('content_bad_transition', jsonb_build_object('from', v_row.status, 'to', p_to));
    end if;
    update content_item_versions set status = p_to, submitted_at = now(), change_reason = coalesce(v_reason, change_reason)
     where id = p_version;

  elsif p_to = 'educational_review' then
    if not (v_admin or app.has_permission('curriculum.review')) then
      perform app.save_problem('content_needs_review');
    end if;
    if v_row.status <> 'technical_review' then
      perform app.save_problem('content_bad_transition', jsonb_build_object('from', v_row.status, 'to', p_to));
    end if;
    update content_item_versions
       set status = p_to, technical_reviewer_id = app.current_user_id(), technical_reviewed_at = now()
     where id = p_version;

  elsif p_to = 'approved' then
    if not (v_admin or app.has_permission('curriculum.approve')) then
      perform app.save_problem('content_needs_approve');
    end if;
    if v_row.status <> 'educational_review' then
      perform app.save_problem('content_bad_transition', jsonb_build_object('from', v_row.status, 'to', p_to));
    end if;
    -- The gate the phase is built on: no official source, no approval. A Draft source does not count (0258).
    if not app.content_is_cited('content_item', v_row.item_id) then
      perform app.save_problem('content_needs_reference', jsonb_build_object('item', v_row.item_id::text));
    end if;
    -- And no words, no approval: an approved text that says nothing is an approval of a blank page.
    if nullif(btrim(coalesce(v_row.payload->>'text_ar', '')), '') is null then
      perform app.save_problem('content_text_required', jsonb_build_object('item', v_row.item_id::text));
    end if;
    update content_item_versions
       set status = p_to, educational_reviewer_id = app.current_user_id(),
           approver_id = app.current_user_id(), educational_reviewed_at = now(), approved_at = now()
     where id = p_version;

  elsif p_to = 'published' then
    if not (v_admin or app.has_permission('curriculum.approve')) then
      perform app.save_problem('content_needs_approve');
    end if;
    if v_row.status <> 'approved' then
      perform app.save_problem('content_bad_transition', jsonb_build_object('from', v_row.status, 'to', p_to));
    end if;
    if not app.content_is_cited('content_item', v_row.item_id) then
      perform app.save_problem('content_needs_reference', jsonb_build_object('item', v_row.item_id::text));
    end if;

    -- One version in force per item. The one it replaces is archived with the reason, never deleted.
    if v_item.current_version_id is not null and v_item.current_version_id <> p_version then
      select * into v_prev from content_item_versions v where v.id = v_item.current_version_id for update;
      if found and v_prev.status = 'published' then
        update content_item_versions
           set status = 'archived', archived_at = now(),
               change_reason = coalesce(change_reason, 'superseded by revision ' || v_row.revision::text)
         where id = v_prev.id;
      end if;
    end if;

    update content_item_versions
       set status = 'published', published_at = now(),
           effective_from = coalesce(p_effective_from, app.cairo_today())
     where id = p_version;
    update content_items set current_version_id = p_version where id = v_row.item_id;

  elsif p_to = 'archived' then
    if not (v_admin or app.has_permission('curriculum.archive')) then
      perform app.save_problem('content_needs_archive');
    end if;
    if v_row.status not in ('approved', 'published') then
      perform app.save_problem('content_bad_transition', jsonb_build_object('from', v_row.status, 'to', p_to));
    end if;
    if v_reason is null then
      perform app.save_problem('content_archive_reason_required');
    end if;
    update content_item_versions set status = 'archived', archived_at = now(), change_reason = v_reason
     where id = p_version;
    if v_item.current_version_id = p_version then
      update content_items set current_version_id = null where id = v_item.id;
    end if;

  elsif p_to = 'draft' then
    -- A refusal sends the version back to its author, and a refusal without a reason is not a record.
    if not (v_admin or app.has_permission('curriculum.review') or app.has_permission('curriculum.reject')) then
      perform app.save_problem('content_needs_review');
    end if;
    if v_row.status not in ('technical_review', 'educational_review') then
      perform app.save_problem('content_bad_transition', jsonb_build_object('from', v_row.status, 'to', p_to));
    end if;
    if v_reason is null then
      perform app.save_problem('content_reject_reason_required');
    end if;
    update content_item_versions set status = 'draft', change_reason = v_reason where id = p_version;

  else
    perform app.save_problem('content_unknown_status', jsonb_build_object('to', p_to));
  end if;

  perform set_config('app.content_transition', 'off', true);
  perform app.audit_write('content.' || p_to, 'content_item_versions', p_version, 'update', 'success',
    jsonb_build_object('item', v_row.item_id, 'from', v_row.status, 'to', p_to, 'reason', v_reason), 'internal');
end $$;

revoke all on function app.transition_content(uuid, text, text, date) from public;
grant execute on function app.transition_content(uuid, text, text, date) to authenticated;

-- ---------------------------------------------------------------- authoring

/**
 * Create an item, or add a draft revision to an existing one. A new revision starts from the last one's payload so an
 * author edits the text that exists rather than retyping it — and so a correction cannot silently drop a field.
 */
create or replace function app.save_content_item(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_item uuid := nullif(p_payload->>'id', '')::uuid;
  v_org uuid := (p_payload->>'organization_id')::uuid;
  v_kind text := btrim(coalesce(p_payload->>'kind', ''));
  v_code text := btrim(coalesce(p_payload->>'code', ''));
  v_title text := btrim(coalesce(p_payload->>'title_ar', ''));
  v_stage uuid := nullif(p_payload->>'stage_id', '')::uuid;
  v_last content_item_versions%rowtype;
  v_revision int;
  v_version uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to write educational content' using errcode = '42501';
  end if;

  if v_item is null then
    if v_org is null or v_kind = '' or v_code = '' or v_title = '' then
      perform app.save_problem('content_fields_required');
    end if;
    insert into content_items (organization_id, kind, code, stage_id, title_ar, title_en)
    values (v_org, v_kind, v_code, v_stage, v_title, nullif(btrim(coalesce(p_payload->>'title_en', '')), ''))
    returning id into v_item;
  else
    update content_items i
       set title_ar = coalesce(nullif(v_title, ''), i.title_ar),
           title_en = coalesce(nullif(btrim(coalesce(p_payload->>'title_en', '')), ''), i.title_en),
           stage_id = coalesce(v_stage, i.stage_id)
     where i.id = v_item;
    if not found then
      perform app.save_problem('content_item_not_found');
    end if;
  end if;

  select * into v_last from content_item_versions v
   where v.item_id = v_item order by v.revision desc limit 1;

  -- A version in review is not the author's to edit: the reviewer is reading it. Sending it back to draft first is what
  -- keeps the reviewer's copy and the author's copy the same words.
  if found and v_last.status in ('technical_review', 'educational_review') then
    perform app.save_problem('content_in_review', jsonb_build_object('status', v_last.status));
  end if;

  if found and v_last.status <> 'draft' then
    -- Editing approved or published words is a new revision, not an edit. This is the mechanism behind "do not
    -- change an approved text"; it starts a draft that supersedes the version it was copied from.
    v_revision := v_last.revision + 1;
    insert into content_item_versions (item_id, revision, status, payload, change_reason, supersedes_id)
    values (v_item, v_revision, 'draft',
            coalesce(p_payload->'content', v_last.payload),
            nullif(btrim(coalesce(p_payload->>'change_reason', '')), ''), v_last.id)
    returning id into v_version;
  elsif found then
    v_revision := v_last.revision;
    update content_item_versions v
       set payload = coalesce(p_payload->'content', v.payload),
           change_reason = coalesce(nullif(btrim(coalesce(p_payload->>'change_reason', '')), ''), v.change_reason)
     where v.id = v_last.id;
    v_version := v_last.id;
  else
    insert into content_item_versions (item_id, revision, status, payload, change_reason)
    values (v_item, 1, 'draft', coalesce(p_payload->'content', '{}'::jsonb),
            nullif(btrim(coalesce(p_payload->>'change_reason', '')), ''))
    returning id into v_version;
  end if;

  perform app.audit_write('content.saved', 'content_items', v_item, 'update', 'success',
    jsonb_build_object('version', v_version, 'revision', v_revision), 'internal');
  return v_version;
end $$;

revoke all on function app.save_content_item(jsonb) from public;
grant execute on function app.save_content_item(jsonb) to authenticated;

/**
 * Bring an older version back: a new draft that copies its payload and names the version it restores. Nothing is
 * rewritten in place, so the history keeps both the mistake and the recovery.
 */
create or replace function app.restore_content_version(p_version uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_old content_item_versions%rowtype;
  v_revision int;
  v_new uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to restore a version' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    perform app.save_problem('content_restore_reason_required');
  end if;

  select * into v_old from content_item_versions v where v.id = p_version;
  if not found then
    perform app.save_problem('content_version_not_found');
  end if;

  select coalesce(max(v.revision), 0) + 1 into v_revision from content_item_versions v where v.item_id = v_old.item_id;

  insert into content_item_versions (item_id, revision, status, payload, change_reason, supersedes_id)
  values (v_old.item_id, v_revision, 'draft', v_old.payload, p_reason, v_old.id)
  returning id into v_new;

  perform app.audit_write('content.restored', 'content_item_versions', v_new, 'create', 'success',
    jsonb_build_object('restored_from', p_version, 'revision', v_revision, 'reason', p_reason), 'internal');
  return v_new;
end $$;

revoke all on function app.restore_content_version(uuid, text) from public;
grant execute on function app.restore_content_version(uuid, text) to authenticated;

-- ---------------------------------------------------------------- reading

/**
 * The review queue: everything waiting for a human, oldest first, with what it is and who sent it. One question, so the
 * screen cannot disagree with the workflow about what "waiting" means.
 */
create or replace function app.content_review_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_rows jsonb;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.review') or app.has_permission('curriculum.approve')) then
    raise exception 'not allowed to read the review queue' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'version_id', v.id,
           'item_id', i.id,
           'kind', i.kind,
           'code', i.code,
           'title_ar', i.title_ar,
           'stage_ar', s.name_ar,
           'status', v.status,
           'revision', v.revision,
           'change_reason', v.change_reason,
           'author', p.full_name_ar,
           'submitted_at', v.submitted_at,
           'has_reference', app.content_is_cited('content_item', i.id),
           'days_waiting', (app.cairo_today() - coalesce(v.submitted_at::date, v.created_at::date))
         ) order by coalesce(v.submitted_at, v.created_at)), '[]'::jsonb)
    into v_rows
    from content_item_versions v
    join content_items i on i.id = v.item_id
    left join scout_stages s on s.id = i.stage_id
    left join profiles p on p.id = v.author_id
   where v.status in ('technical_review', 'educational_review');

  return v_rows;
end $$;

revoke all on function app.content_review_queue() from public;
grant execute on function app.content_review_queue() to authenticated;

/**
 * One item with every version, newest first, and its citations. This is the compare screen's whole data source: two
 * revisions side by side are two payloads, not two copies of the text.
 */
create or replace function app.content_item(p_item uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_item content_items%rowtype;
  v_out jsonb;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.view') or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to read educational content' using errcode = '42501';
  end if;

  select * into v_item from content_items i where i.id = p_item;
  if not found then
    perform app.save_problem('content_item_not_found');
  end if;

  select jsonb_build_object(
           'id', v_item.id,
           'kind', v_item.kind,
           'code', v_item.code,
           'title_ar', v_item.title_ar,
           'title_en', v_item.title_en,
           'stage_id', v_item.stage_id,
           'stage_ar', (select s.name_ar from scout_stages s where s.id = v_item.stage_id),
           'current_version_id', v_item.current_version_id,
           'has_reference', app.content_is_cited('content_item', v_item.id),
           'citations', coalesce((select jsonb_agg(jsonb_build_object(
                                    'reference_id', c.reference_id,
                                    'title_ar', r.title_ar,
                                    'body', r.body,
                                    'page_ref', c.page_ref,
                                    'status', r.status))
                                  from reference_citations c join reference_sources r on r.id = c.reference_id
                                  where c.subject_kind = 'content_item' and c.subject_id = v_item.id), '[]'::jsonb),
           'versions', coalesce((select jsonb_agg(jsonb_build_object(
                                    'id', v.id,
                                    'revision', v.revision,
                                    'status', v.status,
                                    'payload', v.payload,
                                    'change_reason', v.change_reason,
                                    'author', ap.full_name_ar,
                                    'technical_reviewer', tr.full_name_ar,
                                    'educational_reviewer', er.full_name_ar,
                                    'approver', apv.full_name_ar,
                                    'created_at', v.created_at,
                                    'effective_from', v.effective_from,
                                    'supersedes_id', v.supersedes_id)
                                  order by v.revision desc)
                                from content_item_versions v
                                left join profiles ap on ap.id = v.author_id
                                left join profiles tr on tr.id = v.technical_reviewer_id
                                left join profiles er on er.id = v.educational_reviewer_id
                                left join profiles apv on apv.id = v.approver_id
                                where v.item_id = v_item.id), '[]'::jsonb)
         ) into v_out;
  return v_out;
end $$;

revoke all on function app.content_item(uuid) from public;
grant execute on function app.content_item(uuid) to authenticated;

/**
 * What a reader sees: published items only, with the payload of the version in force. The library, the member's cards
 * and the leader's guides all read this, so "published" means the same thing in every screen.
 */
create or replace function app.content_catalogue(p_kind text default null, p_stage uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_rows jsonb;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'item_id', i.id,
           'kind', i.kind,
           'code', i.code,
           'title_ar', i.title_ar,
           'title_en', i.title_en,
           'stage_id', i.stage_id,
           'version_id', v.id,
           'revision', v.revision,
           'effective_from', v.effective_from,
           'payload', v.payload,
           'reference', (select r.title_ar from reference_citations c join reference_sources r on r.id = c.reference_id
                          where c.subject_kind = 'content_item' and c.subject_id = i.id and r.status = 'approved'
                          order by r.issued_on desc nulls last limit 1)
         ) order by i.kind, i.title_ar), '[]'::jsonb)
    into v_rows
    from content_items i
    join content_item_versions v on v.id = i.current_version_id
   where v.status = 'published'
     and (p_kind is null or i.kind = p_kind)
     and (p_stage is null or i.stage_id is null or i.stage_id = p_stage);

  return v_rows;
end $$;

revoke all on function app.content_catalogue(text, uuid) from public;
grant execute on function app.content_catalogue(text, uuid) to authenticated;

-- ---------------------------------------------------------------- row level security

alter table content_items enable row level security;
alter table content_item_versions enable row level security;

drop policy if exists content_items_read on content_items;
create policy content_items_read on content_items for select to authenticated
  using (app.is_admin() or app.has_permission('curriculum.view') or app.has_permission('curriculum.manage'));

drop policy if exists content_items_admin_write on content_items;
create policy content_items_admin_write on content_items for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

drop policy if exists content_item_versions_read on content_item_versions;
create policy content_item_versions_read on content_item_versions for select to authenticated
  using (app.is_admin() or app.has_permission('curriculum.view') or app.has_permission('curriculum.manage'));

drop policy if exists content_item_versions_admin_write on content_item_versions;
create policy content_item_versions_admin_write on content_item_versions for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

grant select on content_items, content_item_versions to authenticated;

-- ---------------------------------------------------------------- who may review and approve

-- The catalogue has had `curriculum.review` and `curriculum.approve` since 0012 and nobody held either: the template
-- grants view/create/update, and 0039's functional roles hold view and manage. An approval step nobody can take is a
-- workflow that looks like control and is not.
insert into role_permissions (role_code, permission_code) values
  ('admin', 'curriculum.review'),
  ('admin', 'curriculum.approve'),
  ('admin', 'curriculum.submit'),
  ('admin', 'curriculum.reject'),
  ('admin', 'curriculum.archive')
on conflict do nothing;

-- The separation the phase intends: the person who reads the text for accuracy and the person who accepts it for the
-- organisation are not the same authority. The role exists now; naming its holder is the owner's decision, and it is
-- an assignment rather than a migration.
insert into roles (code, name_ar, name_en, is_system) values
  ('educational_reviewer', 'المراجع التربوي', 'Educational reviewer', true)
on conflict (code) do nothing;

insert into role_permissions (role_code, permission_code) values
  ('educational_reviewer', 'curriculum.view'),
  ('educational_reviewer', 'curriculum.review'),
  ('educational_reviewer', 'curriculum.approve')
on conflict do nothing;

-- ---------------------------------------------------------------- the wrappers the client calls

create or replace function public.save_content_item(p_payload jsonb)
returns uuid language sql security definer set search_path = pg_catalog, public, app
as $$ select app.save_content_item(p_payload) $$;

create or replace function public.transition_content(p_version uuid, p_to text, p_reason text default null, p_effective_from date default null)
returns void language sql security definer set search_path = pg_catalog, public, app
as $$ select app.transition_content(p_version, p_to, p_reason, p_effective_from) $$;

create or replace function public.restore_content_version(p_version uuid, p_reason text)
returns uuid language sql security definer set search_path = pg_catalog, public, app
as $$ select app.restore_content_version(p_version, p_reason) $$;

create or replace function public.content_review_queue()
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.content_review_queue() $$;

create or replace function public.content_item(p_item uuid)
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.content_item(p_item) $$;

create or replace function public.content_catalogue(p_kind text default null, p_stage uuid default null)
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.content_catalogue(p_kind, p_stage) $$;

grant execute on function public.save_content_item(jsonb) to authenticated;
grant execute on function public.transition_content(uuid, text, text, date) to authenticated;
grant execute on function public.restore_content_version(uuid, text) to authenticated;
grant execute on function public.content_review_queue() to authenticated;
grant execute on function public.content_item(uuid) to authenticated;
grant execute on function public.content_catalogue(text, uuid) to authenticated;
