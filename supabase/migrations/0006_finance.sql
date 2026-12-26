-- 0006_finance.sql — accounts, budgets, transactions (amounts in integer piastres)

create table financial_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text,
  kind app.account_kind not null,
  is_active boolean not null default true,
  unique (organization_id, code)
);

create table budgets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  activity_id uuid references activities(id) on delete set null,
  fiscal_year smallint not null check (fiscal_year between 2020 and 2100),
  category text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  status app.budget_status not null default 'draft',
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create table transactions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references financial_accounts(id) on delete restrict,
  direction app.ledger_direction not null,
  amount_minor bigint not null check (amount_minor > 0),
  category text not null,
  description text,
  occurred_on date not null default current_date,
  member_id uuid references members(id) on delete set null,
  activity_id uuid references activities(id) on delete set null,
  reference text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  reversed_by uuid references transactions(id) on delete restrict,
  constraint transactions_no_self_reverse check (reversed_by is null or reversed_by <> id)
);

create index transactions_account_idx on transactions (account_id, occurred_on desc);
create index transactions_member_idx on transactions (member_id) where member_id is not null;
