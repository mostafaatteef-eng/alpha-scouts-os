-- 0202_promise_and_law.sql — Phase 03.1 §2: one place for the promise, the law, the motto and the principles.
--
-- What existed before this file: nothing. No table, no text, no screen. «الوعد» appeared in the tree only inside badge
-- names in the 0080c–e seed and in a few labels. A member's own portal had no page that said what they had promised.
--
-- The phase asks for a central engine with a record per text, and adds a rule that decides the shape of this file:
-- **verify that an official text exists for a stage before assigning it to that stage, and do not assume the texts
-- differ between stages.** Two consequences, and both are visible in the data rather than in a comment:
--
--   1. A text is not owned by a stage. `promise_law_stages` says which stages a text serves, many-to-many, because the
--      source may say that Cubs and Guides say the same words, and a per-stage copy would then be two texts that must
--      be kept in step by hand.
--   2. **Nothing is seeded as if it were known.** The four texts exist as items with a Draft version, an empty payload
--      and no source, and no stage is assigned to any of them. `app.promise_law_board` reports exactly that: four
--      texts, none written, none sourced, every stage uncovered. That is the honest starting point, and it is what
--      makes the work left to do countable instead of invisible.
--
-- The words live in the content version's payload (0201), so a text approved in 2026 can still be read as it was after
-- it is revised. The payload keys are the ones §2 asks for: `text_ar`, `text_en`, `educational_note`,
-- `behavioural_applications` (array), `activity_ids`, `competency_ids`. Nothing here enforces those keys except the one
-- that matters for approval: a promise with no Arabic text cannot be approved (0201's `content_text_required`).

-- ---------------------------------------------------------------- what kind of text an item is

alter table content_items add column if not exists subkind text;

comment on column content_items.subkind is
  'Which of a kind''s own sub-types an item is. Used today for promise_law: promise, law, motto, principles. Null for '
  'every other kind, and the constraint below keeps it that way rather than letting it drift into a second taxonomy.';

alter table content_items drop constraint if exists content_items_subkind_ck;
alter table content_items add constraint content_items_subkind_ck check (
  (kind = 'promise_law' and subkind in ('promise', 'law', 'motto', 'principles'))
  or (kind <> 'promise_law' and subkind is null)
);

-- Which stages a text serves. Empty means it serves none yet — not "all of them": a promise nobody has been assigned
-- is a promise the portal will not show, and the board says so.
create table if not exists promise_law_stages (
  item_id uuid not null references content_items(id) on delete cascade,
  stage_id uuid not null references scout_stages(id) on delete cascade,
  assigned_by uuid references profiles(id) default app.current_user_id(),
  assigned_at timestamptz not null default now(),
  primary key (item_id, stage_id)
);

comment on table promise_law_stages is
  'The stages a promise, law, motto or principles text serves. Many-to-many: the same words may serve two stages, and '
  'a stage may have its own text. No row means the text is not assigned, which is different from assigned-to-all.';

-- ---------------------------------------------------------------- the four texts, as drafts that say nothing yet

insert into content_items (organization_id, kind, subkind, code, title_ar, title_en)
select o.id, 'promise_law', v.subkind, 'promise_law.' || v.subkind, v.title_ar, v.title_en
from organizations o
cross join (values
  ('promise',    'الوعد الكشفي',      'The Scout Promise'),
  ('law',        'القانون الكشفي',    'The Scout Law'),
  ('motto',      'الشعار الكشفي',     'The Scout Motto'),
  ('principles', 'مبادئ الحركة الكشفية', 'Principles of the Movement')
) as v(subkind, title_ar, title_en)
on conflict do nothing;

-- One Draft version each, with an empty payload and a reason that says why it is empty. No text is invented, and the
-- absence is a row a screen can count.
insert into content_item_versions (item_id, revision, status, payload, change_reason)
select i.id, 1, 'draft', '{}'::jsonb, 'seeded: awaiting the official text and its source'
from content_items i
where i.kind = 'promise_law'
  and not exists (select 1 from content_item_versions v where v.item_id = i.id)
on conflict do nothing;

-- ---------------------------------------------------------------- the register, on a database that predates it
-- The seed above runs once, against the organisations that exist at migration time. A database created empty (the
-- schema tests build one, and a second organisation can be added at any time) would otherwise have no register at all,
-- and the board would report zero texts instead of four unwritten ones. This function is idempotent and is what the
-- board calls before it reads: the register exists for every organisation, whenever it was created.
create or replace function app.ensure_promise_law_register(p_org uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  insert into content_items (organization_id, kind, subkind, code, title_ar, title_en)
  select p_org, 'promise_law', v.subkind, 'promise_law.' || v.subkind, v.title_ar, v.title_en
  from (select 1) as one
  cross join (values
    ('promise',    'الوعد الكشفي',        'The Scout Promise'),
    ('law',        'القانون الكشفي',      'The Scout Law'),
    ('motto',      'الشعار الكشفي',       'The Scout Motto'),
    ('principles', 'مبادئ الحركة الكشفية', 'Principles of the Movement')
  ) as v(subkind, title_ar, title_en)
  on conflict do nothing;

  insert into content_item_versions (item_id, revision, status, payload, change_reason)
  select i.id, 1, 'draft', '{}'::jsonb, 'seeded: awaiting the official text and its source'
  from content_items i
  where i.kind = 'promise_law'
    and i.organization_id = p_org
    and not exists (select 1 from content_item_versions v where v.item_id = i.id)
  on conflict do nothing;
end $$;

revoke all on function app.ensure_promise_law_register(uuid) from public;

-- ---------------------------------------------------------------- assigning a text to a stage

create or replace function app.set_promise_law_stages(p_item uuid, p_stages uuid[])
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_item content_items%rowtype;
  v_stage uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to assign a promise or law to a stage' using errcode = '42501';
  end if;

  select * into v_item from content_items i where i.id = p_item;
  if not found or v_item.kind <> 'promise_law' then
    perform app.save_problem('promise_law_item_not_found');
  end if;

  delete from promise_law_stages ps where ps.item_id = p_item;
  foreach v_stage in array coalesce(p_stages, '{}'::uuid[]) loop
    if not exists (select 1 from scout_stages s where s.id = v_stage) then
      perform app.save_problem('promise_law_stage_not_found');
    end if;
    insert into promise_law_stages (item_id, stage_id) values (p_item, v_stage) on conflict do nothing;
  end loop;

  perform app.audit_write('promise_law.stages', 'content_items', p_item, 'update', 'success',
    jsonb_build_object('stages', to_jsonb(coalesce(p_stages, '{}'::uuid[]))), 'internal');
end $$;

revoke all on function app.set_promise_law_stages(uuid, uuid[]) from public;
grant execute on function app.set_promise_law_stages(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------- reading: the board, and the member's page

/**
 * The board the reviewer works from: each text, what state it is in, whether it has words, whether it has a source, and
 * which stages it serves — plus the stages that no text reaches. Four texts and ten stages is a small number; the
 * point of the board is that "none written" is a number on a screen rather than a feeling.
 */
create or replace function app.promise_law_board(p_org uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_texts jsonb;
  v_uncovered jsonb;
  v_org uuid := p_org;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.view') or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to read the promise and law register' using errcode = '42501';
  end if;

  -- The screen does not carry an organisation id, and should not have to: a caller who names none reads the group they
  -- belong to. One organisation is the ordinary case; with more than one and no name, the board refuses rather than
  -- guessing whose texts to show.
  if v_org is null then
    select ur.scope_id into v_org
      from user_roles ur
     where ur.user_id = app.current_user_id() and ur.scope_type = 'organization' and ur.scope_id is not null
     limit 1;
  end if;
  if v_org is null then
    select m.organization_id into v_org from members m where m.user_id = app.current_user_id() limit 1;
  end if;
  if v_org is null and (select count(*) from organizations) = 1 then
    select o.id into v_org from organizations o;
  end if;
  if v_org is null then
    perform app.save_problem('promise_law_org_required');
  end if;

  perform app.ensure_promise_law_register(v_org);

  select coalesce(jsonb_agg(jsonb_build_object(
           'item_id', i.id,
           'subkind', i.subkind,
           'title_ar', i.title_ar,
           'title_en', i.title_en,
           'current_version_id', i.current_version_id,
           'version_id', v.id,
           'revision', v.revision,
           'status', v.status,
           'has_text', nullif(btrim(coalesce(v.payload->>'text_ar', '')), '') is not null,
           'has_reference', app.content_is_cited('content_item', i.id),
           'reference', (select r.title_ar from reference_citations c join reference_sources r on r.id = c.reference_id
                          where c.subject_kind = 'content_item' and c.subject_id = i.id and r.status = 'approved'
                          order by r.issued_on desc nulls last limit 1),
           'effective_from', cv.effective_from,
           'stages', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name_ar', s.name_ar) order by s.sort_order)
                                from promise_law_stages ps join scout_stages s on s.id = ps.stage_id
                                where ps.item_id = i.id), '[]'::jsonb)
         ) order by case i.subkind when 'promise' then 1 when 'law' then 2 when 'motto' then 3 else 4 end), '[]'::jsonb)
    into v_texts
    from content_items i
    left join lateral (
      select v.* from content_item_versions v where v.item_id = i.id order by v.revision desc limit 1
    ) v on true
    left join content_item_versions cv on cv.id = i.current_version_id
   where i.kind = 'promise_law'
     and i.organization_id = v_org;

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name_ar', s.name_ar) order by s.sort_order), '[]'::jsonb)
    into v_uncovered
    from scout_stages s
   where s.organization_id = v_org
     and not exists (
     select 1
       from promise_law_stages ps
       join content_items i on i.id = ps.item_id
       join content_item_versions v on v.id = i.current_version_id
      where ps.stage_id = s.id and v.status = 'published'
   );

  return jsonb_build_object(
    'texts', v_texts,
    'uncovered_stages', v_uncovered,
    'stages', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name_ar', s.name_ar) order by s.sort_order)
                          from scout_stages s where s.organization_id = v_org), '[]'::jsonb),
    'written', (select count(*)::int from content_items i join content_item_versions v on v.item_id = i.id
                 where i.kind = 'promise_law' and i.organization_id = v_org
                   and nullif(btrim(coalesce(v.payload->>'text_ar', '')), '') is not null),
    'published', (select count(*)::int from content_items i where i.kind = 'promise_law'
                    and i.organization_id = v_org and i.current_version_id is not null)
  );
end $$;

revoke all on function app.promise_law_board(uuid) from public;
grant execute on function app.promise_law_board(uuid) to authenticated;

/**
 * The texts a stage reads. Published only, and only where the text is assigned to that stage — so a draft is invisible
 * to a member, and a text nobody assigned to a stage does not silently appear on every stage's page.
 */
create or replace function app.promise_law_for(p_stage uuid)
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
           'subkind', i.subkind,
           'title_ar', i.title_ar,
           'title_en', i.title_en,
           'text_ar', v.payload->>'text_ar',
           'text_en', v.payload->>'text_en',
           'educational_note', v.payload->>'educational_note',
           'behavioural_applications', coalesce(v.payload->'behavioural_applications', '[]'::jsonb),
           'revision', v.revision,
           'effective_from', v.effective_from,
           'reference', (select r.title_ar from reference_citations c join reference_sources r on r.id = c.reference_id
                          where c.subject_kind = 'content_item' and c.subject_id = i.id and r.status = 'approved'
                          order by r.issued_on desc nulls last limit 1)
         ) order by case i.subkind when 'promise' then 1 when 'law' then 2 when 'motto' then 3 else 4 end), '[]'::jsonb)
    into v_rows
    from content_items i
    join content_item_versions v on v.id = i.current_version_id
    join promise_law_stages ps on ps.item_id = i.id
   where i.kind = 'promise_law'
     and ps.stage_id = p_stage
     and v.status = 'published'
     and v.effective_from <= app.cairo_today();

  return v_rows;
end $$;

revoke all on function app.promise_law_for(uuid) from public;
grant execute on function app.promise_law_for(uuid) to authenticated;

/**
 * The signed-in member's own page: their stage's texts, read through the same function the portal calls. A member
 * without a member row gets an empty list rather than an error — a leader opening the portal should not see a failure
 * where a scout would see their promise.
 */
create or replace function app.my_promise_law()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_stage uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select m.stage_id into v_stage from members m where m.user_id = app.current_user_id() limit 1;
  if v_stage is null then
    return '[]'::jsonb;
  end if;
  return app.promise_law_for(v_stage);
end $$;

revoke all on function app.my_promise_law() from public;
grant execute on function app.my_promise_law() to authenticated;

/**
 * The questions the screen asks before it draws a control. Answered here, with the same expressions the write
 * functions ask, so the board cannot offer a button the server would refuse.
 */
create or replace function app.promise_law_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select jsonb_build_object(
    'view',    app.is_admin() or app.has_permission('curriculum.view') or app.has_permission('curriculum.manage'),
    'manage',  app.is_admin() or app.has_permission('curriculum.manage'),
    'submit',  app.is_admin() or app.has_permission('curriculum.submit'),
    'review',  app.is_admin() or app.has_permission('curriculum.review'),
    'approve', app.is_admin() or app.has_permission('curriculum.approve'),
    'admin',   app.is_admin()
  )
$$;

revoke all on function app.promise_law_capabilities() from public;
grant execute on function app.promise_law_capabilities() to authenticated;

create or replace function public.promise_law_capabilities()
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.promise_law_capabilities() $$;

grant execute on function public.promise_law_capabilities() to authenticated;

-- ---------------------------------------------------------------- the menu's key
-- The shell reads one key per area (`app.my_capabilities`, 0085). This area gets its own, appended to whatever the
-- door answered before rather than re-listing it, so nothing an earlier migration added can be dropped here.
do $$
begin
  if to_regproc('app.my_capabilities') is not null and to_regproc('app.my_capabilities_door_0202') is null then
    execute 'alter function app.my_capabilities() rename to my_capabilities_door_0202';
  end if;
end $$;

revoke all on function app.my_capabilities_door_0202() from public, anon, authenticated;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.my_capabilities_door_0202()
         || jsonb_build_object(
              'curriculum', (app.is_admin()
                             or app.has_permission('curriculum.view', null)
                             or app.has_permission('curriculum.manage', null)))
$$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;

-- ---------------------------------------------------------------- row level security

alter table promise_law_stages enable row level security;

drop policy if exists promise_law_stages_read on promise_law_stages;
create policy promise_law_stages_read on promise_law_stages for select to authenticated
  using (app.is_admin() or app.has_permission('curriculum.view') or app.has_permission('curriculum.manage'));

drop policy if exists promise_law_stages_admin_write on promise_law_stages;
create policy promise_law_stages_admin_write on promise_law_stages for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

grant select on promise_law_stages to authenticated;

-- ---------------------------------------------------------------- the wrappers the client calls

create or replace function public.set_promise_law_stages(p_item uuid, p_stages uuid[])
returns void language sql security definer set search_path = pg_catalog, public, app
as $$ select app.set_promise_law_stages(p_item, p_stages) $$;

create or replace function public.promise_law_board(p_org uuid default null)
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.promise_law_board(p_org) $$;

create or replace function public.promise_law_for(p_stage uuid)
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.promise_law_for(p_stage) $$;

create or replace function public.my_promise_law()
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.my_promise_law() $$;

grant execute on function public.set_promise_law_stages(uuid, uuid[]) to authenticated;
grant execute on function public.promise_law_board(uuid) to authenticated;
grant execute on function public.promise_law_for(uuid) to authenticated;
grant execute on function public.my_promise_law() to authenticated;
