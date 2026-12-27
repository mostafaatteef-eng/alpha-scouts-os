-- 0096_membership_years_and_plans.sql — the year, the plans the administration defines, and the subscription each
-- member carries for that year.
--
-- M13 owns every table that money comes **in** through. The shapes here are the ones `ARCHITECTURE.md` already names,
-- with the one correction the owner made on 2026-12-27: **money is `amount_minor bigint`, integer piastres, never
-- numeric and never float** — the convention `0006_finance.sql` and `REQUIREMENTS.md` already use. A second money
-- convention in one system is the defect, so M13 follows the older one and `DECISIONS.md` records the rule.
--
-- Three facts this file makes structural rather than conventional:
--
--   * **A year scopes a subscription.** `REQUIREMENTS.md` §M13: an annual subscription per membership year. So a plan
--     belongs to a year (a price is a fact about a year, and raising it next year must not rewrite last year's
--     invoices), and a member has at most **one** subscription per year — a unique constraint, not a screen rule.
--   * **The plan price is a snapshot on the subscription.** `list_amount_minor`, `discount_minor` and `amount_minor`
--     are copied onto the member's row when the subscription is created. Changing a plan's price later changes the
--     plan, never the member's agreed amount.
--   * **A discount has a name and an approver.** `REQUIREMENTS.md` §M13 asks for discounts/scholarships *with reason
--     and approver*; the check constraint refuses a discount without both, so a reduced amount can never arrive with
--     no answer to "who decided this".
--
-- Writes do not go through the browser: RLS gives staff a read policy and no write policy at all, and every write is a
-- `security definer` function in 0098 that asks `finance.*` on the server (AGENTS.md §4.3, rule 14).

-- ---------------------------------------------------------------- the closed sets

do $$ begin
  create type app.subscription_state as enum ('active', 'cancelled', 'waived');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- the year

create table if not exists membership_years (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null,
  starts_on date not null,
  ends_on date not null,
  is_current boolean not null default false,
  notes text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code),
  constraint membership_years_dates_ck check (ends_on > starts_on)
);

comment on table membership_years is
  'The academic/scout year. Subscriptions, invoices and receipts all belong to one, so "what is owed this year" is a fact about the year and not about today.';
comment on column membership_years.is_current is
  'The year a screen opens on. At most one per organisation (partial unique index below).';

-- One current year per organisation, enforced by the database: two "current" years is two answers to every total.
create unique index if not exists membership_years_one_current_idx
  on membership_years (organization_id) where is_current;

-- ---------------------------------------------------------------- the plans

create table if not exists subscription_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  membership_year_id uuid not null references membership_years(id) on delete restrict,
  code text not null,
  name_ar text not null,
  name_en text,
  stage_id uuid references scout_stages(id) on delete set null,
  list_amount_minor bigint not null check (list_amount_minor >= 0),
  currency char(3) not null default 'EGP',
  instalments_allowed smallint not null default 1,
  due_on date not null,
  notes text,
  is_active boolean not null default true,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (organization_id, membership_year_id, code),
  constraint subscription_plans_currency_ck check (currency = 'EGP'),
  constraint subscription_plans_instalments_ck check (instalments_allowed between 1 and 12),
  constraint subscription_plans_code_ck check (code ~ '^[A-Za-z0-9_-]{2,32}$')
);

comment on table subscription_plans is
  'A kind of subscription with a fee, for one membership year. The amount is in piastres (amount_minor), the currency is fixed to EGP.';
comment on column subscription_plans.list_amount_minor is
  'The plan price in piastres at the moment it is defined. A member''s subscription snapshots this value, so changing it later never rewrites an agreed amount.';
comment on column subscription_plans.instalments_allowed is
  'How many payments the plan may be settled in. Informational for the payment screen; the invoice is what limits a payment.';

create index if not exists subscription_plans_year_idx on subscription_plans (membership_year_id, is_active);

-- ---------------------------------------------------------------- the member's subscription

create table if not exists member_subscriptions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members(id) on delete restrict,
  membership_year_id uuid not null references membership_years(id) on delete restrict,
  plan_id uuid not null references subscription_plans(id) on delete restrict,
  unit_id uuid references units(id) on delete set null,
  list_amount_minor bigint not null check (list_amount_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  amount_minor bigint not null check (amount_minor >= 0),
  discount_reason text,
  approved_by uuid references profiles(id),
  state app.subscription_state not null default 'active',
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (member_id, membership_year_id),
  constraint member_subscriptions_net_ck check (amount_minor = list_amount_minor - discount_minor),
  constraint member_subscriptions_discount_ck
    check (discount_minor = 0 or (nullif(btrim(coalesce(discount_reason, '')), '') is not null and approved_by is not null))
);

comment on table member_subscriptions is
  'What one member owes for one membership year: the plan price snapshot, any discount with its reason and approver, and the net amount. One row per member per year.';
comment on column member_subscriptions.unit_id is
  'The member''s unit when the subscription was created. Arrears per stage are computed from this, so a member who moves in March does not move last term''s debt with them.';
comment on column member_subscriptions.amount_minor is
  'Net amount due in piastres = list_amount_minor - discount_minor. The check constraint keeps the three columns consistent, so no screen has to.';

create index if not exists member_subscriptions_year_idx on member_subscriptions (membership_year_id, state);
create index if not exists member_subscriptions_unit_idx on member_subscriptions (unit_id);
create index if not exists member_subscriptions_plan_idx on member_subscriptions (plan_id);

-- ---------------------------------------------------------------- updated_at, one trigger function

drop trigger if exists membership_years_touch on membership_years;
create trigger membership_years_touch before update on membership_years
  for each row execute function app.touch_updated_at();

drop trigger if exists subscription_plans_touch on subscription_plans;
create trigger subscription_plans_touch before update on subscription_plans
  for each row execute function app.touch_updated_at();

drop trigger if exists member_subscriptions_touch on member_subscriptions;
create trigger member_subscriptions_touch before update on member_subscriptions
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- who may read
-- Reads are staff reads: the finance area, and the administrator. There is **no** write policy on any of these tables —
-- every write is a function in 0098 that asks the permission itself (rule 14). A direct REST insert is refused by the
-- absence of a policy, not by a screen.

alter table membership_years enable row level security;
alter table subscription_plans enable row level security;
alter table member_subscriptions enable row level security;

drop policy if exists membership_years_read on membership_years;
create policy membership_years_read on membership_years for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null)
         or app.has_permission('finance.create', null) or app.has_permission('finance.update', null));

drop policy if exists subscription_plans_read on subscription_plans;
create policy subscription_plans_read on subscription_plans for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null)
         or app.has_permission('finance.create', null) or app.has_permission('finance.update', null));

drop policy if exists member_subscriptions_read on member_subscriptions;
create policy member_subscriptions_read on member_subscriptions for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null)
         or app.has_permission('finance.create', null) or app.has_permission('finance.update', null));

-- Nothing in this file may be written from the browser. `0010` granted `authenticated` full table privileges on the
-- tables that existed when it ran; these three are newer, so the grant is stated here and it is **select only** — a
-- direct REST insert is refused by the privilege, not by a screen. Every write is a function in 0098.
grant select on membership_years, subscription_plans, member_subscriptions to authenticated;
revoke insert, update, delete on membership_years, subscription_plans, member_subscriptions from authenticated;
