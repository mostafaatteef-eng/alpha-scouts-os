-- 0359 — the member evaluates the meeting, and the two missing criteria get a source.
--
-- 0333 answered two of the six leadership criteria as `measured: false` — member satisfaction and the effect on
-- members — because nothing asked a member anything. 0335 therefore ranked on four and printed the other two with
-- their reason. This file gives those two a source, and it is the member's own answer.
--
-- The rules, written here so a screen and a report cannot disagree with the database:
--
--   * **Who may answer.** Only a member recorded as present or late at that meeting (`attendance.state in
--     ('present','late')`). A member who was absent did not sit through it, and his opinion is not evidence about it.
--   * **Once, and editable inside the window.** One row per member per meeting (`unique (meeting_id, member_id)`).
--     The member may change his own answer for `EVALUATION_WINDOW_DAYS` (7) after the meeting started; after that the
--     answer stands. Nobody else can write, edit or delete it — the write function resolves the member from the caller
--     (`app.current_user_id()`), never from a parameter, so a leader cannot answer on a member's behalf.
--   * **Anonymous to the leader.** `app.meeting_evaluation_summary` returns counts, averages and the notes, and no
--     member id or name. The database still knows who answered, because one member answering twice is what anonymity
--     must not allow.
--   * **Not yet evaluated is not zero.** A meeting with no answers has no satisfaction and no impact — the summary
--     says `evaluated: 0`, and the competition lists the criterion as unscored with that reason rather than scoring a
--     leader zero for a question nobody asked.
--
-- The two indicators, as numbers on the same 0-100 scale as the other four:
--   * satisfaction = the mean of the 1-5 answers, scaled: round(avg(satisfaction) / 5 * 100, 1).
--   * impact       = the share of answers at the positive end, scaled: round(count(gained >= 4) * 100 / count(*), 1).
--     "Gained something he can use" is asked on the same 1-5 scale rather than yes/no, because a yes/no throws away the
--     difference between "a little" and "a lot" and would make a leader who scraped a 4 look identical to one who
--     earned a 5.

create table if not exists public.meeting_evaluations (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  satisfaction smallint not null check (satisfaction between 1 and 5),
  gained smallint not null check (gained between 1 and 5),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (meeting_id, member_id)
);

create index if not exists meeting_evaluations_meeting_idx on public.meeting_evaluations (meeting_id);
create index if not exists meeting_evaluations_member_idx on public.meeting_evaluations (member_id, created_at desc);

alter table public.meeting_evaluations enable row level security;

-- A member reads only his own answer; the aggregate is a function, so a leader never reads the rows themselves.
drop policy if exists meeting_evaluations_own_read on public.meeting_evaluations;
create policy meeting_evaluations_own_read on public.meeting_evaluations for select to authenticated
  using (exists (select 1 from public.members m where m.id = member_id and m.user_id = app.current_user_id()));

-- No insert/update/delete policy: every write goes through app.submit_meeting_evaluation, which enforces attendance,
-- the window and the identity of the writer.

comment on table public.meeting_evaluations is
  'One member''s answer about one meeting: satisfaction and whether he gained something he can use, both 1-5, plus an optional note. Anonymous to the leader; the unique key is what stops a second answer.';

create or replace function app.evaluation_window_days() returns int language sql immutable as $$ select 7 $$;

create or replace function app.submit_meeting_evaluation(
  p_meeting uuid,
  p_satisfaction int,
  p_gained int,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_member uuid;
  v_starts timestamptz;
  v_state app.attendance_state;
  v_id uuid;
begin
  if p_satisfaction is null or p_satisfaction < 1 or p_satisfaction > 5
     or p_gained is null or p_gained < 1 or p_gained > 5 then
    raise exception 'ratings_between_one_and_five' using errcode = '22023';
  end if;

  -- The member is the caller, never a parameter: a leader cannot answer on a member's behalf.
  select m.id into v_member from public.members m where m.user_id = app.current_user_id() and m.status = 'active' limit 1;
  if v_member is null then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  select mt.starts_at into v_starts from public.meetings mt where mt.id = p_meeting;
  if v_starts is null then
    raise exception 'meeting_not_found' using errcode = '22023';
  end if;

  select a.state into v_state from public.attendance a where a.meeting_id = p_meeting and a.member_id = v_member;
  if v_state is null or v_state not in ('present', 'late') then
    raise exception 'only_attendees_evaluate' using errcode = '42501';
  end if;

  if now() < v_starts then
    raise exception 'the_meeting_has_not_happened_yet' using errcode = '22023';
  end if;
  if now() > v_starts + (app.evaluation_window_days() || ' days')::interval then
    raise exception 'evaluation_window_closed' using errcode = '22023';
  end if;

  insert into public.meeting_evaluations (meeting_id, member_id, satisfaction, gained, note)
  values (p_meeting, v_member, p_satisfaction, p_gained, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (meeting_id, member_id) do update
     set satisfaction = excluded.satisfaction,
         gained = excluded.gained,
         note = excluded.note,
         updated_at = now()
  returning id into v_id;
  return v_id;
end $$;

revoke all on function app.submit_meeting_evaluation(uuid, int, int, text) from public, anon;
grant execute on function app.submit_meeting_evaluation(uuid, int, int, text) to authenticated;

create or replace function public.submit_meeting_evaluation(p_meeting uuid, p_satisfaction int, p_gained int, p_note text default null)
returns uuid language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.submit_meeting_evaluation(p_meeting, p_satisfaction, p_gained, p_note) $$;

revoke all on function public.submit_meeting_evaluation(uuid, int, int, text) from public, anon;
grant execute on function public.submit_meeting_evaluation(uuid, int, int, text) to authenticated;

-- What the member still owes an answer for: meetings he attended, in the last window days, that he has not rated.
create or replace function app.my_pending_evaluations()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'meeting', mt.id, 'titleAr', mt.title_ar, 'startsAt', mt.starts_at,
           'closesAt', mt.starts_at + (app.evaluation_window_days() || ' days')::interval) order by mt.starts_at desc), '[]'::jsonb)
    from public.members m
    join public.attendance a on a.member_id = m.id and a.state in ('present', 'late')
    join public.meetings mt on mt.id = a.meeting_id
   where m.user_id = app.current_user_id()
     and now() >= mt.starts_at
     and now() <= mt.starts_at + (app.evaluation_window_days() || ' days')::interval
     and not exists (select 1 from public.meeting_evaluations e where e.meeting_id = mt.id and e.member_id = m.id)
$$;

revoke all on function app.my_pending_evaluations() from public, anon;
grant execute on function app.my_pending_evaluations() to authenticated;

-- The leader's view: the aggregate and the notes, with no name attached to any of them.
create or replace function app.meeting_evaluation_summary(p_meeting uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_unit uuid;
  v_out jsonb;
begin
  select unit_id into v_unit from public.meetings where id = p_meeting;
  if v_unit is null then
    raise exception 'meeting_not_found' using errcode = '22023';
  end if;
  if not (app.is_admin() or app.has_permission('attendance.view', v_unit)) then
    raise exception 'not allowed to read this meeting' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'meeting', p_meeting,
    'evaluated', count(*),
    'attended', (select count(*) from public.attendance a where a.meeting_id = p_meeting and a.state in ('present','late')),
    'satisfaction', case when count(*) = 0 then null else round(avg(e.satisfaction)::numeric / 5 * 100, 1) end,
    'impact', case when count(*) = 0 then null
                   else round(count(*) filter (where e.gained >= 4)::numeric * 100 / count(*), 1) end,
    'averageSatisfaction', case when count(*) = 0 then null else round(avg(e.satisfaction)::numeric, 2) end,
    'notes', coalesce(jsonb_agg(e.note order by e.created_at) filter (where e.note is not null), '[]'::jsonb)
  )
  into v_out
  from public.meeting_evaluations e
  where e.meeting_id = p_meeting;
  return v_out;
end $$;

revoke all on function app.meeting_evaluation_summary(uuid) from public, anon;
grant execute on function app.meeting_evaluation_summary(uuid) to authenticated;

-- The two indicators for a leader over a period, from the meetings he prepared.
create or replace function app.leader_voice(p_leader uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
  with mine as (
    select e.satisfaction, e.gained
      from public.meetings m
      join public.meeting_evaluations e on e.meeting_id = m.id
     where m.prepared_by = p_leader
       and m.starts_at >= p_from
       and m.starts_at < (p_to + 1)
  )
  select jsonb_build_object(
    'responses', count(*),
    'satisfaction', case when count(*) = 0 then null else round(avg(satisfaction)::numeric / 5 * 100, 1) end,
    'impact', case when count(*) = 0 then null
                   else round(count(*) filter (where gained >= 4)::numeric * 100 / count(*), 1) end
  )
  from mine
$$;

revoke all on function app.leader_voice(uuid, date, date) from public, anon;
grant execute on function app.leader_voice(uuid, date, date) to authenticated;

comment on function app.leader_voice(uuid, date, date) is
  'Member satisfaction and impact for one leader over a period: satisfaction = mean of the 1-5 answers scaled to 0-100; impact = share of answers at the positive end (gained >= 4) scaled to 0-100. Both null when no member answered, which is "not yet evaluated", never zero.';

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0359', 'member_evaluation_of_a_meeting', 'asos-agent')
on conflict (version) do nothing;
