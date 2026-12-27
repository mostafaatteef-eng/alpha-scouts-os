-- 0127_activity_cancellation.sql — M08: an activity that is called off, and the money that was paid for it.
--
-- The activity lifecycle has had a `cancelled` state since 0001 and a configurable workflow since 0052, and neither
-- of them ever did anything: a move to `cancelled` changed one column, left every registration standing, left every
-- activity fee owed or paid as it was, and told nobody. The owner's sentence is the requirement — «الفلوس المدفوعة
-- على نشاط ملغي مش بتترجع» — money paid on a cancelled activity is not returned. This file and 0128 make the
-- cancellation a transaction with a record, not a status flag.
--
-- What this file adds, and why each piece is a column or a table rather than a sentence in a screen:
--
--   * **Why, when and by whom.** A cancelled activity with no reason is an activity somebody will ask about. The
--     three columns are written in the same statement that changes the status (0128), and the constraint refuses a
--     row that says `cancelled` without them. The constraint is `not valid`: activities cancelled before this
--     migration have no recorded reason, and inventing one would be a lie in the audit trail. It is enforced from
--     the first write after the migration and it is validated by `verify-schema` on a fresh database, where it holds
--     for every row.
--   * **The fee charged for an activity is a row that points at the invoice.** M13 owns the ledger (`invoices`,
--     `payments`, `receipts`), and this module must not grow a second one. `activity_fee_charges` is the link: one
--     row per member per activity, holding the invoice that was issued for it. The money itself stays where M13 put
--     it, so the arrears report, the receipts and the balance all keep one source.
--   * **Release is a state, not a deletion.** A released charge keeps its row, its invoice and its amount; it records
--     when it was released, by whom and why. Deleting the link would make "what did this cancellation cost us" a
--     question with no answer.

-- ---------------------------------------------------------------- why it was cancelled

alter table activities add column if not exists cancelled_at timestamptz;
alter table activities add column if not exists cancelled_by uuid references profiles(id);
alter table activities add column if not exists cancellation_reason text;

comment on column activities.cancellation_reason is
  'M08: the operator''s own words for calling the activity off. Required by activities_cancelled_ck for every row cancelled after 0127.';
comment on column activities.cancelled_by is
  'M08: who called it off. The audit row carries the same fact; the column is what the screen reads without a second query.';

alter table activities drop constraint if exists activities_cancelled_ck;
alter table activities add constraint activities_cancelled_ck check (
  status <> 'cancelled'
  or (cancelled_at is not null and cancelled_by is not null
      and nullif(btrim(coalesce(cancellation_reason, '')), '') is not null)
) not valid;

-- ---------------------------------------------------------------- the fee charged for an activity

create table if not exists activity_fee_charges (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  activity_id uuid not null references activities(id) on delete restrict,
  member_id uuid not null references members(id) on delete restrict,
  invoice_id uuid not null unique references invoices(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  state text not null default 'charged' check (state in ('charged', 'released')),
  charged_at timestamptz not null default now(),
  charged_by uuid references profiles(id),
  released_at timestamptz,
  released_by uuid references profiles(id),
  release_reason text,
  unique (activity_id, member_id),
  constraint activity_fee_released_ck check (
    state <> 'released'
    or (released_at is not null and nullif(btrim(coalesce(release_reason, '')), '') is not null)
  )
);

comment on table activity_fee_charges is
  'M08/M13: the participation fee charged to one member for one activity, and the invoice that asks for it. The money lives in invoices/payments/receipts; this table is the link that lets a cancellation find every fee it must release.';
comment on column activity_fee_charges.amount_minor is
  'Integer piastres, copied from the invoice total at charge time. The invoice is the source of what is owed; this copy is what the cancellation reports as released.';
comment on column activity_fee_charges.state is
  'charged while the fee stands; released once the activity is cancelled and the invoice voided (and any payment reversed). Never deleted.';

create index if not exists activity_fee_charges_activity_idx on activity_fee_charges (activity_id, state);
create index if not exists activity_fee_charges_member_idx on activity_fee_charges (member_id);

-- ---------------------------------------------------------------- who may read

alter table activity_fee_charges enable row level security;

-- Staff only, and read only: the row is written by the functions in 0128, which ask `activities.update` and
-- `finance.approve` themselves. There is no insert, update or delete policy and no such grant, so a direct REST write
-- is refused by the privilege itself — rule 14.
drop policy if exists activity_fee_charges_read on activity_fee_charges;
create policy activity_fee_charges_read on activity_fee_charges for select to authenticated
  using (app.is_admin()
         or app.has_permission('activities.view', null) or app.has_permission('activities.update', null)
         or app.has_permission('finance.view', null));

grant select on activity_fee_charges to authenticated;
revoke insert, update, delete on activity_fee_charges from authenticated;
