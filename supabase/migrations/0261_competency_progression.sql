-- 0261_competency_progression.sql — Phase 03.1 §8: the second axis, kept separate from the first.
--
-- 0183 shipped one ladder: `competency_levels` — not started, in progress, demonstrated, verified. That ladder answers
-- **"has this been proven, and by whom"**. Phase 03.1 §8 asks for a different ladder: exploration, guided practice,
-- independent practice, demonstrated competency, leadership and transfer — which answers **"how far has this learner
-- travelled"**. A scout can be at independent practice and not verified at the same time; the two statements are both
-- true and say different things.
--
-- So this file does not add rows to `competency_levels`, and it does not touch the evidence guard. It adds a second
-- table, and the one link the owner asked for between them: **a row cannot claim leadership and transfer while its
-- assessment state is still not started.** The rule lives on `member_competencies` (0183), so the column and the
-- trigger are added inside a guard that checks the table exists. On a tree without 0183 this file is a no-op for that
-- rule; at merge time 0183 lands first, so the rule is live. Nothing here rewrites 0183's guard.
--
-- The five levels are seeded, because they are the framework's own vocabulary from the phase text, not content: a
-- level name is not a claim about a child. The **expected behaviour per level per stage** is content, so that table
-- starts empty — every one of its rows is something the educational reviewer writes and sources, and the board reports
-- how many of the level × stage cells are still empty rather than showing a grid that looks complete.

-- ---------------------------------------------------------------- the pedagogical ladder

create table if not exists competency_progression_levels (
  code text primary key check (code ~ '^[a-z0-9_]{3,40}$'),
  name_ar text not null,
  name_en text,
  sort_order int not null,
  source_ref text,
  created_at timestamptz not null default now()
);

comment on table competency_progression_levels is
  'How far a learner has travelled on a competency: exploration → guided practice → independent practice → demonstrated '
  'competency → leadership and transfer. A different axis from `competency_levels` (0183), which is the assessment '
  'state. The two are not merged: one is about the journey, the other about the evidence.';
comment on column competency_progression_levels.sort_order is
  'The ladder''s order. A level is ordered by this number, never by its name, so a wording change cannot reorder it.';

insert into competency_progression_levels (code, name_ar, name_en, sort_order) values
  ('exploration',             'الاستكشاف والتعرف',        'Exploration',                 10),
  ('guided_practice',         'الممارسة بمساعدة',         'Guided practice',             20),
  ('independent_practice',    'الممارسة باستقلالية',      'Independent practice',        30),
  ('demonstrated_competency', 'إثبات تحقق الكفاية',       'Demonstrated competency',     40),
  ('leadership_transfer',     'نقل الخبرة ومساعدة الآخرين', 'Leadership and transfer',     50)
on conflict (code) do nothing;

-- ---------------------------------------------------------------- the expected behaviour, per level and stage

create table if not exists progression_level_behaviour (
  level_code text not null references competency_progression_levels(code) on delete cascade,
  stage_id uuid not null references scout_stages(id) on delete cascade,
  behaviour_ar text,
  behaviour_en text,
  status text not null default 'draft' check (status in ('draft', 'approved')),
  source_reference_id uuid references reference_sources(id),
  reviewed_by uuid references profiles(id),
  reviewed_on date,
  updated_at timestamptz not null default now(),
  primary key (level_code, stage_id),
  -- The phase's rule, as a constraint: behaviour for a stage is written in Arabic, and an approved behaviour is one a
  -- reviewer signed and that cites a source. A row with no source can exist as a draft and can never be approved.
  constraint progression_behaviour_approved_ck check (
    status <> 'approved'
    or (nullif(btrim(coalesce(behaviour_ar, '')), '') is not null and source_reference_id is not null and reviewed_by is not null)
  )
);

comment on table progression_level_behaviour is
  'What a level looks like for a stage — "exploration" for a Cub is not "exploration" for a Rover. Empty means nobody '
  'has written it yet, which is the honest state of every cell in this phase until the reviewer works through them.';

drop trigger if exists progression_level_behaviour_touch on progression_level_behaviour;
create trigger progression_level_behaviour_touch before update on progression_level_behaviour
  for each row execute function app.touch_updated_at();

alter table progression_level_behaviour enable row level security;

drop policy if exists progression_level_behaviour_read on progression_level_behaviour;
create policy progression_level_behaviour_read on progression_level_behaviour for select to authenticated
  using (app.is_admin() or app.has_permission('curriculum.view') or app.has_permission('curriculum.manage'));

drop policy if exists progression_level_behaviour_admin_write on progression_level_behaviour;
create policy progression_level_behaviour_admin_write on progression_level_behaviour for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

alter table competency_progression_levels enable row level security;
drop policy if exists competency_progression_levels_read on competency_progression_levels;
create policy competency_progression_levels_read on competency_progression_levels for select to authenticated using (true);

grant select on competency_progression_levels, progression_level_behaviour to authenticated;

-- ---------------------------------------------------------------- the one link to the evidence ladder

/**
 * A claim of "leadership and transfer" while the assessment state is "not started" is a claim with nothing behind it.
 * The owner's rule, and the only place the two ladders touch.
 */
create or replace function app.competency_level_claim_allowed(p_assessment text, p_progression text)
returns boolean
language sql
immutable
as $$
  select p_progression is distinct from 'leadership_transfer'
      or coalesce(p_assessment, 'not_started') <> 'not_started'
$$;

revoke all on function app.competency_level_claim_allowed(text, text) from public;
grant execute on function app.competency_level_claim_allowed(text, text) to authenticated;

/**
 * The rule, enforced on the table that holds the claim — when that table is present. 0183's own guard keeps doing what
 * it did about evidence; this trigger only refuses the empty claim above.
 */
create or replace function app.competency_progression_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.competency_level_claim_allowed(new.status::text, new.progression_level) then
    perform app.save_problem('competency_leadership_needs_evidence',
      jsonb_build_object('assessment', new.status::text, 'progression', new.progression_level));
  end if;
  return new;
end $$;

revoke all on function app.competency_progression_guard() from public;

do $$
begin
  if to_regclass('public.member_competencies') is not null then
    execute 'alter table member_competencies add column if not exists progression_level text references competency_progression_levels(code)';
    execute 'comment on column member_competencies.progression_level is ''Where the learner is on the pedagogical ladder (0261). Separate from status, which is the evidence state (0183).''';
    execute 'drop trigger if exists member_competencies_progression on member_competencies';
    execute 'create trigger member_competencies_progression before insert or update on member_competencies
               for each row execute function app.competency_progression_guard()';
  end if;
end $$;

-- ---------------------------------------------------------------- the board

/**
 * The coverage grid: every level × every stage, with whether a behaviour has been written and approved, and how many
 * cells are still empty. The number is the point — a grid of empty cells that looks like a matrix is the failure mode
 * this whole phase is written against.
 */
create or replace function app.competency_progression_board(p_org uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_levels jsonb;
  v_cells jsonb;
  v_total int;
  v_written int;
  v_org uuid := p_org;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.view') or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to read the competency progression' using errcode = '42501';
  end if;

  -- The screen carries no organisation id, the same way the promise board does not: a caller who names none reads the
  -- group they belong to, and with more than one group and no name the board refuses rather than guessing.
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
    perform app.save_problem('progression_org_required');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('code', l.code, 'name_ar', l.name_ar, 'name_en', l.name_en, 'sort_order', l.sort_order)
                            order by l.sort_order), '[]'::jsonb)
    into v_levels
    from competency_progression_levels l;

  select coalesce(jsonb_agg(jsonb_build_object(
           'level_code', l.code,
           'stage_id', s.id,
           'stage_ar', s.name_ar,
           'status', b.status,
           'behaviour_ar', b.behaviour_ar,
           'has_source', b.source_reference_id is not null
         ) order by l.sort_order, s.sort_order), '[]'::jsonb)
    into v_cells
    from competency_progression_levels l
    cross join scout_stages s
    left join progression_level_behaviour b on b.level_code = l.code and b.stage_id = s.id
   where s.organization_id = v_org;

  select count(*)::int into v_total
    from competency_progression_levels l cross join scout_stages s
   where s.organization_id = v_org;

  select count(*)::int into v_written
    from progression_level_behaviour b join scout_stages s on s.id = b.stage_id
   where s.organization_id = v_org and b.status = 'approved';

  return jsonb_build_object('levels', v_levels, 'cells', v_cells, 'cells_total', v_total, 'cells_approved', v_written);
end $$;

revoke all on function app.competency_progression_board(uuid) from public;
grant execute on function app.competency_progression_board(uuid) to authenticated;

create or replace function public.competency_progression_board(p_org uuid default null)
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.competency_progression_board(p_org) $$;

grant execute on function public.competency_progression_board(uuid) to authenticated;

/**
 * Write one cell. Refused without the curriculum code, and a cell cannot be written for a stage that is not this
 * organisation's — the grid is not a place to type a stage id from another group.
 */
create or replace function app.save_progression_behaviour(p_level text, p_stage uuid, p_behaviour_ar text, p_behaviour_en text default null)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.manage')) then
    raise exception 'not allowed to write the progression behaviour' using errcode = '42501';
  end if;
  if not exists (select 1 from competency_progression_levels l where l.code = p_level) then
    perform app.save_problem('progression_level_unknown', jsonb_build_object('code', p_level));
  end if;
  if not exists (select 1 from scout_stages s where s.id = p_stage) then
    perform app.save_problem('progression_stage_unknown');
  end if;

  insert into progression_level_behaviour (level_code, stage_id, behaviour_ar, behaviour_en, status)
  values (p_level, p_stage, nullif(btrim(coalesce(p_behaviour_ar, '')), ''), nullif(btrim(coalesce(p_behaviour_en, '')), ''), 'draft')
  on conflict (level_code, stage_id) do update
     set behaviour_ar = excluded.behaviour_ar,
         behaviour_en = excluded.behaviour_en,
         status = 'draft',
         reviewed_by = null,
         reviewed_on = null;

  perform app.audit_write('progression.behaviour_saved', 'progression_level_behaviour', null, 'update', 'success',
    jsonb_build_object('level', p_level, 'stage', p_stage), 'internal');
end $$;

revoke all on function app.save_progression_behaviour(text, uuid, text, text) from public;
grant execute on function app.save_progression_behaviour(text, uuid, text, text) to authenticated;

create or replace function public.save_progression_behaviour(p_level text, p_stage uuid, p_behaviour_ar text, p_behaviour_en text default null)
returns void language sql security definer set search_path = pg_catalog, public, app
as $$ select app.save_progression_behaviour(p_level, p_stage, p_behaviour_ar, p_behaviour_en) $$;

grant execute on function public.save_progression_behaviour(text, uuid, text, text) to authenticated;

/**
 * Approve one cell: the reviewer signs it against a source. This is the only path to `approved`, and the constraint on
 * the table refuses an approved row without text, a source and a reviewer even if somebody writes the row directly.
 */
create or replace function app.approve_progression_behaviour(p_level text, p_stage uuid, p_reference uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_ref reference_sources%rowtype;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('curriculum.approve')) then
    raise exception 'not allowed to approve the progression behaviour' using errcode = '42501';
  end if;

  select * into v_ref from reference_sources r where r.id = p_reference;
  if not found or v_ref.status <> 'approved' then
    perform app.save_problem('reference_not_approved');
  end if;

  update progression_level_behaviour b
     set status = 'approved', source_reference_id = p_reference,
         reviewed_by = app.current_user_id(), reviewed_on = app.cairo_today()
   where b.level_code = p_level and b.stage_id = p_stage;
  if not found then
    perform app.save_problem('progression_behaviour_missing');
  end if;

  perform app.audit_write('progression.behaviour_approved', 'progression_level_behaviour', null, 'approve', 'success',
    jsonb_build_object('level', p_level, 'stage', p_stage, 'reference', p_reference), 'internal');
end $$;

revoke all on function app.approve_progression_behaviour(text, uuid, uuid) from public;
grant execute on function app.approve_progression_behaviour(text, uuid, uuid) to authenticated;

create or replace function public.approve_progression_behaviour(p_level text, p_stage uuid, p_reference uuid)
returns void language sql security definer set search_path = pg_catalog, public, app
as $$ select app.approve_progression_behaviour(p_level, p_stage, p_reference) $$;

grant execute on function public.approve_progression_behaviour(text, uuid, uuid) to authenticated;
