-- 0062 — service hours: recorded by a unit leader, approved or refused by somebody above them, counted by member, by
-- unit and by period.
--
-- The table already exists. `community_service` (0005) is this module's table: a member, an optional activity, hours, a
-- description and who verified it. Building a second table beside it would have meant two answers to "how many hours has
-- this member served", which is the one number the module exists to report. So the module **extends** it, and adds only
-- the facts it is missing:
--
--   * `served_on`  — the day the service happened. `created_at` is when somebody typed it, and a leader who records
--                    three weeks of a summer camp on one evening has three weeks of service and one timestamp.
--   * `service_kind` — what kind of service it was, as a code the interface translates.
--   * `state`      — recorded, approved or rejected. A row is not a fact until somebody with the higher permission has
--                    looked at it, and a rejected row is kept with its reason instead of being deleted: deleting it
--                    would lose the fact that the member claimed it.
--   * `recorded_by`, `corrected_by` — who wrote it, and who changed it. `verified_by`/`verified_at` already exist and
--                    are the decision: the approver's name and the moment, not a second pair of columns beside them.
--   * `unit_id`    — the unit the member was in when the hours were recorded. A per-unit total computed from the
--                    member's *current* unit moves last year's hours to another unit the day the member moves.
--
-- Two rules shape the server side:
--   * **A refusal is a code and its parameters**, never a sentence (`app.save_problem`, 0059). The Arabic lives in the
--     locales (`service.problem.*`).
--   * **A number has one source.** The day's limit is enforced here, once, against the sum of the member's rows for
--     that day — not in the screen, and not twice in two places that can disagree.
--
-- Nothing in this module touches money: hours are hours, and no row here can create a transaction.

-- ---------------------------------------------------------------- the two closed sets

create type app.service_state as enum ('recorded', 'approved', 'rejected');

-- The kinds of service. A closed set rather than free text: a free-text kind makes "تنظيف" and "نظافة" two kinds, and
-- then no total can be added up. The list is the interface's to translate; a new kind is one line in a migration.
create type app.service_kind as enum ('community', 'environment', 'health', 'education', 'event_support', 'other');

-- ---------------------------------------------------------------- the columns the module needs

alter table community_service
  add column if not exists served_on date,
  add column if not exists service_kind app.service_kind not null default 'other',
  add column if not exists state app.service_state not null default 'recorded',
  add column if not exists rejection_reason text,
  add column if not exists recorded_by uuid references profiles(id),
  add column if not exists corrected_by uuid references profiles(id),
  add column if not exists corrected_at timestamptz,
  add column if not exists unit_id uuid references units(id);

comment on column community_service.served_on is
  'The day the service happened (Cairo date). Not the day the row was written.';
comment on column community_service.state is
  'recorded: claimed by a leader. approved / rejected: decided by somebody with service.approve.';
comment on column community_service.verified_by is
  'Who decided the row (approved or rejected). The decision''s name; `recorded_by` is the record''s.';
comment on column community_service.unit_id is
  'The member''s unit at the moment the hours were recorded, so a per-unit total stays true after a move.';

-- `supervisor` was declared NOT NULL in 0005 and nothing ever filled it. The approved field list for this module has no
-- supervisor: the person who records is the leader, and the person who decides is the approver, and both are named.
-- A required column with no source forces the screen to invent a value for it, so it becomes optional and keeps
-- whatever existing rows already hold.
alter table community_service alter column supervisor drop not null;

-- Rows written before this migration have a timestamp but no day: their day is the day they were written, in Cairo.
update community_service
   set served_on = (created_at at time zone 'Africa/Cairo')::date
 where served_on is null;

update community_service cs
   set unit_id = m.unit_id
  from members m
 where m.id = cs.member_id
   and cs.unit_id is null;

alter table community_service alter column served_on set not null;

-- A rejected row with no reason is a refusal the member cannot act on.
alter table community_service drop constraint if exists service_rejection_reason_ck;
alter table community_service add constraint service_rejection_reason_ck
  check (state <> 'rejected' or nullif(btrim(coalesce(rejection_reason, '')), '') is not null);

create index if not exists service_member_day_idx on community_service (member_id, served_on);
create index if not exists service_unit_day_idx on community_service (unit_id, served_on);
create index if not exists service_state_idx on community_service (state, served_on desc);

-- ---------------------------------------------------------------- writing, and only through the functions

-- 0009 gave every authenticated user who can reach the unit's members a full write policy on this table. With a state
-- machine on the table that policy is a hole: a leader could approve their own hours with one direct REST update, and
-- the permission the approval exists to check would never be asked. The read policy stays as it was; the writes now go
-- through the functions below, which ask the permission in the unit's scope.
drop policy if exists service_write on community_service;
drop policy if exists service_admin_write on community_service;
create policy service_admin_write on community_service for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

-- ---------------------------------------------------------------- the day's limit, in one place

/**
 * What the member already has on a day, and whether one more entry fits.
 *
 * A rejected claim is not service: it does not count toward the day. An entry being corrected does not count twice.
 * The answer is a code with the numbers the sentence needs, so the screen can say «على يوم 2027-03-05 مسجّل 22 ساعة،
 * والطلب 4 — الحد 24» without the database writing that sentence.
 */
create or replace function app.service_day_check(p_member uuid, p_day date, p_hours numeric, p_exclude uuid default null)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_recorded numeric;
begin
  if p_hours is null then
    perform app.save_problem('hours_required');
  end if;
  if p_hours <= 0 then
    perform app.save_problem('hours_not_positive', jsonb_build_object('hours', p_hours::text));
  end if;

  select coalesce(sum(cs.hours), 0) into v_recorded
    from community_service cs
   where cs.member_id = p_member
     and cs.served_on = p_day
     and cs.state <> 'rejected'
     and cs.id is distinct from p_exclude;

  if v_recorded + p_hours > 24 then
    perform app.save_problem('hours_over_day_limit', jsonb_build_object(
      'date', to_char(p_day, 'YYYY-MM-DD'),
      'limit', '24',
      'recorded', v_recorded::text,
      'requested', p_hours::text));
  end if;
end $$;

revoke all on function app.service_day_check(uuid, date, numeric, uuid) from public;

-- ---------------------------------------------------------------- the fields every write validates

/**
 * Reads the payload a write carries and refuses what cannot be stored. Returns the clean values.
 *
 * One reader for both the first write and the correction, so a rule added here is a rule in both — a correction that
 * skips a validation the record applied is how a wrong number gets in through the back door.
 */
create or replace function app.service_parse(p_payload jsonb, p_member uuid, p_exclude uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_date date;
  v_hours numeric;
  v_kind app.service_kind;
  v_kind_text text;
  v_activity uuid;
  v_description text;
begin
  if p_payload is null or coalesce(jsonb_typeof(p_payload), 'missing') <> 'object' then
    perform app.save_problem('entry_missing');
  end if;

  if nullif(btrim(coalesce(p_payload ->> 'served_on', '')), '') is null then
    perform app.save_problem('date_required');
  end if;
  begin
    v_date := (p_payload ->> 'served_on')::date;
  exception when others then
    perform app.save_problem('date_invalid');
  end;

  -- Service that has not happened yet is a plan, not a record. Recorded hours are a claim about the past.
  if v_date > app.cairo_today() then
    perform app.save_problem('date_in_future', jsonb_build_object('date', to_char(v_date, 'YYYY-MM-DD')));
  end if;

  if nullif(btrim(coalesce(p_payload ->> 'hours', '')), '') is null then
    perform app.save_problem('hours_required');
  end if;
  begin
    -- Unconstrained while it is checked: a value too large for the column must be refused with a code that names the
    -- day's limit, not by an overflow on the way into the table.
    v_hours := round((p_payload ->> 'hours')::numeric, 2);
  exception when others then
    perform app.save_problem('hours_invalid', jsonb_build_object('hours', p_payload ->> 'hours'));
  end;

  -- The kind comes from the type itself, not from a second list written here: a value added to the enum later is
  -- accepted without touching this function.
  v_kind_text := lower(btrim(coalesce(p_payload ->> 'service_kind', '')));
  if v_kind_text = '' then
    perform app.save_problem('kind_required');
  end if;
  begin
    v_kind := v_kind_text::app.service_kind;
  exception when others then
    perform app.save_problem('kind_unknown', jsonb_build_object('kind', v_kind_text));
  end;

  v_activity := null;
  if nullif(btrim(coalesce(p_payload ->> 'activity_id', '')), '') is not null then
    begin
      v_activity := (p_payload ->> 'activity_id')::uuid;
    exception when others then
      perform app.save_problem('activity_not_found');
    end;
    if not exists (select 1 from activities a where a.id = v_activity) then
      perform app.save_problem('activity_not_found');
    end if;
  end if;

  v_description := nullif(btrim(coalesce(p_payload ->> 'description', '')), '');

  perform app.service_day_check(p_member, v_date, v_hours, p_exclude);

  return jsonb_build_object(
    'served_on', v_date,
    'hours', v_hours,
    'service_kind', v_kind::text,
    'activity_id', v_activity,
    'description', v_description);
end $$;

revoke all on function app.service_parse(jsonb, uuid, uuid) from public;

-- ---------------------------------------------------------------- recording

/**
 * Records service hours for one member. The permission is asked on the member's unit, which is how an appointment and a
 * role both answer it — the same mechanism attendance uses.
 */
create or replace function app.service_record(p_member uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member members%rowtype;
  v_clean jsonb;
  v_id uuid;
begin
  select * into v_member from members where id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;

  if not (app.is_admin() or app.has_permission('service.record', v_member.unit_id)) then
    raise exception 'not allowed to record service hours for this member' using errcode = '42501';
  end if;

  v_clean := app.service_parse(p_payload, p_member, null);

  insert into community_service (
    member_id, activity_id, hours, description, served_on, service_kind, state, recorded_by, unit_id)
  values (
    p_member,
    (v_clean ->> 'activity_id')::uuid,
    (v_clean ->> 'hours')::numeric,
    v_clean ->> 'description',
    (v_clean ->> 'served_on')::date,
    (v_clean ->> 'service_kind')::app.service_kind,
    'recorded',
    app.current_user_id(),
    v_member.unit_id)
  returning id into v_id;

  perform app.audit_write('service.recorded', 'community_service', v_id, 'create', 'success',
    jsonb_build_object(
      'member_id', p_member,
      'unit_id', v_member.unit_id,
      'served_on', v_clean ->> 'served_on',
      'hours', v_clean ->> 'hours',
      'kind', v_clean ->> 'service_kind'),
    'internal');

  return v_id;
end $$;

revoke all on function app.service_record(uuid, jsonb) from public;
grant execute on function app.service_record(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- correcting a record

/**
 * Corrects a recorded entry. A correction keeps what it was and says who changed it: the audit row carries the previous
 * hours and day, and `corrected_by` names the person — the same discipline 0054 applied to a corrected register.
 *
 * Who may correct: the leader who could have recorded it, while it is still undecided. Once it is approved or rejected,
 * only the permission that decided it may change it — otherwise a leader could approve a row and then quietly edit the
 * number under the approval.
 */
create or replace function app.service_update(p_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row community_service%rowtype;
  v_clean jsonb;
  v_approver boolean;
begin
  select * into v_row from community_service where id = p_id for update;
  if not found then
    perform app.save_problem('entry_not_found');
  end if;

  v_approver := app.is_admin() or app.has_permission('service.approve', v_row.unit_id);

  if not (v_approver or app.has_permission('service.record', v_row.unit_id)) then
    raise exception 'not allowed to correct service hours for this member' using errcode = '42501';
  end if;

  if v_row.state <> 'recorded' and not v_approver then
    perform app.save_problem('entry_decided', jsonb_build_object('state', v_row.state::text));
  end if;

  v_clean := app.service_parse(p_payload, v_row.member_id, p_id);

  update community_service cs set
    hours = (v_clean ->> 'hours')::numeric,
    served_on = (v_clean ->> 'served_on')::date,
    service_kind = (v_clean ->> 'service_kind')::app.service_kind,
    activity_id = (v_clean ->> 'activity_id')::uuid,
    description = v_clean ->> 'description',
    corrected_by = app.current_user_id(),
    corrected_at = now()
  where cs.id = p_id;

  perform app.audit_write('service.corrected', 'community_service', p_id, 'update', 'success',
    jsonb_build_object(
      'member_id', v_row.member_id,
      'from', jsonb_build_object('served_on', to_char(v_row.served_on, 'YYYY-MM-DD'), 'hours', v_row.hours::text),
      'to', jsonb_build_object('served_on', v_clean ->> 'served_on', 'hours', v_clean ->> 'hours'),
      'state', v_row.state::text),
    'internal');

  return jsonb_build_object('entry_id', p_id, 'state', v_row.state::text);
end $$;

revoke all on function app.service_update(uuid, jsonb) from public;
grant execute on function app.service_update(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- the decision

/**
 * Approves or rejects one recorded entry. The higher permission, asked in the unit's scope; a rejection needs a reason
 * because a refusal the member cannot read is a refusal they cannot answer.
 */
create or replace function app.service_decide(p_id uuid, p_state text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row community_service%rowtype;
  v_state app.service_state;
  v_text text := lower(btrim(coalesce(p_state, '')));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_row from community_service where id = p_id for update;
  if not found then
    perform app.save_problem('entry_not_found');
  end if;

  if not (app.is_admin() or app.has_permission('service.approve', v_row.unit_id)) then
    raise exception 'not allowed to decide service hours for this unit' using errcode = '42501';
  end if;

  begin
    v_state := v_text::app.service_state;
  exception when others then
    perform app.save_problem('decision_unknown', jsonb_build_object('state', v_text));
  end;
  if v_state = 'recorded' then
    -- Approving or rejecting is the decision. Going back to "recorded" would erase the fact that somebody decided.
    perform app.save_problem('decision_unknown', jsonb_build_object('state', v_text));
  end if;

  if v_state = 'rejected' and v_reason is null then
    perform app.save_problem('rejection_reason_required');
  end if;

  update community_service cs set
    state = v_state,
    rejection_reason = case when v_state = 'rejected' then v_reason else null end,
    verified_by = app.current_user_id(),
    verified_at = now()
  where cs.id = p_id;

  perform app.audit_write(
    case when v_state = 'approved' then 'service.approved' else 'service.rejected' end,
    'community_service', p_id, 'update', 'success',
    jsonb_build_object(
      'member_id', v_row.member_id,
      'unit_id', v_row.unit_id,
      'from', v_row.state::text,
      'to', v_state::text,
      'hours', v_row.hours::text,
      'served_on', to_char(v_row.served_on, 'YYYY-MM-DD')),
    'internal');

  return jsonb_build_object('entry_id', p_id, 'state', v_state::text);
end $$;

revoke all on function app.service_decide(uuid, text, text) from public;
grant execute on function app.service_decide(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- reading: the unit's entries

/**
 * One unit's service entries in a period, newest first, with the two facts the screen needs to decide what to draw:
 * whether this person may decide them, and whether the row has been corrected.
 *
 * `can_approve` is computed once, on the unit, because every row in this answer belongs to the same unit — and it is
 * the same question `service_decide` asks, so the button and the write cannot disagree.
 */
create or replace function app.service_entries(
  p_unit uuid,
  p_from date default null,
  p_to date default null,
  p_state text default null,
  p_limit integer default 200
)
returns table (
  entry_id uuid, member_id uuid, scout_code text, member_name text, served_on date, hours numeric,
  service_kind text, state text, rejection_reason text, description text,
  activity_id uuid, activity_title text, corrected boolean, can_approve boolean, recorded_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_can_approve boolean;
  v_state app.service_state;
begin
  if not (app.is_admin()
          or app.has_permission('service.view', p_unit)
          or app.has_permission('service.record', p_unit)) then
    raise exception 'not allowed to read the service hours of this unit' using errcode = '42501';
  end if;

  v_can_approve := app.is_admin() or app.has_permission('service.approve', p_unit);

  if nullif(btrim(coalesce(p_state, '')), '') is not null then
    begin
      v_state := lower(btrim(p_state))::app.service_state;
    exception when others then
      perform app.save_problem('decision_unknown', jsonb_build_object('state', lower(btrim(p_state))));
    end;
  end if;

  return query
  select cs.id, cs.member_id, m.scout_code,
         (m.first_name_ar || ' ' || m.last_name_ar)::text,
         cs.served_on, cs.hours, cs.service_kind::text, cs.state::text, cs.rejection_reason,
         cs.description, cs.activity_id, a.title_ar, (cs.corrected_by is not null), v_can_approve, cs.created_at
    from community_service cs
    join members m on m.id = cs.member_id
    left join activities a on a.id = cs.activity_id
   where cs.unit_id = p_unit
     and (p_from is null or cs.served_on >= p_from)
     and (p_to is null or cs.served_on <= p_to)
     and (v_state is null or cs.state = v_state)
   order by cs.served_on desc, cs.created_at desc
   limit greatest(coalesce(p_limit, 200), 1);
end $$;

revoke all on function app.service_entries(uuid, date, date, text, integer) from public;
grant execute on function app.service_entries(uuid, date, date, text, integer) to authenticated;

-- ---------------------------------------------------------------- reading: the totals

/**
 * The hours of every member of a unit in a period, including the members who have none.
 *
 * A member with zero hours is the row the leader is looking for, so the list starts from the members and joins the
 * hours — not the other way round, which would have shown only the members who already served.
 */
create or replace function app.service_member_totals(p_unit uuid, p_from date default null, p_to date default null)
returns table (
  member_id uuid, scout_code text, member_name text,
  approved_hours numeric, pending_hours numeric, rejected_count integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin()
          or app.has_permission('service.view', p_unit)
          or app.has_permission('service.record', p_unit)) then
    raise exception 'not allowed to read the service hours of this unit' using errcode = '42501';
  end if;

  return query
  select m.id, m.scout_code, (m.first_name_ar || ' ' || m.last_name_ar)::text,
         coalesce(sum(cs.hours) filter (where cs.state = 'approved'), 0)::numeric,
         coalesce(sum(cs.hours) filter (where cs.state = 'recorded'), 0)::numeric,
         count(*) filter (where cs.state = 'rejected')::int
    from members m
    left join community_service cs
      on cs.member_id = m.id
     and (p_from is null or cs.served_on >= p_from)
     and (p_to is null or cs.served_on <= p_to)
   where m.unit_id = p_unit
     and m.status = 'active'
   group by m.id, m.scout_code, m.first_name_ar, m.last_name_ar
   order by 4 desc, m.first_name_ar, m.last_name_ar;
end $$;

revoke all on function app.service_member_totals(uuid, date, date) from public;
grant execute on function app.service_member_totals(uuid, date, date) to authenticated;

/**
 * The hours of every unit of the organization in a period.
 *
 * This one is an organization-wide read: it is asked at the organization's scope, so a unit leader holding
 * `service.view` in their own unit is refused here and reads their unit through `service_member_totals` instead.
 */
create or replace function app.service_unit_totals(p_organization uuid, p_from date default null, p_to date default null)
returns table (
  unit_id uuid, unit_code text, unit_name_ar text,
  approved_hours numeric, pending_hours numeric, members_with_hours integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('service.view', p_organization)) then
    raise exception 'not allowed to read the service hours of this organization' using errcode = '42501';
  end if;

  return query
  select u.id, u.code, u.name_ar,
         coalesce(sum(cs.hours) filter (where cs.state = 'approved'), 0)::numeric,
         coalesce(sum(cs.hours) filter (where cs.state = 'recorded'), 0)::numeric,
         count(distinct cs.member_id) filter (where cs.state = 'approved')::int
    from units u
    join organizational_sections s on s.id = u.section_id
    left join community_service cs
      on cs.unit_id = u.id
     and (p_from is null or cs.served_on >= p_from)
     and (p_to is null or cs.served_on <= p_to)
   where s.organization_id = p_organization
   group by u.id, u.code, u.name_ar
   order by 4 desc, u.name_ar;
end $$;

revoke all on function app.service_unit_totals(uuid, date, date) from public;
grant execute on function app.service_unit_totals(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------- what the browser calls
-- Invoker rights, so row level security still decides what is visible; the permission check inside each function is the
-- authorization, and these wrappers add no second answer.

create or replace function public.service_record(p_member uuid, p_payload jsonb)
returns uuid language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.service_record(p_member, p_payload) $$;

create or replace function public.service_update(p_id uuid, p_payload jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.service_update(p_id, p_payload) $$;

create or replace function public.service_decide(p_id uuid, p_state text, p_reason text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.service_decide(p_id, p_state, p_reason) $$;

create or replace function public.service_entries(p_unit uuid, p_from date default null, p_to date default null,
  p_state text default null, p_limit integer default 200)
returns table (
  entry_id uuid, member_id uuid, scout_code text, member_name text, served_on date, hours numeric,
  service_kind text, state text, rejection_reason text, description text,
  activity_id uuid, activity_title text, corrected boolean, can_approve boolean, recorded_at timestamptz
)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.service_entries(p_unit, p_from, p_to, p_state, p_limit) $$;

create or replace function public.service_member_totals(p_unit uuid, p_from date default null, p_to date default null)
returns table (
  member_id uuid, scout_code text, member_name text,
  approved_hours numeric, pending_hours numeric, rejected_count integer
)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.service_member_totals(p_unit, p_from, p_to) $$;

create or replace function public.service_unit_totals(p_organization uuid, p_from date default null, p_to date default null)
returns table (
  unit_id uuid, unit_code text, unit_name_ar text,
  approved_hours numeric, pending_hours numeric, members_with_hours integer
)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.service_unit_totals(p_organization, p_from, p_to) $$;

revoke all on function public.service_record(uuid, jsonb) from public;
revoke all on function public.service_update(uuid, jsonb) from public;
revoke all on function public.service_decide(uuid, text, text) from public;
revoke all on function public.service_entries(uuid, date, date, text, integer) from public;
revoke all on function public.service_member_totals(uuid, date, date) from public;
revoke all on function public.service_unit_totals(uuid, date, date) from public;

revoke all on function public.service_record(uuid, jsonb) from anon;
revoke all on function public.service_update(uuid, jsonb) from anon;
revoke all on function public.service_decide(uuid, text, text) from anon;
revoke all on function public.service_entries(uuid, date, date, text, integer) from anon;
revoke all on function public.service_member_totals(uuid, date, date) from anon;
revoke all on function public.service_unit_totals(uuid, date, date) from anon;

grant execute on function public.service_record(uuid, jsonb) to authenticated;
grant execute on function public.service_update(uuid, jsonb) to authenticated;
grant execute on function public.service_decide(uuid, text, text) to authenticated;
grant execute on function public.service_entries(uuid, date, date, text, integer) to authenticated;
grant execute on function public.service_member_totals(uuid, date, date) to authenticated;
grant execute on function public.service_unit_totals(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------- the permissions

insert into permissions (code, module, description) values
  ('service.view', 'service', 'Service hours - read entries and totals'),
  ('service.record', 'service', 'Service hours - record and correct hours for a unit member'),
  ('service.approve', 'service', 'Service hours - approve or reject a recorded entry')
on conflict (code) do nothing;

-- The unit leader records inside their unit; the decision needs somebody above them. The scope is what separates the
-- two, not a name in the code: an administrator who wants a deputy to approve grants `service.approve` on that unit.
insert into role_permissions (role_code, permission_code) values
  ('unit_leader', 'service.view'), ('unit_leader', 'service.record'),
  ('gsl', 'service.view'), ('gsl', 'service.record'), ('gsl', 'service.approve'),
  ('admin', 'service.view'), ('admin', 'service.record'), ('admin', 'service.approve')
on conflict do nothing;
