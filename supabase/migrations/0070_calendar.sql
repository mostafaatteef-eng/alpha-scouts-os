-- 0070_calendar.sql — M10: one table for time, and the conflicts found before anything is saved.
--
-- Every module that owns a moment — a unit meeting, an activity, a training, an occasion — needs the same four
-- answers: when, where, with whom, and **what else is happening then**. Four answers given in four places is how a
-- leader ends up double-booked: the meeting screen knows only about meetings, the activities screen only about
-- activities, and nobody is asked whether the same room is already taken.
--
-- So this file adds `calendar_entries`: one row per moment in the organisation's life, and the one table the calendar
-- reads. The rows that already exist elsewhere are **projected** into it by triggers rather than copied by hand:
--
--   * `meetings` → a `meeting` row, and `activities` → an `activity` row, maintained on insert, update and delete;
--   * an occasion or a training is written here directly (`source = 'manual'`).
--
-- Nothing is moved out of `meetings` or `activities`, and no reader of theirs is changed: the register still reads
-- `meetings.starts_at`, the activities screen still reads `activities.starts_at`. What changes is that the *calendar*
-- has one source, so a conflict is one question asked once.
--
-- Four rules shape the rest of the file:
--
--   1. **A conflict is found before the write, not after.** `app.calendar_conflicts` answers with the rows that clash
--      (same leader, same unit, same place, overlapping time) and `app.calendar_save` calls the same function and
--      refuses with a code if it returns anything. The screen asks first so the person sees the clash while the form
--      is still theirs to change.
--   2. **Overlap is half-open.** Two entries conflict when each starts before the other ends. An entry that ends at
--      10:00 and one that starts at 10:00 do not conflict — back-to-back is the normal case in a scout hall — and an
--      entry with no end is treated as one minute long rather than as an eternity that blocks the whole day.
--   3. **Time is UTC, the day is Cairo.** Every timestamp is `timestamptz` (stored in UTC); anything that asks "which
--      day is this" asks `app.cairo_today()` or a Cairo date the caller computed. A week boundary computed in the
--      server's local time moves by two hours twice a year, and Egypt has been changing its clocks again since 2023.
--   4. **A refusal is a code and its parameters** (`app.save_problem`, 0059), so the sentence lives in the locales.
--
-- Permissions are the module's own: `calendar.view` and `calendar.manage`, granted additively. No existing permission,
-- grant, policy or function is altered, and `public.has_permission` is untouched.

-- ---------------------------------------------------------------- the kinds of moment

-- The kinds of moment are **data**, not a type. The four the organisation uses today are seeded here, and a fifth —
-- «معسكر», «دورة قادة», «زيارة» — is a row inserted by an administrator, not a migration and not a deployment. Each row
-- carries its own two names, the way a unit does: the words belong to the organisation that writes them.
create table if not exists calendar_kinds (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  name_ar text not null check (btrim(name_ar) <> ''),
  name_en text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into calendar_kinds (code, name_ar, name_en, sort_order) values
  ('meeting', 'اجتماع', 'Meeting', 10),
  ('activity', 'نشاط', 'Activity', 20),
  ('event', 'مناسبة', 'Occasion', 30),
  ('training', 'تدريب', 'Training', 40)
on conflict (code) do nothing;

alter table calendar_kinds enable row level security;
drop policy if exists calendar_kinds_read on calendar_kinds;
create policy calendar_kinds_read on calendar_kinds for select to authenticated using (true);
drop policy if exists calendar_kinds_admin on calendar_kinds;
create policy calendar_kinds_admin on calendar_kinds for all to authenticated
  using (app.is_admin()) with check (app.is_admin());
revoke all on calendar_kinds from public, anon;
grant select on calendar_kinds to authenticated;
grant insert, update, delete on calendar_kinds to authenticated;

-- Where a row came from. `manual` is written here; the other two are projections of the tables that own them.
create type app.calendar_source as enum ('manual', 'meeting', 'activity');

-- ---------------------------------------------------------------- the table

create table calendar_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  kind text not null references calendar_kinds(code) on update cascade,
  source app.calendar_source not null default 'manual',
  -- The row this one mirrors, when it mirrors one. NULL for a manual entry, and the two cases are exclusive.
  source_id uuid,
  -- NULL means the whole organisation: a camp, a ceremony, a day off.
  unit_id uuid references units(id) on delete set null,
  title_ar text not null,
  title_en text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  place text,
  -- Who is answerable for the moment. NULL when nobody in particular is.
  leader_id uuid references profiles(id) on delete set null,
  notes text,
  -- A cancelled entry stays: it is a fact that it was planned and called off, and deleting it would erase the reason
  -- the hall was booked that evening.
  cancelled_at timestamptz,
  cancelled_by uuid references profiles(id),
  cancelled_reason text,
  created_by uuid references profiles(id),
  updated_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_title_ck check (btrim(title_ar) <> ''),
  constraint calendar_window_ck check (ends_at is null or ends_at > starts_at),
  constraint calendar_source_ck check (
    (source = 'manual' and source_id is null)
    or (source <> 'manual' and source_id is not null)
  )
);

-- One calendar row per meeting and per activity: the projection cannot become two rows for one meeting.
create unique index calendar_source_uq on calendar_entries (source, source_id) where source_id is not null;

create index calendar_starts_idx on calendar_entries (starts_at);
create index calendar_unit_start_idx on calendar_entries (unit_id, starts_at);
create index calendar_leader_start_idx on calendar_entries (leader_id, starts_at) where leader_id is not null;
create index calendar_place_start_idx on calendar_entries (lower(btrim(place)), starts_at) where place is not null;

comment on table calendar_entries is
  'One row per moment in the organisation. Meetings and activities are projected into it by trigger; events and '
  'trainings are written here. The calendar reads this table and nothing else.';
comment on column calendar_entries.source_id is
  'The meetings.id or activities.id this row mirrors. The pair (source, source_id) is unique.';
comment on column calendar_entries.cancelled_at is
  'A cancelled entry is kept and excluded from conflicts and from the calendar unless it is asked for.';

-- ---------------------------------------------------------------- who reads and who writes

alter table calendar_entries enable row level security;

-- Reading is by permission in the scope the row belongs to: a unit leader sees their unit's moments and the
-- organisation-wide ones; a group leader sees everything.
drop policy if exists calendar_read on calendar_entries;
create policy calendar_read on calendar_entries for select to authenticated
  using (
    app.is_admin()
    or app.has_permission('calendar.view', null)
    or (unit_id is not null and app.has_permission('calendar.view', unit_id))
  );

-- No policy grants a write to an application role: every write goes through the functions below, which ask
-- `calendar.manage` in the row's scope. A direct REST update would otherwise be a second way in that skips the
-- conflict check, and a conflict check with a bypass is not a check.
drop policy if exists calendar_admin_write on calendar_entries;
create policy calendar_admin_write on calendar_entries for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

revoke all on calendar_entries from public, anon;
grant select on calendar_entries to authenticated;
revoke insert, update, delete on calendar_entries from authenticated;

-- ---------------------------------------------------------------- the projections

/**
 * Keeps one calendar row in step with the meeting or activity it mirrors.
 *
 * One function per source table, because the columns differ: a meeting belongs to a unit and nothing else, an activity
 * belongs to the organisation and optionally to a unit. Both are written the same way — an upsert on (source,
 * source_id) — so an update to a meeting is an update to the calendar row and never a second row.
 */
create or replace function app.calendar_project(p_source app.calendar_source, p_source_id uuid, p_kind text,
  p_organization uuid, p_unit uuid, p_title_ar text, p_title_en text, p_starts timestamptz, p_ends timestamptz,
  p_place text, p_created_by uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if p_source_id is null then
    return;
  end if;

  insert into calendar_entries (
    organization_id, kind, source, source_id, unit_id, title_ar, title_en, starts_at, ends_at, place, created_by)
  values (p_organization, p_kind, p_source, p_source_id, p_unit, p_title_ar, p_title_en, p_starts, p_ends, p_place,
          p_created_by)
  on conflict (source, source_id) where source_id is not null do update set
    organization_id = excluded.organization_id,
    kind = excluded.kind,
    unit_id = excluded.unit_id,
    title_ar = excluded.title_ar,
    title_en = excluded.title_en,
    starts_at = excluded.starts_at,
    ends_at = excluded.ends_at,
    place = excluded.place,
    updated_at = now();
end $$;

revoke all on function app.calendar_project(app.calendar_source, uuid, text, uuid, uuid, text, text,
  timestamptz, timestamptz, text, uuid) from public;

/** A meeting, projected. The organisation comes from the unit's section, because a meeting has no organisation column. */
create or replace function app.calendar_from_meeting()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid;
begin
  if tg_op = 'DELETE' then
    delete from calendar_entries where source = 'meeting' and source_id = old.id;
    return old;
  end if;

  select s.organization_id into v_org
    from units u join organizational_sections s on s.id = u.section_id
   where u.id = new.unit_id;

  if v_org is null then
    return new;
  end if;

  perform app.calendar_project('meeting', new.id, 'meeting', v_org, new.unit_id, new.title_ar, new.title_en,
    new.starts_at, new.ends_at, new.place, new.created_by);
  return new;
end $$;

/** An activity, projected. Its organisation is its own column, and its place is `location`. */
create or replace function app.calendar_from_activity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if tg_op = 'DELETE' then
    delete from calendar_entries where source = 'activity' and source_id = old.id;
    return old;
  end if;

  perform app.calendar_project('activity', new.id, 'activity', new.organization_id, new.unit_id, new.title_ar,
    new.title_en, new.starts_at, new.ends_at, new.location, null);
  return new;
end $$;

drop trigger if exists calendar_from_meeting_trg on meetings;
create trigger calendar_from_meeting_trg
  after insert or update of title_ar, title_en, starts_at, ends_at, place, unit_id or delete on meetings
  for each row execute function app.calendar_from_meeting();

drop trigger if exists calendar_from_activity_trg on activities;
create trigger calendar_from_activity_trg
  after insert or update of title_ar, title_en, starts_at, ends_at, location, unit_id, organization_id or delete
  on activities
  for each row execute function app.calendar_from_activity();

-- The rows that exist now. One statement, idempotent: the upsert is the same one the triggers use.
insert into calendar_entries (organization_id, kind, source, source_id, unit_id, title_ar, title_en, starts_at,
                              ends_at, place, created_by)
select s.organization_id, 'meeting', 'meeting', m.id, m.unit_id, m.title_ar, m.title_en, m.starts_at, m.ends_at,
       m.place, m.created_by
  from meetings m
  join units u on u.id = m.unit_id
  join organizational_sections s on s.id = u.section_id
on conflict (source, source_id) where source_id is not null do update set
  starts_at = excluded.starts_at, ends_at = excluded.ends_at, title_ar = excluded.title_ar,
  title_en = excluded.title_en, place = excluded.place, unit_id = excluded.unit_id, updated_at = now();

insert into calendar_entries (organization_id, kind, source, source_id, unit_id, title_ar, title_en, starts_at,
                              ends_at, place, created_by)
select a.organization_id, 'activity', 'activity', a.id, a.unit_id, a.title_ar, a.title_en, a.starts_at, a.ends_at,
       a.location, null
  from activities a
on conflict (source, source_id) where source_id is not null do update set
  starts_at = excluded.starts_at, ends_at = excluded.ends_at, title_ar = excluded.title_ar,
  title_en = excluded.title_en, place = excluded.place, unit_id = excluded.unit_id, updated_at = now();

-- ---------------------------------------------------------------- the conflict

/**
 * What else is happening at the same time.
 *
 * Three questions, one query: the same **leader** elsewhere, the same **unit** twice, the same **place** twice. An
 * entry does not conflict with itself (`p_exclude`), and a cancelled entry conflicts with nothing — calling something
 * off is how a hall is freed.
 *
 * Overlap is half-open: `a.starts_at < b.ends_at and b.starts_at < a.ends_at`. An entry with no end is one minute
 * long, which is the smallest honest reading of "starts at nine" without inventing a duration for it. Back-to-back is
 * not an overlap.
 */
create or replace function app.calendar_conflicts(
  p_starts timestamptz,
  p_ends timestamptz,
  p_unit uuid default null,
  p_leader uuid default null,
  p_place text default null,
  p_exclude uuid default null
)
returns table (
  conflict_kind text,
  entry_id uuid,
  title_ar text,
  starts_at timestamptz,
  ends_at timestamptz,
  place text
)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  with win as (
    select p_starts as s,
           coalesce(p_ends, p_starts + interval '1 minute') as e,
           nullif(lower(btrim(coalesce(p_place, ''))), '') as place_key
  )
  select distinct
         case
           when w.place_key is not null and lower(btrim(coalesce(c.place, ''))) = w.place_key then 'place'
           when p_leader is not null and c.leader_id = p_leader then 'leader'
           else 'unit'
         end as conflict_kind,
         c.id, c.title_ar, c.starts_at, c.ends_at, c.place
    from calendar_entries c, win w
   where c.cancelled_at is null
     and (p_exclude is null or c.id <> p_exclude)
     and c.starts_at < w.e
     and w.s < coalesce(c.ends_at, c.starts_at + interval '1 minute')
     and (
       (p_unit is not null and c.unit_id = p_unit)
       or (p_leader is not null and c.leader_id = p_leader)
       or (w.place_key is not null and lower(btrim(coalesce(c.place, ''))) = w.place_key)
     )
   order by 4;
$$;

revoke all on function app.calendar_conflicts(timestamptz, timestamptz, uuid, uuid, text, uuid) from public;
grant execute on function app.calendar_conflicts(timestamptz, timestamptz, uuid, uuid, text, uuid) to authenticated;

create or replace function public.calendar_conflicts(
  p_starts timestamptz, p_ends timestamptz, p_unit uuid default null, p_leader uuid default null,
  p_place text default null, p_exclude uuid default null)
returns table (conflict_kind text, entry_id uuid, title_ar text, starts_at timestamptz, ends_at timestamptz, place text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.calendar_conflicts(p_starts, p_ends, p_unit, p_leader, p_place, p_exclude) $$;

revoke all on function public.calendar_conflicts(timestamptz, timestamptz, uuid, uuid, text, uuid) from public, anon;
grant execute on function public.calendar_conflicts(timestamptz, timestamptz, uuid, uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------- writing

/**
 * Creates or corrects one calendar entry, and refuses when it would double-book something.
 *
 * The permission is asked in the row's scope: `calendar.manage` on the unit, or at the organisation for an entry that
 * belongs to everyone. The conflict is asked through `app.calendar_conflicts` — the same function the screen calls
 * before it submits — so the answer the person saw and the answer that stopped the write cannot differ.
 */
create or replace function app.calendar_save(p_payload jsonb, p_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid;
  v_row calendar_entries%rowtype;
  v_kind text;
  v_title text;
  v_title_en text;
  v_starts timestamptz;
  v_ends timestamptz;
  v_unit uuid;
  v_leader uuid;
  v_place text;
  v_notes text;
  v_conflicts integer;
  v_kinds text;
  v_created boolean := false;
  v_id uuid;
begin
  if p_payload is null or coalesce(jsonb_typeof(p_payload), 'missing') <> 'object' then
    perform app.save_problem('entry_missing');
  end if;

  if nullif(btrim(coalesce(p_payload ->> 'title_ar', '')), '') is null then
    perform app.save_problem('title_required');
  end if;
  v_title := btrim(p_payload ->> 'title_ar');
  v_title_en := nullif(btrim(coalesce(p_payload ->> 'title_en', '')), '');

  v_kind := lower(btrim(coalesce(p_payload ->> 'kind', '')));
  if v_kind = '' or not exists (select 1 from calendar_kinds k where k.code = v_kind and k.is_active) then
    perform app.save_problem('kind_unknown', jsonb_build_object('kind', v_kind));
  end if;

  if nullif(btrim(coalesce(p_payload ->> 'starts_at', '')), '') is null then
    perform app.save_problem('start_required');
  end if;
  begin
    v_starts := (p_payload ->> 'starts_at')::timestamptz;
  exception when others then
    perform app.save_problem('start_invalid');
  end;

  -- An entry without an end is a moment, not a booking: the calendar needs a window to be able to say it overlaps.
  if nullif(btrim(coalesce(p_payload ->> 'ends_at', '')), '') is null then
    perform app.save_problem('end_required');
  end if;
  begin
    v_ends := (p_payload ->> 'ends_at')::timestamptz;
  exception when others then
    perform app.save_problem('end_invalid');
  end;
  if v_ends <= v_starts then
    perform app.save_problem('window_invalid');
  end if;

  -- The organisation comes from the unit when there is one. A calendar row that belongs to a unit belongs to that
  -- unit's organisation, and asking a global helper would answer the first organisation in the database rather than
  -- the one the row is in.
  v_unit := nullif(btrim(coalesce(p_payload ->> 'unit_id', '')), '')::uuid;
  if v_unit is not null then
    select s.organization_id into v_org
      from units u join organizational_sections s on s.id = u.section_id
     where u.id = v_unit;
    if v_org is null then
      perform app.save_problem('unit_not_found');
    end if;
  else
    v_org := app.current_organization_id();
  end if;

  v_leader := nullif(btrim(coalesce(p_payload ->> 'leader_id', '')), '')::uuid;
  if v_leader is not null and not exists (select 1 from profiles p where p.id = v_leader) then
    perform app.save_problem('leader_not_found');
  end if;

  v_place := nullif(btrim(coalesce(p_payload ->> 'place', '')), '');
  v_notes := nullif(btrim(coalesce(p_payload ->> 'notes', '')), '');

  if p_id is null then
    if not (app.is_admin()
            or (v_unit is not null and app.has_permission('calendar.manage', v_unit))
            or (v_unit is null and app.has_permission('calendar.manage', v_org))) then
      raise exception 'not allowed to add to the calendar here' using errcode = '42501';
    end if;
  else
    select * into v_row from calendar_entries where id = p_id for update;
    if not found then
      perform app.save_problem('entry_not_found');
    end if;
    if v_row.source <> 'manual' then
      -- A projected row belongs to the meeting or the activity: it is corrected there, and changing it here would be
      -- the second copy this table exists to avoid.
      perform app.save_problem('entry_projected', jsonb_build_object('source', v_row.source::text));
    end if;
    if not (app.is_admin()
            or (v_row.unit_id is not null and app.has_permission('calendar.manage', v_row.unit_id))
            or (v_row.unit_id is null and app.has_permission('calendar.manage', v_org))) then
      raise exception 'not allowed to change this calendar entry' using errcode = '42501';
    end if;
  end if;

  select count(*), string_agg(distinct cf.conflict_kind, ',')
    into v_conflicts, v_kinds
    from app.calendar_conflicts(v_starts, v_ends, v_unit, v_leader, v_place, p_id) cf;

  if v_conflicts > 0 then
    perform app.save_problem('conflict', jsonb_build_object(
      'count', v_conflicts::text,
      'kinds', coalesce(v_kinds, '')));
  end if;

  if p_id is null then
    insert into calendar_entries (organization_id, kind, source, unit_id, title_ar, title_en, starts_at, ends_at,
                                  place, leader_id, notes, created_by)
    values (v_org, v_kind, 'manual', v_unit, v_title, v_title_en, v_starts, v_ends, v_place, v_leader, v_notes,
            app.current_user_id())
    returning id into v_id;
    v_created := true;
  else
    update calendar_entries set
      kind = v_kind, unit_id = v_unit, title_ar = v_title, title_en = v_title_en, starts_at = v_starts,
      ends_at = v_ends, place = v_place, leader_id = v_leader, notes = v_notes,
      updated_by = app.current_user_id(), updated_at = now()
    where id = p_id
    returning id into v_id;
  end if;

  perform app.audit_write(
    case when v_created then 'calendar.created' else 'calendar.updated' end,
    'calendar_entries', v_id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object(
      'kind', v_kind, 'unit_id', v_unit, 'leader_id', v_leader,
      'starts_at', to_char(v_starts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'ends_at', to_char(v_ends at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'place', v_place),
    'internal');

  return jsonb_build_object('entry_id', v_id, 'created', v_created);
end $$;

revoke all on function app.calendar_save(jsonb, uuid) from public;
grant execute on function app.calendar_save(jsonb, uuid) to authenticated;

create or replace function public.calendar_save(p_payload jsonb, p_id uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.calendar_save(p_payload, p_id) $$;

revoke all on function public.calendar_save(jsonb, uuid) from public, anon;
grant execute on function public.calendar_save(jsonb, uuid) to authenticated;

/** Calling an entry off keeps it, its reason and who called it off; it leaves the conflicts and the calendar. */
create or replace function app.calendar_cancel(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row calendar_entries%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_row from calendar_entries where id = p_id for update;
  if not found then
    perform app.save_problem('entry_not_found');
  end if;
  if v_row.source <> 'manual' then
    perform app.save_problem('entry_projected', jsonb_build_object('source', v_row.source::text));
  end if;
  if not (app.is_admin()
          or (v_row.unit_id is not null and app.has_permission('calendar.manage', v_row.unit_id))
          or (v_row.unit_id is null and app.has_permission('calendar.manage', app.current_organization_id()))) then
    raise exception 'not allowed to cancel this calendar entry' using errcode = '42501';
  end if;
  if v_row.cancelled_at is not null then
    perform app.save_problem('already_cancelled');
  end if;

  update calendar_entries set
    cancelled_at = now(), cancelled_by = app.current_user_id(), cancelled_reason = v_reason, updated_at = now()
  where id = p_id;

  perform app.audit_write('calendar.cancelled', 'calendar_entries', p_id, 'update', 'success',
    jsonb_build_object('reason', v_reason, 'starts_at',
      to_char(v_row.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), 'internal');

  return jsonb_build_object('entry_id', p_id, 'cancelled', true);
end $$;

revoke all on function app.calendar_cancel(uuid, text) from public;
grant execute on function app.calendar_cancel(uuid, text) to authenticated;

create or replace function public.calendar_cancel(p_id uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.calendar_cancel(p_id, p_reason) $$;

revoke all on function public.calendar_cancel(uuid, text) from public, anon;
grant execute on function public.calendar_cancel(uuid, text) to authenticated;

-- ---------------------------------------------------------------- reading

/**
 * The entries between two instants, for the month, week or day the screen is drawing.
 *
 * The caller passes the window as UTC instants (the screen computes Cairo's boundaries), so this function never guesses
 * which day a moment belongs to. `p_unit` narrows it to one unit; without it, the caller sees the units their
 * `calendar.view` reaches plus the organisation-wide entries.
 *
 * `can_manage` is answered per row by the same rule `calendar_save` applies, so a button the screen draws and the write
 * the server accepts are the same question.
 */
create or replace function app.calendar_range(
  p_from timestamptz,
  p_to timestamptz,
  p_unit uuid default null,
  p_include_cancelled boolean default false
)
returns table (
  entry_id uuid, kind text, source text, unit_id uuid, unit_name_ar text,
  title_ar text, title_en text, starts_at timestamptz, ends_at timestamptz, place text,
  leader_id uuid, leader_name text, notes text,
  cancelled boolean, cancel_reason text, can_manage boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid;
  -- "Every unit", not "some unit": asking with a null scope answers true for a permission held anywhere, which would
  -- hand a unit leader the whole organisation's calendar. The organisation's own id is the question that means
  -- organisation-wide.
  v_all boolean;
begin
  -- The caller's organisation is the one their units sit in; a reader with no unit at all (an administrator) falls
  -- back to the organisation this installation belongs to. Without this, an organisation-wide entry is compared with
  -- whichever organisation happens to be first in the table and silently disappears from the calendar.
  select s.organization_id into v_org
    from app.my_permitted_units(array['calendar.view', 'calendar.manage']) pu
    join units u on u.id = pu.unit_id
    join organizational_sections s on s.id = u.section_id
   limit 1;
  v_org := coalesce(v_org, app.current_organization_id());
  v_all := app.is_admin() or app.has_permission('calendar.view', v_org);

  if p_from is null or p_to is null then
    raise exception 'a calendar range needs two instants' using errcode = '22023';
  end if;
  if p_to <= p_from then
    raise exception 'the range ends before it starts' using errcode = '22023';
  end if;

  -- "May this person read the calendar at all": anywhere is enough here, because the row filter below is what
  -- narrows the answer to the units their permission reaches. Asking `= p_unit` would refuse a leader who reads
  -- without a unit filter, which is exactly how a leader opens the screen.
  if not (v_all or exists (select 1 from app.my_permitted_units(array['calendar.view']))) then
    raise exception 'not allowed to read the calendar' using errcode = '42501';
  end if;

  return query
  select c.id, c.kind::text, c.source::text, c.unit_id, u.name_ar,
         c.title_ar, c.title_en, c.starts_at, c.ends_at, c.place,
         c.leader_id, p.full_name_ar, c.notes,
         (c.cancelled_at is not null), c.cancelled_reason,
         (app.is_admin()
          or (c.unit_id is not null and app.has_permission('calendar.manage', c.unit_id))
          or (c.unit_id is null and app.has_permission('calendar.manage', v_org)))
    from calendar_entries c
    left join units u on u.id = c.unit_id
    left join profiles p on p.id = c.leader_id
   where c.starts_at < p_to
     and coalesce(c.ends_at, c.starts_at) >= p_from
     and (p_include_cancelled or c.cancelled_at is null)
     and (p_unit is null or c.unit_id = p_unit)
     and (
       -- A unit's row is read by the scope its unit sits in; an organisation-wide row belongs to everyone who may
       -- read the calendar of that organisation.
       (c.unit_id is not null
        and (v_all or exists (
          select 1 from app.my_permitted_units(array['calendar.view']) pu where pu.unit_id = c.unit_id)))
       or (c.unit_id is null and c.organization_id = v_org)
     )
   order by c.starts_at, c.title_ar;
end $$;

revoke all on function app.calendar_range(timestamptz, timestamptz, uuid, boolean) from public;
grant execute on function app.calendar_range(timestamptz, timestamptz, uuid, boolean) to authenticated;

create or replace function public.calendar_range(
  p_from timestamptz, p_to timestamptz, p_unit uuid default null, p_include_cancelled boolean default false)
returns table (
  entry_id uuid, kind text, source text, unit_id uuid, unit_name_ar text,
  title_ar text, title_en text, starts_at timestamptz, ends_at timestamptz, place text,
  leader_id uuid, leader_name text, notes text,
  cancelled boolean, cancel_reason text, can_manage boolean
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.calendar_range(p_from, p_to, p_unit, p_include_cancelled) $$;

revoke all on function public.calendar_range(timestamptz, timestamptz, uuid, boolean) from public, anon;
grant execute on function public.calendar_range(timestamptz, timestamptz, uuid, boolean) to authenticated;

/**
 * The kinds a person may pick from, and the names to show for the ones already in use.
 *
 * Every row is returned with its flag: the form offers the active ones, and an entry recorded under a kind that was
 * since switched off still has a name to show. A kind is never deleted — entries point at it.
 */
create or replace function app.calendar_kind_list()
returns table (code text, name_ar text, name_en text, sort_order int, is_active boolean)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$ select k.code, k.name_ar, k.name_en, k.sort_order, k.is_active from calendar_kinds k order by k.sort_order, k.code $$;

revoke all on function app.calendar_kind_list() from public;
grant execute on function app.calendar_kind_list() to authenticated;

create or replace function public.calendar_kind_list()
returns table (code text, name_ar text, name_en text, sort_order int, is_active boolean)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.calendar_kind_list() $$;

revoke all on function public.calendar_kind_list() from public, anon;
grant execute on function public.calendar_kind_list() to authenticated;

/** The units a person may read the calendar of — the generic expansion, asked with this module's permissions. */
create or replace function app.my_calendar_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$ select * from app.my_permitted_units(array['calendar.view', 'calendar.manage']) $$;

revoke all on function app.my_calendar_units() from public;
grant execute on function app.my_calendar_units() to authenticated;

create or replace function public.my_calendar_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.my_calendar_units() $$;

revoke all on function public.my_calendar_units() from public, anon;
grant execute on function public.my_calendar_units() to authenticated;

-- ---------------------------------------------------------------- the permissions

insert into permissions (code, module, description) values
  ('calendar.view', 'calendar', 'Calendar - read the organisation''s moments'),
  ('calendar.manage', 'calendar', 'Calendar - add, correct and cancel entries')
on conflict (code) do nothing;

-- A unit leader reads their unit's calendar (the register and the centre already tell them when their meetings are);
-- adding an occasion for the whole group, or moving one, is the group leadership's.
insert into role_permissions (role_code, permission_code) values
  ('unit_leader', 'calendar.view'),
  ('gsl', 'calendar.view'), ('gsl', 'calendar.manage'),
  ('dgsl', 'calendar.view'), ('dgsl', 'calendar.manage'),
  ('admin', 'calendar.view'), ('admin', 'calendar.manage')
on conflict do nothing;
