-- 0063_inventory_store.sql — M15, the inventory and the uniform store.
--
-- The store keeps two things: what the organisation owns, and every movement that explains the count. The count is
-- not a number somebody edits — it is the sum of the movements, and nothing else. `inventory_items.quantity_on_hand`
-- arrived in 0007 as an editable-looking column; here it becomes a **derived cache**, maintained only by the trigger on
-- `inventory_movements`, never written by the application and never read by a screen. It exists for one reason a
-- computed sum cannot give: the database itself refuses a count below zero (`quantity_on_hand >= 0`), even for a
-- statement that never passed through this module's functions. `app.inventory_reconcile` proves the cache and the
-- movements agree, and the database check runs it over every item.
--
-- Four rules shape the rest:
--   * **A movement is history.** It is never updated and never deleted; a correction is a new movement. A ledger that
--     can be edited is not a ledger, so the trigger refuses both.
--   * **A refusal is a code and its parameters**, never a sentence: the interface writes the sentence
--     (`inventory.problem.*`). `app.save_problem` from 0059 is the one mechanism — a second shape would be a second
--     thing to keep right.
--   * **An issue needs somebody to issue to** — a member, a unit, or a meeting — and that somebody is checked to be in
--     this organisation, not merely to exist.
--   * **No money.** Nothing here carries a price. The store counts pieces; the finance modules count piastres.
--
-- 0007 is not edited: it is applied. Everything below is additive.

-- ---------------------------------------------------------------- the words this module uses

create type app.inventory_kind as enum ('uniform', 'tools', 'supplies');
create type app.inventory_movement_kind as enum ('opening', 'supply', 'issue', 'adjustment');
create type app.inventory_destination as enum ('member', 'unit', 'meeting');

comment on type app.inventory_kind is
  'What kind of thing is stored: زي (uniform), أدوات (tools), مستلزمات (supplies). The words are the interface''s.';

-- ---------------------------------------------------------------- the item

alter table inventory_items add column if not exists kind app.inventory_kind not null default 'supplies';
alter table inventory_items add column if not exists is_archived boolean not null default false;
alter table inventory_items add column if not exists archived_at timestamptz;
alter table inventory_items add column if not exists created_by uuid references profiles(id);
alter table inventory_items add column if not exists created_at timestamptz not null default now();
alter table inventory_items add column if not exists updated_at timestamptz not null default now();

comment on column inventory_items.quantity_on_hand is
  'Derived. Maintained only by the trigger on inventory_movements; the balance a screen shows is the sum of the movements.';
comment on column inventory_items.is_archived is
  'A retired item: it keeps its history and its balance, and leaves the working list.';

-- The unit is one of a fixed set of codes, so the interface can translate it and two items cannot be counted in
-- "قطعة" and "piece" at the same time. Adding a unit is a later migration, not a typed word.
alter table inventory_items add constraint inventory_items_uom_ck
  check (unit_of_measure in ('piece', 'set', 'pair', 'box', 'metre', 'kit'));

create index if not exists inventory_items_org_idx on inventory_items (organization_id, is_archived);

create trigger inventory_items_touch before update on inventory_items
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- the movement

alter table inventory_movements add column if not exists kind app.inventory_movement_kind not null default 'supply';
alter table inventory_movements add column if not exists destination_kind app.inventory_destination;
alter table inventory_movements add column if not exists destination_id uuid;
alter table inventory_movements add column if not exists note text;

comment on column inventory_movements.reason is
  'The reason code (opening, purchase, donation, return, issue, stocktake). The sentence is the interface''s.';
comment on column inventory_movements.destination_kind is
  'Where an issue went: to a member, to a unit, or to a meeting. Empty on a supply or an adjustment.';

-- The reasons are a closed set per kind: a supply cannot be "issued", and a count cannot be "purchased".
alter table inventory_movements add constraint inventory_movements_reason_ck
  check (reason in ('opening', 'purchase', 'donation', 'return', 'issue', 'stocktake'));

alter table inventory_movements add constraint inventory_movements_reason_kind_ck check (
  (kind = 'opening' and reason = 'opening')
  or (kind = 'supply' and reason in ('purchase', 'donation', 'return'))
  or (kind = 'issue' and reason = 'issue')
  or (kind = 'adjustment' and reason = 'stocktake')
);

-- An issue names somebody; a supply and an adjustment name nobody.
alter table inventory_movements add constraint inventory_movements_destination_ck check (
  (kind = 'issue' and destination_kind is not null and destination_id is not null)
  or (kind <> 'issue' and destination_kind is null and destination_id is null)
);

create index if not exists inventory_movements_kind_idx on inventory_movements (kind, created_at desc);

-- ---------------------------------------------------------------- the cache, and why it cannot drift

/**
 * The count follows the movement, in the same transaction.
 *
 * The row is locked by this update, so two issues at once queue behind each other instead of both reading the same
 * balance and each believing it fits. A movement that would take the count below zero fails here on the column check —
 * the function refuses first with a code, and this is what holds when something writes without the function.
 */
create or replace function app.inventory_apply_movement()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  -- The guard below refuses any other writer of this column. The flag is set for this transaction only, and the
  -- membership-number mechanism of 0015 is the same shape: the database grants the one writer that is allowed.
  perform set_config('app.inventory_cache_write', 'on', true);
  update inventory_items i
     set quantity_on_hand = i.quantity_on_hand + new.delta
   where i.id = new.item_id;

  if not found then
    raise exception using errcode = '22023', message = 'item_not_found',
      detail = jsonb_build_object('item', new.item_id)::text;
  end if;

  return new;
end $$;

revoke all on function app.inventory_apply_movement() from public;

create trigger inventory_movements_apply after insert on inventory_movements
  for each row execute function app.inventory_apply_movement();

/** A movement is history: it is written once. A correction is a new movement, not an edited one. */
create or replace function app.inventory_movement_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception using errcode = '42501', message = 'movement_immutable';
end $$;

revoke all on function app.inventory_movement_immutable() from public;

create trigger inventory_movements_immutable before update or delete on inventory_movements
  for each row execute function app.inventory_movement_immutable();

-- Whatever 0007 left in the cache is the sum of what 0007 recorded: the cache starts agreeing with its movements.
update inventory_items i
   set quantity_on_hand = coalesce((select sum(m.delta) from inventory_movements m where m.item_id = i.id), 0);

/**
 * The derived count has one writer.
 *
 * Without this, an administrator — who may write `inventory_items` through the policy from 0009 — could set the count
 * by hand and leave the item saying 40 while its movements say 12. That is the one state this module exists to make
 * impossible, and a reconciliation that only *detects* it is not enough. The trigger on the movements sets
 * `app.inventory_cache_write` for its own transaction; nothing else does.
 */
create or replace function app.inventory_cache_guard()
returns trigger
language plpgsql
as $$
begin
  if new.quantity_on_hand is distinct from old.quantity_on_hand
     and coalesce(current_setting('app.inventory_cache_write', true), '') <> 'on' then
    raise exception using errcode = '42501', message = 'derived_count_is_read_only';
  end if;
  return new;
end $$;

revoke all on function app.inventory_cache_guard() from public;

create trigger inventory_items_cache_guard before update on inventory_items
  for each row execute function app.inventory_cache_guard();

-- ---------------------------------------------------------------- reading

/**
 * The items of one organisation, with the balance computed from the movements.
 *
 * `is_low` is the same comparison the low-stock screen filters on, written once: an item below its minimum, that is
 * still in use. An archived item is never "low" — it is retired, and its leftover pieces are a decision, not an alert.
 */
create or replace function app.inventory_items_list(
  p_organization uuid,
  p_include_archived boolean default false,
  p_only_low boolean default false
)
returns table (
  item_id uuid, code text, name_ar text, name_en text, kind text, unit_of_measure text,
  reorder_level numeric, is_archived boolean, balance numeric, movement_count integer,
  last_movement_at timestamptz, is_low boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('inventory.view', null)) then
    raise exception 'not allowed to read the store' using errcode = '42501';
  end if;

  return query
  select i.id, i.code, i.name_ar, i.name_en, i.kind::text, i.unit_of_measure, i.reorder_level, i.is_archived,
         b.balance, b.movement_count, b.last_movement_at,
         (not i.is_archived and b.balance < i.reorder_level) as is_low
  from inventory_items i
  cross join lateral (
    select coalesce(sum(m.delta), 0)::numeric as balance,
           count(m.id)::integer as movement_count,
           max(m.created_at) as last_movement_at
    from inventory_movements m
    where m.item_id = i.id
  ) b
  where i.organization_id = p_organization
    and (p_include_archived or not i.is_archived)
    and (not p_only_low or (not i.is_archived and b.balance < i.reorder_level))
  order by i.is_archived, i.code;
end $$;

revoke all on function app.inventory_items_list(uuid, boolean, boolean) from public;
grant execute on function app.inventory_items_list(uuid, boolean, boolean) to authenticated;

/**
 * One item and its ledger.
 *
 * The balance comes from the movements here too, not from the cache: the screen and the list must agree, and the one
 * number both of them show is the sum.
 */
create or replace function app.inventory_item_detail(p_item uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_body jsonb;
begin
  if not (app.is_admin() or app.has_permission('inventory.view', null)) then
    raise exception 'not allowed to read the store' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'item', jsonb_build_object(
      'item_id', i.id, 'code', i.code, 'name_ar', i.name_ar, 'name_en', i.name_en,
      'kind', i.kind::text, 'unit_of_measure', i.unit_of_measure, 'reorder_level', i.reorder_level,
      'is_archived', i.is_archived,
      'balance', coalesce((select sum(m.delta) from inventory_movements m where m.item_id = i.id), 0)
    ),
    'movements', coalesce((
      select jsonb_agg(entry order by at desc)
      from (
        select jsonb_build_object(
          'movement_id', m.id, 'kind', m.kind::text, 'reason', m.reason, 'delta', m.delta,
          'destination_kind', m.destination_kind::text, 'destination_id', m.destination_id,
          'destination_label', case
            when m.destination_kind = 'member' then (select mb.first_name_ar || ' ' || mb.last_name_ar from members mb where mb.id = m.destination_id)
            when m.destination_kind = 'unit' then (select u.name_ar from units u where u.id = m.destination_id)
            when m.destination_kind = 'meeting' then (select mt.title_ar from meetings mt where mt.id = m.destination_id)
            else null end,
          'note', m.note, 'actor_name', p.full_name_ar, 'at', m.created_at
        ) as entry, m.created_at as at
        from inventory_movements m
        left join profiles p on p.id = m.actor_id
        where m.item_id = i.id
        order by m.created_at desc
        limit 50
      ) ledger
    ), '[]'::jsonb)
  )
  into v_body
  from inventory_items i
  where i.id = p_item;

  if v_body is null then
    perform app.save_problem('item_not_found', jsonb_build_object('item', p_item));
  end if;
  return v_body;
end $$;

revoke all on function app.inventory_item_detail(uuid) from public;
grant execute on function app.inventory_item_detail(uuid) to authenticated;

/** Who an issue can be made out to, by name, so the screen never types an id. */
create or replace function app.inventory_destinations(
  p_organization uuid,
  p_kind text,
  p_query text default null,
  p_limit integer default 20
)
returns table (destination_id uuid, label text, detail text)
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
    raise exception 'not allowed to read the store' using errcode = '42501';
  end if;

  if p_kind = 'member' then
    return query
    select mb.id, (mb.first_name_ar || ' ' || mb.last_name_ar)::text, mb.scout_code
    from members mb
    where mb.organization_id = p_organization and mb.status = 'active'
      and (v_query is null or mb.first_name_ar ilike '%' || v_query || '%'
           or mb.last_name_ar ilike '%' || v_query || '%' or mb.scout_code ilike '%' || v_query || '%')
    order by mb.first_name_ar, mb.last_name_ar
    limit v_limit;
  elsif p_kind = 'unit' then
    return query
    select u.id, u.name_ar, u.code
    from units u
    join organizational_sections s on s.id = u.section_id
    where s.organization_id = p_organization and u.is_active
      and (v_query is null or u.name_ar ilike '%' || v_query || '%' or u.code ilike '%' || v_query || '%')
    order by u.name_ar
    limit v_limit;
  elsif p_kind = 'meeting' then
    return query
    select mt.id, mt.title_ar, to_char(mt.starts_at, 'YYYY-MM-DD')
    from meetings mt
    join units u on u.id = mt.unit_id
    join organizational_sections s on s.id = u.section_id
    where s.organization_id = p_organization
      and (v_query is null or mt.title_ar ilike '%' || v_query || '%')
    order by mt.starts_at desc
    limit v_limit;
  else
    perform app.save_problem('destination_kind_unknown', jsonb_build_object('kind', coalesce(p_kind, '')));
  end if;
end $$;

revoke all on function app.inventory_destinations(uuid, text, text, integer) from public;
grant execute on function app.inventory_destinations(uuid, text, text, integer) to authenticated;

-- ---------------------------------------------------------------- writing the item

/**
 * Adds an item, or edits one.
 *
 * The opening balance is a movement, written once with the item and never edited afterwards: a count that can be
 * retyped is a count nobody can explain. Correcting it is a stocktake, which leaves the opening where it was and says
 * what changed and who changed it.
 */
create or replace function app.inventory_item_save(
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
  v_unit text;
  v_reorder numeric;
  v_opening numeric;
  v_item inventory_items%rowtype;
  v_created boolean := false;
  v_movement uuid;
  v_actor uuid := app.current_user_id();
begin
  if p_item is null or coalesce(jsonb_typeof(p_item), 'missing') <> 'object' then
    perform app.save_problem('item_missing');
  end if;

  if p_item_id is null then
    if not (app.is_admin() or app.has_permission('inventory.create', null)) then
      raise exception 'not allowed to add an item to the store' using errcode = '42501';
    end if;
  else
    if not (app.is_admin() or app.has_permission('inventory.update', null)) then
      raise exception 'not allowed to edit an item in the store' using errcode = '42501';
    end if;
    select * into v_item from inventory_items where id = p_item_id and organization_id = p_organization;
    if not found then
      perform app.save_problem('item_not_found', jsonb_build_object('item', p_item_id));
    end if;
  end if;

  v_code := upper(btrim(coalesce(p_item ->> 'code', '')));
  v_name_ar := btrim(coalesce(p_item ->> 'name_ar', ''));
  v_name_en := nullif(btrim(coalesce(p_item ->> 'name_en', '')), '');
  v_kind := lower(btrim(coalesce(p_item ->> 'kind', '')));
  v_unit := lower(btrim(coalesce(p_item ->> 'unit_of_measure', '')));
  v_reorder := coalesce(nullif(btrim(coalesce(p_item ->> 'reorder_level', '')), '')::numeric, 0);
  v_opening := coalesce(nullif(btrim(coalesce(p_item ->> 'opening_balance', '')), '')::numeric, 0);

  if v_code = '' then perform app.save_problem('code_required'); end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{1,19}$' then
    perform app.save_problem('code_format', jsonb_build_object('code', v_code));
  end if;
  if v_name_ar = '' then perform app.save_problem('name_required'); end if;

  if v_kind = '' then v_kind := 'supplies'; end if;
  if v_kind not in ('uniform', 'tools', 'supplies') then
    perform app.save_problem('kind_unknown', jsonb_build_object('kind', v_kind));
  end if;

  if v_unit = '' then v_unit := 'piece'; end if;
  if v_unit not in ('piece', 'set', 'pair', 'box', 'metre', 'kit') then
    perform app.save_problem('unit_unknown', jsonb_build_object('unit', v_unit));
  end if;

  if v_reorder < 0 then
    perform app.save_problem('reorder_negative', jsonb_build_object('value', v_reorder::text));
  end if;
  if v_opening < 0 then
    perform app.save_problem('opening_negative', jsonb_build_object('value', v_opening::text));
  end if;

  if exists (
    select 1 from inventory_items i
    where i.organization_id = p_organization and lower(i.code) = lower(v_code) and i.id is distinct from p_item_id
  ) then
    perform app.save_problem('code_taken', jsonb_build_object('code', v_code));
  end if;

  if p_item_id is null then
    insert into inventory_items (organization_id, code, name_ar, name_en, unit_of_measure, reorder_level, kind, created_by)
    values (p_organization, v_code, v_name_ar, v_name_en, v_unit, v_reorder, v_kind::app.inventory_kind, v_actor)
    returning * into v_item;
    v_created := true;

    if v_opening > 0 then
      insert into inventory_movements (item_id, delta, reason, actor_id, kind, note)
      values (v_item.id, v_opening, 'opening', v_actor, 'opening', null)
      returning id into v_movement;
    end if;
  else
    -- An opening balance typed on an edit would rewrite the first line of the ledger from a form. It is refused, and
    -- the stocktake is named as the way to correct a count.
    if nullif(btrim(coalesce(p_item ->> 'opening_balance', '')), '') is not null then
      perform app.save_problem('opening_balance_fixed', jsonb_build_object('item', v_item.code));
    end if;

    -- The unit is locked once the item has history. 40 pieces that become 40 boxes is the same arithmetic and a
    -- different fact: the number still adds up, so nobody notices, and every count taken before the change now says
    -- something it did not say. A new item has no movements, so fixing a wrong unit on it stays possible.
    if v_unit <> v_item.unit_of_measure
       and exists (select 1 from inventory_movements m where m.item_id = v_item.id) then
      perform app.save_problem('unit_locked_after_movement',
        jsonb_build_object('item', v_item.code, 'unit', v_item.unit_of_measure));
    end if;

    update inventory_items i set
      code = v_code, name_ar = v_name_ar, name_en = v_name_en, unit_of_measure = v_unit,
      reorder_level = v_reorder, kind = v_kind::app.inventory_kind
    where i.id = p_item_id
    returning * into v_item;
  end if;

  perform app.audit_write(
    case when v_created then 'inventory.item_created' else 'inventory.item_updated' end,
    'inventory_items', v_item.id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object('organization_id', p_organization, 'code', v_item.code, 'kind', v_kind,
                       'unit_of_measure', v_unit, 'reorder_level', v_reorder::text,
                       'opening_balance', case when v_created then v_opening::text else null end),
    'internal');

  return jsonb_build_object('item_id', v_item.id, 'code', v_item.code, 'created', v_created,
                            'opening_movement_id', v_movement);
end $$;

revoke all on function app.inventory_item_save(uuid, jsonb, uuid) from public;
grant execute on function app.inventory_item_save(uuid, jsonb, uuid) to authenticated;

/** Retiring an item, and bringing it back. The history and the balance stay where they are. */
create or replace function app.inventory_item_archive(p_item uuid, p_archived boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_item inventory_items%rowtype;
  v_archived boolean := coalesce(p_archived, true);
begin
  -- The same reasoning as the movement: `inventory.archive` has no holder in any template, so it is asked beside the
  -- verb the administrator does hold. Archiving is an update to the item, and it is audited either way.
  if not (app.is_admin() or app.has_permission('inventory.update', null) or app.has_permission('inventory.archive', null)) then
    raise exception 'not allowed to archive an item' using errcode = '42501';
  end if;

  select * into v_item from inventory_items where id = p_item for update;
  if not found then
    perform app.save_problem('item_not_found', jsonb_build_object('item', p_item));
  end if;

  update inventory_items i
     set is_archived = v_archived,
         archived_at = case when v_archived then now() else null end
   where i.id = p_item;

  perform app.audit_write(
    case when v_archived then 'inventory.item_archived' else 'inventory.item_restored' end,
    'inventory_items', p_item, 'update', 'success',
    jsonb_build_object('code', v_item.code), 'internal');

  return jsonb_build_object('item_id', p_item, 'is_archived', v_archived);
end $$;

revoke all on function app.inventory_item_archive(uuid, boolean) from public;
grant execute on function app.inventory_item_archive(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- writing the movement

/**
 * One movement: a supply in, an issue out, or a stocktake that sets the count to what was actually on the shelf.
 *
 * The quantity means one thing per kind, and never two:
 *   * supply — how many arrived (added);
 *   * issue — how many left (subtracted), and to whom;
 *   * adjustment — the **counted on-hand**, not a difference. The difference is computed here, so the person counting
 *     writes the number on the shelf and never does arithmetic the database can do.
 *
 * An issue larger than the shelf is refused before anything is written, with the available quantity in the parameters
 * so the screen can say how many there are instead of only that it failed.
 */
create or replace function app.inventory_move(
  p_item uuid,
  p_kind text,
  p_quantity numeric,
  p_reason text,
  p_destination_kind text default null,
  p_destination_id uuid default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_item inventory_items%rowtype;
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_reason text := lower(btrim(coalesce(p_reason, '')));
  v_balance numeric;
  v_delta numeric;
  v_movement uuid;
  v_actor uuid := app.current_user_id();
  v_destination_kind app.inventory_destination;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  -- Who may move stock. The catalogue's `inventory.manage` verb is held by the logistics role and the deputy group
  -- leader, but no template gives it to the administrator (0012 grants view/create/update only), so a check on
  -- `manage` alone locks the store for the account that runs the system. The administrator is asked the way 0059 asks
  -- it — `app.is_admin() or ...` — and `inventory.update` is the verb the administrator and logistics both hold. No
  -- role is granted anything here: the question is asked of what already exists.
  if not (app.is_admin() or app.has_permission('inventory.update', null) or app.has_permission('inventory.manage', null)) then
    raise exception 'not allowed to move stock' using errcode = '42501';
  end if;

  -- Locked for the whole movement: the balance read below is the balance the write is judged against.
  select * into v_item from inventory_items where id = p_item for update;
  if not found then
    perform app.save_problem('item_not_found', jsonb_build_object('item', p_item));
  end if;

  if v_kind not in ('supply', 'issue', 'adjustment') then
    perform app.save_problem('movement_kind_unknown', jsonb_build_object('kind', v_kind));
  end if;

  if p_quantity is null then
    perform app.save_problem('quantity_required');
  end if;
  if p_quantity < 0 then
    perform app.save_problem('quantity_negative', jsonb_build_object('value', p_quantity::text));
  end if;
  if v_kind in ('supply', 'issue') and p_quantity = 0 then
    perform app.save_problem('quantity_zero');
  end if;

  if not (
    (v_kind = 'supply' and v_reason in ('purchase', 'donation', 'return'))
    or (v_kind = 'issue' and v_reason = 'issue')
    or (v_kind = 'adjustment' and v_reason = 'stocktake')
  ) then
    perform app.save_problem('reason_not_allowed', jsonb_build_object('reason', v_reason, 'kind', v_kind));
  end if;

  select coalesce(sum(m.delta), 0) into v_balance from inventory_movements m where m.item_id = v_item.id;

  if v_kind = 'supply' then
    v_delta := p_quantity;
  elsif v_kind = 'issue' then
    v_delta := -p_quantity;
  else
    v_delta := p_quantity - v_balance;
    if v_delta = 0 then
      perform app.save_problem('nothing_to_adjust',
        jsonb_build_object('item', v_item.code, 'counted', p_quantity::text, 'balance', v_balance::text));
    end if;
  end if;

  if v_kind = 'issue' then
    if p_destination_kind is null or p_destination_id is null then
      perform app.save_problem('destination_required');
    end if;
    if lower(p_destination_kind) not in ('member', 'unit', 'meeting') then
      perform app.save_problem('destination_kind_unknown', jsonb_build_object('kind', p_destination_kind));
    end if;
    v_destination_kind := lower(p_destination_kind)::app.inventory_destination;

    -- The person or place is in this organisation, not merely in the database.
    if v_destination_kind = 'member' and not exists (
      select 1 from members mb where mb.id = p_destination_id and mb.organization_id = v_item.organization_id
    ) then
      perform app.save_problem('destination_not_found', jsonb_build_object('kind', 'member', 'id', p_destination_id::text));
    elsif v_destination_kind = 'unit' and not exists (
      select 1 from units u join organizational_sections s on s.id = u.section_id
      where u.id = p_destination_id and s.organization_id = v_item.organization_id
    ) then
      perform app.save_problem('destination_not_found', jsonb_build_object('kind', 'unit', 'id', p_destination_id::text));
    elsif v_destination_kind = 'meeting' and not exists (
      select 1 from meetings mt join units u on u.id = mt.unit_id
      join organizational_sections s on s.id = u.section_id
      where mt.id = p_destination_id and s.organization_id = v_item.organization_id
    ) then
      perform app.save_problem('destination_not_found', jsonb_build_object('kind', 'meeting', 'id', p_destination_id::text));
    end if;
  end if;

  if v_delta < 0 and v_balance + v_delta < 0 then
    perform app.save_problem('insufficient_stock', jsonb_build_object(
      'item', v_item.code,
      'available', v_balance::text,
      'requested', (-v_delta)::text,
      'unit_of_measure', v_item.unit_of_measure));
  end if;

  insert into inventory_movements (item_id, delta, reason, actor_id, kind, destination_kind, destination_id, note)
  values (v_item.id, v_delta, v_reason, v_actor, v_kind::app.inventory_movement_kind,
          v_destination_kind, case when v_kind = 'issue' then p_destination_id else null end, v_note)
  returning id into v_movement;

  perform app.audit_write('inventory.moved', 'inventory_movements', v_movement, 'create', 'success',
    jsonb_build_object('item_id', v_item.id, 'code', v_item.code, 'kind', v_kind, 'reason', v_reason,
                       'delta', v_delta::text, 'balance_after', (v_balance + v_delta)::text,
                       'destination_kind', v_destination_kind::text, 'destination_id', p_destination_id),
    'internal');

  return jsonb_build_object(
    'movement_id', v_movement, 'item_id', v_item.id, 'kind', v_kind, 'reason', v_reason,
    'delta', v_delta, 'balance_after', v_balance + v_delta);
end $$;

revoke all on function app.inventory_move(uuid, text, numeric, text, text, uuid, text) from public;
grant execute on function app.inventory_move(uuid, text, numeric, text, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------- proving the cache is not a second truth

/**
 * Items whose stored count disagrees with their movements. It must always be empty; the database check asserts that
 * after every kind of movement, and the function is here so the assertion has one definition rather than an ad-hoc sum
 * written twice.
 */
create or replace function app.inventory_reconcile(p_organization uuid)
returns table (item_id uuid, code text, stored numeric, computed numeric)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  -- It reads, and it reads one organisation's codes and counts: the same question the store itself asks.
  if not (app.is_admin() or app.has_permission('inventory.view', null)) then
    raise exception 'not allowed to read the store' using errcode = '42501';
  end if;

  return query
  select i.id, i.code, i.quantity_on_hand,
         coalesce((select sum(m.delta) from inventory_movements m where m.item_id = i.id), 0)
  from inventory_items i
  where i.organization_id = p_organization
    and i.quantity_on_hand <> coalesce((select sum(m.delta) from inventory_movements m where m.item_id = i.id), 0);
end $$;

revoke all on function app.inventory_reconcile(uuid) from public;
revoke all on function app.inventory_reconcile(uuid) from anon;
grant execute on function app.inventory_reconcile(uuid) to authenticated;

-- ---------------------------------------------------------------- what the browser calls
-- Invoker rights, so row level security still decides what is visible; the permission is asked inside the app function.

create or replace function public.inventory_items_list(
  p_organization uuid, p_include_archived boolean default false, p_only_low boolean default false
)
returns table (
  item_id uuid, code text, name_ar text, name_en text, kind text, unit_of_measure text,
  reorder_level numeric, is_archived boolean, balance numeric, movement_count integer,
  last_movement_at timestamptz, is_low boolean
)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.inventory_items_list(p_organization, p_include_archived, p_only_low) $$;

create or replace function public.inventory_item_detail(p_item uuid)
returns jsonb language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select app.inventory_item_detail(p_item) $$;

create or replace function public.inventory_destinations(
  p_organization uuid, p_kind text, p_query text default null, p_limit integer default 20
)
returns table (destination_id uuid, label text, detail text)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.inventory_destinations(p_organization, p_kind, p_query, p_limit) $$;

create or replace function public.inventory_item_save(p_organization uuid, p_item jsonb, p_item_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.inventory_item_save(p_organization, p_item, p_item_id) $$;

create or replace function public.inventory_item_archive(p_item uuid, p_archived boolean default true)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.inventory_item_archive(p_item, p_archived) $$;

create or replace function public.inventory_move(
  p_item uuid, p_kind text, p_quantity numeric, p_reason text,
  p_destination_kind text default null, p_destination_id uuid default null, p_note text default null
)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.inventory_move(p_item, p_kind, p_quantity, p_reason, p_destination_kind, p_destination_id, p_note) $$;

revoke all on function public.inventory_items_list(uuid, boolean, boolean) from public;
revoke all on function public.inventory_item_detail(uuid) from public;
revoke all on function public.inventory_destinations(uuid, text, text, integer) from public;
revoke all on function public.inventory_item_save(uuid, jsonb, uuid) from public;
revoke all on function public.inventory_item_archive(uuid, boolean) from public;
revoke all on function public.inventory_move(uuid, text, numeric, text, text, uuid, text) from public;

revoke all on function public.inventory_items_list(uuid, boolean, boolean) from anon;
revoke all on function public.inventory_item_detail(uuid) from anon;
revoke all on function public.inventory_destinations(uuid, text, text, integer) from anon;
revoke all on function public.inventory_item_save(uuid, jsonb, uuid) from anon;
revoke all on function public.inventory_item_archive(uuid, boolean) from anon;
revoke all on function public.inventory_move(uuid, text, numeric, text, text, uuid, text) from anon;

grant execute on function public.inventory_items_list(uuid, boolean, boolean) to authenticated;
grant execute on function public.inventory_item_detail(uuid) to authenticated;
grant execute on function public.inventory_destinations(uuid, text, text, integer) to authenticated;
grant execute on function public.inventory_item_save(uuid, jsonb, uuid) to authenticated;
grant execute on function public.inventory_item_archive(uuid, boolean) to authenticated;
grant execute on function public.inventory_move(uuid, text, numeric, text, text, uuid, text) to authenticated;

-- ---------------------------------------------------------------- permissions
--
-- The catalogue from 0012 already names the five verbs this module needs (inventory.view/create/update/archive/manage)
-- and the role templates already grant them to the administrator, the logistics role, the deputy group leader and the
-- finance officer read-only. Nothing is re-granted and nothing is removed here: a second grant table would be a second
-- answer to "who may move stock".
