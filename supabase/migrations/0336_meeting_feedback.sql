-- 0336_meeting_feedback.sql — what the members thought of the meeting, which is the one criterion nobody could measure.
--
-- 0333 answers "satisfaction" as `measured: false` because nothing asked a member anything. The owner asked for the
-- form on 2026-12-31: five items, one 1-5 scale, optional comment, opened from a link with no account — forty-two
-- members have no login yet, and that is not a reason they cannot say whether the meeting was worth their evening.
--
-- Three rules shape it:
--   * **A submission is written by a function, never by a table grant.** The form is open to `anon`, so the only way in
--     is `app.meeting_feedback_submit`, which checks the token, checks the link is not closed, and validates the range.
--     No anonymous caller ever touches a table.
--   * **The link is per meeting and unguessable.** One row per meeting with its own random token; closing it stops
--     further answers without deleting the ones already given.
--   * **A small sample is named, not averaged away.** The summary carries `responses`, `attendees` and `smallSample`
--     (fewer than five answers), so a screen can say "four people answered" instead of printing a confident average
--     from four people.

create table if not exists public.meeting_feedback_links (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null unique references public.meetings(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

comment on table public.meeting_feedback_links is
  'One open link per meeting: the random token a member opens the evaluation form with, and the date it was closed.';

create table if not exists public.meeting_feedback (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  clarity smallint not null check (clarity between 1 and 5),
  usefulness smallint not null check (usefulness between 1 and 5),
  timekeeping smallint not null check (timekeeping between 1 and 5),
  heard smallint not null check (heard between 1 and 5),
  overall smallint not null check (overall between 1 and 5),
  comment_ar text,
  submitted_at timestamptz not null default now()
);

comment on table public.meeting_feedback is
  'One member''s answers about one meeting: five items on a 1-5 scale and an optional comment. No account is attached, so no answer can be traced to a child.';

create index if not exists meeting_feedback_meeting_idx on public.meeting_feedback (meeting_id, submitted_at desc);

alter table public.meeting_feedback_links enable row level security;
alter table public.meeting_feedback enable row level security;

drop policy if exists meeting_feedback_links_read on public.meeting_feedback_links;
create policy meeting_feedback_links_read on public.meeting_feedback_links for select to authenticated
  using (app.can_access_unit((select m.unit_id from public.meetings m where m.id = meeting_id)));

drop policy if exists meeting_feedback_read on public.meeting_feedback;
create policy meeting_feedback_read on public.meeting_feedback for select to authenticated
  using (app.can_access_unit((select m.unit_id from public.meetings m where m.id = meeting_id)));

revoke all on public.meeting_feedback_links from public, anon;
revoke all on public.meeting_feedback from public, anon;
grant select on public.meeting_feedback_links to authenticated;
grant select on public.meeting_feedback to authenticated;

/**
 * The link a meeting's members open. Created on first ask, reopened if it was closed.
 *
 * Staff only: the token is the whole key to the form, so it is issued to someone who runs the meeting.
 */
create or replace function app.meeting_feedback_link(p_meeting uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_unit uuid;
  v_row public.meeting_feedback_links;
begin
  select unit_id into v_unit from public.meetings where id = p_meeting;
  if v_unit is null then
    raise exception 'no such meeting' using errcode = '22023';
  end if;
  if not (app.is_admin() or app.can_access_unit(v_unit)) then
    raise exception 'not allowed to open the feedback link for this meeting' using errcode = '42501';
  end if;

  insert into public.meeting_feedback_links (meeting_id, created_by)
  values (p_meeting, app.current_user_id())
  on conflict (meeting_id) do update set closed_at = null
  returning * into v_row;

  return jsonb_build_object('token', v_row.token, 'closed', v_row.closed_at is not null);
end $$;

revoke all on function app.meeting_feedback_link(uuid) from public, anon;
grant execute on function app.meeting_feedback_link(uuid) to authenticated;

create or replace function public.meeting_feedback_link(p_meeting uuid)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.meeting_feedback_link(p_meeting) $$;

revoke all on function public.meeting_feedback_link(uuid) from public, anon;
grant execute on function public.meeting_feedback_link(uuid) to authenticated;

/**
 * What the form shows, by token alone. No session: the member has no account.
 *
 * It answers the meeting's title and date and whether the link still takes answers — nothing about the members, the
 * unit or anybody's answers.
 */
create or replace function app.meeting_feedback_open(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
  select jsonb_build_object(
           'meetingTitle', m.title_ar,
           'startsAt', m.starts_at,
           'closed', l.closed_at is not null
         )
    from public.meeting_feedback_links l
    join public.meetings m on m.id = l.meeting_id
   where l.token = p_token
$$;

revoke all on function app.meeting_feedback_open(uuid) from public;
grant execute on function app.meeting_feedback_open(uuid) to anon, authenticated;

create or replace function public.meeting_feedback_open(p_token uuid)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.meeting_feedback_open(p_token) $$;

revoke all on function public.meeting_feedback_open(uuid) from public;
grant execute on function public.meeting_feedback_open(uuid) to anon, authenticated;

/** One member's answers. The token decides the meeting, so a form cannot be pointed at another meeting. */
create or replace function app.meeting_feedback_submit(
  p_token uuid,
  p_clarity int,
  p_usefulness int,
  p_timekeeping int,
  p_heard int,
  p_overall int,
  p_comment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_meeting uuid;
  v_closed timestamptz;
begin
  select l.meeting_id, l.closed_at into v_meeting, v_closed
    from public.meeting_feedback_links l
   where l.token = p_token;

  if v_meeting is null then
    raise exception 'unknown link' using errcode = '22023';
  end if;
  if v_closed is not null then
    raise exception 'this evaluation is closed' using errcode = '22023';
  end if;
  if least(p_clarity, p_usefulness, p_timekeeping, p_heard, p_overall) < 1
     or greatest(p_clarity, p_usefulness, p_timekeeping, p_heard, p_overall) > 5 then
    raise exception 'every answer is between 1 and 5' using errcode = '22023';
  end if;

  insert into public.meeting_feedback (meeting_id, clarity, usefulness, timekeeping, heard, overall, comment_ar)
  values (v_meeting, p_clarity, p_usefulness, p_timekeeping, p_heard, p_overall,
          nullif(btrim(coalesce(p_comment, '')), ''));

  return jsonb_build_object('ok', true);
end $$;

revoke all on function app.meeting_feedback_submit(uuid, int, int, int, int, int, text) from public;
grant execute on function app.meeting_feedback_submit(uuid, int, int, int, int, int, text) to anon, authenticated;

create or replace function public.meeting_feedback_submit(
  p_token uuid,
  p_clarity int,
  p_usefulness int,
  p_timekeeping int,
  p_heard int,
  p_overall int,
  p_comment text default null
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.meeting_feedback_submit(p_token, p_clarity, p_usefulness, p_timekeeping, p_heard, p_overall, p_comment) $$;

revoke all on function public.meeting_feedback_submit(uuid, int, int, int, int, int, text) from public;
grant execute on function public.meeting_feedback_submit(uuid, int, int, int, int, int, text) to anon, authenticated;

/**
 * The administration's read of one meeting: how many answered out of how many attended, the average of each item, the
 * weakest one, and whether the sample is too small to read as a verdict.
 */
create or replace function app.meeting_feedback_summary(p_meeting uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_unit uuid;
  v_attendees int;
  v_responses int;
  v_result jsonb;
begin
  select unit_id into v_unit from public.meetings where id = p_meeting;
  if v_unit is null then
    raise exception 'no such meeting' using errcode = '22023';
  end if;
  if not (app.is_admin() or app.can_access_unit(v_unit)) then
    raise exception 'not allowed to read this evaluation' using errcode = '42501';
  end if;

  select count(*)::int into v_attendees
    from public.attendance a
   where a.meeting_id = p_meeting and a.state = 'present';

  select count(*)::int into v_responses from public.meeting_feedback where meeting_id = p_meeting;

  select jsonb_build_object(
           'meeting', p_meeting,
           'attendees', v_attendees,
           'responses', v_responses,
           'smallSample', v_responses < 5,
           'averages', case when v_responses = 0 then null else jsonb_build_object(
             'clarity', round(avg(clarity)::numeric, 2),
             'usefulness', round(avg(usefulness)::numeric, 2),
             'timekeeping', round(avg(timekeeping)::numeric, 2),
             'heard', round(avg(heard)::numeric, 2),
             'overall', round(avg(overall)::numeric, 2)
           ) end,
           'weakest', case when v_responses = 0 then null else (
             select key from (
               select 'clarity' as key, avg(clarity) as value from public.meeting_feedback where meeting_id = p_meeting
               union all select 'usefulness', avg(usefulness) from public.meeting_feedback where meeting_id = p_meeting
               union all select 'timekeeping', avg(timekeeping) from public.meeting_feedback where meeting_id = p_meeting
               union all select 'heard', avg(heard) from public.meeting_feedback where meeting_id = p_meeting
               union all select 'overall', avg(overall) from public.meeting_feedback where meeting_id = p_meeting
             ) ranked order by value asc, key asc limit 1
           ) end
         )
  into v_result
  from public.meeting_feedback
  where meeting_id = p_meeting
  group by meeting_id;

  if v_result is null then
    v_result := jsonb_build_object(
      'meeting', p_meeting, 'attendees', v_attendees, 'responses', 0, 'smallSample', true,
      'averages', null, 'weakest', null);
  end if;

  return v_result;
end $$;

revoke all on function app.meeting_feedback_summary(uuid) from public, anon;
grant execute on function app.meeting_feedback_summary(uuid) to authenticated;

create or replace function public.meeting_feedback_summary(p_meeting uuid)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.meeting_feedback_summary(p_meeting) $$;

revoke all on function public.meeting_feedback_summary(uuid) from public, anon;
grant execute on function public.meeting_feedback_summary(uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0336', 'meeting_feedback', 'asos-agent')
on conflict (version) do nothing;
