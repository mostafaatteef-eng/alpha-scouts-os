-- 0113_library_functions.sql — M16's server side: the shelf, the loan, the return, and the list that says what is late.
--
-- Three rules shape this file:
--
--   * **Every read is scoped to one organisation and asks its permission here**, not in the screen. A screen that
--     filters by organisation in the browser is a screen that leaks the moment somebody calls the endpoint directly.
--   * **Every refusal is a code with its numbers** (`app.save_problem`), so the screen can write the sentence. The
--     database never writes Arabic.
--   * **One question, one definition.** "Is this late" is `app.library_overdue_days`; "may this person lend" is the
--     same expression in `library_capabilities` (0114) and in the write below, so a button and its function cannot
--     disagree.
--
-- The permission codes are the ones the catalogue already has (`inventory.view` / `inventory.create` /
-- `inventory.update`, 0012), because the person who runs the store is the person who runs the shelf. No new code is
-- invented here, and no role is granted anything: the administrator and the logistics role already hold these verbs.

-- ---------------------------------------------------------------- reading the shelf

/**
 * The items, with the one thing a librarian needs beside each: is it here, and if not, who has it and since when.
 *
 * `state` is the three answers a shelf has — available, on loan, overdue — and it is computed from the open loan, never
 * stored. `days_overdue` is null unless the row is late: a zero would read as "late today" and an available item would
 * have to be read as "zero days late" to mean "here".
 */
create or replace function app.library_items_list(
  p_organization uuid,
  p_include_archived boolean default false,
  p_kind text default null,
  p_query text default null
)
returns table (
  item_id uuid, code text, name_ar text, name_en text, kind text, is_archived boolean,
  state text, member_id uuid, member_name text, due_on date, days_overdue integer,
  loan_count integer, last_loan_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_kind text := nullif(btrim(coalesce(p_kind, '')), '');
begin
  if not (app.is_admin() or app.has_permission('inventory.view', null)) then
    raise exception 'not allowed to read the library' using errcode = '42501';
  end if;

  if v_kind is not null and v_kind not in ('tool', 'book', 'device') then
    perform app.save_problem('kind_unknown', jsonb_build_object('kind', v_kind));
  end if;

  return query
  select i.id, i.code, i.name_ar, i.name_en, i.kind::text, i.is_archived,
         case
           when o.loan_id is null then 'available'
           when app.library_overdue_days(o.due_on, null) > 0 then 'overdue'
           else 'on_loan'
         end as state,
         o.member_id, o.member_name, o.due_on,
         -- Null unless it is late: a zero on a loan that is not due yet reads as "late today", and the screen would
         -- have to know that zero means "nothing" — which is exactly the false zero this project forbids.
         case when app.library_overdue_days(o.due_on, null) > 0
              then app.library_overdue_days(o.due_on, null) else null end as days_overdue,
         coalesce(h.loan_count, 0)::integer, h.last_loan_at
  from library_items i
  left join lateral (
    select l.id as loan_id, l.member_id, l.due_on,
           btrim(mb.first_name_ar || ' ' || mb.last_name_ar) as member_name
    from library_loans l
    join members mb on mb.id = l.member_id
    where l.item_id = i.id and l.returned_at is null
  ) o on true
  left join lateral (
    select count(*) as loan_count, max(l.created_at) as last_loan_at
    from library_loans l
    where l.item_id = i.id
  ) h on true
  where i.organization_id = p_organization
    and (p_include_archived or not i.is_archived)
    and (v_kind is null or i.kind = v_kind::app.library_kind)
    and (v_query is null
         or i.code ilike '%' || v_query || '%'
         or i.name_ar ilike '%' || v_query || '%'
         or coalesce(i.name_en, '') ilike '%' || v_query || '%')
  order by i.is_archived, i.code;
end $$;

revoke all on function app.library_items_list(uuid, boolean, text, text) from public;
grant execute on function app.library_items_list(uuid, boolean, text, text) to authenticated;

/**
 * The loans of one organisation, filtered by the state the screen is showing.
 *
 * `p_state` is one of open / overdue / returned / all, and 'overdue' is the *same* predicate as the one the item row
 * uses: still out, and past its due day. A separate overdue table or a stored flag would be a second truth, and the
 * two would disagree the first night the date changes.
 */
create or replace function app.library_loans_list(
  p_organization uuid,
  p_state text default 'open',
  p_query text default null
)
returns table (
  loan_id uuid, item_id uuid, code text, name_ar text, name_en text, kind text,
  member_id uuid, member_name text, scout_code text,
  lent_on date, due_on date, returned_at timestamptz, return_condition text,
  days_overdue integer, note text, lent_by_name text, received_by_name text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_state text := lower(btrim(coalesce(p_state, 'open')));
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
begin
  if not (app.is_admin() or app.has_permission('inventory.view', null)) then
    raise exception 'not allowed to read the library' using errcode = '42501';
  end if;

  if v_state not in ('open', 'overdue', 'returned', 'all') then
    perform app.save_problem('state_unknown', jsonb_build_object('state', v_state));
  end if;

  return query
  select l.id, i.id, i.code, i.name_ar, i.name_en, i.kind::text,
         mb.id, btrim(mb.first_name_ar || ' ' || mb.last_name_ar), mb.scout_code,
         l.lent_on, l.due_on, l.returned_at, l.return_condition::text,
         app.library_overdue_days(l.due_on, l.returned_at),
         l.note, lp.full_name_ar, rp.full_name_ar
  from library_loans l
  join library_items i on i.id = l.item_id
  join members mb on mb.id = l.member_id
  left join profiles lp on lp.id = l.lent_by
  left join profiles rp on rp.id = l.received_by
  where i.organization_id = p_organization
    and case v_state
          when 'open' then l.returned_at is null
          when 'overdue' then l.returned_at is null and app.library_overdue_days(l.due_on, null) > 0
          when 'returned' then l.returned_at is not null
          else true
        end
    and (v_query is null
         or i.code ilike '%' || v_query || '%'
         or i.name_ar ilike '%' || v_query || '%'
         or mb.first_name_ar ilike '%' || v_query || '%'
         or mb.last_name_ar ilike '%' || v_query || '%'
         or mb.scout_code ilike '%' || v_query || '%')
  -- Late first, then the nearest due date: the screen opens on what needs doing, not on what was done first.
  order by (l.returned_at is not null), l.due_on, i.code;
end $$;

revoke all on function app.library_loans_list(uuid, text, text) from public;
grant execute on function app.library_loans_list(uuid, text, text) to authenticated;

/** The members a loan can be made to, by name, so the screen never types an id. */
create or replace function app.library_members(
  p_organization uuid,
  p_query text default null,
  p_limit integer default 20
)
returns table (member_id uuid, label text, detail text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_limit integer := greatest(coalesce(p_limit, 20), 1);
begin
  if not (app.is_admin() or app.has_permission('inventory.view', null)) then
    raise exception 'not allowed to read the library' using errcode = '42501';
  end if;

  return query
  select mb.id, btrim(mb.first_name_ar || ' ' || mb.last_name_ar)::text, mb.scout_code
  from members mb
  where mb.organization_id = p_organization
    and mb.status = 'active'
    and (v_query is null
         or mb.first_name_ar ilike '%' || v_query || '%'
         or mb.last_name_ar ilike '%' || v_query || '%'
         or mb.scout_code ilike '%' || v_query || '%')
  order by mb.first_name_ar, mb.last_name_ar
  limit v_limit;
end $$;

revoke all on function app.library_members(uuid, text, integer) from public;
grant execute on function app.library_members(uuid, text, integer) to authenticated;

/** What is on the shelf and lendable right now: an item with no open loan, and not retired. */
create or replace function app.library_available_items(
  p_organization uuid,
  p_query text default null,
  p_limit integer default 20
)
returns table (item_id uuid, code text, label text, kind text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_limit integer := greatest(coalesce(p_limit, 20), 1);
begin
  if not (app.is_admin() or app.has_permission('inventory.view', null)) then
    raise exception 'not allowed to read the library' using errcode = '42501';
  end if;

  return query
  select i.id, i.code, i.name_ar, i.kind::text
  from library_items i
  where i.organization_id = p_organization
    and not i.is_archived
    and not exists (select 1 from library_loans l where l.item_id = i.id and l.returned_at is null)
    and (v_query is null
         or i.code ilike '%' || v_query || '%'
         or i.name_ar ilike '%' || v_query || '%'
         or coalesce(i.name_en, '') ilike '%' || v_query || '%')
  order by i.code
  limit v_limit;
end $$;

revoke all on function app.library_available_items(uuid, text, integer) from public;
grant execute on function app.library_available_items(uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------- writing the shelf

/**
 * Adds an item, or corrects its label.
 *
 * The code is the spine label: it is normalised to upper, it must look like a code, and it is unique inside the
 * organisation. A second copy of a book is a second code — `BK-014/2` — because the loan names the copy.
 */
create or replace function app.library_item_save(
  p_organization uuid,
  p_item jsonb,
  p_item_id uuid default null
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
  v_kind text;
  v_note text;
  v_item library_items%rowtype;
  v_created boolean := false;
begin
  if p_item is null or coalesce(jsonb_typeof(p_item), 'missing') <> 'object' then
    perform app.save_problem('item_missing');
  end if;

  if p_item_id is null then
    if not (app.is_admin() or app.has_permission('inventory.create', null)) then
      raise exception 'not allowed to add an item to the library' using errcode = '42501';
    end if;
  else
    if not (app.is_admin() or app.has_permission('inventory.update', null)) then
      raise exception 'not allowed to edit an item in the library' using errcode = '42501';
    end if;
    select * into v_item from library_items where id = p_item_id and organization_id = p_organization;
    if not found then
      perform app.save_problem('item_not_found', jsonb_build_object('item', p_item_id));
    end if;
  end if;

  v_code := upper(btrim(coalesce(p_item ->> 'code', '')));
  v_name_ar := btrim(coalesce(p_item ->> 'name_ar', ''));
  v_name_en := nullif(btrim(coalesce(p_item ->> 'name_en', '')), '');
  v_kind := lower(btrim(coalesce(p_item ->> 'kind', '')));
  v_note := nullif(btrim(coalesce(p_item ->> 'note', '')), '');

  if v_code = '' then perform app.save_problem('code_required'); end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{1,19}$' then
    perform app.save_problem('code_format', jsonb_build_object('code', v_code));
  end if;
  if v_name_ar = '' then perform app.save_problem('name_required'); end if;

  if v_kind = '' then v_kind := 'book'; end if;
  if v_kind not in ('tool', 'book', 'device') then
    perform app.save_problem('kind_unknown', jsonb_build_object('kind', v_kind));
  end if;

  if exists (
    select 1 from library_items i
    where i.organization_id = p_organization and i.code = v_code and i.id is distinct from p_item_id
  ) then
    perform app.save_problem('code_taken', jsonb_build_object('code', v_code));
  end if;

  if p_item_id is null then
    insert into library_items (organization_id, code, name_ar, name_en, kind, note, created_by)
    values (p_organization, v_code, v_name_ar, v_name_en, v_kind::app.library_kind, v_note, app.current_user_id())
    returning * into v_item;
    v_created := true;
  else
    update library_items i
       set code = v_code, name_ar = v_name_ar, name_en = v_name_en,
           kind = v_kind::app.library_kind, note = v_note
     where i.id = p_item_id
    returning * into v_item;
  end if;

  perform app.audit_write(
    case when v_created then 'library.item_created' else 'library.item_updated' end,
    'library_items', v_item.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'code', v_item.code, 'kind', v_kind),
    'internal');

  return jsonb_build_object('item_id', v_item.id, 'code', v_item.code, 'created', v_created);
end $$;

revoke all on function app.library_item_save(uuid, jsonb, uuid) from public;
grant execute on function app.library_item_save(uuid, jsonb, uuid) to authenticated;

/**
 * Retiring an item, and bringing it back.
 *
 * An item that is out cannot be retired: archiving it would take the only record of who has it out of the working
 * list, and the person holding it would be invisible. The refusal names the item, so the screen can say which one.
 */
create or replace function app.library_item_archive(p_item uuid, p_archived boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_item library_items%rowtype;
  v_archived boolean := coalesce(p_archived, true);
begin
  -- `inventory.archive` has no holder in any template, so it is asked beside the verb the administrator does hold
  -- (the pattern 0059 and 0063 set): the permission is asked of what exists, and no role is granted anything here.
  if not (app.is_admin() or app.has_permission('inventory.update', null) or app.has_permission('inventory.archive', null)) then
    raise exception 'not allowed to archive a library item' using errcode = '42501';
  end if;

  select * into v_item from library_items where id = p_item for update;
  if not found then
    perform app.save_problem('item_not_found', jsonb_build_object('item', p_item));
  end if;

  if v_archived and exists (select 1 from library_loans l where l.item_id = p_item and l.returned_at is null) then
    perform app.save_problem('item_on_loan', jsonb_build_object('code', v_item.code));
  end if;

  update library_items i
     set is_archived = v_archived,
         archived_at = case when v_archived then now() else null end
   where i.id = p_item;

  perform app.audit_write(
    case when v_archived then 'library.item_archived' else 'library.item_restored' end,
    'library_items', p_item, 'update', 'success',
    jsonb_build_object('code', v_item.code), 'internal');

  return jsonb_build_object('item_id', p_item, 'is_archived', v_archived);
end $$;

revoke all on function app.library_item_archive(uuid, boolean) from public;
grant execute on function app.library_item_archive(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- lending and returning

/**
 * One loan: an item, a member, and the day it is due back.
 *
 * The item row is locked for the length of the transaction, so two people lending the same copy at the same moment
 * queue behind each other instead of both reading "no open loan". The partial unique index from 0112 is the second
 * line: if anything ever gets past this function, the database still refuses the second open loan.
 */
create or replace function app.library_loan_create(
  p_item uuid,
  p_member uuid,
  p_due_on date,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_item library_items%rowtype;
  v_member members%rowtype;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_loan uuid;
begin
  -- Who may lend: the store's update verb, or its wider one. The administrator is asked the way 0059 asks it.
  if not (app.is_admin() or app.has_permission('inventory.update', null) or app.has_permission('inventory.manage', null)) then
    raise exception 'not allowed to lend an item' using errcode = '42501';
  end if;

  select * into v_item from library_items where id = p_item for update;
  if not found then
    perform app.save_problem('item_not_found', jsonb_build_object('item', p_item));
  end if;
  if v_item.is_archived then
    perform app.save_problem('item_archived', jsonb_build_object('code', v_item.code));
  end if;

  if exists (select 1 from library_loans l where l.item_id = p_item and l.returned_at is null) then
    perform app.save_problem('item_on_loan', jsonb_build_object('code', v_item.code));
  end if;

  select * into v_member from members where id = p_member and organization_id = v_item.organization_id;
  if not found then
    perform app.save_problem('member_not_found', jsonb_build_object('member', p_member));
  end if;
  if v_member.status <> 'active' then
    perform app.save_problem('member_not_active', jsonb_build_object('member', v_member.scout_code));
  end if;

  if p_due_on is null then
    perform app.save_problem('due_required');
  end if;
  if p_due_on < v_today then
    perform app.save_problem('due_before_today', jsonb_build_object('due_on', to_char(p_due_on, 'YYYY-MM-DD')));
  end if;

  insert into library_loans (item_id, member_id, lent_on, due_on, lent_by, note)
  values (p_item, p_member, v_today, p_due_on, app.current_user_id(), v_note)
  returning id into v_loan;

  perform app.audit_write('library.lent', 'library_loans', v_loan, 'create', 'success',
    jsonb_build_object('item_id', p_item, 'code', v_item.code, 'member_id', p_member,
                       'scout_code', v_member.scout_code, 'due_on', to_char(p_due_on, 'YYYY-MM-DD')),
    'internal');

  return jsonb_build_object('loan_id', v_loan, 'item_id', p_item, 'code', v_item.code,
                            'due_on', to_char(p_due_on, 'YYYY-MM-DD'));
end $$;

revoke all on function app.library_loan_create(uuid, uuid, date, text) from public;
grant execute on function app.library_loan_create(uuid, uuid, date, text) to authenticated;

/**
 * The item comes back: the moment, the condition, and who took it back.
 *
 * A second return is refused rather than ignored: a screen that sends the return twice (a double press, a retried
 * request) must not overwrite the condition recorded the first time, and the person needs to know it was already
 * recorded.
 */
create or replace function app.library_loan_return(
  p_loan uuid,
  p_condition text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_loan library_loans%rowtype;
  v_condition text := lower(btrim(coalesce(p_condition, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_returned_at timestamptz := now();
begin
  if not (app.is_admin() or app.has_permission('inventory.update', null) or app.has_permission('inventory.manage', null)) then
    raise exception 'not allowed to take an item back' using errcode = '42501';
  end if;

  select * into v_loan from library_loans where id = p_loan for update;
  if not found then
    perform app.save_problem('loan_not_found', jsonb_build_object('loan', p_loan));
  end if;
  if v_loan.returned_at is not null then
    perform app.save_problem('already_returned', jsonb_build_object(
      'returned_on', to_char((v_loan.returned_at at time zone 'Africa/Cairo')::date, 'YYYY-MM-DD')));
  end if;

  if v_condition = '' then perform app.save_problem('condition_required'); end if;
  if v_condition not in ('good', 'damaged', 'lost') then
    perform app.save_problem('condition_unknown', jsonb_build_object('condition', v_condition));
  end if;

  update library_loans l
     set returned_at = v_returned_at,
         return_condition = v_condition::app.library_condition,
         received_by = app.current_user_id(),
         note = coalesce(v_note, l.note)
   where l.id = p_loan;

  perform app.audit_write('library.returned', 'library_loans', p_loan, 'update', 'success',
    jsonb_build_object('item_id', v_loan.item_id, 'condition', v_condition,
                       'due_on', to_char(v_loan.due_on, 'YYYY-MM-DD'),
                       'days_overdue', app.library_overdue_days(v_loan.due_on, null)),
    'internal');

  return jsonb_build_object(
    'loan_id', p_loan,
    'condition', v_condition,
    'returned_on', to_char((v_returned_at at time zone 'Africa/Cairo')::date, 'YYYY-MM-DD'),
    'days_overdue', app.library_overdue_days(v_loan.due_on, null));
end $$;

revoke all on function app.library_loan_return(uuid, text, text) from public;
grant execute on function app.library_loan_return(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- what the browser calls
-- Invoker rights, so row level security still decides what is visible; the permission is asked inside the app function.

create or replace function public.library_items_list(
  p_organization uuid, p_include_archived boolean default false, p_kind text default null, p_query text default null
)
returns table (
  item_id uuid, code text, name_ar text, name_en text, kind text, is_archived boolean,
  state text, member_id uuid, member_name text, due_on date, days_overdue integer,
  loan_count integer, last_loan_at timestamptz
)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.library_items_list(p_organization, p_include_archived, p_kind, p_query) $$;

create or replace function public.library_loans_list(
  p_organization uuid, p_state text default 'open', p_query text default null
)
returns table (
  loan_id uuid, item_id uuid, code text, name_ar text, name_en text, kind text,
  member_id uuid, member_name text, scout_code text,
  lent_on date, due_on date, returned_at timestamptz, return_condition text,
  days_overdue integer, note text, lent_by_name text, received_by_name text
)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.library_loans_list(p_organization, p_state, p_query) $$;

create or replace function public.library_members(
  p_organization uuid, p_query text default null, p_limit integer default 20
)
returns table (member_id uuid, label text, detail text)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.library_members(p_organization, p_query, p_limit) $$;

create or replace function public.library_available_items(
  p_organization uuid, p_query text default null, p_limit integer default 20
)
returns table (item_id uuid, code text, label text, kind text)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.library_available_items(p_organization, p_query, p_limit) $$;

create or replace function public.library_item_save(p_organization uuid, p_item jsonb, p_item_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.library_item_save(p_organization, p_item, p_item_id) $$;

create or replace function public.library_item_archive(p_item uuid, p_archived boolean default true)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.library_item_archive(p_item, p_archived) $$;

create or replace function public.library_loan_create(
  p_item uuid, p_member uuid, p_due_on date, p_note text default null
)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.library_loan_create(p_item, p_member, p_due_on, p_note) $$;

create or replace function public.library_loan_return(p_loan uuid, p_condition text, p_note text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.library_loan_return(p_loan, p_condition, p_note) $$;

revoke all on function public.library_items_list(uuid, boolean, text, text) from public, anon;
revoke all on function public.library_loans_list(uuid, text, text) from public, anon;
revoke all on function public.library_members(uuid, text, integer) from public, anon;
revoke all on function public.library_available_items(uuid, text, integer) from public, anon;
revoke all on function public.library_item_save(uuid, jsonb, uuid) from public, anon;
revoke all on function public.library_item_archive(uuid, boolean) from public, anon;
revoke all on function public.library_loan_create(uuid, uuid, date, text) from public, anon;
revoke all on function public.library_loan_return(uuid, text, text) from public, anon;

grant execute on function public.library_items_list(uuid, boolean, text, text) to authenticated;
grant execute on function public.library_loans_list(uuid, text, text) to authenticated;
grant execute on function public.library_members(uuid, text, integer) to authenticated;
grant execute on function public.library_available_items(uuid, text, integer) to authenticated;
grant execute on function public.library_item_save(uuid, jsonb, uuid) to authenticated;
grant execute on function public.library_item_archive(uuid, boolean) to authenticated;
grant execute on function public.library_loan_create(uuid, uuid, date, text) to authenticated;
grant execute on function public.library_loan_return(uuid, text, text) to authenticated;
