-- 0251_meetings_preparation_and_patrol_audience.sql
-- The owner's 3:17 and 2:24 asks: a meeting that is actually prepared, and one screen that opens it.
--
-- Today `meetings` holds a title, a time and a place. What a leader needs before an evening is the thing the
-- organisation actually plans with: how the time is divided, what each part is about, which tools it needs, and who
-- is responsible for it. None of that exists, so the register built in 0054 records attendance at a meeting nobody
-- wrote down, and there is no route that opens one meeting at all.
--
-- Three pieces, all additive:
--
--   1. `meeting_agenda_items` — one row per part of the meeting: its length, its topic, its tools, its responsible
--      person. The timeline is **derived** from `meetings.starts_at` and the order of the parts rather than stored:
--      a meeting moved by half an hour moves its parts with it, and a stored copy would silently disagree.
--   2. `meetings.preparation_notes` / `prepared_by` / `prepared_at` — the sheet's own header, so "prepared" is a
--      fact with a person and a time on it, not an impression.
--   3. `meetings.subunit_id` and `calendar_entries.subunit_id` — the owner's 2:40: the audience of a moment can be a
--      patrol, not only the whole unit. `subunits` already exists (0014, types include «الطلائع»); nothing addressed
--      one until now.
--
-- Authorization is not a new permission. The rule a meeting already follows is `app.can_access_unit(unit_id)` (0009
-- `meetings_write`): whoever may write the meeting may write its preparation. `meetings.update` is accepted as well,
-- because a role that holds it is a role that may edit meetings. Both are existing doors; this file adds none.
--
-- Idempotent: every statement is `if not exists` / `create or replace`, and the two table functions whose row shape
-- grows are dropped and rebuilt with their old columns first and the new ones appended.

-- ---------------------------------------------------------------- the audience

alter table meetings add column if not exists subunit_id uuid references subunits(id) on delete set null;
alter table calendar_entries add column if not exists subunit_id uuid references subunits(id) on delete set null;

create index if not exists meetings_subunit_idx on meetings (subunit_id) where subunit_id is not null;
create index if not exists calendar_subunit_start_idx on calendar_entries (subunit_id, starts_at)
  where subunit_id is not null;

comment on column meetings.subunit_id is
  'The patrol this meeting is for. NULL means the whole unit, which is what every meeting before 0251 meant.';
comment on column calendar_entries.subunit_id is
  'The patrol a moment is for. NULL means the whole unit (or the whole organisation when unit_id is null too).';

-- A patrol belongs to exactly one unit, so an audience naming a patrol of another unit is a mistake that would make
-- the row invisible to the people it is for. Refused at the write, where it can still be corrected.
create or replace function app.check_meeting_subunit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if new.subunit_id is not null
     and not exists (select 1 from subunits s where s.id = new.subunit_id and s.unit_id = new.unit_id) then
    raise exception 'the patrol % is not in this meeting''s unit', new.subunit_id using errcode = '22023',
      hint = 'a meeting''s audience is its own unit, or a patrol inside it';
  end if;
  return new;
end $$;

revoke all on function app.check_meeting_subunit() from public;

drop trigger if exists meetings_subunit_trg on meetings;
create trigger meetings_subunit_trg
  before insert or update of unit_id, subunit_id on meetings
  for each row execute function app.check_meeting_subunit();

-- ---------------------------------------------------------------- the preparation sheet

alter table meetings add column if not exists preparation_notes text;
alter table meetings add column if not exists prepared_by uuid references profiles(id) on delete set null;
alter table meetings add column if not exists prepared_at timestamptz;

comment on column meetings.preparation_notes is
  'What the leader wants written above the parts: the aim of the evening, a reminder, a warning.';

create table if not exists meeting_agenda_items (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references meetings(id) on delete cascade,
  -- The order the parts run in. The time each one starts is computed from the meeting and the lengths before it.
  position int not null default 0 check (position >= 0),
  duration_minutes int not null default 15 check (duration_minutes between 1 and 600),
  topic_ar text not null check (btrim(topic_ar) <> ''),
  tools_ar text,
  -- Who runs this part: a leader (a profile) or a scout (a member, a patrol leader for instance). One of them, never
  -- both: a part with two owners is a part with none.
  responsible_profile_id uuid references profiles(id) on delete set null,
  responsible_member_id uuid references members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint meeting_agenda_responsible_ck check (responsible_profile_id is null or responsible_member_id is null)
);

create index if not exists meeting_agenda_meeting_idx on meeting_agenda_items (meeting_id, position);

comment on table meeting_agenda_items is
  'One part of a prepared meeting: how long it takes, what it is about, the tools it needs and who runs it. The '
  'timeline is derived from meetings.starts_at and the order of the rows, never stored.';

alter table meeting_agenda_items enable row level security;

drop policy if exists meeting_agenda_read on meeting_agenda_items;
create policy meeting_agenda_read on meeting_agenda_items for select to authenticated
  using (app.can_access_unit((select m.unit_id from meetings m where m.id = meeting_id)));

-- No write policy for an application role: every write goes through `app.meeting_preparation_save`, which asks the
-- same door as the meeting itself and writes the whole sheet in one transaction. A second way in would be a second
-- place where the parts could end up half-saved.
drop policy if exists meeting_agenda_admin_write on meeting_agenda_items;
create policy meeting_agenda_admin_write on meeting_agenda_items for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

revoke all on meeting_agenda_items from public, anon;
grant select on meeting_agenda_items to authenticated;
revoke insert, update, delete on meeting_agenda_items from authenticated;

drop trigger if exists meeting_agenda_touch on meeting_agenda_items;
create trigger meeting_agenda_touch before update on meeting_agenda_items
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- the calendar carries the audience

-- The projection gained a column, so the function is replaced with one more argument and the old signature dropped
-- after the triggers have moved. The body is 0070's, with `subunit_id` carried the same way `unit_id` is.
create or replace function app.calendar_project(p_source app.calendar_source, p_source_id uuid, p_kind text,
  p_organization uuid, p_unit uuid, p_subunit uuid, p_title_ar text, p_title_en text, p_starts timestamptz,
  p_ends timestamptz, p_place text, p_created_by uuid)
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
    organization_id, kind, source, source_id, unit_id, subunit_id, title_ar, title_en, starts_at, ends_at, place,
    created_by)
  values (p_organization, p_kind, p_source, p_source_id, p_unit, p_subunit, p_title_ar, p_title_en, p_starts, p_ends,
          p_place, p_created_by)
  on conflict (source, source_id) where source_id is not null do update set
    organization_id = excluded.organization_id,
    kind = excluded.kind,
    unit_id = excluded.unit_id,
    subunit_id = excluded.subunit_id,
    title_ar = excluded.title_ar,
    title_en = excluded.title_en,
    starts_at = excluded.starts_at,
    ends_at = excluded.ends_at,
    place = excluded.place,
    updated_at = now();
end $$;

revoke all on function app.calendar_project(app.calendar_source, uuid, text, uuid, uuid, uuid, text, text,
  timestamptz, timestamptz, text, uuid) from public;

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

  perform app.calendar_project('meeting', new.id, 'meeting', v_org, new.unit_id, new.subunit_id, new.title_ar,
    new.title_en, new.starts_at, new.ends_at, new.place, new.created_by);
  return new;
end $$;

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

  perform app.calendar_project('activity', new.id, 'activity', new.organization_id, new.unit_id, null, new.title_ar,
    new.title_en, new.starts_at, new.ends_at, new.location, null);
  return new;
end $$;

drop trigger if exists calendar_from_meeting_trg on meetings;
create trigger calendar_from_meeting_trg
  after insert or update of title_ar, title_en, starts_at, ends_at, place, unit_id, subunit_id or delete on meetings
  for each row execute function app.calendar_from_meeting();

drop trigger if exists calendar_from_activity_trg on activities;
create trigger calendar_from_activity_trg
  after insert or update of title_ar, title_en, starts_at, ends_at, location, unit_id, organization_id or delete
  on activities
  for each row execute function app.calendar_from_activity();

-- The old signature has no caller left: both trigger functions above were replaced to call the new one.
drop function if exists app.calendar_project(app.calendar_source, uuid, text, uuid, uuid, text, text, timestamptz,
  timestamptz, text, uuid);

-- Rows that already exist keep subunit_id null, which is exactly what they meant.

-- ---------------------------------------------------------------- saving a calendar entry learns the patrol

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
  v_subunit uuid;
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

  -- The patrol audience: it has to be a patrol of the unit the entry belongs to, for the same reason the meeting
  -- trigger refuses anything else — a row addressed to a patrol nobody in it can see is a row that never happened.
  v_subunit := nullif(btrim(coalesce(p_payload ->> 'subunit_id', '')), '')::uuid;
  if v_subunit is not null then
    if v_unit is null or not exists (select 1 from subunits s where s.id = v_subunit and s.unit_id = v_unit) then
      perform app.save_problem('subunit_not_in_unit');
    end if;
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
    insert into calendar_entries (organization_id, kind, source, unit_id, subunit_id, title_ar, title_en, starts_at,
                                  ends_at, place, leader_id, notes, created_by)
    values (v_org, v_kind, 'manual', v_unit, v_subunit, v_title, v_title_en, v_starts, v_ends, v_place, v_leader,
            v_notes, app.current_user_id())
    returning id into v_id;
    v_created := true;
  else
    update calendar_entries set
      kind = v_kind, unit_id = v_unit, subunit_id = v_subunit, title_ar = v_title, title_en = v_title_en,
      starts_at = v_starts, ends_at = v_ends, place = v_place, leader_id = v_leader, notes = v_notes,
      updated_by = app.current_user_id(), updated_at = now()
    where id = p_id
    returning id into v_id;
  end if;

  perform app.audit_write(
    case when v_created then 'calendar.created' else 'calendar.updated' end,
    'calendar_entries', v_id, case when v_created then 'create' else 'update' end, 'success',
    jsonb_build_object(
      'kind', v_kind, 'unit_id', v_unit, 'subunit_id', v_subunit, 'leader_id', v_leader,
      'starts_at', to_char(v_starts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'ends_at', to_char(v_ends at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'place', v_place),
    'internal');

  return jsonb_build_object('entry_id', v_id, 'created', v_created);
end $$;

revoke all on function app.calendar_save(jsonb, uuid) from public;
grant execute on function app.calendar_save(jsonb, uuid) to authenticated;

-- `calendar_range` answers with the patrol as well: the row shape grows, so it is rebuilt with the old columns first.
drop function if exists public.calendar_range(timestamptz, timestamptz, uuid, boolean);
drop function if exists app.calendar_range(timestamptz, timestamptz, uuid, boolean);

create or replace function app.calendar_range(
  p_from timestamptz,
  p_to timestamptz,
  p_unit uuid default null,
  p_include_cancelled boolean default false
)
returns table (
  entry_id uuid, kind text, source text, unit_id uuid, unit_name_ar text,
  subunit_id uuid, subunit_name_ar text,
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
  v_all boolean;
begin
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

  if not (v_all or exists (select 1 from app.my_permitted_units(array['calendar.view']))) then
    raise exception 'not allowed to read the calendar' using errcode = '42501';
  end if;

  return query
  select c.id, c.kind::text, c.source::text, c.unit_id, u.name_ar,
         c.subunit_id, su.name_ar,
         c.title_ar, c.title_en, c.starts_at, c.ends_at, c.place,
         c.leader_id, p.full_name_ar, c.notes,
         (c.cancelled_at is not null), c.cancelled_reason,
         (app.is_admin()
          or (c.unit_id is not null and app.has_permission('calendar.manage', c.unit_id))
          or (c.unit_id is null and app.has_permission('calendar.manage', v_org)))
    from calendar_entries c
    left join units u on u.id = c.unit_id
    left join subunits su on su.id = c.subunit_id
    left join profiles p on p.id = c.leader_id
   where c.starts_at < p_to
     and coalesce(c.ends_at, c.starts_at) >= p_from
     and (p_include_cancelled or c.cancelled_at is null)
     and (p_unit is null or c.unit_id = p_unit)
     and (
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
  subunit_id uuid, subunit_name_ar text,
  title_ar text, title_en text, starts_at timestamptz, ends_at timestamptz, place text,
  leader_id uuid, leader_name text, notes text,
  cancelled boolean, cancel_reason text, can_manage boolean
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.calendar_range(p_from, p_to, p_unit, p_include_cancelled) $$;

revoke all on function public.calendar_range(timestamptz, timestamptz, uuid, boolean) from public, anon;
grant execute on function public.calendar_range(timestamptz, timestamptz, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- the patrols a person may address

/**
 * The patrols of the units a person may write meetings in — the picker behind «الجمهور».
 *
 * Returned with the unit they belong to, because the form asks for a unit first and a patrol second; a flat list of
 * every patrol in the organisation would let the form offer one from a unit the person cannot write to.
 */
create or replace function app.my_meeting_subunits()
returns table (subunit_id uuid, subunit_name_ar text, unit_id uuid, unit_name_ar text)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select s.id, coalesce(s.name_ar, s.code), u.id, u.name_ar
    from subunits s
    join units u on u.id = s.unit_id
   where s.is_active
     and exists (
       select 1 from app.my_permitted_units(array['meetings.view', 'meetings.update', 'attendance.view',
                                                'attendance.update', 'calendar.view', 'calendar.manage']) pu
        where pu.unit_id = u.id)
   order by u.name_ar, coalesce(s.name_ar, s.code);
$$;

revoke all on function app.my_meeting_subunits() from public;
grant execute on function app.my_meeting_subunits() to authenticated;

create or replace function public.my_meeting_subunits()
returns table (subunit_id uuid, subunit_name_ar text, unit_id uuid, unit_name_ar text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.my_meeting_subunits() $$;

revoke all on function public.my_meeting_subunits() from public, anon;
grant execute on function public.my_meeting_subunits() to authenticated;

-- ---------------------------------------------------------------- one meeting, opened

/**
 * Everything the screen that opens a meeting needs, in one answer.
 *
 * The owner's 2:24 is one sentence — «لا أستطيع فتح الاجتماع» — and the fix is not a new page beside the register:
 * it is one place that shows the meeting, its preparation and its attendance together. Three reads in one call, so a
 * half-drawn screen cannot show a preparation from one meeting beside a register from another.
 *
 * `can_prepare` is the same door `meeting_preparation_save` asks (`app.can_access_unit` or `meetings.update`), and
 * `can_record` is the same condition `record_attendance` applies, so a button the screen draws and a write the server
 * accepts are the same question.
 */
create or replace function app.meeting_dossier(p_meeting uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row meetings%rowtype;
  v_unit_name text;
  v_subunit_name text;
  v_members int;
  v_recorded int;
  v_present int;
  v_absent int;
  v_excused int;
  v_late int;
  v_agenda jsonb;
  v_minutes int;
begin
  select * into v_row from meetings where id = p_meeting;
  if not found then
    perform app.save_problem('meeting_not_found');
  end if;

  if not (app.can_access_unit(v_row.unit_id) or app.has_permission('meetings.view', v_row.unit_id)) then
    raise exception 'not allowed to open this meeting' using errcode = '42501';
  end if;

  select u.name_ar into v_unit_name from units u where u.id = v_row.unit_id;
  select su.name_ar into v_subunit_name from subunits su where su.id = v_row.subunit_id;

  select count(*)::int into v_members
    from members mb
   where mb.unit_id = v_row.unit_id and mb.status = 'active'
     and (v_row.subunit_id is null or mb.subunit_id = v_row.subunit_id);

  select count(*)::int,
         count(*) filter (where a.state = 'present')::int,
         count(*) filter (where a.state = 'absent')::int,
         count(*) filter (where a.state = 'excused')::int,
         count(*) filter (where a.state = 'late')::int
    into v_recorded, v_present, v_absent, v_excused, v_late
    from attendance a
   where a.meeting_id = p_meeting;

  select coalesce(sum(i.duration_minutes), 0)::int into v_minutes
    from meeting_agenda_items i where i.meeting_id = p_meeting;

  select coalesce(jsonb_agg(part order by part_ord), '[]'::jsonb) into v_agenda
    from (
      select jsonb_build_object(
               'id', i.id,
               'position', i.position,
               'duration_minutes', i.duration_minutes,
               'starts_at', v_row.starts_at + make_interval(mins => coalesce((
                 select sum(prev.duration_minutes) from meeting_agenda_items prev
                  where prev.meeting_id = i.meeting_id and prev.position < i.position), 0)::int),
               'ends_at', v_row.starts_at + make_interval(mins => coalesce((
                 select sum(prev.duration_minutes) from meeting_agenda_items prev
                  where prev.meeting_id = i.meeting_id and prev.position <= i.position), 0)::int),
               'topic_ar', i.topic_ar,
               'tools_ar', i.tools_ar,
               'responsible_name', coalesce(
                 (select p.full_name_ar from profiles p where p.id = i.responsible_profile_id),
                 (select (mb.first_name_ar || ' ' || mb.last_name_ar) from members mb where mb.id = i.responsible_member_id)),
               'responsible_kind', case when i.responsible_profile_id is not null then 'leader'
                                        when i.responsible_member_id is not null then 'scout'
                                        else null end,
               'responsible_profile_id', i.responsible_profile_id,
               'responsible_member_id', i.responsible_member_id) as part,
             i.position as part_ord
        from meeting_agenda_items i
       where i.meeting_id = p_meeting
    ) parts;

  return jsonb_build_object(
    'meeting', jsonb_build_object(
      'id', v_row.id,
      'title_ar', v_row.title_ar,
      'title_en', v_row.title_en,
      'starts_at', v_row.starts_at,
      'ends_at', v_row.ends_at,
      'place', v_row.place,
      'unit_id', v_row.unit_id,
      'unit_name_ar', v_unit_name,
      'subunit_id', v_row.subunit_id,
      'subunit_name_ar', v_subunit_name,
      'preparation_notes', v_row.preparation_notes,
      'prepared_by_name', (select p.full_name_ar from profiles p where p.id = v_row.prepared_by),
      'prepared_at', v_row.prepared_at),
    'agenda', v_agenda,
    'agenda_minutes', v_minutes,
    'attendance', jsonb_build_object(
      'members', v_members,
      'recorded', v_recorded,
      'present', v_present,
      'absent', v_absent,
      'excused', v_excused,
      'late', v_late,
      'open', (now() >= v_row.starts_at)),
    'can_prepare', (app.is_admin() or app.has_permission('meetings.update', v_row.unit_id)
                    or app.can_access_unit(v_row.unit_id)),
    'can_record', (app.is_admin() or app.has_permission('attendance.update', v_row.unit_id)));
end $$;

revoke all on function app.meeting_dossier(uuid) from public;
grant execute on function app.meeting_dossier(uuid) to authenticated;

create or replace function public.meeting_dossier(p_meeting uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.meeting_dossier(p_meeting) $$;

revoke all on function public.meeting_dossier(uuid) from public, anon;
grant execute on function public.meeting_dossier(uuid) to authenticated;

-- ---------------------------------------------------------------- the meetings of a unit, as a tab lists them

/**
 * The «الاجتماعات» tab: the unit's meetings with just enough about each to decide which one to open.
 *
 * `has_preparation` is not "the sheet is perfect" — it is whether anybody wrote anything at all, which is the one
 * thing the list can honestly say without opening every meeting.
 */
create or replace function app.leader_meetings(p_unit uuid, p_limit integer default 50)
returns table (
  meeting_id uuid, title_ar text, starts_at timestamptz, ends_at timestamptz, place text,
  subunit_id uuid, subunit_name_ar text,
  agenda_count integer, preparation_minutes integer, preparation_notes text,
  has_preparation boolean, member_count integer, recorded_count integer,
  can_prepare boolean, can_record boolean, open_now boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.can_access_unit(p_unit) or app.has_permission('meetings.view', p_unit)) then
    raise exception 'not allowed to read the meetings of this unit' using errcode = '42501';
  end if;

  return query
  select m.id, m.title_ar, m.starts_at, m.ends_at, m.place,
         m.subunit_id, su.name_ar,
         (select count(*)::int from meeting_agenda_items i where i.meeting_id = m.id),
         (select coalesce(sum(i.duration_minutes), 0)::int from meeting_agenda_items i where i.meeting_id = m.id),
         m.preparation_notes,
         (m.preparation_notes is not null
          or exists (select 1 from meeting_agenda_items i where i.meeting_id = m.id)),
         (select count(*)::int from members mb
           where mb.unit_id = m.unit_id and mb.status = 'active'
             and (m.subunit_id is null or mb.subunit_id = m.subunit_id)),
         (select count(*)::int from attendance a where a.meeting_id = m.id),
         (app.is_admin() or app.has_permission('meetings.update', m.unit_id) or app.can_access_unit(m.unit_id)),
         (app.is_admin() or app.has_permission('attendance.update', m.unit_id)),
         (now() >= m.starts_at)
    from meetings m
    left join subunits su on su.id = m.subunit_id
   where m.unit_id = p_unit
   order by m.starts_at desc
   limit greatest(coalesce(p_limit, 50), 1);
end $$;

revoke all on function app.leader_meetings(uuid, integer) from public;
grant execute on function app.leader_meetings(uuid, integer) to authenticated;

create or replace function public.leader_meetings(p_unit uuid, p_limit integer default 50)
returns table (
  meeting_id uuid, title_ar text, starts_at timestamptz, ends_at timestamptz, place text,
  subunit_id uuid, subunit_name_ar text,
  agenda_count integer, preparation_minutes integer, preparation_notes text,
  has_preparation boolean, member_count integer, recorded_count integer,
  can_prepare boolean, can_record boolean, open_now boolean
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.leader_meetings(p_unit, p_limit) $$;

revoke all on function public.leader_meetings(uuid, integer) from public, anon;
grant execute on function public.leader_meetings(uuid, integer) to authenticated;

/** The units whose meetings this person may open — the tab's unit picker, asked with the meeting module's doors. */
create or replace function app.my_meeting_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$ select * from app.my_permitted_units(array['meetings.view', 'meetings.update', 'attendance.view',
                                               'attendance.update']) $$;

revoke all on function app.my_meeting_units() from public;
grant execute on function app.my_meeting_units() to authenticated;

create or replace function public.my_meeting_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.my_meeting_units() $$;

revoke all on function public.my_meeting_units() from public, anon;
grant execute on function public.my_meeting_units() to authenticated;

-- ---------------------------------------------------------------- writing the sheet

/**
 * Saves one meeting's preparation: the note above it and the parts, all at once.
 *
 * The parts are **replaced**, not merged: a preparation sheet is one sheet, and the screen sends what it shows. A
 * merge would keep a part somebody deleted, which is how a sheet stops matching the evening it describes.
 *
 * Every refusal is a code (`app.save_problem`), so the sentence lives in the locales and the screen names the field
 * rather than apologising in general.
 */
create or replace function app.meeting_preparation_save(p_meeting uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row meetings%rowtype;
  v_notes text;
  v_items jsonb;
  v_item jsonb;
  v_index int := 0;
  v_topic text;
  v_duration int;
  v_tools text;
  v_profile uuid;
  v_member uuid;
  v_written int := 0;
begin
  select * into v_row from meetings where id = p_meeting for update;
  if not found then
    perform app.save_problem('meeting_not_found');
  end if;

  if not (app.is_admin() or app.has_permission('meetings.update', v_row.unit_id)
          or app.can_access_unit(v_row.unit_id)) then
    raise exception 'not allowed to prepare this meeting' using errcode = '42501';
  end if;

  if p_payload is null or coalesce(jsonb_typeof(p_payload), 'missing') <> 'object' then
    perform app.save_problem('preparation_missing');
  end if;

  v_notes := nullif(btrim(coalesce(p_payload ->> 'notes', '')), '');
  v_items := coalesce(p_payload -> 'items', '[]'::jsonb);
  if jsonb_typeof(v_items) <> 'array' then
    perform app.save_problem('preparation_items_invalid');
  end if;
  if jsonb_array_length(v_items) > 40 then
    perform app.save_problem('preparation_too_long', jsonb_build_object('max', '40'));
  end if;

  delete from meeting_agenda_items where meeting_id = p_meeting;

  for v_item in select * from jsonb_array_elements(v_items) loop
    if coalesce(jsonb_typeof(v_item), 'missing') <> 'object' then
      perform app.save_problem('preparation_items_invalid');
    end if;

    v_topic := nullif(btrim(coalesce(v_item ->> 'topic_ar', '')), '');
    if v_topic is null then
      perform app.save_problem('preparation_topic_required', jsonb_build_object('position', (v_index + 1)::text));
    end if;

    begin
      v_duration := coalesce(nullif(btrim(coalesce(v_item ->> 'duration_minutes', '')), '')::int, 15);
    exception when others then
      perform app.save_problem('preparation_duration_invalid', jsonb_build_object('position', (v_index + 1)::text));
    end;
    if v_duration < 1 or v_duration > 600 then
      perform app.save_problem('preparation_duration_invalid', jsonb_build_object('position', (v_index + 1)::text));
    end if;

    v_tools := nullif(btrim(coalesce(v_item ->> 'tools_ar', '')), '');
    v_profile := nullif(btrim(coalesce(v_item ->> 'responsible_profile_id', '')), '')::uuid;
    v_member := nullif(btrim(coalesce(v_item ->> 'responsible_member_id', '')), '')::uuid;

    if v_profile is not null and v_member is not null then
      perform app.save_problem('preparation_one_responsible', jsonb_build_object('position', (v_index + 1)::text));
    end if;
    if v_profile is not null and not exists (select 1 from profiles p where p.id = v_profile) then
      perform app.save_problem('preparation_responsible_unknown', jsonb_build_object('position', (v_index + 1)::text));
    end if;
    -- A scout named on a part is a scout of this unit: a part run by somebody the unit does not contain is a part
    -- nobody can follow up on.
    if v_member is not null
       and not exists (select 1 from members mb where mb.id = v_member and mb.unit_id = v_row.unit_id) then
      perform app.save_problem('preparation_responsible_unknown', jsonb_build_object('position', (v_index + 1)::text));
    end if;

    insert into meeting_agenda_items (meeting_id, position, duration_minutes, topic_ar, tools_ar,
                                      responsible_profile_id, responsible_member_id)
    values (p_meeting, v_index, v_duration, v_topic, v_tools, v_profile, v_member);
    v_index := v_index + 1;
    v_written := v_written + 1;
  end loop;

  update meetings set
    preparation_notes = v_notes,
    prepared_by = app.current_user_id(),
    prepared_at = now()
  where id = p_meeting;

  perform app.audit_write('meeting.prepared', 'meetings', p_meeting, 'update', 'success',
    jsonb_build_object('parts', v_written::text,
      'minutes', coalesce((select sum(duration_minutes) from meeting_agenda_items where meeting_id = p_meeting), 0)::text),
    'internal');

  return jsonb_build_object('meeting_id', p_meeting, 'parts', v_written);
end $$;

revoke all on function app.meeting_preparation_save(uuid, jsonb) from public;
grant execute on function app.meeting_preparation_save(uuid, jsonb) to authenticated;

create or replace function public.meeting_preparation_save(p_meeting uuid, p_payload jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.meeting_preparation_save(p_meeting, p_payload) $$;

revoke all on function public.meeting_preparation_save(uuid, jsonb) from public, anon;
grant execute on function public.meeting_preparation_save(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- the permission that was already there

-- `meetings.*` has existed since 0012 and no role template ever granted the module to a unit leader: their meetings
-- were writable through `app.can_access_unit` (0009) and not through a permission at all. The preparation asks the
-- same door as the meeting, so nothing has to be granted for a leader to prepare one. What this adds is the read
-- side for the roles that run the programme, so the tab appears for them without an administrator hand-granting it:
-- the group leadership already reads every unit's calendar (0070) and is answerable for the programme (0039).
insert into role_permissions (role_code, permission_code) values
  ('gsl', 'meetings.view'), ('gsl', 'meetings.update'),
  ('dgsl', 'meetings.view'), ('dgsl', 'meetings.update'),
  ('programme', 'meetings.view'), ('programme', 'meetings.update')
on conflict do nothing;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0251', 'meetings_preparation_and_patrol_audience', 'asos-agent', now())
on conflict (version) do nothing;
