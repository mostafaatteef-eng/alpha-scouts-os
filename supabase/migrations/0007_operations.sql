-- 0007_operations.sql — inventory, safeguarding, tasks/RACI, evaluations, notifications, reports

create table inventory_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text,
  unit_of_measure text not null default 'piece',
  quantity_on_hand numeric(10,2) not null default 0 check (quantity_on_hand >= 0),
  reorder_level numeric(10,2) not null default 0 check (reorder_level >= 0),
  unique (organization_id, code)
);

create table inventory_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references inventory_items(id) on delete cascade,
  delta numeric(10,2) not null check (delta <> 0),
  reason text not null,
  actor_id uuid references profiles(id),
  created_at timestamptz not null default now()
);

create index inventory_movements_item_idx on inventory_movements (item_id, created_at desc);

create table safeguarding_incidents (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references members(id) on delete set null,
  activity_id uuid references activities(id) on delete set null,
  severity app.incident_severity not null,
  description text not null,
  action_taken text,
  reported_by uuid references profiles(id),
  occurred_at timestamptz not null,
  guardian_notified_at timestamptz,
  created_at timestamptz not null default now()
);

create index incidents_severity_idx on safeguarding_incidents (severity, occurred_at desc);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  title_ar text not null,
  title_en text,
  description text,
  status app.task_status not null default 'todo',
  priority app.task_priority not null default 'normal',
  due_on date,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table task_assignments (
  task_id uuid not null references tasks(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  raci app.raci not null default 'responsible',
  primary key (task_id, user_id)
);

create table leadership_evaluations (
  id uuid primary key default gen_random_uuid(),
  leader_user_id uuid not null references profiles(id) on delete cascade,
  evaluator_user_id uuid not null references profiles(id) on delete cascade,
  period text not null,
  scores jsonb not null default '{}'::jsonb,
  notes text,
  status app.evaluation_status not null default 'draft',
  created_at timestamptz not null default now(),
  constraint eval_not_self check (leader_user_id <> evaluator_user_id),
  unique (leader_user_id, evaluator_user_id, period)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_user_idx on notifications (user_id, read_at);

create table reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text,
  definition jsonb not null default '{}'::jsonb,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (organization_id, code)
);

create trigger tasks_touch before update on tasks
  for each row execute function app.touch_updated_at();
