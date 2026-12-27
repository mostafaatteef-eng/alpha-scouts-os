-- 0097_invoices_payments_receipts.sql — the invoice a member owes, the money that arrives against it, and the receipt
-- that is handed over. This is the module's ledger of incoming money, and M14 reads it.
--
-- Four invariants from `REQUIREMENTS.md` §M13 are built here as constraints and columns, not as screen behaviour:
--
--   * **A receipt number is unique and gapless per year.** `receipt_sequences` holds the next serial per year and is
--     locked (`for update`) while a payment is recorded, so two clerks recording at the same second cannot take the
--     same number or skip one. The unique index on (year, serial) is the backstop.
--   * **A payment cannot exceed the invoice balance** without an explicit credit note. `invoice_credits` is that note:
--     it carries an amount, a reason and an approver, and it reduces what is owed. A payment is refused when it is
--     larger than `total - credits - paid`.
--   * **A payment is never deleted.** It is reversed: `reversed_at`, `reversed_by` and `reversal_reason` are kept, the
--     row stays, the receipt stays, and the balance goes back up. There is no delete policy on any table here.
--   * **Money is `amount_minor bigint`, integer piastres, EGP.** The convention `0006` set and the owner confirmed on
--     2026-12-27 (DECISIONS.md).
--
-- What this module deliberately does not have: no payment gateway, no card data, no gateway tokens (owner's rule: the
-- system is a register, not a collector). A payment is a fact somebody recorded after receiving cash, a transfer or a
-- wallet transfer.

-- ---------------------------------------------------------------- the closed sets

do $$ begin
  create type app.invoice_kind as enum ('subscription', 'activity', 'inventory', 'other');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.invoice_state as enum ('issued', 'partly_paid', 'paid', 'void');
exception when duplicate_object then null; end $$;

do $$ begin
  create type app.payment_method as enum ('cash', 'transfer', 'wallet');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- the invoice

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  membership_year_id uuid not null references membership_years(id) on delete restrict,
  member_id uuid not null references members(id) on delete restrict,
  subscription_id uuid references member_subscriptions(id) on delete set null,
  serial integer not null check (serial > 0),
  kind app.invoice_kind not null default 'subscription',
  total_minor bigint not null check (total_minor > 0),
  issued_on date not null default ((now() at time zone 'Africa/Cairo')::date),
  due_on date not null,
  state app.invoice_state not null default 'issued',
  void_reason text,
  voided_by uuid references profiles(id),
  voided_at timestamptz,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (membership_year_id, serial),
  constraint invoices_void_ck check (state <> 'void' or (voided_at is not null and voided_by is not null
    and nullif(btrim(coalesce(void_reason, '')), '') is not null))
);

comment on table invoices is
  'One invoice per charge on a member. M13 issues subscription invoices; M09 (activity fees) and M16 (damage charges) create theirs through app.invoice_issue, so every debt in the system is one row here and one arrears query.';
comment on column invoices.serial is
  'Sequential within the membership year, taken under lock from invoice_sequences. The displayed number is built from the year code and this serial.';
comment on column invoices.state is
  'issued / partly_paid / paid are maintained by the payment functions; void keeps the row and its serial so the numbering stays gapless.';

create index if not exists invoices_member_idx on invoices (member_id, membership_year_id);
create index if not exists invoices_year_state_idx on invoices (membership_year_id, state, due_on);

-- The line items. One invoice can hold a subscription line, a discount line, and (later modules) an activity or a
-- damage line. The sum of the lines is the invoice total; `app.invoice_issue` writes them together, so the two cannot
-- drift.
create table if not exists invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete cascade,
  position smallint not null default 1 check (position > 0),
  description_ar text not null,
  amount_minor bigint not null check (amount_minor <> 0),
  discount_reason text,
  approved_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (invoice_id, position)
);

comment on column invoice_lines.amount_minor is
  'Signed: a discount line is negative. The sum of a non-void invoice''s lines equals invoices.total_minor, which app.invoice_issue writes in one transaction.';

-- ---------------------------------------------------------------- the sequences

create table if not exists invoice_sequences (
  membership_year_id uuid primary key references membership_years(id) on delete cascade,
  next_serial integer not null default 1 check (next_serial > 0)
);

create table if not exists receipt_sequences (
  membership_year_id uuid primary key references membership_years(id) on delete cascade,
  next_serial integer not null default 1 check (next_serial > 0)
);

comment on table receipt_sequences is
  'The next receipt serial per year. Locked while a payment is recorded, which is what makes the numbering gapless: a serial is only ever handed out with a receipt that is written in the same transaction.';

-- ---------------------------------------------------------------- the credit note

create table if not exists invoice_credits (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  reason text not null,
  approved_by uuid not null references profiles(id),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  constraint invoice_credits_reason_ck check (nullif(btrim(reason), '') is not null)
);

comment on table invoice_credits is
  'An explicit reduction of what an invoice asks for: a scholarship, a correction, a waived fee. It is the only way a payment may exceed the original total, which is the rule REQUIREMENTS.md §M13 states.';

create index if not exists invoice_credits_invoice_idx on invoice_credits (invoice_id);

-- ---------------------------------------------------------------- the payment

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  invoice_id uuid not null references invoices(id) on delete restrict,
  membership_year_id uuid not null references membership_years(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  method app.payment_method not null,
  reference text,
  received_on date not null default ((now() at time zone 'Africa/Cairo')::date),
  received_by uuid references profiles(id),
  recorded_by uuid references profiles(id),
  recorded_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid references profiles(id),
  reversal_reason text,
  constraint payments_reversal_ck check (reversed_at is null
    or (reversed_by is not null and nullif(btrim(coalesce(reversal_reason, '')), '') is not null))
);

comment on table payments is
  'Money that actually arrived, recorded by a named person. Never deleted: a wrong payment is reversed with a reason, and both rows stay. `received_on` is the day the money arrived; `recorded_at` is when somebody typed it.';
comment on column payments.reference is
  'The transfer or wallet reference the payer can point at. Free text because the three methods carry different reference shapes.';

create index if not exists payments_invoice_idx on payments (invoice_id, recorded_at desc);
create index if not exists payments_year_idx on payments (membership_year_id, received_on);
create index if not exists payments_open_idx on payments (membership_year_id) where reversed_at is null;

-- ---------------------------------------------------------------- the receipt

create table if not exists receipts (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null unique references payments(id) on delete restrict,
  membership_year_id uuid not null references membership_years(id) on delete restrict,
  serial integer not null check (serial > 0),
  issued_at timestamptz not null default now(),
  issued_by uuid references profiles(id),
  unique (membership_year_id, serial)
);

comment on table receipts is
  'A numbered receipt per payment, gapless within its year. A reversed payment keeps its receipt: the number was handed to a person, and a numbering with a hole in it is a numbering nobody can audit.';

-- ---------------------------------------------------------------- updated rows

drop trigger if exists invoices_touch on invoices;
create trigger invoices_touch before update on invoices
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- who may read
-- Staff reads only, and **no write policy anywhere in this file**: an invoice, a payment or a receipt is written by a
-- function in 0098 that asks `finance.*` on the server. A direct REST write is refused by the absence of a policy,
-- which is the backend authorization rule 14 asks for. There is no delete policy on any of these tables either: a
-- financial row is reversed, never removed.

alter table invoices enable row level security;
alter table invoice_lines enable row level security;
alter table invoice_credits enable row level security;
alter table payments enable row level security;
alter table receipts enable row level security;
alter table invoice_sequences enable row level security;
alter table receipt_sequences enable row level security;

drop policy if exists invoices_read on invoices;
create policy invoices_read on invoices for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null)
         or app.has_permission('finance.create', null) or app.has_permission('finance.update', null));

drop policy if exists invoice_lines_read on invoice_lines;
create policy invoice_lines_read on invoice_lines for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null)
         or app.has_permission('finance.create', null) or app.has_permission('finance.update', null));

drop policy if exists invoice_credits_read on invoice_credits;
create policy invoice_credits_read on invoice_credits for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null));

drop policy if exists payments_read on payments;
create policy payments_read on payments for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null)
         or app.has_permission('finance.create', null) or app.has_permission('finance.update', null));

drop policy if exists receipts_read on receipts;
create policy receipts_read on receipts for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null)
         or app.has_permission('finance.create', null) or app.has_permission('finance.update', null));

-- The two sequence tables are read by nobody in the browser: the functions own them. The policy exists because a table
-- without any policy is a table whose intent is unclear, and `verify-schema` fails on it — the answer is "the
-- administrator, and only through the functions", which is exactly what these two say.
drop policy if exists invoice_sequences_admin on invoice_sequences;
create policy invoice_sequences_admin on invoice_sequences for select to authenticated using (app.is_admin());

drop policy if exists receipt_sequences_admin on receipt_sequences;
create policy receipt_sequences_admin on receipt_sequences for select to authenticated using (app.is_admin());

-- Money that arrived is never deleted, not even by the administrator: it is reversed (0098) and both rows stay. `0010`
-- granted `authenticated` full privileges on the tables that existed then; these are newer, so the grant is stated
-- here and it is **select only**. A direct REST insert, update or delete is refused by the privilege itself.
grant select on invoices, invoice_lines, invoice_credits, payments, receipts to authenticated;
revoke insert, update, delete on invoices, invoice_lines, invoice_credits, payments, receipts from authenticated;
