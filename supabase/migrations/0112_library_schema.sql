-- 0112_library_schema.sql — M16, the library and the equipment store: things that come back.
--
-- M15 counts what is consumed: a uniform issued is a uniform gone, and the balance is the sum of the movements. This
-- module is the other half of the store, and its unit is not a quantity but **one physical thing**: a tent, a book, a
-- projector. So it gets its own tables instead of a flag on `inventory_items`, because the questions are different in
-- kind, not in degree:
--
--   * `inventory_items` asks "how many are left" — a number that only ever falls;
--   * `library_items` asks "where is it, and who has it" — one row per copy, and the answer is a loan.
--
-- Four rules shape the schema, and each one is enforced here rather than in a screen:
--
--   1. **An item cannot be lent twice.** A partial unique index on `library_loans (item_id) where returned_at is null`
--      makes the second loan impossible, whatever writes it — the function, a REST call, a future importer. A check in
--      the lend screen would be a second opinion, and the two opinions disagree the first time two people press at once.
--   2. **Overdue is derived, never stored.** `due_on` is a date; "overdue" is `returned_at is null and due_on < today
--      in Cairo`. A stored flag goes stale at midnight and nobody notices, and a boolean that means "late" cannot say
--      how late. `app.library_overdue_days` is the one definition of the arithmetic.
--   3. **A loan is history.** The item, the member, the day it went out and who handed it over are written once. A
--      correction is a return and a new loan, with both rows still readable.
--   4. **A refusal is a code and its parameters**, never a sentence (`app.save_problem`, 0059); the Arabic lives in the
--      locales under `library.problem.*`.
--
-- No money lives here. A damaged or lost item is recorded as a condition, and any charge for it belongs to M13's
-- ledger and its approval chain — neither of which exists yet. Writing a `charge` column now would be a number nobody
-- can post anywhere, which is the kind of surface this project forbids.

-- ---------------------------------------------------------------- the closed sets

do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                  where n.nspname = 'app' and t.typname = 'library_kind') then
    create type app.library_kind as enum ('tool', 'book', 'device');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                  where n.nspname = 'app' and t.typname = 'library_condition') then
    create type app.library_condition as enum ('good', 'damaged', 'lost');
  end if;
end $$;

comment on type app.library_kind is
  'What is lent: أدوات (tool), كتب (book), أجهزة (device). The words are the interface''s, the codes are these.';
comment on type app.library_condition is
  'The state an item came back in. good: as it left. damaged / lost: the item''s condition changed, and a charge is M13''s decision, not this module''s.';

-- ---------------------------------------------------------------- the item: one row, one physical thing

create table if not exists library_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null,
  name_ar text not null,
  name_en text,
  kind app.library_kind not null default 'book',
  note text,
  is_archived boolean not null default false,
  archived_at timestamptz,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint library_items_code_format_ck check (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  constraint library_items_name_ar_ck check (btrim(name_ar) <> '')
);

comment on table library_items is
  'One row per physical copy. Two copies of the same book are two rows with two codes: a loan names a copy, and "which copy is late" has to be answerable.';
comment on column library_items.is_archived is
  'Retired from the shelf. Its loans stay, and an item on loan cannot be archived (the function refuses it).';

-- The code is the label on the spine, and it is unique inside the organisation. Case is normalised to upper in the
-- function, so the index does not need a second expression.
create unique index if not exists library_items_code_uq on library_items (organization_id, code);
create index if not exists library_items_org_idx on library_items (organization_id, is_archived, kind);

drop trigger if exists library_items_touch on library_items;
create trigger library_items_touch before update on library_items
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- the loan: who has it, and until when

create table if not exists library_loans (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references library_items(id) on delete restrict,
  member_id uuid not null references members(id) on delete restrict,
  lent_on date not null default ((now() at time zone 'Africa/Cairo')::date),
  due_on date not null,
  returned_at timestamptz,
  return_condition app.library_condition,
  lent_by uuid references profiles(id),
  received_by uuid references profiles(id),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint library_loans_due_ck check (due_on >= lent_on),
  -- A return is a moment and a condition together, or neither: a row that says "returned" without saying how it came
  -- back is a row nobody can act on, and a condition on an item still out is a statement about nothing.
  constraint library_loans_return_ck check (
    (returned_at is null and return_condition is null)
    or (returned_at is not null and return_condition is not null)
  ),
  constraint library_loans_returned_after_ck check (
    returned_at is null or (returned_at at time zone 'Africa/Cairo')::date >= lent_on
  )
);

comment on table library_loans is
  'One row per loan. The open loan of an item is the one with returned_at null, and there can be only one (the index below).';
comment on column library_loans.due_on is
  'The day it is due back, as a Cairo date. "Overdue" is computed from it (app.library_overdue_days), never stored.';

-- The rule the module exists for, written where no writer can go around it.
create unique index if not exists library_loans_one_open_per_item
  on library_loans (item_id) where returned_at is null;

create index if not exists library_loans_member_idx on library_loans (member_id, returned_at);
create index if not exists library_loans_open_due_idx on library_loans (due_on) where returned_at is null;

drop trigger if exists library_loans_touch on library_loans;
create trigger library_loans_touch before update on library_loans
  for each row execute function app.touch_updated_at();

/**
 * A loan's identity is written once.
 *
 * Which copy, to whom, on what day, by whose hand: changing any of them turns a loan into a different loan that
 * happens to share a row with the old one, and the history of both is lost. A wrong member is corrected by returning
 * the item and lending it again, which leaves two rows that each say what happened.
 *
 * A loan is never deleted either. The row is the record that the item left the shelf.
 */
create or replace function app.library_loan_history_guard()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = '42501', message = 'loan_immutable';
  end if;

  if new.item_id is distinct from old.item_id
     or new.member_id is distinct from old.member_id
     or new.lent_on is distinct from old.lent_on
     or new.lent_by is distinct from old.lent_by then
    raise exception using errcode = '42501', message = 'loan_identity_immutable';
  end if;

  return new;
end $$;

revoke all on function app.library_loan_history_guard() from public;

drop trigger if exists library_loans_history on library_loans;
create trigger library_loans_history before update or delete on library_loans
  for each row execute function app.library_loan_history_guard();

-- ---------------------------------------------------------------- overdue, defined once

/**
 * How many days late a loan is, or null when it is not late.
 *
 * `returned_at` decides which question is being asked: an item that came back was never late *now*, whatever its due
 * date says, and one still out is late from the day after it was due. `p_today` is passed in so a check and a screen
 * can ask about the same day, and so the database test can ask about any day without moving the clock.
 */
create or replace function app.library_overdue_days(p_due_on date, p_returned_at timestamptz, p_today date default null)
returns integer
language sql
stable
as $$
  select case
    when p_due_on is null then null
    when p_returned_at is not null then null
    else greatest((coalesce(p_today, (now() at time zone 'Africa/Cairo')::date) - p_due_on), 0)
  end
$$;

comment on function app.library_overdue_days(date, timestamptz, date) is
  'Days late, or null. The one place "overdue" is computed: the list, the item row and the database checks all call it.';

-- ---------------------------------------------------------------- who may read the shelf
--
-- Writes go through the functions in 0113, which ask the permission again with the expression they enforce. The table
-- grants no write privilege at all: a client that talks to the table directly cannot add a loan behind the rules.

alter table library_items enable row level security;
alter table library_loans enable row level security;

revoke all on library_items from anon, authenticated;
revoke all on library_loans from anon, authenticated;
grant select on library_items to authenticated;
grant select on library_loans to authenticated;

drop policy if exists library_items_read on library_items;
create policy library_items_read on library_items
  for select to authenticated
  using (app.is_admin() or app.has_permission('inventory.view', null));

-- A loan is visible with the shelf it belongs to: the same question, asked through the item's organisation.
drop policy if exists library_loans_read on library_loans;
create policy library_loans_read on library_loans
  for select to authenticated
  using (
    app.is_admin()
    or (app.has_permission('inventory.view', null)
        and exists (select 1 from library_items i where i.id = library_loans.item_id))
  );
