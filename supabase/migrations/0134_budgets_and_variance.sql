-- 0134_budgets_and_variance.sql — M14, what was planned against what was spent.
--
-- `budgets` arrived in 0006 in the abstract: a `category` typed as text, `amount_minor` as bigint, a `fiscal_year`, an
-- `activity_id`, and a status nothing ever set. No screen, no function and no fixture has ever written a row — the
-- module was "schema only" in `IMPLEMENTATION_STATUS.md` — so this file reshapes the table into the thing the module
-- needs rather than leaving a second budget table beside it. One table, one definition of "planned".
--
-- What changes and why:
--   * `category text` becomes `category_id uuid` referencing the headings in 0132. A text column here is the exact
--     defect this project already paid for: two screens, two spellings, and a total that matches neither.
--   * `amount_minor bigint` (piastres) **stays**, and it stays the unit every amount in this module is written in:
--     integer piastres, the convention 0006 set and `ARCHITECTURE.md` and `REQUIREMENTS.md` state. The column keeps its
--     name, its type and its meaning; only what it is attached to changes.
--   * `fiscal_year` becomes a real `period_start`/`period_end`, because "the year" is not the period anybody plans in.
--     **A period is one calendar month**: the save refuses anything else, so a planned figure is always comparable with
--     the spending of the same month, and no pro-rata arithmetic is invented to make a year fit a month.
--   * `status`, `approved_by`, `approved_at` and `activity_id` are dropped. Nothing in the product reads them, and a
--     column that no screen sets is a column that answers "draft" to every question for ever. Budget approval is a
--     decision the organisation has not made; when it makes it, it arrives as its own migration with its own chain.
--
-- The guard at the top is deliberate: if any environment holds a budget row written by hand, this file stops instead of
-- dropping the columns that hold it. A reshape that loses a number is worse than a deploy that stops.
--
-- The variance is computed **here and only here**. The screen shows what this function returns; it never subtracts two
-- numbers of its own. And a heading with no plan is not a plan of zero: `planned_minor` comes back null, the screen
-- says «مش معروف», and the total of what was planned is reported apart from the total of what was spent against
-- headings nobody planned for.

do $$
begin
  if exists (select 1 from budgets) then
    raise exception using
      message = '0134: budgets holds rows and cannot be reshaped without a decision',
      detail = 'Move them into expense_categories and periods by hand, then re-run.';
  end if;
end $$;

-- ---------------------------------------------------------------- the shape

alter table budgets add column if not exists category_id uuid references expense_categories(id) on delete restrict;
alter table budgets add column if not exists period_start date;
alter table budgets add column if not exists period_end date;
alter table budgets add column if not exists note text;
alter table budgets add column if not exists created_by uuid references profiles(id);
alter table budgets add column if not exists updated_at timestamptz not null default now();

alter table budgets drop column if exists status;
alter table budgets drop column if exists approved_by;
alter table budgets drop column if exists approved_at;
alter table budgets drop column if exists activity_id;
alter table budgets drop column if exists fiscal_year;
alter table budgets drop column if exists category;

alter table budgets alter column category_id set not null;
alter table budgets alter column period_start set not null;
alter table budgets alter column period_end set not null;

alter table budgets add constraint budgets_period_ck check (period_start <= period_end);
alter table budgets add constraint budgets_period_month_ck
  check (period_start = date_trunc('month', period_start)::date
         and period_end = (date_trunc('month', period_start) + interval '1 month - 1 day')::date);
alter table budgets add constraint budgets_one_per_month unique (organization_id, category_id, period_start);

comment on table budgets is
  'M14: a planned amount per expense heading per calendar month. Reshaped from 0006 by 0134; 0006 was never written.';
comment on column budgets.amount_minor is
  'EGP piastres, bigint — 0006''s convention. Zero is a decision to spend nothing; no row at all is "not planned", and the screen says so.';

create index if not exists budgets_period_idx on budgets (organization_id, period_start);

drop trigger if exists budgets_touch on budgets;
create trigger budgets_touch before update on budgets
  for each row execute function app.touch_updated_at();

-- One write path. 0009 let the `finance` role write this table directly, which is a second way into the ledger that
-- never passes the checks below. Reading stays as 0009 left it; writing goes through `app.finance_budget_save`.
drop policy if exists budgets_write on budgets;
revoke insert, update, delete on budgets from authenticated;

-- ---------------------------------------------------------------- writing a plan

/**
 * Sets the planned amount of one heading for one month.
 *
 * The same heading and the same month is the same plan, so a second save corrects the first instead of adding a second
 * line that the variance would then count twice. Zero is a real plan (we decided to spend nothing); an empty box is
 * not, and it is refused rather than read as zero.
 */
create or replace function app.finance_budget_save(
  p_organization uuid,
  p_category uuid,
  p_period_start date,
  p_amount_minor text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_category expense_categories%rowtype;
  v_month_start date;
  v_month_end date;
  v_amount_text text := btrim(coalesce(p_amount_minor, ''));
  v_amount bigint;
  v_row budgets%rowtype;
  v_created boolean := false;
begin
  if not (app.is_admin() or app.has_permission('finance.manage', null) or app.has_permission('finance.approve', null)) then
    raise exception 'not allowed to plan spending' using errcode = '42501';
  end if;

  if p_category is null then perform app.save_problem('category_required'); end if;

  select * into v_category from expense_categories c
   where c.id = p_category and c.organization_id = p_organization;
  if not found then
    perform app.save_problem('category_not_found', jsonb_build_object('category', p_category));
  end if;
  if v_category.is_archived then
    perform app.save_problem('category_archived', jsonb_build_object('category', v_category.name_ar));
  end if;

  if p_period_start is null then perform app.save_problem('period_required'); end if;
  -- A period is one calendar month, whatever day was handed in: the first of that month, to its last day.
  v_month_start := date_trunc('month', p_period_start)::date;
  v_month_end := (date_trunc('month', p_period_start) + interval '1 month - 1 day')::date;

  if v_amount_text = '' then perform app.save_problem('amount_required'); end if;
  if v_amount_text !~ '^[0-9]{1,12}$' then
    perform app.save_problem('amount_invalid', jsonb_build_object('value', v_amount_text));
  end if;
  v_amount := v_amount_text::bigint;

  select * into v_row from budgets b
   where b.organization_id = p_organization and b.category_id = p_category and b.period_start = v_month_start
   for update;

  if found then
    update budgets b
       set amount_minor = v_amount,
           note = nullif(btrim(coalesce(p_note, '')), '')
     where b.id = v_row.id
    returning * into v_row;
  else
    insert into budgets (organization_id, category_id, period_start, period_end, amount_minor, note, created_by)
    values (p_organization, p_category, v_month_start, v_month_end, v_amount,
            nullif(btrim(coalesce(p_note, '')), ''), app.current_user_id())
    returning * into v_row;
    v_created := true;
  end if;

  perform app.audit_write(
    case when v_created then 'finance.budget_planned' else 'finance.budget_corrected' end,
    'budgets', v_row.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'category', v_category.code,
                       'period_start', v_row.period_start::text,
                       'amount_minor', v_row.amount_minor::text),
    'internal');

  return jsonb_build_object('budget_id', v_row.id, 'created', v_created,
                            'period_start', v_row.period_start::text,
                            'period_end', v_row.period_end::text,
                            'amount_minor', v_row.amount_minor::text);
end $$;

revoke all on function app.finance_budget_save(uuid, uuid, date, text, text) from public;
grant execute on function app.finance_budget_save(uuid, uuid, date, text, text) to authenticated;

create or replace function public.finance_budget_save(
  p_organization uuid, p_category uuid, p_period_start date, p_amount_minor text, p_note text default null
)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_budget_save(p_organization, p_category, p_period_start, p_amount_minor, p_note)
$$;

revoke all on function public.finance_budget_save(uuid, uuid, date, text, text) from public, anon;
grant execute on function public.finance_budget_save(uuid, uuid, date, text, text) to authenticated;

-- ---------------------------------------------------------------- plan against actual

/**
 * One period's plan against its spending, heading by heading, with the arithmetic done once.
 *
 * A heading appears when it has a plan in the period **or** spending in it. The two absences mean different things and
 * are kept apart:
 *   * **no plan** — `planned_minor` is null, and so is the variance. The screen says «مش معروف»; printing 0 would say
 *     "we planned to spend nothing here", which is a different statement and usually a false one;
 *   * **no spending** — `actual_amount` is a real `0`, because the period was read and there is nothing in it.
 *
 * The totals keep the same distinction: `planned_minor` sums the headings that have a plan, `actual_budgeted_minor`
 * sums the spending under those same headings, and `unbudgeted_amount` is what was spent under headings with no plan.
 * Adding the last into the variance would blame the plan for money it never covered.
 *
 * `months_in_range` and `months_planned` say whether the plan covers the whole period: a quarter with one month
 * planned is a quarter whose variance means nothing yet, and the screen can say so instead of showing a number.
 */
create or replace function app.finance_budget_period(
  p_organization uuid,
  p_from date,
  p_to date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_lines jsonb;
  v_planned bigint;
  v_actual_budgeted bigint;
  v_actual_total bigint;
  v_months_in_range integer;
  v_months_planned integer;
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)) then
    raise exception 'not allowed to read the budget' using errcode = '42501';
  end if;
  if p_from is null or p_to is null then
    perform app.save_problem('period_required');
  end if;
  if p_from > p_to then
    perform app.save_problem('period_reversed', jsonb_build_object('from', p_from::text, 'to', p_to::text));
  end if;

  with planned as (
    select b.category_id, sum(b.amount_minor)::bigint as planned_minor
    from budgets b
    where b.organization_id = p_organization
      and b.period_start >= p_from and b.period_end <= p_to
    group by b.category_id
  ),
  actual as (
    select e.category_id,
           sum(e.amount_minor)::bigint as actual_minor,
           count(*)::integer as expense_count
    from expenses e
    where e.organization_id = p_organization
      and e.deleted_at is null
      and e.spent_on between p_from and p_to
    group by e.category_id
  ),
  lines as (
    select c.id, c.name_ar, c.name_en, c.is_archived, p.planned_minor,
           coalesce(a.actual_minor, 0::bigint) as actual_minor,
           coalesce(a.expense_count, 0) as expense_count
    from expense_categories c
    left join planned p on p.category_id = c.id
    left join actual a on a.category_id = c.id
    where c.organization_id = p_organization
      and (p.planned_minor is not null or a.category_id is not null)
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'category_id', r.id,
      'name_ar', r.name_ar,
      'name_en', r.name_en,
      'is_archived', r.is_archived,
      'planned_minor', case when r.planned_minor is null then null else r.planned_minor::text end,
      'actual_minor', r.actual_minor::text,
      'variance_minor', case when r.planned_minor is null then null
                              else (r.planned_minor - r.actual_minor)::text end,
      'expense_count', r.expense_count
    ) order by r.name_ar), '[]'::jsonb),
    coalesce(sum(r.planned_minor), 0)::bigint,
    coalesce(sum(case when r.planned_minor is null then 0 else r.actual_minor end), 0)::bigint,
    coalesce(sum(r.actual_minor), 0)::bigint
  into v_lines, v_planned, v_actual_budgeted, v_actual_total
  from lines r;

  select count(*)::int into v_months_in_range
  from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') m;

  select count(distinct b.period_start)::int into v_months_planned
  from budgets b
  where b.organization_id = p_organization
    and b.period_start >= p_from and b.period_end <= p_to;

  return jsonb_build_object(
    'from', p_from::text,
    'to', p_to::text,
    'lines', v_lines,
    'totals', jsonb_build_object(
      'planned_minor', v_planned::text,
      'actual_budgeted_minor', v_actual_budgeted::text,
      'variance_minor', (v_planned - v_actual_budgeted)::text,
      'actual_minor', v_actual_total::text,
      'unbudgeted_minor', (v_actual_total - v_actual_budgeted)::text
    ),
    'months_in_range', v_months_in_range,
    'months_planned', v_months_planned
  );
end $$;

revoke all on function app.finance_budget_period(uuid, date, date) from public;
grant execute on function app.finance_budget_period(uuid, date, date) to authenticated;

create or replace function public.finance_budget_period(p_organization uuid, p_from date, p_to date)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_budget_period(p_organization, p_from, p_to)
$$;

revoke all on function public.finance_budget_period(uuid, date, date) from public, anon;
grant execute on function public.finance_budget_period(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------- one period's spending, for the header
--
-- The expenses screen needs the total of what it is showing, and the budget screen needs the same number for the same
-- month. One function answers both, so the two screens cannot print two different totals for one month.

create or replace function app.finance_spending_total(p_organization uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_total bigint;
  v_count integer;
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)) then
    raise exception 'not allowed to read the expenses' using errcode = '42501';
  end if;
  if p_from is null or p_to is null then
    perform app.save_problem('period_required');
  end if;

  select coalesce(sum(e.amount_minor), 0)::bigint, count(*)::integer
  into v_total, v_count
  from expenses e
  where e.organization_id = p_organization
    and e.deleted_at is null
    and e.spent_on between p_from and p_to;

  return jsonb_build_object('from', p_from::text, 'to', p_to::text,
                            'amount_minor', v_total::text, 'expense_count', v_count);
end $$;

revoke all on function app.finance_spending_total(uuid, date, date) from public;
grant execute on function app.finance_spending_total(uuid, date, date) to authenticated;

create or replace function public.finance_spending_total(p_organization uuid, p_from date, p_to date)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_spending_total(p_organization, p_from, p_to)
$$;

revoke all on function public.finance_spending_total(uuid, date, date) from public, anon;
grant execute on function public.finance_spending_total(uuid, date, date) to authenticated;
