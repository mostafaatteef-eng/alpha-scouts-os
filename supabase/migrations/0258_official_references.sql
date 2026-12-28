-- 0258_official_references.sql — Phase 03.1 §1: the library of sources a text can be traced back to.
--
-- What existed before this file: `programme_ranks.source_ref` and `programme_tracks.source_ref`, free text, holding a
-- sentence the extraction wrote about where a row came from. That is enough to tell a reader the number was copied
-- from a guide; it is not enough to answer the question this phase is built on — *which* guide, issued by whom, on
-- what date, in which version, and who approved it for use. Nothing in the tree could answer it, and the 233 badges
-- carry the same gap (ADR-037: the rows the extraction could not read are marked, and the mark says "unread", not
-- "which document would have said").
--
-- This file adds the register, and one rule that gives it teeth:
--
--   * **`reference_sources`** is the register: issuing body, title, issue date, version, source URL, the document
--     itself, the stages it targets, its approval state and who reviewed and approved it.
--   * **`reference_stages`** says which stages a source is about. A WOSM document about the programme model is not
--     the source for a Cubs ceremony, and one column holding a comma-separated list would make that unanswerable.
--   * **`reference_citations`** is how any content row points at its source. It is deliberately not a column on each
--     content table: the same text can rest on two sources, and a citation is a claim with a page reference, an
--     author and a date.
--   * **an unapproved reference cannot be cited.** `app.cite_reference` refuses a source whose status is not
--     `approved`, so a Draft source cannot quietly become the evidence under a published text. That is the mechanism
--     behind the owner's rule — content with no official source stays Draft until the educational reviewer approves
--     it — expressed once, in the database, rather than in a screen that a second screen can bypass.
--
-- The issuing bodies are the six the owner named. They are a closed list on purpose: a seventh body is a decision,
-- and it should be a migration that says so, not a free-text row somebody typed at midnight.
--
-- The subject kinds a citation can carry are checked against the real table, in `app.citation_subject_exists`. Two of
-- them — `objective` and `content_item` — point at tables that do not exist on this branch yet: `programme_objectives`
-- arrives with Phase 03's 0182, `content_items` with 0259. The check reads `to_regclass` first, so this file applies
-- on main alone and starts accepting those kinds the moment the table lands, without a second migration and without a
-- trigger that fails on a database where the table is missing.

-- ---------------------------------------------------------------- the register

create table if not exists reference_sources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  body text not null check (body in (
    'egyptian_federation',   -- الاتحاد العام للكشافة والمرشدات المصري
    'egyptian_association',  -- الجمعيات الكشافية والإرشادية المصرية المختصة
    'wosm',                  -- المنظمة العالمية للحركة الكشفية
    'wagggs',                -- الجمعية العالمية للمرشدات وفتيات الكشافة
    'arab_region',           -- الإقليم الكشفي العربي
    'alpha_group'            -- مناهج ولوائح مجموعة ألفا
  )),
  title_ar text not null,
  title_en text,
  issued_on date,
  version_label text,
  source_url text check (source_url is null or source_url ~ '^https?://'),
  document_path text,
  document_sha256 text check (document_sha256 is null or document_sha256 ~ '^[0-9a-f]{64}$'),
  scope_note text,
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  reviewed_on date,
  reviewed_by uuid references profiles(id),
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  created_by uuid references profiles(id) default app.current_user_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A reference with neither a link nor a stored document is a claim about nothing. It may exist as a draft while
  -- somebody hunts the document down; it may not be approved (see app.approve_reference).
  constraint reference_sources_locator_ck check (
    status <> 'approved' or source_url is not null or document_path is not null
  )
);

comment on table reference_sources is
  'The central reference library (Phase 03.1 §1). One row per document, per version. A source is approved by a named '
  'person on a date, and only an approved source may be cited by content.';
comment on column reference_sources.body is
  'The issuing body, from the six the owner named. A seventh body is a migration, not a typed row.';
comment on column reference_sources.document_path is
  'Where the document itself is kept when it is not a public URL. A path, never a copy of the bytes: this table is a '
  'register, and the file lives in the media store under its own retention rules.';
comment on column reference_sources.status is
  'draft while the document is being located or read; approved when a named reviewer has accepted it; retired when a '
  'newer version replaces it. Retiring does not delete: a text published last year still cites the version it used.';

create unique index if not exists reference_sources_identity_idx
  on reference_sources (organization_id, body, title_ar, coalesce(version_label, ''));

create index if not exists reference_sources_body_idx on reference_sources (organization_id, body, status);

drop trigger if exists reference_sources_touch on reference_sources;
create trigger reference_sources_touch before update on reference_sources
  for each row execute function app.touch_updated_at();

-- Which stages a source speaks about. A source may speak about all of them, which is why this is a set and not a
-- column: "every stage" and "the four land stages" are different answers and the second one is the useful one.
create table if not exists reference_stages (
  reference_id uuid not null references reference_sources(id) on delete cascade,
  stage_id uuid not null references scout_stages(id) on delete cascade,
  primary key (reference_id, stage_id)
);

comment on table reference_stages is
  'The stages a reference targets. No rows means the source states its own scope in scope_note — it never means '
  '"all stages" silently.';

-- ---------------------------------------------------------------- citing a source

create table if not exists reference_citations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  reference_id uuid not null references reference_sources(id) on delete restrict,
  subject_kind text not null check (subject_kind in (
    'content_item', 'skill', 'badge', 'activity', 'objective', 'rank'
  )),
  subject_id uuid not null,
  page_ref text,
  note text,
  cited_by uuid references profiles(id) default app.current_user_id(),
  cited_at timestamptz not null default now()
);

comment on table reference_citations is
  'A claim that a row of content rests on a source, with the page and a note. Many-to-many by design: one text may '
  'rest on two sources, and one source may support a hundred rows. The subject is checked against the real table by '
  'trigger, not by a foreign key, because the subjects live in six different tables.';

create unique index if not exists reference_citations_once_idx
  on reference_citations (reference_id, subject_kind, subject_id);

create index if not exists reference_citations_subject_idx
  on reference_citations (subject_kind, subject_id);

-- Does the thing being cited exist? A citation pointing at a row that is not there is worse than no citation: it
-- reads as evidence and proves nothing. `to_regclass` is what keeps this file applicable on a tree where the table
-- has not arrived yet.
create or replace function app.citation_subject_exists(p_kind text, p_subject uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if p_kind = 'content_item' then
    if to_regclass('public.content_items') is null then return false; end if;
    return exists (select 1 from content_items c where c.id = p_subject);
  elsif p_kind = 'skill' then
    return exists (select 1 from skills s where s.id = p_subject);
  elsif p_kind = 'badge' then
    return exists (select 1 from badges b where b.id = p_subject);
  elsif p_kind = 'activity' then
    return exists (select 1 from activities a where a.id = p_subject);
  elsif p_kind = 'objective' then
    -- Phase 03's 0182. Inert on a tree that does not have it yet, and live the moment it does.
    if to_regclass('public.programme_objectives') is null then return false; end if;
    return exists (select 1 from programme_objectives o where o.id = p_subject);
  elsif p_kind = 'rank' then
    return exists (select 1 from programme_ranks r where r.id = p_subject);
  end if;
  return false;
end $$;

revoke all on function app.citation_subject_exists(text, uuid) from public;
grant execute on function app.citation_subject_exists(text, uuid) to authenticated;

-- ---------------------------------------------------------------- row level security

alter table reference_sources enable row level security;
alter table reference_stages enable row level security;
alter table reference_citations enable row level security;

drop policy if exists reference_sources_read on reference_sources;
create policy reference_sources_read on reference_sources for select to authenticated
  using (app.is_admin() or app.has_permission('curriculum.view'));

drop policy if exists reference_sources_admin_write on reference_sources;
create policy reference_sources_admin_write on reference_sources for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

drop policy if exists reference_stages_read on reference_stages;
create policy reference_stages_read on reference_stages for select to authenticated
  using (app.is_admin() or app.has_permission('curriculum.view'));

drop policy if exists reference_stages_admin_write on reference_stages;
create policy reference_stages_admin_write on reference_stages for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

drop policy if exists reference_citations_read on reference_citations;
create policy reference_citations_read on reference_citations for select to authenticated
  using (app.is_admin() or app.has_permission('curriculum.view'));

drop policy if exists reference_citations_admin_write on reference_citations;
create policy reference_citations_admin_write on reference_citations for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

grant select on reference_sources, reference_stages, reference_citations to authenticated;

-- ---------------------------------------------------------------- writing a reference

/**
 * Create or update a reference. The payload carries the row; the identity is (organization, body, title, version).
 *
 * A reference is never deleted and never re-typed into a second row: a correction is the same row with its version
 * label moved, and the audit event says what changed. That is what lets a text published in 2025 still point at the
 * source it used after the source has been revised.
 */
create or replace function app.save_reference(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid := (p_payload->>'organization_id')::uuid;
  v_id uuid := nullif(p_payload->>'id', '')::uuid;
  v_body text := btrim(coalesce(p_payload->>'body', ''));
  v_title text := btrim(coalesce(p_payload->>'title_ar', ''));
  v_stages uuid[];
  v_stage uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to write the reference library' using errcode = '42501';
  end if;
  if v_org is null then
    perform app.save_problem('reference_org_required');
  end if;
  if v_title = '' then
    perform app.save_problem('reference_title_required');
  end if;

  select coalesce(array_agg(x::uuid), '{}'::uuid[]) into v_stages
  from jsonb_array_elements_text(coalesce(p_payload->'stage_ids', '[]'::jsonb)) x;

  if v_id is null then
    insert into reference_sources (organization_id, body, title_ar, title_en, issued_on, version_label,
                                   source_url, document_path, document_sha256, scope_note)
    values (v_org, v_body, v_title, nullif(btrim(coalesce(p_payload->>'title_en', '')), ''),
            nullif(p_payload->>'issued_on', '')::date,
            nullif(btrim(coalesce(p_payload->>'version_label', '')), ''),
            nullif(btrim(coalesce(p_payload->>'source_url', '')), ''),
            nullif(btrim(coalesce(p_payload->>'document_path', '')), ''),
            nullif(btrim(coalesce(p_payload->>'document_sha256', '')), ''),
            nullif(btrim(coalesce(p_payload->>'scope_note', '')), ''))
    returning id into v_id;
  else
    update reference_sources r
       set body = v_body,
           title_ar = v_title,
           title_en = nullif(btrim(coalesce(p_payload->>'title_en', '')), ''),
           issued_on = nullif(p_payload->>'issued_on', '')::date,
           version_label = nullif(btrim(coalesce(p_payload->>'version_label', '')), ''),
           source_url = nullif(btrim(coalesce(p_payload->>'source_url', '')), ''),
           document_path = nullif(btrim(coalesce(p_payload->>'document_path', '')), ''),
           document_sha256 = nullif(btrim(coalesce(p_payload->>'document_sha256', '')), ''),
           scope_note = nullif(btrim(coalesce(p_payload->>'scope_note', '')), '')
     where r.id = v_id and r.organization_id = v_org;
    if not found then
      perform app.save_problem('reference_not_found');
    end if;
  end if;

  -- The stages are replaced as a set: the payload is the whole truth about the row, so a removed stage is removed.
  delete from reference_stages rs where rs.reference_id = v_id;
  foreach v_stage in array v_stages loop
    insert into reference_stages (reference_id, stage_id) values (v_id, v_stage) on conflict do nothing;
  end loop;

  perform app.audit_write('reference.saved', 'reference_sources', v_id, case when p_payload ? 'id' then 'update' else 'create' end,
    'success', jsonb_build_object('body', v_body, 'title', v_title, 'version', p_payload->>'version_label'), 'internal');
  return v_id;
end $$;

revoke all on function app.save_reference(jsonb) from public;
grant execute on function app.save_reference(jsonb) to authenticated;

/**
 * Approve a reference: a named reviewer accepts that this document is the official text it claims to be.
 *
 * Refused when there is neither a link nor a stored document — an approved reference is the evidence under published
 * content, and "the guide, somewhere, I think" is not evidence.
 */
create or replace function app.approve_reference(p_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row reference_sources%rowtype;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.approve')) then
    raise exception 'not allowed to approve a reference' using errcode = '42501';
  end if;

  select * into v_row from reference_sources r where r.id = p_id for update;
  if not found then
    perform app.save_problem('reference_not_found');
  end if;
  if v_row.status = 'retired' then
    perform app.save_problem('reference_retired');
  end if;
  if v_row.source_url is null and v_row.document_path is null then
    perform app.save_problem('reference_needs_locator');
  end if;

  update reference_sources r
     set status = 'approved',
         reviewed_on = app.cairo_today(),
         reviewed_by = app.current_user_id(),
         approved_by = app.current_user_id(),
         approved_at = now()
   where r.id = p_id;

  perform app.audit_write('reference.approved', 'reference_sources', p_id, 'approve', 'success',
    jsonb_build_object('body', v_row.body, 'title', v_row.title_ar, 'version', v_row.version_label), 'internal');
end $$;

revoke all on function app.approve_reference(uuid) from public;
grant execute on function app.approve_reference(uuid) to authenticated;

/**
 * Retire a reference: a newer version replaces it. The row stays, because a text published last year still cites it.
 */
create or replace function app.retire_reference(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row reference_sources%rowtype;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to retire a reference' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    perform app.save_problem('reference_retire_reason_required');
  end if;

  select * into v_row from reference_sources r where r.id = p_id for update;
  if not found then
    perform app.save_problem('reference_not_found');
  end if;

  update reference_sources r set status = 'retired' where r.id = p_id;
  perform app.audit_write('reference.retired', 'reference_sources', p_id, 'archive', 'success',
    jsonb_build_object('reason', p_reason, 'title', v_row.title_ar), 'internal');
end $$;

revoke all on function app.retire_reference(uuid, text) from public;
grant execute on function app.retire_reference(uuid, text) to authenticated;

/**
 * Cite a source from a row of content. Only an approved source can be cited, which is the whole point of the register:
 * a Draft source cannot end up under a published text.
 */
create or replace function app.cite_reference(
  p_reference uuid,
  p_kind text,
  p_subject uuid,
  p_page text default null,
  p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_ref reference_sources%rowtype;
  v_id uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to cite a reference' using errcode = '42501';
  end if;

  select * into v_ref from reference_sources r where r.id = p_reference;
  if not found then
    perform app.save_problem('reference_not_found');
  end if;
  if v_ref.status <> 'approved' then
    perform app.save_problem('reference_not_approved', jsonb_build_object('status', v_ref.status));
  end if;
  if not app.citation_subject_exists(p_kind, p_subject) then
    perform app.save_problem('citation_subject_missing', jsonb_build_object('kind', p_kind));
  end if;

  insert into reference_citations (organization_id, reference_id, subject_kind, subject_id, page_ref, note)
  values (v_ref.organization_id, p_reference, p_kind, p_subject,
          nullif(btrim(coalesce(p_page, '')), ''), nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (reference_id, subject_kind, subject_id) do update
     set page_ref = excluded.page_ref,
         note = excluded.note
  returning id into v_id;

  perform app.audit_write('reference.cited', 'reference_citations', v_id, 'create', 'success',
    jsonb_build_object('reference', p_reference, 'subject_kind', p_kind, 'subject', p_subject), 'internal');
  return v_id;
end $$;

revoke all on function app.cite_reference(uuid, text, uuid, text, text) from public;
grant execute on function app.cite_reference(uuid, text, uuid, text, text) to authenticated;

/**
 * Is this row of content backed by at least one approved source? One question, one function, so the approval gate in
 * 0259 and any screen that wants to warn read the same answer.
 */
create or replace function app.content_is_cited(p_kind text, p_subject uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select exists (
    select 1
    from reference_citations c
    join reference_sources r on r.id = c.reference_id
    where c.subject_kind = p_kind
      and c.subject_id = p_subject
      and r.status = 'approved'
  )
$$;

revoke all on function app.content_is_cited(text, uuid) from public;
grant execute on function app.content_is_cited(text, uuid) to authenticated;

-- ---------------------------------------------------------------- reading the register

create or replace function app.list_references(p_body text default null)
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
  if not (app.is_admin() or app.has_permission('curriculum.view') or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to read the reference library' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id,
           'body', r.body,
           'title_ar', r.title_ar,
           'title_en', r.title_en,
           'issued_on', r.issued_on,
           'version_label', r.version_label,
           'source_url', r.source_url,
           'document_path', r.document_path,
           'scope_note', r.scope_note,
           'status', r.status,
           'reviewed_on', r.reviewed_on,
           'approved_at', r.approved_at,
           'stages', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name_ar', s.name_ar) order by s.sort_order)
                               from reference_stages rs join scout_stages s on s.id = rs.stage_id
                               where rs.reference_id = r.id), '[]'::jsonb),
           'citations', (select count(*)::int from reference_citations c where c.reference_id = r.id)
         ) order by r.body, r.title_ar), '[]'::jsonb)
    into v_rows
    from reference_sources r
   where p_body is null or r.body = p_body;

  return v_rows;
end $$;

revoke all on function app.list_references(text) from public;
grant execute on function app.list_references(text) to authenticated;

-- ---------------------------------------------------------------- the wrappers the client calls

create or replace function public.save_reference(p_payload jsonb)
returns uuid language sql security definer set search_path = pg_catalog, public, app
as $$ select app.save_reference(p_payload) $$;

create or replace function public.approve_reference(p_id uuid)
returns void language sql security definer set search_path = pg_catalog, public, app
as $$ select app.approve_reference(p_id) $$;

create or replace function public.retire_reference(p_id uuid, p_reason text)
returns void language sql security definer set search_path = pg_catalog, public, app
as $$ select app.retire_reference(p_id, p_reason) $$;

create or replace function public.cite_reference(p_reference uuid, p_kind text, p_subject uuid, p_page text default null, p_note text default null)
returns uuid language sql security definer set search_path = pg_catalog, public, app
as $$ select app.cite_reference(p_reference, p_kind, p_subject, p_page, p_note) $$;

create or replace function public.list_references(p_body text default null)
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.list_references(p_body) $$;

grant execute on function public.save_reference(jsonb) to authenticated;
grant execute on function public.approve_reference(uuid) to authenticated;
grant execute on function public.retire_reference(uuid, text) to authenticated;
grant execute on function public.cite_reference(uuid, text, uuid, text, text) to authenticated;
grant execute on function public.list_references(text) to authenticated;
