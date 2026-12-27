-- 0133_expenses.sql — M14, the purchase itself.
--
-- One row per purchase: how much, when, under which heading, from which shop, who paid, and what it was for. That is
-- the whole of it. There is no payment here and no revenue here:
--   * **no payment** — nothing in this system collects money, so a "paid" flag on an expense would describe a
--     transaction that never happened inside it. The expense is the record of a purchase that already happened;
--   * **no revenue** — income belongs to M13 (fees and subscriptions), which is being built alongside this module. A
--     revenue table here would be a second source for the same number, and the two would disagree in the first month.
--     The screen that shows budget against actual shows **spending only**, and says so.
--
-- Money is **integer piastres** (`amount_minor bigint`), the convention `0006_finance.sql`, `ARCHITECTURE.md` and
-- `REQUIREMENTS.md` all set: EGP amounts are stored as whole piastres, never as a decimal and never as a float. A float
-- that has been added up four hundred times is a total that does not equal its own lines, and two conventions for money
-- in one system is the defect this module exists to avoid. The arithmetic that matters (the actual per heading, the
-- variance) is done once, in SQL, in 0134 — never in a screen.
--
-- A financial record is removed with a **soft delete**: `deleted_at` takes the row out of every total and every list,
-- and the row itself stays, because "we spent 4,000 and then it turned out not to be ours" is a fact about the ledger.
--
-- The receipt picture is **not** in this module. Private document storage is B-04 in `BLOCKERS.md` and is not
-- provisioned; a column that holds a path to a bucket that does not exist is a control that looks real and stores
-- nothing. The column arrives with the storage, not before it.

create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  category_id uuid not null references expense_categories(id) on delete restrict,
  supplier_id uuid references suppliers(id) on delete restrict,
  reference text,
  description text not null check (btrim(description) <> ''),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'EGP' check (currency = 'EGP'),
  spent_on date not null,
  spent_by uuid references profiles(id),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references profiles(id)
);

comment on table expenses is
  'M14: one purchase. No payment, no revenue — money in belongs to M13. The amount is EGP piastres as a bigint, the convention 0006 set; never a float, never a decimal.';
comment on column expenses.spent_by is
  'Who paid. The person recording the expense, which is who spends in this system (the leader running the unit).';
comment on column expenses.deleted_at is
  'Soft delete: the row leaves every list and every total, and stays as a fact of the ledger.';

create index if not exists expenses_org_period_idx on expenses (organization_id, spent_on desc)
  where deleted_at is null;
create index if not exists expenses_category_idx on expenses (category_id, spent_on desc)
  where deleted_at is null;
create index if not exists expenses_supplier_idx on expenses (supplier_id)
  where supplier_id is not null and deleted_at is null;

drop trigger if exists expenses_touch on expenses;
create trigger expenses_touch before update on expenses
  for each row execute function app.touch_updated_at();

alter table expenses enable row level security;
revoke all on expenses from anon, authenticated;
grant select on expenses to authenticated;

drop policy if exists expenses_read on expenses;
create policy expenses_read on expenses for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null));

-- ---------------------------------------------------------------- reading

/**
 * The purchases of a period, newest first, with the heading and the shop already named.
 *
 * The names are joined here, not on the screen: a list that carries ids and looks the names up one by one is a list
 * that renders a row with a blank heading the first time a category is archived.
 */
create or replace function app.finance_expenses(
  p_organization uuid,
  p_from date,
  p_to date,
  p_category uuid default null,
  p_supplier uuid default null,
  p_include_deleted boolean default false,
  p_limit integer default 500
)
returns table (
  expense_id uuid, category_id uuid, category_name_ar text, category_name_en text,
  supplier_id uuid, supplier_name_ar text, reference text, description text,
  amount_minor bigint, currency text, spent_on date, spent_by_name text,
  is_deleted boolean, created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 2000);
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)) then
    raise exception 'not allowed to read the expenses' using errcode = '42501';
  end if;
  if p_from is null or p_to is null then
    perform app.save_problem('period_required');
  end if;
  if p_from > p_to then
    perform app.save_problem('period_reversed', jsonb_build_object('from', p_from::text, 'to', p_to::text));
  end if;

  return query
  select e.id, e.category_id, c.name_ar, c.name_en,
         e.supplier_id, s.name_ar, e.reference, e.description,
         e.amount_minor, e.currency, e.spent_on, p.full_name_ar,
         (e.deleted_at is not null), e.created_at
  from expenses e
  join expense_categories c on c.id = e.category_id
  left join suppliers s on s.id = e.supplier_id
  left join profiles p on p.id = e.spent_by
  where e.organization_id = p_organization
    and e.spent_on between p_from and p_to
    and (p_category is null or e.category_id = p_category)
    and (p_supplier is null or e.supplier_id = p_supplier)
    and (coalesce(p_include_deleted, false) or e.deleted_at is null)
  order by e.spent_on desc, e.created_at desc
  limit v_limit;
end $$;

revoke all on function app.finance_expenses(uuid, date, date, uuid, uuid, boolean, integer) from public;
grant execute on function app.finance_expenses(uuid, date, date, uuid, uuid, boolean, integer) to authenticated;

create or replace function public.finance_expenses(
  p_organization uuid,
  p_from date,
  p_to date,
  p_category uuid default null,
  p_supplier uuid default null,
  p_include_deleted boolean default false,
  p_limit integer default 500
)
returns table (
  expense_id uuid, category_id uuid, category_name_ar text, category_name_en text,
  supplier_id uuid, supplier_name_ar text, reference text, description text,
  amount_minor bigint, currency text, spent_on date, spent_by_name text,
  is_deleted boolean, created_at timestamptz
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.finance_expenses(p_organization, p_from, p_to, p_category, p_supplier, p_include_deleted, p_limit)
$$;

revoke all on function public.finance_expenses(uuid, date, date, uuid, uuid, boolean, integer) from public, anon;
grant execute on function public.finance_expenses(uuid, date, date, uuid, uuid, boolean, integer) to authenticated;

/** One purchase, as the form starts from it. */
create or replace function app.finance_expense(p_expense uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_body jsonb;
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)) then
    raise exception 'not allowed to read an expense' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'expense_id', e.id, 'category_id', e.category_id, 'supplier_id', e.supplier_id,
    'reference', e.reference, 'description', e.description,
    'amount_minor', e.amount_minor::text, 'currency', e.currency,
    'spent_on', to_char(e.spent_on, 'YYYY-MM-DD'),
    'spent_by_name', p.full_name_ar, 'is_deleted', (e.deleted_at is not null)
  )
  into v_body
  from expenses e
  left join profiles p on p.id = e.spent_by
  where e.id = p_expense;

  if v_body is null then
    perform app.save_problem('expense_not_found', jsonb_build_object('expense', p_expense));
  end if;
  return v_body;
end $$;

revoke all on function app.finance_expense(uuid) from public;
grant execute on function app.finance_expense(uuid) to authenticated;

create or replace function public.finance_expense(p_expense uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_expense(p_expense)
$$;

revoke all on function public.finance_expense(uuid) from public, anon;
grant execute on function public.finance_expense(uuid) to authenticated;

-- ---------------------------------------------------------------- writing

/**
 * Records a purchase, or corrects one.
 *
 * The heading is checked to exist in this organisation and to be in use: an expense filed under a retired heading is
 * money nobody will ever find again, because the heading is not in any report's list. The shop is optional and is
 * checked the same way when it is given.
 *
 * The date is refused in the future. A purchase dated tomorrow is a typing mistake, and one that reaches the ledger
 * makes "what did we spend this month" answer a question about a month that has not happened.
 */
create or replace function app.finance_expense_save(
  p_organization uuid,
  p_expense jsonb,
  p_expense_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_category uuid;
  v_supplier uuid;
  v_reference text;
  v_description text;
  v_amount_text text;
  v_amount bigint;
  v_spent_on date;
  v_row expenses%rowtype;
  v_category_row expense_categories%rowtype;
  v_created boolean := false;
begin
  if p_expense is null or coalesce(jsonb_typeof(p_expense), 'missing') <> 'object' then
    perform app.save_problem('expense_missing');
  end if;

  if p_expense_id is null then
    if not (app.is_admin() or app.has_permission('finance.create', null)) then
      raise exception 'not allowed to record an expense' using errcode = '42501';
    end if;
  else
    if not (app.is_admin() or app.has_permission('finance.update', null)) then
      raise exception 'not allowed to correct an expense' using errcode = '42501';
    end if;
    select * into v_row from expenses e where e.id = p_expense_id and e.organization_id = p_organization;
    if not found then
      perform app.save_problem('expense_not_found', jsonb_build_object('expense', p_expense_id));
    end if;
    -- A removed expense is restored before it is edited. Editing a row nobody can see is how a deleted record quietly
    -- comes back into a total without anybody deciding to put it back.
    if v_row.deleted_at is not null then
      perform app.save_problem('expense_deleted', jsonb_build_object('expense', p_expense_id));
    end if;
  end if;

  begin
    v_category := nullif(btrim(coalesce(p_expense ->> 'category_id', '')), '')::uuid;
  exception when others then
    perform app.save_problem('category_required');
  end;
  if v_category is null then perform app.save_problem('category_required'); end if;

  select * into v_category_row from expense_categories c
   where c.id = v_category and c.organization_id = p_organization;
  if not found then
    perform app.save_problem('category_not_found', jsonb_build_object('category', v_category));
  end if;
  if v_category_row.is_archived then
    perform app.save_problem('category_archived', jsonb_build_object('category', v_category_row.name_ar));
  end if;

  begin
    v_supplier := nullif(btrim(coalesce(p_expense ->> 'supplier_id', '')), '')::uuid;
  exception when others then
    perform app.save_problem('supplier_not_found', jsonb_build_object('supplier', p_expense ->> 'supplier_id'));
  end;
  if v_supplier is not null then
    if not exists (
      select 1 from suppliers s
      where s.id = v_supplier and s.organization_id = p_organization and not s.is_archived
    ) then
      perform app.save_problem('supplier_not_found', jsonb_build_object('supplier', v_supplier));
    end if;
  end if;

  v_description := btrim(coalesce(p_expense ->> 'description', ''));
  v_reference := nullif(btrim(coalesce(p_expense ->> 'reference', '')), '');
  if v_description = '' then perform app.save_problem('description_required'); end if;

  -- The amount arrives as **whole piastres**, and it is checked for shape before it is cast: a comma, a decimal point
  -- or an empty box is a refusal with a code rather than a cast error the screen cannot translate. The screen turns
  -- what the person typed in pounds into piastres with string arithmetic, so no float is involved at either end.
  v_amount_text := btrim(coalesce(p_expense ->> 'amount_minor', ''));
  if v_amount_text = '' then perform app.save_problem('amount_required'); end if;
  if v_amount_text !~ '^[0-9]{1,12}$' then
    perform app.save_problem('amount_invalid', jsonb_build_object('value', v_amount_text));
  end if;
  v_amount := v_amount_text::bigint;
  if v_amount <= 0 then
    perform app.save_problem('amount_positive', jsonb_build_object('value', v_amount_text));
  end if;

  begin
    v_spent_on := nullif(btrim(coalesce(p_expense ->> 'spent_on', '')), '')::date;
  exception when others then
    perform app.save_problem('date_invalid', jsonb_build_object('value', coalesce(p_expense ->> 'spent_on', '')));
  end;
  if v_spent_on is null then perform app.save_problem('date_required'); end if;
  if v_spent_on > current_date then
    perform app.save_problem('date_in_future', jsonb_build_object('date', v_spent_on::text));
  end if;

  if p_expense_id is null then
    insert into expenses (organization_id, category_id, supplier_id, reference, description,
                          amount_minor, currency, spent_on, spent_by, created_by)
    values (p_organization, v_category, v_supplier, v_reference, v_description,
            v_amount, 'EGP', v_spent_on, app.current_user_id(), app.current_user_id())
    returning * into v_row;
    v_created := true;
  else
    update expenses e set
      category_id = v_category, supplier_id = v_supplier, reference = v_reference,
      description = v_description, amount_minor = v_amount, spent_on = v_spent_on
    where e.id = p_expense_id
    returning * into v_row;
  end if;

  perform app.audit_write(
    case when v_created then 'finance.expense_recorded' else 'finance.expense_corrected' end,
    'expenses', v_row.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'category', v_category_row.code,
                       'amount_minor', v_row.amount_minor::text, 'currency', v_row.currency,
                       'spent_on', v_row.spent_on::text),
    'internal');

  return jsonb_build_object('expense_id', v_row.id, 'created', v_created,
                            'amount_minor', v_row.amount_minor::text);
end $$;

revoke all on function app.finance_expense_save(uuid, jsonb, uuid) from public;
grant execute on function app.finance_expense_save(uuid, jsonb, uuid) to authenticated;

create or replace function public.finance_expense_save(p_organization uuid, p_expense jsonb, p_expense_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_expense_save(p_organization, p_expense, p_expense_id)
$$;

revoke all on function public.finance_expense_save(uuid, jsonb, uuid) from public, anon;
grant execute on function public.finance_expense_save(uuid, jsonb, uuid) to authenticated;

/**
 * Removes a purchase from the totals, or puts it back.
 *
 * `deleted_at` is the whole mechanism: every read and every sum in this module filters on it, so a removed row is
 * gone from the screen and from the variance at the same instant, and the row is still there for whoever asks why last
 * month's figure changed.
 */
create or replace function app.finance_expense_delete(p_expense uuid, p_deleted boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row expenses%rowtype;
  v_deleted boolean := coalesce(p_deleted, true);
begin
  if not (app.is_admin() or app.has_permission('finance.update', null) or app.has_permission('finance.manage', null)) then
    raise exception 'not allowed to remove an expense' using errcode = '42501';
  end if;

  select * into v_row from expenses e where e.id = p_expense for update;
  if not found then
    perform app.save_problem('expense_not_found', jsonb_build_object('expense', p_expense));
  end if;

  update expenses e
     set deleted_at = case when v_deleted then now() else null end,
         deleted_by = case when v_deleted then app.current_user_id() else null end
   where e.id = p_expense;

  perform app.audit_write(
    case when v_deleted then 'finance.expense_removed' else 'finance.expense_restored' end,
    'expenses', p_expense, case when v_deleted then 'delete' else 'update' end, 'success',
    jsonb_build_object('amount_minor', v_row.amount_minor::text, 'spent_on', v_row.spent_on::text),
    'internal');

  return jsonb_build_object('expense_id', p_expense, 'is_deleted', v_deleted);
end $$;

revoke all on function app.finance_expense_delete(uuid, boolean) from public;
grant execute on function app.finance_expense_delete(uuid, boolean) to authenticated;

create or replace function public.finance_expense_delete(p_expense uuid, p_deleted boolean default true)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_expense_delete(p_expense, p_deleted)
$$;

revoke all on function public.finance_expense_delete(uuid, boolean) from public, anon;
grant execute on function public.finance_expense_delete(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- retiring a heading, or a shop
--
-- A heading that has purchases behind it cannot be retired, and the refusal says how many: retiring it would leave
-- those purchases under a heading that is no longer on any form, and the totals per heading would then quietly lose
-- them. A heading nobody has used is retired freely. The same rule, and the same reason, for a shop.

create or replace function app.finance_category_archive(p_category uuid, p_archived boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row expense_categories%rowtype;
  v_archived boolean := coalesce(p_archived, true);
  v_used integer;
begin
  if not (app.is_admin() or app.has_permission('finance.update', null) or app.has_permission('finance.manage', null)) then
    raise exception 'not allowed to retire an expense heading' using errcode = '42501';
  end if;

  select * into v_row from expense_categories c where c.id = p_category for update;
  if not found then
    perform app.save_problem('category_not_found', jsonb_build_object('category', p_category));
  end if;

  if v_archived then
    select count(*)::int into v_used from expenses e
     where e.category_id = p_category and e.deleted_at is null;
    if v_used > 0 then
      perform app.save_problem('category_in_use', jsonb_build_object('category', v_row.name_ar));
    end if;
  end if;

  update expense_categories c
     set is_archived = v_archived,
         archived_at = case when v_archived then now() else null end
   where c.id = p_category;

  perform app.audit_write(
    case when v_archived then 'finance.category_archived' else 'finance.category_restored' end,
    'expense_categories', p_category, 'update', 'success',
    jsonb_build_object('code', v_row.code), 'internal');

  return jsonb_build_object('category_id', p_category, 'is_archived', v_archived);
end $$;

revoke all on function app.finance_category_archive(uuid, boolean) from public;
grant execute on function app.finance_category_archive(uuid, boolean) to authenticated;

create or replace function public.finance_category_archive(p_category uuid, p_archived boolean default true)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_category_archive(p_category, p_archived)
$$;

revoke all on function public.finance_category_archive(uuid, boolean) from public, anon;
grant execute on function public.finance_category_archive(uuid, boolean) to authenticated;

create or replace function app.finance_supplier_archive(p_supplier uuid, p_archived boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row suppliers%rowtype;
  v_archived boolean := coalesce(p_archived, true);
  v_used integer;
begin
  if not (app.is_admin() or app.has_permission('finance.update', null) or app.has_permission('finance.manage', null)) then
    raise exception 'not allowed to retire a supplier' using errcode = '42501';
  end if;

  select * into v_row from suppliers s where s.id = p_supplier for update;
  if not found then
    perform app.save_problem('supplier_not_found', jsonb_build_object('supplier', p_supplier));
  end if;

  if v_archived then
    select count(*)::int into v_used from expenses e
     where e.supplier_id = p_supplier and e.deleted_at is null;
    if v_used > 0 then
      perform app.save_problem('supplier_in_use', jsonb_build_object('supplier', v_row.name_ar));
    end if;
  end if;

  update suppliers s
     set is_archived = v_archived,
         archived_at = case when v_archived then now() else null end
   where s.id = p_supplier;

  perform app.audit_write(
    case when v_archived then 'finance.supplier_archived' else 'finance.supplier_restored' end,
    'suppliers', p_supplier, 'update', 'success',
    jsonb_build_object('code', v_row.code), 'internal');

  return jsonb_build_object('supplier_id', p_supplier, 'is_archived', v_archived);
end $$;

revoke all on function app.finance_supplier_archive(uuid, boolean) from public;
grant execute on function app.finance_supplier_archive(uuid, boolean) to authenticated;

create or replace function public.finance_supplier_archive(p_supplier uuid, p_archived boolean default true)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_supplier_archive(p_supplier, p_archived)
$$;

revoke all on function public.finance_supplier_archive(uuid, boolean) from public, anon;
grant execute on function public.finance_supplier_archive(uuid, boolean) to authenticated;
