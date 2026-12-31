-- 0332_meeting_reports.sql — what actually happened in a meeting, which is the input the six leadership indicators read.
--
-- The preparation sheet (0251) says what a meeting planned: its parts, their lengths, their owners. Nothing recorded
-- what was executed, and an evaluation that scores a leader on plans rather than on what happened measures the wrong
-- thing. This file adds the record, and the read that turns it into the numbers the report shows.
--
-- Two rules shape it:
--   * **The percentage is computed, never stored.** `executed / planned` is derived from the rows, so a part added to
--     the plan after the report was written cannot leave a stale percentage behind.
--   * **A part that was not executed says why.** `reason_ar` is required when `executed` is false: "not done" with no
--     reason is the answer that makes a report useless to the person who has to act on it.
--
-- The write goes through `app.meeting_report_save`, one transaction for the whole sheet, the same way 0251 writes the
-- preparation. Reads are a policy on the meeting's own unit.

create table if not exists public.meeting_reports (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null unique references public.meetings(id) on delete cascade,
  held boolean not null default true,
  reasons_ar text,
  obstacles_ar text,
  support_ar text,
  notes_ar text,
  recorded_by uuid references public.profiles(id),
  recorded_at timestamptz not null default now()
);

comment on table public.meeting_reports is
  'The post-meeting report: whether the meeting was held, why parts were not executed, the obstacles, the support needed. The implementation percentage is derived from meeting_part_outcomes, never stored here.';

create table if not exists public.meeting_part_outcomes (
  id uuid primary key default gen_random_uuid(),
  agenda_item_id uuid not null unique references public.meeting_agenda_items(id) on delete cascade,
  executed boolean not null,
  reason_ar text,
  recorded_at timestamptz not null default now(),
  constraint meeting_part_outcome_reason_ck check (executed or nullif(btrim(coalesce(reason_ar, '')), '') is not null)
);

comment on table public.meeting_part_outcomes is
  'One row per agenda part: executed or not, and the reason when it was not. A part with no row is a part nobody has reported on yet.';

alter table public.meeting_reports enable row level security;
alter table public.meeting_part_outcomes enable row level security;

drop policy if exists meeting_reports_read on public.meeting_reports;
create policy meeting_reports_read on public.meeting_reports for select to authenticated
  using (app.can_access_unit((select m.unit_id from public.meetings m where m.id = meeting_id)));

drop policy if exists meeting_part_outcomes_read on public.meeting_part_outcomes;
create policy meeting_part_outcomes_read on public.meeting_part_outcomes for select to authenticated
  using (app.can_access_unit((
    select m.unit_id
      from public.meeting_agenda_items a
      join public.meetings m on m.id = a.meeting_id
     where a.id = agenda_item_id)));

-- No write policy: the write is `app.meeting_report_save`, so a report cannot be half-saved and a percentage cannot be
-- edited by hand.
revoke all on public.meeting_reports from public, anon;
revoke all on public.meeting_part_outcomes from public, anon;
grant select on public.meeting_reports to authenticated;
grant select on public.meeting_part_outcomes to authenticated;

create trigger meeting_reports_audit
  after insert or update on public.meeting_reports
  for each row execute function app.audit_row();

/**
 * The whole sheet in one transaction: the meeting's report and one outcome per part.
 *
 * `p_parts` is a JSON array of `{ "agenda_item_id": uuid, "executed": bool, "reason": text }`. A part that is missing
 * from the array keeps whatever it had: the person filling the report can stop halfway and come back, and an unfinished
 * report is not the same as "nothing was executed".
 */
create or replace function app.meeting_report_save(
  p_meeting uuid,
  p_held boolean,
  p_reasons text,
  p_obstacles text,
  p_support text,
  p_notes text,
  p_parts jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_unit uuid;
  v_id uuid;
  v_part jsonb;
  v_item uuid;
begin
  select unit_id into v_unit from meetings where id = p_meeting;
  if v_unit is null then
    raise exception 'meeting_not_found' using errcode = '22023';
  end if;
  if not app.can_access_unit(v_unit) then
    raise exception 'not_allowed_to_report_this_meeting' using errcode = '42501';
  end if;

  insert into public.meeting_reports (meeting_id, held, reasons_ar, obstacles_ar, support_ar, notes_ar, recorded_by)
  values (p_meeting, coalesce(p_held, true), p_reasons, p_obstacles, p_support, p_notes, app.current_user_id())
  on conflict (meeting_id) do update
    set held = excluded.held,
        reasons_ar = excluded.reasons_ar,
        obstacles_ar = excluded.obstacles_ar,
        support_ar = excluded.support_ar,
        notes_ar = excluded.notes_ar,
        recorded_by = excluded.recorded_by,
        recorded_at = now()
  returning id into v_id;

  for v_part in select * from jsonb_array_elements(coalesce(p_parts, '[]'::jsonb)) loop
    v_item := (v_part->>'agenda_item_id')::uuid;
    if not exists (select 1 from meeting_agenda_items a where a.id = v_item and a.meeting_id = p_meeting) then
      raise exception 'agenda_item_not_in_meeting' using errcode = '22023';
    end if;
    insert into public.meeting_part_outcomes (agenda_item_id, executed, reason_ar)
    values (v_item, coalesce((v_part->>'executed')::boolean, false), nullif(btrim(coalesce(v_part->>'reason', '')), ''))
    on conflict (agenda_item_id) do update
      set executed = excluded.executed,
          reason_ar = excluded.reason_ar,
          recorded_at = now();
  end loop;

  return v_id;
end $$;

revoke all on function app.meeting_report_save(uuid, boolean, text, text, text, text, jsonb) from public, anon;
grant execute on function app.meeting_report_save(uuid, boolean, text, text, text, text, jsonb) to authenticated;

create or replace function public.meeting_report_save(
  p_meeting uuid,
  p_held boolean,
  p_reasons text,
  p_obstacles text,
  p_support text,
  p_notes text,
  p_parts jsonb default '[]'::jsonb
)
returns uuid
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.meeting_report_save(p_meeting, p_held, p_reasons, p_obstacles, p_support, p_notes, p_parts) $$;

revoke all on function public.meeting_report_save(uuid, boolean, text, text, text, text, jsonb) from public, anon;
grant execute on function public.meeting_report_save(uuid, boolean, text, text, text, text, jsonb) to authenticated;

/**
 * Everything the report screen draws, in one read: the meeting, its parts with their outcome, the attendance it
 * recorded, the stored report, and the two numbers that matter — planned, executed.
 *
 * The numbers are returned beside the rows rather than computed on screen, so the export and the screen cannot
 * disagree about them.
 */
create or replace function app.meeting_report_read(p_meeting uuid)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
  with m as (
    select id, unit_id, title_ar, starts_at, ends_at, place from meetings where id = p_meeting
  ),
  parts as (
    select a.id, a.position, a.duration_minutes, a.topic_ar, a.tools_ar,
           coalesce(o.executed, null) as executed,
           o.reason_ar,
           case when a.responsible_profile_id is not null
                then (select p.full_name_ar from profiles p where p.id = a.responsible_profile_id)
                when a.responsible_member_id is not null
                then (select mm.first_name_ar || ' ' || mm.last_name_ar from members mm where mm.id = a.responsible_member_id)
                else null end as responsible
      from meeting_agenda_items a
      left join public.meeting_part_outcomes o on o.agenda_item_id = a.id
     where a.meeting_id = p_meeting
     order by a.position, a.topic_ar
  ),
  attendance_counts as (
    select count(*)::int as recorded,
           count(*) filter (where state = 'present')::int as present
      from attendance where meeting_id = p_meeting
  )
  select jsonb_build_object(
    'meeting', (select to_jsonb(m) from m),
    'parts', coalesce((select jsonb_agg(to_jsonb(parts)) from parts), '[]'::jsonb),
    'planned', (select count(*)::int from parts),
    'executed', (select count(*)::int from parts where executed is true),
    'attendance', (select to_jsonb(attendance_counts) from attendance_counts),
    'report', (select to_jsonb(r) from public.meeting_reports r where r.meeting_id = p_meeting)
  )
$$;

revoke all on function app.meeting_report_read(uuid) from public, anon;
grant execute on function app.meeting_report_read(uuid) to authenticated;

create or replace function public.meeting_report_read(p_meeting uuid)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.meeting_report_read(p_meeting) $$;

revoke all on function public.meeting_report_read(uuid) from public, anon;
grant execute on function public.meeting_report_read(uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0332', 'meeting_reports', 'asos-agent')
on conflict (version) do nothing;
