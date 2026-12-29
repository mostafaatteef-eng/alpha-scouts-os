-- 0284_leader_plans_and_module_pickers.sql
-- The owner's ask from the 28 December inventory: «رفع خطة القائد (اجتماعات وأنشطة ومعسكرات)».
--
-- A leader plans the year on a sheet the group already uses — meetings on Thursday evenings, activities, and the camps
-- the unit will go to — and until now that sheet had nowhere to go: no table, no function, no screen. The other four
-- pieces of the same batch landed in 0251 and 0252 (the preparation sheet, the dossier, the meetings tab and the
-- patrols); this file is the fifth, and the three small reads the three screens need to name a unit, a leader and a
-- plan without a second copy of the permission rule in the browser.
--
-- What a plan row is, and is not:
--
--   * it is an **intention**: a kind (meeting / activity / camp), a title, a date, and optionally an end date, a place
--     and a note. It is not a meeting and not an activity: those are created where they happen (the centre, the
--     activities screen), and a plan row that quietly created them would fill the register with evenings nobody held.
--   * the plan of a unit is **one plan**: an upload replaces the unit's rows in one transaction, the same way 0251
--     replaces a meeting's parts. A merge would keep a row the leader deleted from their sheet, which is how a plan
--     stops matching the year it describes.
--
-- Authorization asks the doors that already exist — `app.can_access_unit` (0009), `activities.update`,
-- `meetings.update` — and adds no permission code: a key added for one module is a key every later rebuild of
-- `app.my_capabilities` has to carry, and the shell's answer is compared with `CAPABILITY_KEYS` exactly.
--
-- Idempotent: every statement is `if not exists` / `create or replace`.

-- ---------------------------------------------------------------- the plan

create table if not exists leader_plans (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references units(id) on delete cascade,
  -- One upload is one batch. The batch is what a re-upload replaces, and what an audit line can name.
  batch_id uuid not null,
  kind text not null check (kind in ('meeting', 'activity', 'camp')),
  title_ar text not null check (btrim(title_ar) <> ''),
  scheduled_on date not null,
  -- A camp ends on a later day. A meeting or an activity normally has no end date, and the column stays null for them.
  ends_on date,
  place text,
  notes text,
  uploaded_by uuid references profiles(id) on delete set null,
  uploaded_at timestamptz not null default now(),
  is_synthetic boolean not null default false,
  constraint leader_plans_span_ck check (ends_on is null or ends_on >= scheduled_on)
);

create index if not exists leader_plans_unit_idx on leader_plans (unit_id, scheduled_on);
create index if not exists leader_plans_batch_idx on leader_plans (batch_id);

comment on table leader_plans is
  'The unit''s year as the leader uploaded it: meetings, activities and camps, each a row with a date. An intention, '
  'never a meeting or an activity by itself. An upload replaces the unit''s rows in one batch (0284).';
comment on column leader_plans.batch_id is
  'The upload this row came with. A re-upload writes a new batch and deletes the previous rows of the same unit.';

alter table leader_plans enable row level security;

-- Read: whoever may open the unit's meetings or its programme. There is no write policy for an application role —
-- every write goes through `app.leader_plan_save`, which asks the door once and writes the whole plan in one
-- transaction. A second way in would be a second place where a plan could end up half-saved.
drop policy if exists leader_plans_read on leader_plans;
create policy leader_plans_read on leader_plans for select to authenticated
  using (app.can_access_unit(unit_id)
         or app.has_permission('activities.view', unit_id)
         or app.has_permission('meetings.view', unit_id));

drop policy if exists leader_plans_admin_write on leader_plans;
create policy leader_plans_admin_write on leader_plans for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

revoke all on leader_plans from public, anon;
grant select on leader_plans to authenticated;
revoke insert, update, delete on leader_plans from authenticated;

-- ---------------------------------------------------------------- writing the plan

/**
 * Saves one unit's plan: the rows the screen shows, all at once.
 *
 * Every refusal is a code (`app.save_problem`) with the position of the row that caused it, so the sentence lives in
 * the locales and the screen can point at the line rather than apologise in general.
 */
create or replace function app.leader_plan_save(p_unit uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit units%rowtype;
  v_rows jsonb;
  v_row jsonb;
  v_index int := 0;
  v_kind text;
  v_title text;
  v_start date;
  v_end date;
  v_place text;
  v_notes text;
  v_written int := 0;
  v_batch uuid := gen_random_uuid();
begin
  select * into v_unit from units where id = p_unit;
  if not found then
    perform app.save_problem('plan_unit_unknown');
  end if;

  if not (app.is_admin() or app.can_access_unit(p_unit)
          or app.has_permission('activities.update', p_unit)
          or app.has_permission('meetings.update', p_unit)) then
    raise exception 'not allowed to plan for this unit' using errcode = '42501';
  end if;

  if p_payload is null or coalesce(jsonb_typeof(p_payload), 'missing') <> 'object' then
    perform app.save_problem('plan_missing');
  end if;

  v_rows := coalesce(p_payload -> 'rows', '[]'::jsonb);
  if jsonb_typeof(v_rows) <> 'array' then
    perform app.save_problem('plan_rows_invalid');
  end if;
  if jsonb_array_length(v_rows) > 500 then
    perform app.save_problem('plan_too_long', jsonb_build_object('max', '500'));
  end if;

  -- Replaced, not merged: the screen sends the whole plan it shows.
  delete from leader_plans where unit_id = p_unit;

  for v_row in select * from jsonb_array_elements(v_rows) loop
    if coalesce(jsonb_typeof(v_row), 'missing') <> 'object' then
      perform app.save_problem('plan_rows_invalid');
    end if;

    v_kind := nullif(btrim(coalesce(v_row ->> 'kind', '')), '');
    if v_kind is null or v_kind not in ('meeting', 'activity', 'camp') then
      perform app.save_problem('plan_kind_invalid', jsonb_build_object('position', (v_index + 1)::text));
    end if;

    v_title := nullif(btrim(coalesce(v_row ->> 'title_ar', '')), '');
    if v_title is null then
      perform app.save_problem('plan_title_required', jsonb_build_object('position', (v_index + 1)::text));
    end if;

    begin
      v_start := (nullif(btrim(coalesce(v_row ->> 'scheduled_on', '')), ''))::date;
    exception when others then
      perform app.save_problem('plan_date_invalid', jsonb_build_object('position', (v_index + 1)::text));
    end;
    if v_start is null then
      perform app.save_problem('plan_date_invalid', jsonb_build_object('position', (v_index + 1)::text));
    end if;

    begin
      v_end := (nullif(btrim(coalesce(v_row ->> 'ends_on', '')), ''))::date;
    exception when others then
      perform app.save_problem('plan_date_invalid', jsonb_build_object('position', (v_index + 1)::text));
    end;
    if v_end is not null and v_end < v_start then
      perform app.save_problem('plan_span_invalid', jsonb_build_object('position', (v_index + 1)::text));
    end if;

    v_place := nullif(btrim(coalesce(v_row ->> 'place', '')), '');
    v_notes := nullif(btrim(coalesce(v_row ->> 'notes', '')), '');

    insert into leader_plans (unit_id, batch_id, kind, title_ar, scheduled_on, ends_on, place, notes, uploaded_by)
    values (p_unit, v_batch, v_kind, v_title, v_start, v_end, v_place, v_notes, app.current_user_id());

    v_index := v_index + 1;
    v_written := v_written + 1;
  end loop;

  perform app.audit_write('plan.uploaded', 'units', p_unit, 'update', 'success',
    jsonb_build_object('rows', v_written::text, 'batch_id', v_batch::text), 'internal');

  return jsonb_build_object('unit_id', p_unit, 'rows', v_written, 'batch_id', v_batch);
end $$;

revoke all on function app.leader_plan_save(uuid, jsonb) from public;
grant execute on function app.leader_plan_save(uuid, jsonb) to authenticated;

create or replace function public.leader_plan_save(p_unit uuid, p_payload jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.leader_plan_save(p_unit, p_payload) $$;

revoke all on function public.leader_plan_save(uuid, jsonb) from public, anon;
grant execute on function public.leader_plan_save(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- reading the plan

/**
 * The unit's plan as it is stored: what the screen lists under the upload box.
 *
 * The name of the person who uploaded it travels with every row, because a plan is somebody's commitment and not a
 * table that filled itself.
 */
create or replace function app.unit_leader_plans(p_unit uuid)
returns table (
  plan_id uuid, kind text, title_ar text, scheduled_on date, ends_on date, place text, notes text,
  uploaded_by_name text, uploaded_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.can_access_unit(p_unit)
          or app.has_permission('activities.view', p_unit)
          or app.has_permission('meetings.view', p_unit)) then
    raise exception 'not allowed to read the plan of this unit' using errcode = '42501';
  end if;

  return query
  select lp.id, lp.kind, lp.title_ar, lp.scheduled_on, lp.ends_on, lp.place, lp.notes,
         (select p.full_name_ar from profiles p where p.id = lp.uploaded_by),
         lp.uploaded_at
    from leader_plans lp
   where lp.unit_id = p_unit
   order by lp.scheduled_on, lp.kind, lp.title_ar;
end $$;

revoke all on function app.unit_leader_plans(uuid) from public;
grant execute on function app.unit_leader_plans(uuid) to authenticated;

create or replace function public.unit_leader_plans(p_unit uuid)
returns table (
  plan_id uuid, kind text, title_ar text, scheduled_on date, ends_on date, place text, notes text,
  uploaded_by_name text, uploaded_at timestamptz
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.unit_leader_plans(p_unit) $$;

revoke all on function public.unit_leader_plans(uuid) from public, anon;
grant execute on function public.unit_leader_plans(uuid) to authenticated;

-- ---------------------------------------------------------------- the unit pickers
-- The patrols and the plans ask for a unit before anything else, and the list they offer has to be the same list the
-- read behind them accepts. `unit_patrols` (0252) and `unit_leader_plans` ask `can_access_unit` **or** a permission,
-- and `app.my_permitted_units` answers only the permission half — a unit leader by appointment holds no code, so the
-- generic picker would hide the unit they run. These two functions ask the whole question, once, for their own module.

/** The units whose patrols this account may read: the door `unit_patrols` and `patrol_detail` already ask. */
create or replace function app.my_patrol_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select u.id, u.code, u.name_ar,
         case when app.is_admin() then 'organization' else 'unit' end
    from units u
   where u.is_active
     and (app.can_access_unit(u.id) or app.has_permission('members.view', u.id))
   order by u.name_ar
$$;

revoke all on function app.my_patrol_units() from public;
grant execute on function app.my_patrol_units() to authenticated;

create or replace function public.my_patrol_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.my_patrol_units() $$;

revoke all on function public.my_patrol_units() from public, anon;
grant execute on function public.my_patrol_units() to authenticated;

/** The units whose plan this account may read or write: the door `leader_plan_save` asks. */
create or replace function app.my_plan_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select u.id, u.code, u.name_ar,
         case when app.is_admin() then 'organization' else 'unit' end
    from units u
   where u.is_active
     and (app.can_access_unit(u.id)
          or app.has_permission('activities.view', u.id) or app.has_permission('activities.update', u.id)
          or app.has_permission('meetings.view', u.id) or app.has_permission('meetings.update', u.id))
   order by u.name_ar
$$;

revoke all on function app.my_plan_units() from public;
grant execute on function app.my_plan_units() to authenticated;

create or replace function public.my_plan_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.my_plan_units() $$;

revoke all on function public.my_plan_units() from public, anon;
grant execute on function public.my_plan_units() to authenticated;

-- ---------------------------------------------------------------- the leaders of a unit
-- A part of a meeting is run by a leader or by a scout (0251 carries both columns). The scouts come from
-- `unit_patrol_candidates` (0252); the leaders had no read at all, so the preparation screen could only ever name a
-- scout — half of what the sheet's own column allows.

create or replace function app.unit_leaders(p_unit uuid)
returns table (profile_id uuid, full_name_ar text, title_ar text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.can_access_unit(p_unit) or app.has_permission('members.view', p_unit)) then
    raise exception 'not allowed to read the leaders of this unit' using errcode = '42501';
  end if;

  return query
  select p.id, p.full_name_ar, coalesce(max(lp.title_ar), '')::text
    from profiles p
    left join leadership_positions lp
      on lp.user_id = p.id and lp.unit_id = p_unit
     and (lp.ends_on is null or lp.ends_on >= current_date)
   where p.is_active
     and (lp.id is not null
          or exists (select 1 from user_roles ur
                      where ur.user_id = p.id and ur.scope_type = 'unit' and ur.scope_id = p_unit))
   group by p.id, p.full_name_ar
   order by p.full_name_ar;
end $$;

revoke all on function app.unit_leaders(uuid) from public;
grant execute on function app.unit_leaders(uuid) to authenticated;

create or replace function public.unit_leaders(p_unit uuid)
returns table (profile_id uuid, full_name_ar text, title_ar text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.unit_leaders(p_unit) $$;

revoke all on function public.unit_leaders(uuid) from public, anon;
grant execute on function public.unit_leaders(uuid) to authenticated;

comment on function app.unit_leaders(uuid) is
  'The adults who run a unit: an active leadership post, or a role held at the unit itself (0284).';

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0284', 'leader_plans_and_module_pickers', 'asos-agent', now())
on conflict (version) do nothing;
