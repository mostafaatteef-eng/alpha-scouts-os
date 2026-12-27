-- 0130_attendance_offline_batches.sql — M07: a register taken where there is no signal, and what it must not lose.
--
-- B-11 said the product has no offline writes: a leader at a camp with no signal cannot record the meeting until the
-- network returns, and by then the register is written from memory. This closes that, and it closes it the only way a
-- register can be trusted: **the row keeps the time it was taken**, not the time it arrived.
--
-- Three rules, each because the alternative is a register that lies:
--
--   * one batch, one identity. The device makes a `client_batch_id` before it goes offline, and the server stores it.
--     A retry after a dropped answer is the same batch, so it is answered with what the first attempt wrote and writes
--     nothing again. Without this, a leader whose save timed out presses save again and the register reports every row
--     as a correction made by themselves.
--   * the capture time is checked against the meeting, not against the clock in the browser. A register cannot be
--     taken before its meeting started (0054's rule), and it cannot claim to have been taken in the future: a device
--     with a wrong clock would otherwise write a row dated next week and no reader would know.
--   * the write itself has one body. `app.record_attendance_at` is the register; `app.record_attendance` is that same
--     register with the capture time set to now(). The screen, the batch and any future caller share one definition of
--     what recording means, so the states, the correction fields and the audit event cannot drift apart.

-- ---------------------------------------------------------------- the batch, as the device names it

create table if not exists attendance_batches (
  id uuid primary key default gen_random_uuid(),
  -- Made on the device, before the write is attempted. Text, not uuid: the device's own format is not the server's
  -- business, and an identifier that has to be parsed is an identifier that can be rejected for the wrong reason.
  client_batch_id text not null,
  meeting_id uuid not null references meetings(id) on delete cascade,
  recorded_by uuid references profiles(id),
  -- When the leader finished the register, on the device. This is the time the attendance rows carry.
  captured_at timestamptz not null,
  received_at timestamptz not null default now(),
  entry_count integer not null check (entry_count >= 0),
  written integer not null default 0,
  corrected integer not null default 0,
  constraint attendance_batches_client_ck check (btrim(client_batch_id) <> ''),
  -- The identity of the batch is the device's identifier. A second attempt with the same one is the same batch.
  unique (client_batch_id)
);

comment on table attendance_batches is
  'One offline register, as the device identified it. `captured_at` is the time the attendance rows carry; `received_at` is when the server first saw the batch.';

create index if not exists attendance_batches_meeting_idx on attendance_batches (meeting_id, received_at desc);

-- The register is read by the person who took it and by whoever audits it later; the table is not a second register,
-- so it carries no state of its own — the attendance rows stay the record.
alter table attendance_batches enable row level security;

drop policy if exists attendance_batches_read on attendance_batches;
create policy attendance_batches_read on attendance_batches
  for select using (app.is_admin() or recorded_by = app.current_user_id());

-- ---------------------------------------------------------------- the register, with the time it was taken

/**
 * Records a register, dated when it was taken.
 *
 * `p_captured_at` is the moment the register was filled. For the online screen it is now; for a batch that waited in a
 * phone for two hours it is the moment the leader pressed save at the camp. Everything else is 0054's rule unchanged:
 * the permission is asked on the unit, the member must be in that unit, and a second write for the same member is a
 * correction that keeps the previous state and names the person who corrected it.
 */
create or replace function app.record_attendance_at(p_meeting uuid, p_entries jsonb, p_captured_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit uuid;
  v_starts timestamptz;
  v_entry jsonb;
  v_state app.attendance_state;
  v_member uuid;
  v_written integer := 0;
  v_corrected integer := 0;
  v_previous app.attendance_state;
  v_actor uuid := app.current_user_id();
  v_at timestamptz := coalesce(p_captured_at, now());
begin
  select m.unit_id, m.starts_at into v_unit, v_starts from meetings m where m.id = p_meeting;
  if v_unit is null then
    raise exception 'unknown meeting' using errcode = 'P0002';
  end if;

  if not app.has_permission('attendance.update', v_unit) then
    raise exception 'not allowed to record attendance for this unit' using errcode = '42501';
  end if;

  -- The rule is the same one 0054 set, asked of the capture time instead of the arrival time: a register that says it
  -- was taken before its meeting started was not a register of that meeting.
  if v_at < v_starts then
    raise exception 'this meeting had not started when the register was taken' using errcode = '22023',
      hint = 'attendance opens when the meeting starts';
  end if;

  -- A capture time after now is a clock that is wrong, not a register from the future. Five minutes covers the skew
  -- between a phone and the server; anything larger is refused and the screen shows it rather than writing it.
  if v_at > now() + interval '5 minutes' then
    raise exception 'the register is dated in the future' using errcode = '22023',
      hint = 'the device clock is ahead of the server';
  end if;

  if p_entries is null or coalesce(jsonb_typeof(p_entries), 'missing') <> 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'a register needs at least one entry' using errcode = '22023';
  end if;

  for v_entry in select * from jsonb_array_elements(p_entries) loop
    if coalesce(jsonb_typeof(v_entry), 'missing') <> 'object' then
      raise exception 'every entry must be an object' using errcode = '22023';
    end if;

    v_member := (v_entry ->> 'member_id')::uuid;
    if v_member is null then
      raise exception 'every entry needs a member_id' using errcode = '22023';
    end if;

    if not exists (select 1 from members mb where mb.id = v_member and mb.unit_id = v_unit) then
      raise exception 'the member % is not in this unit', v_member using errcode = '22023';
    end if;

    v_state := coalesce(nullif(v_entry ->> 'state', ''), '')::app.attendance_state;
    if v_state is null then
      raise exception 'every entry needs a state' using errcode = '22023';
    end if;

    select a.state into v_previous from attendance a where a.meeting_id = p_meeting and a.member_id = v_member;

    insert into attendance (meeting_id, member_id, state, reason, recorded_by, recorded_at)
    values (p_meeting, v_member, v_state, nullif(btrim(coalesce(v_entry ->> 'reason', '')), ''), v_actor, v_at)
    on conflict (meeting_id, member_id) do update set
      state = excluded.state,
      reason = coalesce(excluded.reason, attendance.reason),
      corrected_from = attendance.state,
      corrected_by = v_actor,
      corrected_at = now()
    where attendance.state is distinct from excluded.state;

    if v_previous is null then
      v_written := v_written + 1;
    elsif v_previous <> v_state then
      v_corrected := v_corrected + 1;
    end if;
  end loop;

  perform app.audit_write('attendance.recorded', 'meetings', p_meeting, 'update', 'success',
    jsonb_build_object('unit_id', v_unit, 'written', v_written, 'corrected', v_corrected, 'captured_at', v_at),
    'internal');

  return jsonb_build_object('meeting_id', p_meeting, 'written', v_written, 'corrected', v_corrected, 'captured_at', v_at);
end $$;

revoke all on function app.record_attendance_at(uuid, jsonb, timestamptz) from public;
grant execute on function app.record_attendance_at(uuid, jsonb, timestamptz) to authenticated;

/** The online register: the same body, dated now. Kept under its own name so every existing caller is untouched. */
create or replace function app.record_attendance(p_meeting uuid, p_entries jsonb)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public, app
as $$ select app.record_attendance_at(p_meeting, p_entries, now()) $$;

revoke all on function app.record_attendance(uuid, jsonb) from public;
grant execute on function app.record_attendance(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- the batch

/**
 * Records a register that was taken offline, once.
 *
 * The device sends the identifier it made before it lost the network, the time the register was taken, and the entries.
 * A second call with the same identifier writes nothing and answers with the first call's numbers, so the screen can
 * say "already saved" instead of pretending it saved again.
 */
create or replace function app.record_attendance_batch(
  p_meeting uuid,
  p_client_batch_id text,
  p_captured_at timestamptz,
  p_entries jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_actor uuid := app.current_user_id();
  v_batch attendance_batches%rowtype;
  v_result jsonb;
  v_count integer;
begin
  if coalesce(btrim(coalesce(p_client_batch_id, '')), '') = '' then
    raise exception 'a batch needs the identifier the device gave it' using errcode = '22023';
  end if;

  -- The permission is asked before the batch is read, so a person who may not record cannot learn from the answer
  -- whether a batch identifier exists.
  if not exists (
    select 1 from meetings m where m.id = p_meeting and app.has_permission('attendance.update', m.unit_id)
  ) then
    raise exception 'not allowed to record attendance for this unit' using errcode = '42501';
  end if;

  select * into v_batch from attendance_batches b where b.client_batch_id = btrim(p_client_batch_id);
  if found then
    -- The same batch again: the first attempt's answer, and nothing written. Not an error — a retry is what a device
    -- with a dropped connection is supposed to do. It is still recorded: two devices that both think they took this
    -- register is a fact an auditor has to be able to see, even when the outcome is correct.
    perform app.audit_write('attendance.offline_duplicate', 'meetings', v_batch.meeting_id, 'update', 'success',
      jsonb_build_object('client_batch_id', v_batch.client_batch_id, 'first_received_at', v_batch.received_at),
      'internal');
    return jsonb_build_object(
      'meeting_id', v_batch.meeting_id,
      'written', v_batch.written,
      'corrected', v_batch.corrected,
      'captured_at', v_batch.captured_at,
      'outcome', 'duplicate'
    );
  end if;

  v_result := app.record_attendance_at(p_meeting, p_entries, coalesce(p_captured_at, now()));
  v_count := coalesce(jsonb_array_length(p_entries), 0);

  insert into attendance_batches (client_batch_id, meeting_id, recorded_by, captured_at, entry_count, written, corrected)
  values (btrim(p_client_batch_id), p_meeting, v_actor, coalesce(p_captured_at, now()), v_count,
          coalesce((v_result ->> 'written')::int, 0), coalesce((v_result ->> 'corrected')::int, 0));

  perform app.audit_write('attendance.offline_synced', 'meetings', p_meeting, 'create', 'success',
    jsonb_build_object('client_batch_id', btrim(p_client_batch_id), 'entries', v_count,
                       'captured_at', coalesce(p_captured_at, now())),
    'internal');

  return jsonb_build_object(
    'meeting_id', p_meeting,
    'written', coalesce((v_result ->> 'written')::int, 0),
    'corrected', coalesce((v_result ->> 'corrected')::int, 0),
    'captured_at', coalesce(p_captured_at, now()),
    'outcome', 'applied'
  );
end $$;

revoke all on function app.record_attendance_batch(uuid, text, timestamptz, jsonb) from public;
grant execute on function app.record_attendance_batch(uuid, text, timestamptz, jsonb) to authenticated;

-- ---------------------------------------------------------------- what the browser calls

create or replace function public.record_attendance(p_meeting uuid, p_entries jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.record_attendance(p_meeting, p_entries) $$;

create or replace function public.record_attendance_batch(
  p_meeting uuid,
  p_client_batch_id text,
  p_captured_at timestamptz,
  p_entries jsonb
)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.record_attendance_batch(p_meeting, p_client_batch_id, p_captured_at, p_entries) $$;

revoke all on function public.record_attendance(uuid, jsonb) from public;
revoke all on function public.record_attendance_batch(uuid, text, timestamptz, jsonb) from public, anon;
grant execute on function public.record_attendance(uuid, jsonb) to authenticated;
grant execute on function public.record_attendance_batch(uuid, text, timestamptz, jsonb) to authenticated;

-- ---------------------------------------------------------------- what is still waiting

/**
 * The batches a leader's device has not had confirmed, as the server knows them.
 *
 * The device keeps its own queue; this answers the other half of the question — a register that arrived and was
 * applied is no longer pending, and the screen that shows "waiting to sync" must be able to stop saying it.
 */
create or replace function app.my_pending_batches()
returns table (client_batch_id text, meeting_id uuid, captured_at timestamptz, received_at timestamptz, written int, corrected int)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select b.client_batch_id, b.meeting_id, b.captured_at, b.received_at, b.written, b.corrected
    from attendance_batches b
   where b.recorded_by = app.current_user_id()
   order by b.received_at desc
   limit 50
$$;

revoke all on function app.my_pending_batches() from public;
grant execute on function app.my_pending_batches() to authenticated;

create or replace function public.my_attendance_batches()
returns table (client_batch_id text, meeting_id uuid, captured_at timestamptz, received_at timestamptz, written int, corrected int)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.my_pending_batches() $$;

revoke all on function public.my_attendance_batches() from public, anon;
grant execute on function public.my_attendance_batches() to authenticated;
