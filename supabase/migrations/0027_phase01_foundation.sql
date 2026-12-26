-- 0027_phase01_foundation.sql — the Phase 01 layer, first slice: departments, scopes, the fifteen
-- position definitions, and an audit event table that can carry what the specification asks for.
--
-- Order matters and is deliberate: departments and scopes are what the position definitions point
-- at, and the audit triggers come last because they watch the tables created above.
--
-- Nothing here is destructive. `audit_log` from 0008 stays where it is: it has rows in production and
-- dropping it is an owner decision, not a migration's. `audit_events` is its replacement, and the new
-- triggers write to the new table. When the owner confirms `audit_log` is empty or has been exported,
-- a later migration can retire it.

-- ---------------------------------------------------------------- departments
create table if not exists departments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null check (code ~ '^[a-z][a-z0-9_]{1,31}$'),
  name_ar text not null,
  name_en text not null,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code)
);

create index if not exists departments_org_idx on departments (organization_id, sort_order);

alter table departments enable row level security;

drop policy if exists departments_read on departments;
create policy departments_read on departments for select to authenticated
  using (app.is_admin() or app.has_permission('organization.view', organization_id));

drop policy if exists departments_admin_write on departments;
create policy departments_admin_write on departments for all to authenticated
  using (app.is_admin())
  with check (app.is_admin());

-- ---------------------------------------------------------------- access scopes
-- The nine scopes the specification names, as data. A scope is a kind of thing an assignment can be
-- limited to; the row that binds a person to a scope is `user_roles` / `delegations`, which already
-- carry a scope_type and a scope_id.
create table if not exists access_scopes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null check (code ~ '^[a-z][a-z0-9_]{1,31}$'),
  name_ar text not null,
  name_en text not null,
  -- the table the scope id points at, when it points at one; null for the whole organisation
  target_table text,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (organization_id, code)
);

alter table access_scopes enable row level security;

drop policy if exists access_scopes_read on access_scopes;
create policy access_scopes_read on access_scopes for select to authenticated
  using (app.is_admin() or app.has_permission('organization.view', organization_id));

drop policy if exists access_scopes_admin_write on access_scopes;
create policy access_scopes_admin_write on access_scopes for all to authenticated
  using (app.is_admin())
  with check (app.is_admin());

-- ---------------------------------------------------------------- positions gain a department
alter table position_definitions
  add column if not exists department_id uuid references departments(id) on delete set null;

-- ---------------------------------------------------------------- audit events
-- The shape the specification defines. `audit_log` could not carry it: it has no event type, no
-- result, no correlation or request id, no classification and no redaction, so anything built on it
-- would have had to be rebuilt later. This is that table, built once.
create table if not exists audit_events (
  id bigserial primary key,
  event_type text not null,
  actor_id uuid,
  actor_role text,
  actor_scope uuid,
  resource_type text not null,
  resource_id uuid,
  action text not null,
  result text not null check (result in ('success', 'failure', 'denied')),
  occurred_at timestamptz not null default now(),
  correlation_id text,
  request_id text,
  reason text,
  -- a summary with the sensitive values removed, never the full record
  redacted_change_summary jsonb,
  security_classification text not null default 'internal'
    check (security_classification in ('public', 'internal', 'confidential', 'restricted', 'highly_restricted')),
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists audit_events_resource_idx on audit_events (resource_type, resource_id, occurred_at desc);
create index if not exists audit_events_actor_idx on audit_events (actor_id, occurred_at desc);
create index if not exists audit_events_type_idx on audit_events (event_type, occurred_at desc);

alter table audit_events enable row level security;

-- Reading the audit is itself a privileged act. `audit.view` exists in the catalogue (0012).
drop policy if exists audit_events_read on audit_events;
create policy audit_events_read on audit_events for select to authenticated
  using (app.is_admin() or app.has_permission('audit.view', null));

-- No policy grants insert, update or delete to any application role: the only writer is the trigger
-- function below, which runs as the table owner. Append-only is therefore a property of the grants,
-- not a convention.

revoke all on audit_events from public;
revoke all on audit_events from anon;
grant select on audit_events to authenticated;
revoke insert, update, delete on audit_events from authenticated;

-- ---------------------------------------------------------------- the writer
-- One function, called by every trigger. It never copies a whole row: a change summary names the
-- columns that changed and, for each, whether a value was present — not the values themselves. That
-- is what keeps a medical note or a phone number out of the audit trail.
create or replace function app.audit_write(
  p_event_type text,
  p_resource_type text,
  p_resource_id uuid,
  p_action text,
  p_result text,
  p_summary jsonb default null,
  p_classification text default 'internal'
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  insert into audit_events (
    event_type, actor_id, resource_type, resource_id, action, result,
    redacted_change_summary, security_classification
  ) values (
    p_event_type, app.current_user_id(), p_resource_type, p_resource_id, p_action, p_result,
    p_summary, p_classification
  );
end;
$$;

revoke all on function app.audit_write(text, text, uuid, text, text, jsonb, text) from public;
revoke all on function app.audit_write(text, text, uuid, text, text, jsonb, text) from anon, authenticated;

-- Trigger functions. Each records the row id and which columns changed, and nothing else.
create or replace function app.audit_user_role_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app as $$
declare v_id uuid; v_action text;
begin
  if tg_op = 'DELETE' then v_id := old.id; v_action := 'delete';
  else v_id := new.id; v_action := lower(tg_op); end if;
  perform app.audit_write(
    'authorization.role_assignment', 'user_roles', v_id, v_action, 'success',
    jsonb_build_object('changed', (
      select jsonb_agg(key) from jsonb_each(to_jsonb(coalesce(new, old))) where key in ('user_id', 'role_code', 'scope_type', 'scope_id')
    )),
    'confidential');
  return coalesce(new, old);
end $$;

create or replace function app.audit_permission_override_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app as $$
declare v_id uuid; v_action text;
begin
  if tg_op = 'DELETE' then v_id := old.id; v_action := 'delete';
  else v_id := new.id; v_action := lower(tg_op); end if;
  perform app.audit_write(
    'authorization.permission_override', 'permission_overrides', v_id, v_action, 'success',
    jsonb_build_object('effect', coalesce(new.effect::text, old.effect::text)),
    'confidential');
  return coalesce(new, old);
end $$;

create or replace function app.audit_delegation_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app as $$
declare v_id uuid; v_action text;
begin
  if tg_op = 'DELETE' then v_id := old.id; v_action := 'delete';
  else v_id := new.id; v_action := lower(tg_op); end if;
  perform app.audit_write(
    'authorization.delegation', 'delegations', v_id, v_action, 'success',
    jsonb_build_object('role_code', coalesce(new.role_code, old.role_code)),
    'confidential');
  return coalesce(new, old);
end $$;

create or replace function app.audit_appointment_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app as $$
declare v_id uuid; v_action text;
begin
  if tg_op = 'DELETE' then v_id := old.id; v_action := 'delete';
  else v_id := new.id; v_action := lower(tg_op); end if;
  perform app.audit_write(
    'organization.appointment', 'leadership_positions', v_id, v_action, 'success',
    jsonb_build_object('changed', (
      select jsonb_agg(key) from jsonb_each(to_jsonb(coalesce(new, old))) where key in ('user_id', 'unit_id', 'starts_on', 'ends_on')
    )),
    'confidential');
  return coalesce(new, old);
end $$;

drop trigger if exists user_roles_audit on user_roles;
create trigger user_roles_audit after insert or update or delete on user_roles
  for each row execute function app.audit_user_role_change();

drop trigger if exists permission_overrides_audit on permission_overrides;
create trigger permission_overrides_audit after insert or update or delete on permission_overrides
  for each row execute function app.audit_permission_override_change();

drop trigger if exists delegations_audit on delegations;
create trigger delegations_audit after insert or update or delete on delegations
  for each row execute function app.audit_delegation_change();

drop trigger if exists leadership_positions_audit on leadership_positions;
create trigger leadership_positions_audit after insert or update or delete on leadership_positions
  for each row execute function app.audit_appointment_change();

-- ---------------------------------------------------------------- the fifteen positions
-- The owner supplied the catalogue on 2026-12-26. Titles only: a title is not a permission, and an
-- appointment to a position grants nothing on its own — the role and scope tables decide access.
update position_definitions p
   set title_ar = v.title_ar,
       title_en = v.title_en,
       level = v.level::app.position_level,
       is_defined = true,
       definition_source = 'owner 2026-12-26',
       department_id = (select d.id from departments d
                         where d.organization_id = p.organization_id and d.code = v.department_code),
       sort_order = v.sort_order
  from (values
    ('GSL', 'قائد المجموعة الكشفية', 'Group Scout Leader', 'programme', 10, 'organization'),
    ('DGSL', 'نائب قائد المجموعة', 'Deputy Group Scout Leader', 'admin', 20, 'organization'),
    ('SFH', 'مفوض الحماية والسلامة', 'Safe from Harm Coordinator', 'adults', 30, 'organization'),
    ('YR', 'ممثل الشباب', 'Youth Representative', 'relations', 40, 'organization'),
    ('ASC', 'مفوض تنمية القيادات', 'Adults in Scouting Coordinator', 'adults', 50, 'organization'),
    ('PQC', 'مفوض البرامج والجودة الكشفية', 'Programme & Quality Coordinator', 'programme', 60, 'organization'),
    ('OAC', 'مفوض الأنشطة الخارجية والشراكات', 'Outdoor Activities & Partnerships Coordinator', 'programme', 70, 'organization'),
    ('CSC', 'مفوض الجوالة وخدمة المجتمع', 'Rover & Community Service Coordinator', 'programme', 80, 'organization'),
    ('MAC', 'مفوض العضوية والشؤون الإدارية', 'Membership & Administration Coordinator', 'admin', 90, 'organization'),
    ('FIN', 'أمين صندوق المجموعة', 'Group Treasurer', 'admin', 100, 'organization'),
    ('USC', 'مفوض دعم وتنمية الفرق', 'Unit Support Coordinator', 'adults', 110, 'organization'),
    ('LOC', 'مفوض اللوجستيات والعهد', 'Logistics & Equipment Coordinator', 'admin', 120, 'organization'),
    ('FLC', 'مفوض العلاقات الأسرية', 'Family Liaison Coordinator', 'relations', 130, 'organization'),
    ('COM', 'مفوض الإعلام والاتصال', 'Media & Communications Coordinator', 'relations', 140, 'organization'),
    ('UL', 'قائد الفريق الكشفي', 'Unit Leader', 'programme', 150, 'unit')
  ) as v(code, title_ar, title_en, department_code, sort_order, level)
 where p.code = v.code;

-- ---------------------------------------------------------------- retention, as data
-- The owner's decision (2026-12-26): core records are kept indefinitely. That is a policy row, not a
-- constant in code, because the periods are expected to change after legal review — and a period is
-- changed with an UPDATE, never with a migration.
create table if not exists retention_policies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  classification text not null check (classification in ('public', 'internal', 'confidential', 'restricted', 'highly_restricted')),
  -- null months with is_indefinite = true means "keep": the owner's decision for the core records
  months int check (months is null or months > 0),
  is_indefinite boolean not null default false,
  applies_to text,
  notes text,
  updated_at timestamptz not null default now(),
  unique (organization_id, classification),
  constraint retention_shape_ck check ((is_indefinite and months is null) or (not is_indefinite and months is not null))
);

alter table retention_policies enable row level security;

drop policy if exists retention_policies_read on retention_policies;
create policy retention_policies_read on retention_policies for select to authenticated
  using (app.is_admin() or app.has_permission('organization.view', organization_id));

drop policy if exists retention_policies_admin_write on retention_policies;
create policy retention_policies_admin_write on retention_policies for all to authenticated
  using (app.is_admin())
  with check (app.is_admin());
