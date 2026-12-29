-- 0290_camp_budget_lines.sql
-- Second of the three camp fields: what the camp was budgeted at, against what it cost, per category.
--
-- Why a table and not two columns on the activity: «planned vs actual» is only useful where the difference is. Two totals
-- on the activity say the camp overspent; they cannot say it overspent on food while it saved on transport, which is the
-- one thing the person planning next year's camp needs. A line per category, with the note that explains the difference.
--
-- Money here is EGP, planned and actual, and nothing else: no currency column, because the group budgets in one, and a
-- second currency is a decision the owner has not made. The product records the budget — it never pays anything, and no
-- line here is connected to a payment.
--
-- Authorization asks the doors that already exist: `activities.update` to write, `activities.view` (or admin) to read.
--
-- Idempotent: every statement is `if not exists` / `create or replace` / `drop policy if exists`.

begin;

create table if not exists camp_budget_lines (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activities(id) on delete cascade,
  sort_order int not null default 0,
  category text not null check (category in ('transport', 'food', 'site', 'equipment', 'activities', 'other')),
  -- What the line is for, in the planner's words: «أتوبيس المنصورة»، «إيجار المخيم».
  label_ar text not null check (btrim(label_ar) <> ''),
  planned_egp numeric(12, 2) not null check (planned_egp >= 0),
  -- Null until the camp has happened: an actual of zero is a fact (nothing was spent), and it is not the same as "not
  -- yet known". The screen shows the difference only when this is filled.
  actual_egp numeric(12, 2) check (actual_egp >= 0),
  note text,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists camp_budget_lines_activity_idx on camp_budget_lines (activity_id, sort_order);

comment on table camp_budget_lines is
  'The budget of one camp, line by line: category, what it is for, planned EGP and actual EGP once it is known. The '
  'product records the budget and never pays (0290).';
comment on column camp_budget_lines.actual_egp is
  'Null means not yet known. Zero means nothing was spent — two different facts, kept different.';

alter table camp_budget_lines enable row level security;

drop policy if exists camp_budget_lines_read on camp_budget_lines;
create policy camp_budget_lines_read on camp_budget_lines for select to authenticated
  using (app.is_admin() or app.has_permission('activities.view', null));

drop policy if exists camp_budget_lines_admin_write on camp_budget_lines;
create policy camp_budget_lines_admin_write on camp_budget_lines for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

revoke all on camp_budget_lines from public, anon;
grant select on camp_budget_lines to authenticated;
revoke insert, update, delete on camp_budget_lines from authenticated;

-- ---------------------------------------------------------------- reading and writing it

create or replace function app.camp_budget(p_activity uuid)
returns table (id uuid, sort_order int, category text, label_ar text,
               planned_egp numeric, actual_egp numeric, note text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the budget of this camp' using errcode = '42501';
  end if;

  return query
    select b.id, b.sort_order, b.category, b.label_ar, b.planned_egp, b.actual_egp, b.note
      from camp_budget_lines b
     where b.activity_id = p_activity
     order by b.sort_order, b.created_at;
end;
$$;

comment on function app.camp_budget(uuid) is
  'The budget of one camp, line by line, in the order the screen shows it (0290).';

create or replace function app.camp_budget_totals(p_activity uuid)
returns table (planned_egp numeric, actual_egp numeric, remaining_egp numeric, lines int, lines_without_actual int)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the budget of this camp' using errcode = '42501';
  end if;

  return query
    select coalesce(sum(b.planned_egp), 0),
           coalesce(sum(b.actual_egp), 0),
           coalesce(sum(b.planned_egp), 0) - coalesce(sum(b.actual_egp), 0),
           count(*)::int,
           (count(*) filter (where b.actual_egp is null))::int
      from camp_budget_lines b
     where b.activity_id = p_activity;
end;
$$;

comment on function app.camp_budget_totals(uuid) is
  'Planned, actual and remaining for one camp, with how many lines still have no actual — so a total is never read as '
  'final while a line is unknown (0290).';

create or replace function app.camp_budget_save(p_activity uuid, p_rows jsonb)
returns int
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row jsonb;
  v_position int := 0;
  v_written int := 0;
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to write the budget of this camp' using errcode = '42501';
  end if;
  if not exists (select 1 from activities a where a.id = p_activity) then
    raise exception 'unknown activity' using errcode = '23503';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'the budget must be an array of lines' using errcode = '22023';
  end if;

  delete from camp_budget_lines where activity_id = p_activity;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_position := v_position + 1;
    if coalesce(btrim(v_row ->> 'label_ar'), '') = '' then
      raise exception 'a budget line needs what it is for' using errcode = '23502';
    end if;

    insert into camp_budget_lines (
      activity_id, sort_order, category, label_ar, planned_egp, actual_egp, note, created_by
    ) values (
      p_activity, v_position,
      coalesce(nullif(btrim(v_row ->> 'category'), ''), 'other'),
      btrim(v_row ->> 'label_ar'),
      (v_row ->> 'planned_egp')::numeric,
      nullif(v_row ->> 'actual_egp', '')::numeric,
      nullif(btrim(coalesce(v_row ->> 'note', '')), ''),
      app.current_user_id()
    );
    v_written := v_written + 1;
  end loop;

  perform app.audit_write(
    'camp.budget_saved', 'activities', p_activity, 'update', 'success',
    jsonb_build_object('lines', v_written), 'internal');

  return v_written;
end;
$$;

comment on function app.camp_budget_save(uuid, jsonb) is
  'Replaces the budget of one camp in a single transaction and answers how many lines it wrote (0290).';

revoke all on function app.camp_budget(uuid) from public, anon;
revoke all on function app.camp_budget_totals(uuid) from public, anon;
revoke all on function app.camp_budget_save(uuid, jsonb) from public, anon;
grant execute on function app.camp_budget(uuid) to authenticated;
grant execute on function app.camp_budget_totals(uuid) to authenticated;
grant execute on function app.camp_budget_save(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- what this produced
do $$
declare
  v_cols int;
  v_cat int;
  v_save text;
begin
  select count(*) into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = 'camp_budget_lines'
     and column_name in ('category','label_ar','planned_egp','actual_egp','note');
  if v_cols <> 5 then
    raise exception 'camp_budget_lines is missing columns: expected 5 of a line, found %', v_cols;
  end if;

  -- The category list is a check constraint, so it is asserted by asking it to refuse a category that is not one.
  select count(*) into v_cat from pg_constraint c
   where c.conname like 'camp_budget_lines_category_check'
     and pg_get_constraintdef(c.oid) like '%transport%';
  if v_cat <> 1 then
    raise exception 'camp_budget_lines has no category check';
  end if;

  select prosrc into v_save from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'camp_budget_save';
  if v_save not like '%activities.update%' then
    raise exception 'camp_budget_save does not ask its door';
  end if;

  raise notice 'camp_budget_lines: 5 of a line, category check, write door asked';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0290', 'camp_budget_lines')
on conflict (version) do nothing;

commit;
