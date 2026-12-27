-- 0132_finance_categories_and_suppliers.sql — M14, the words a purchase is written in.
--
-- 0006 created the money tables in the abstract (`financial_accounts`, `transactions`, `budgets`), and nothing in the
-- product has ever read or written one of them. M14 is the part of the money that a leader actually does: a purchase
-- happens, somebody pays for it, and it has to be filed under a heading and against a shop.
--
-- The heading is **data, not a convention**: `expense_categories` is a table the organisation names itself, with a
-- stable code beside it. That is the lesson this project paid for on 2026-12-27 — two screens, two conventions, and
-- thirty-eight members standing behind a counter that said zero. A category typed as free text on one screen and
-- matched by a literal on another is the same defect one module along, so there is no free-text category anywhere in
-- this module, and `expenses.category_id` is a foreign key, not a word.
--
-- Two rules the rest of the module inherits from this file:
--   * **A refusal is a code and its parameters**, never a sentence: the interface writes the sentence
--     (`finance.problem.<code>`), through `app.save_problem` from 0059. A wording change is an edit in the locales.
--   * **Nothing here is deleted.** A category or a supplier that has been used is archived: it leaves the working
--     lists, and every expense filed against it still says what it said.

-- ---------------------------------------------------------------- the headings

create table if not exists expense_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9][a-z0-9-]{1,29}$'),
  name_ar text not null check (btrim(name_ar) <> ''),
  name_en text,
  sort_order integer not null default 0,
  is_archived boolean not null default false,
  archived_at timestamptz,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code)
);

comment on table expense_categories is
  'M14: the headings an expense is filed under (بنود المصروف). Data the organisation names, never a literal in code.';
comment on column expense_categories.code is
  'A stable key for reports and for data that arrives from outside. It never changes once written; the name does.';

create index if not exists expense_categories_org_idx on expense_categories (organization_id, is_archived, sort_order);

drop trigger if exists expense_categories_touch on expense_categories;
create trigger expense_categories_touch before update on expense_categories
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- the shops

create table if not exists suppliers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9][a-z0-9-]{1,29}$'),
  name_ar text not null check (btrim(name_ar) <> ''),
  name_en text,
  phone text,
  contact_name text,
  notes text,
  is_archived boolean not null default false,
  archived_at timestamptz,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code)
);

comment on table suppliers is
  'M14: who the money was paid to. A supplier is optional on an expense — a taxi receipt has no shop behind it.';

create index if not exists suppliers_org_idx on suppliers (organization_id, is_archived, name_ar);

drop trigger if exists suppliers_touch on suppliers;
create trigger suppliers_touch before update on suppliers
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- who may read them
--
-- Writes never come through these policies: every write in this module is a `security definer` function that asks the
-- same question again. The policies are what stops a direct table read from another client, which is the second line
-- rule 14 asks for.

alter table expense_categories enable row level security;
revoke all on expense_categories from anon, authenticated;
grant select on expense_categories to authenticated;

drop policy if exists expense_categories_read on expense_categories;
create policy expense_categories_read on expense_categories for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null));

alter table suppliers enable row level security;
revoke all on suppliers from anon, authenticated;
grant select on suppliers to authenticated;

drop policy if exists suppliers_read on suppliers;
create policy suppliers_read on suppliers for select to authenticated
  using (app.is_admin() or app.has_permission('finance.view', null));

-- ---------------------------------------------------------------- reading the headings

/**
 * The headings of one organisation, in the order the organisation put them in.
 *
 * Archived rows are left out unless asked for: a retired heading is not a choice on a form, and a form that offers it
 * invites a purchase filed under something nobody reports on any more.
 */
create or replace function app.finance_categories(
  p_organization uuid,
  p_include_archived boolean default false
)
returns table (category_id uuid, code text, name_ar text, name_en text, sort_order integer, is_archived boolean)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)) then
    raise exception 'not allowed to read the expense headings' using errcode = '42501';
  end if;

  return query
  select c.id, c.code, c.name_ar, c.name_en, c.sort_order, c.is_archived
  from expense_categories c
  where c.organization_id = p_organization
    and (coalesce(p_include_archived, false) or not c.is_archived)
  order by c.sort_order, c.name_ar;
end $$;

revoke all on function app.finance_categories(uuid, boolean) from public;
grant execute on function app.finance_categories(uuid, boolean) to authenticated;

create or replace function public.finance_categories(p_organization uuid, p_include_archived boolean default false)
returns table (category_id uuid, code text, name_ar text, name_en text, sort_order integer, is_archived boolean)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.finance_categories(p_organization, p_include_archived)
$$;

revoke all on function public.finance_categories(uuid, boolean) from public, anon;
grant execute on function public.finance_categories(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- writing a heading

/**
 * Adds a heading, or renames one.
 *
 * The code is the identity and the name is the label, so the code is checked for shape and uniqueness and the name is
 * only checked for being there. Changing a code is refused once the heading exists: reports, exports and anything
 * arriving from outside refer to it, and a code that moves makes yesterday's report describe a heading that is not
 * there any more. Renaming is how a heading is corrected.
 */
create or replace function app.finance_category_save(
  p_organization uuid,
  p_category jsonb,
  p_category_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_code text;
  v_name_ar text;
  v_name_en text;
  v_sort integer;
  v_row expense_categories%rowtype;
  v_created boolean := false;
begin
  if p_category is null or coalesce(jsonb_typeof(p_category), 'missing') <> 'object' then
    perform app.save_problem('category_missing');
  end if;

  if p_category_id is null then
    if not (app.is_admin() or app.has_permission('finance.create', null)) then
      raise exception 'not allowed to add an expense heading' using errcode = '42501';
    end if;
  else
    if not (app.is_admin() or app.has_permission('finance.update', null)) then
      raise exception 'not allowed to edit an expense heading' using errcode = '42501';
    end if;
    select * into v_row from expense_categories c
     where c.id = p_category_id and c.organization_id = p_organization;
    if not found then
      perform app.save_problem('category_not_found', jsonb_build_object('category', p_category_id));
    end if;
  end if;

  v_code := lower(btrim(coalesce(p_category ->> 'code', '')));
  v_name_ar := btrim(coalesce(p_category ->> 'name_ar', ''));
  v_name_en := nullif(btrim(coalesce(p_category ->> 'name_en', '')), '');
  v_sort := coalesce(nullif(btrim(coalesce(p_category ->> 'sort_order', '')), '')::integer, 0);

  if v_code = '' then perform app.save_problem('code_required'); end if;
  if v_code !~ '^[a-z0-9][a-z0-9-]{1,29}$' then
    perform app.save_problem('code_format', jsonb_build_object('code', v_code));
  end if;
  if v_name_ar = '' then perform app.save_problem('name_required'); end if;

  if p_category_id is not null and v_code <> v_row.code then
    perform app.save_problem('code_fixed', jsonb_build_object('code', v_row.code));
  end if;

  if exists (
    select 1 from expense_categories c
    where c.organization_id = p_organization and c.code = v_code and c.id is distinct from p_category_id
  ) then
    perform app.save_problem('code_taken', jsonb_build_object('code', v_code));
  end if;

  if p_category_id is null then
    insert into expense_categories (organization_id, code, name_ar, name_en, sort_order, created_by)
    values (p_organization, v_code, v_name_ar, v_name_en, v_sort, app.current_user_id())
    returning * into v_row;
    v_created := true;
  else
    update expense_categories c
       set name_ar = v_name_ar, name_en = v_name_en, sort_order = v_sort
     where c.id = p_category_id
    returning * into v_row;
  end if;

  perform app.audit_write(
    case when v_created then 'finance.category_created' else 'finance.category_updated' end,
    'expense_categories', v_row.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'code', v_row.code, 'name_ar', v_row.name_ar),
    'internal');

  return jsonb_build_object('category_id', v_row.id, 'code', v_row.code, 'created', v_created);
end $$;

revoke all on function app.finance_category_save(uuid, jsonb, uuid) from public;
grant execute on function app.finance_category_save(uuid, jsonb, uuid) to authenticated;

create or replace function public.finance_category_save(p_organization uuid, p_category jsonb, p_category_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_category_save(p_organization, p_category, p_category_id)
$$;

revoke all on function public.finance_category_save(uuid, jsonb, uuid) from public, anon;
grant execute on function public.finance_category_save(uuid, jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------- reading the shops

create or replace function app.finance_suppliers(
  p_organization uuid,
  p_include_archived boolean default false,
  p_query text default null,
  p_limit integer default 100
)
returns table (
  supplier_id uuid, code text, name_ar text, name_en text, phone text, contact_name text,
  notes text, is_archived boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_limit integer := greatest(coalesce(p_limit, 100), 1);
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)) then
    raise exception 'not allowed to read the suppliers' using errcode = '42501';
  end if;

  return query
  select s.id, s.code, s.name_ar, s.name_en, s.phone, s.contact_name, s.notes, s.is_archived
  from suppliers s
  where s.organization_id = p_organization
    and (coalesce(p_include_archived, false) or not s.is_archived)
    and (v_query is null or s.name_ar ilike '%' || v_query || '%'
         or coalesce(s.name_en, '') ilike '%' || v_query || '%'
         or s.code ilike '%' || v_query || '%'
         or coalesce(s.phone, '') ilike '%' || v_query || '%')
  order by s.is_archived, s.name_ar
  limit v_limit;
end $$;

revoke all on function app.finance_suppliers(uuid, boolean, text, integer) from public;
grant execute on function app.finance_suppliers(uuid, boolean, text, integer) to authenticated;

create or replace function public.finance_suppliers(
  p_organization uuid,
  p_include_archived boolean default false,
  p_query text default null,
  p_limit integer default 100
)
returns table (
  supplier_id uuid, code text, name_ar text, name_en text, phone text, contact_name text,
  notes text, is_archived boolean
)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.finance_suppliers(p_organization, p_include_archived, p_query, p_limit)
$$;

revoke all on function public.finance_suppliers(uuid, boolean, text, integer) from public, anon;
grant execute on function public.finance_suppliers(uuid, boolean, text, integer) to authenticated;

-- ---------------------------------------------------------------- writing a shop

create or replace function app.finance_supplier_save(
  p_organization uuid,
  p_supplier jsonb,
  p_supplier_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_code text;
  v_name_ar text;
  v_name_en text;
  v_phone text;
  v_contact text;
  v_notes text;
  v_row suppliers%rowtype;
  v_created boolean := false;
begin
  if p_supplier is null or coalesce(jsonb_typeof(p_supplier), 'missing') <> 'object' then
    perform app.save_problem('supplier_missing');
  end if;

  if p_supplier_id is null then
    if not (app.is_admin() or app.has_permission('finance.create', null)) then
      raise exception 'not allowed to add a supplier' using errcode = '42501';
    end if;
  else
    if not (app.is_admin() or app.has_permission('finance.update', null)) then
      raise exception 'not allowed to edit a supplier' using errcode = '42501';
    end if;
    select * into v_row from suppliers s
     where s.id = p_supplier_id and s.organization_id = p_organization;
    if not found then
      perform app.save_problem('supplier_not_found', jsonb_build_object('supplier', p_supplier_id));
    end if;
  end if;

  v_code := lower(btrim(coalesce(p_supplier ->> 'code', '')));
  v_name_ar := btrim(coalesce(p_supplier ->> 'name_ar', ''));
  v_name_en := nullif(btrim(coalesce(p_supplier ->> 'name_en', '')), '');
  v_phone := nullif(btrim(coalesce(p_supplier ->> 'phone', '')), '');
  v_contact := nullif(btrim(coalesce(p_supplier ->> 'contact_name', '')), '');
  v_notes := nullif(btrim(coalesce(p_supplier ->> 'notes', '')), '');

  if v_code = '' then perform app.save_problem('code_required'); end if;
  if v_code !~ '^[a-z0-9][a-z0-9-]{1,29}$' then
    perform app.save_problem('code_format', jsonb_build_object('code', v_code));
  end if;
  if v_name_ar = '' then perform app.save_problem('name_required'); end if;

  if p_supplier_id is not null and v_code <> v_row.code then
    perform app.save_problem('code_fixed', jsonb_build_object('code', v_row.code));
  end if;

  if exists (
    select 1 from suppliers s
    where s.organization_id = p_organization and s.code = v_code and s.id is distinct from p_supplier_id
  ) then
    perform app.save_problem('code_taken', jsonb_build_object('code', v_code));
  end if;

  if p_supplier_id is null then
    insert into suppliers (organization_id, code, name_ar, name_en, phone, contact_name, notes, created_by)
    values (p_organization, v_code, v_name_ar, v_name_en, v_phone, v_contact, v_notes, app.current_user_id())
    returning * into v_row;
    v_created := true;
  else
    update suppliers s
       set name_ar = v_name_ar, name_en = v_name_en, phone = v_phone,
           contact_name = v_contact, notes = v_notes
     where s.id = p_supplier_id
    returning * into v_row;
  end if;

  perform app.audit_write(
    case when v_created then 'finance.supplier_created' else 'finance.supplier_updated' end,
    'suppliers', v_row.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'code', v_row.code, 'name_ar', v_row.name_ar),
    'internal');

  return jsonb_build_object('supplier_id', v_row.id, 'code', v_row.code, 'created', v_created);
end $$;

revoke all on function app.finance_supplier_save(uuid, jsonb, uuid) from public;
grant execute on function app.finance_supplier_save(uuid, jsonb, uuid) to authenticated;

create or replace function public.finance_supplier_save(p_organization uuid, p_supplier jsonb, p_supplier_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.finance_supplier_save(p_organization, p_supplier, p_supplier_id)
$$;

revoke all on function public.finance_supplier_save(uuid, jsonb, uuid) from public, anon;
grant execute on function public.finance_supplier_save(uuid, jsonb, uuid) to authenticated;
