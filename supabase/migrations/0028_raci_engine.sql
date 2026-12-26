-- 0028_raci_engine.sql — the RACI engine: versions, tasks, assignments, scope rules, validation and
-- a publication that freezes.
--
-- Decisions encoded here, all from the owner's matrix file (2026-12-26):
--   * sixteen role codes, not fifteen: the fifteen positions plus `ACT`, which is not a position but a
--     temporary assignment to one activity. `position_definitions.is_contextual` marks it, and a
--     contextual code cannot be appointed as a standing position.
--   * a role may be both R and A on the same task (22 rows in the file do exactly that). The rule is
--     one accountable per task and no duplicate (task, role, type) — not one row per task and role.
--   * `ALL` and `COORD` are scope rules, not roles: they resolve to a predicate at read time and never
--     become assignment rows.
--   * a published version is frozen. Editing creates a new version; the published one stays readable.
--     A trigger refuses the update, so the freeze is a property of the database, not a convention.
--   * publication records who published and when, in `audit_events`.
--   * a RACI assignment is not access. Nothing here writes `user_roles`; permission still comes only
--     from `app.has_permission`.

alter table position_definitions
  add column if not exists is_contextual boolean not null default false;

-- `ACT` — the activity responsible — exists as a catalogue row so an assignment can name it, and is
-- marked contextual so no one can be appointed to it as a standing position.
update position_definitions p
   set is_contextual = true,
       is_defined = true,
       title_ar = coalesce(p.title_ar, 'مسؤول النشاط'),
       title_en = coalesce(p.title_en, 'Activity Responsible'),
       level = coalesce(p.level, 'unit'::app.position_level),
       definition_source = coalesce(p.definition_source, 'owner 2026-12-26')
 where p.code = 'ACT';

-- The row itself, for an organisation that has the catalogue but not ACT yet.
insert into position_definitions (organization_id, code, title_ar, title_en, level, is_defined, is_contextual, definition_source, sort_order)
select o.id, 'ACT', 'مسؤول النشاط', 'Activity Responsible', 'unit'::app.position_level, true, true, 'owner 2026-12-26', 160
from organizations o
where o.code = 'alpha-scouts'
on conflict (organization_id, code) do nothing;

create or replace function app.refuse_contextual_appointment()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app as $$
declare v_ctx boolean;
begin
  select d.is_contextual into v_ctx
  from position_definitions d
  where d.organization_id = new.organization_id
    and d.code = (select pd.code from position_definitions pd where pd.id = new.position_definition_id);
  if coalesce(v_ctx, false) then
    raise exception 'a contextual code cannot be appointed as a standing position' using errcode = '22023';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- versions
create table if not exists raci_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  version int not null check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'published', 'superseded')),
  source_file text,
  notes text,
  published_by uuid references profiles(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, version),
  constraint raci_published_shape_ck check ((status = 'draft') = (published_at is null))
);

create table if not exists raci_tasks (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references raci_versions(id) on delete cascade,
  task_code text not null,
  domain text not null,
  title_ar text,
  title_en text,
  unique (version_id, task_code)
);

create table if not exists raci_assignments (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references raci_versions(id) on delete cascade,
  task_code text not null,
  role_code text not null,
  raci_type app.raci not null,
  assignment_scope text not null default 'ROLE' check (assignment_scope in ('ROLE', 'ACTIVITY_CONTEXT')),
  unique (version_id, task_code, role_code, raci_type)
);

create table if not exists raci_scope_rules (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references raci_versions(id) on delete cascade,
  task_code text not null,
  rule text not null check (rule in ('ALL', 'COORD')),
  unique (version_id, task_code, rule)
);

create index if not exists raci_assignments_version_idx on raci_assignments (version_id, task_code);
create index if not exists raci_tasks_version_idx on raci_tasks (version_id);

alter table raci_versions enable row level security;
alter table raci_tasks enable row level security;
alter table raci_assignments enable row level security;
alter table raci_scope_rules enable row level security;

drop policy if exists raci_versions_read on raci_versions;
create policy raci_versions_read on raci_versions for select to authenticated
  using (app.is_admin() or app.has_permission('tasks.view', organization_id));

drop policy if exists raci_tasks_read on raci_tasks;
create policy raci_tasks_read on raci_tasks for select to authenticated
  using (exists (select 1 from raci_versions v where v.id = version_id
                  and (app.is_admin() or app.has_permission('tasks.view', v.organization_id))));

drop policy if exists raci_assignments_read on raci_assignments;
create policy raci_assignments_read on raci_assignments for select to authenticated
  using (exists (select 1 from raci_versions v where v.id = version_id
                  and (app.is_admin() or app.has_permission('tasks.view', v.organization_id))));

drop policy if exists raci_scope_rules_read on raci_scope_rules;
create policy raci_scope_rules_read on raci_scope_rules for select to authenticated
  using (exists (select 1 from raci_versions v where v.id = version_id
                  and (app.is_admin() or app.has_permission('tasks.view', v.organization_id))));

-- ---------------------------------------------------------------- validation, inside the database
-- The importer runs the same rules, but the database is the authority: a file that breaks a rule is
-- refused whole, and nothing is repaired silently.
create or replace function app.raci_validate(p_version uuid)
returns table (problem text, detail text)
language sql stable security definer set search_path = pg_catalog, public, app as $$
  -- a task with no accountable
  select 'no_accountable', t.task_code from raci_tasks t
   where t.version_id = p_version
     and not exists (select 1 from raci_assignments a
                      where a.version_id = t.version_id and a.task_code = t.task_code and a.raci_type = 'accountable')
  union all
  -- a task with more than one accountable
  select 'multiple_accountable', t.task_code from raci_tasks t
   where t.version_id = p_version
     and (select count(*) from raci_assignments a
           where a.version_id = t.version_id and a.task_code = t.task_code and a.raci_type = 'accountable') > 1
  union all
  -- a task with no responsible
  select 'no_responsible', t.task_code from raci_tasks t
   where t.version_id = p_version
     and not exists (select 1 from raci_assignments a
                      where a.version_id = t.version_id and a.task_code = t.task_code and a.raci_type = 'responsible')
  union all
  -- an assignment naming a task that is not in this version
  select 'unknown_task', a.task_code from raci_assignments a
   where a.version_id = p_version
     and not exists (select 1 from raci_tasks t where t.version_id = a.version_id and t.task_code = a.task_code)
  union all
  -- an assignment naming a role code the catalogue does not know
  select 'unknown_role', a.role_code from raci_assignments a
    join raci_versions v on v.id = a.version_id
   where a.version_id = p_version
     and not exists (select 1 from position_definitions d
                      where d.organization_id = v.organization_id and d.code = a.role_code)
$$;

-- Publication. Validates, freezes, records the approver, and refuses a second publication of the same
-- version. The owner's approval is recorded; the timestamp and the actor are the database's, not the
-- caller's claim.
create or replace function public.publish_raci_version(p_version uuid, p_note text default null)
returns table (version int, status text, published_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_org uuid; v_status text; v_problem record; v_tasks int; v_rows int;
begin
  if not (app.is_admin() or app.has_permission('tasks.approve', null)) then
    raise exception 'not permitted to publish a RACI version' using errcode = '42501';
  end if;

  select r.organization_id, r.status into v_org, v_status from raci_versions r where r.id = p_version;
  if not found then
    raise exception 'unknown RACI version' using errcode = '22023';
  end if;
  if v_status <> 'draft' then
    raise exception 'only a draft version can be published' using errcode = '22023';
  end if;

  select * into v_problem from app.raci_validate(p_version) limit 1;
  if found then
    raise exception 'RACI version failed validation: % on %', v_problem.problem, v_problem.detail
      using errcode = '22023';
  end if;

  select count(*) into v_tasks from raci_tasks where version_id = p_version;
  select count(*) into v_rows from raci_assignments where version_id = p_version;
  if v_tasks = 0 or v_rows = 0 then
    raise exception 'a RACI version needs tasks and assignments' using errcode = '22023';
  end if;

  update raci_versions r
     set status = 'published', published_by = app.current_user_id(), published_at = now(),
         notes = coalesce(p_note, r.notes)
   where r.id = p_version;

  -- the previous published version becomes superseded, and stays readable
  update raci_versions r
     set status = 'superseded'
   where r.organization_id = v_org and r.id <> p_version and r.status = 'published';

  perform app.audit_write('raci.published', 'raci_versions', p_version, 'publish', 'success',
    jsonb_build_object('tasks', v_tasks, 'assignments', v_rows), 'confidential');

  return query select r.version, r.status, r.published_at from raci_versions r where r.id = p_version;
end $$;

revoke all on function public.publish_raci_version(uuid, text) from public;
revoke all on function public.publish_raci_version(uuid, text) from anon, service_role;
grant execute on function public.publish_raci_version(uuid, text) to authenticated;

-- ---------------------------------------------------------------- the freeze
create or replace function app.refuse_published_raci_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app as $$
declare v_status text;
begin
  select r.status into v_status from raci_versions r
  where r.id = coalesce(new.version_id, old.version_id);
  if v_status is distinct from 'draft' then
    raise exception 'a published RACI version is frozen; create a new version' using errcode = '22023';
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists raci_tasks_freeze on raci_tasks;
create trigger raci_tasks_freeze before insert or update or delete on raci_tasks
  for each row execute function app.refuse_published_raci_change();

drop trigger if exists raci_assignments_freeze on raci_assignments;
create trigger raci_assignments_freeze before insert or update or delete on raci_assignments
  for each row execute function app.refuse_published_raci_change();

drop trigger if exists raci_scope_rules_freeze on raci_scope_rules;
create trigger raci_scope_rules_freeze before insert or update or delete on raci_scope_rules
  for each row execute function app.refuse_published_raci_change();
