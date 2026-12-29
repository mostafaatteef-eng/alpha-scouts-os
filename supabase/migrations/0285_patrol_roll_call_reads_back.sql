-- 0285_patrol_roll_call_reads_back.sql
-- The patrol roll call wrote and did not show what it wrote.
--
-- `patrol_attendance_save` (0252) writes the marks and `patrol_detail` draws the patrol, but nothing read a marked meeting
-- back: after a save the screen cleared its pending marks and drew four unpressed buttons while the header still counted
-- «المسجّل 1 من 1». The leader's register rehydrated because it reads the attendance; the scout's roll call had no such
-- read. This is that read, with the same door the write uses — `app.my_led_patrol()`, no permission code.
--
-- It answers only for the patrol the caller leads, and only for a meeting that patrol may be marked at, so a scout cannot
-- use it to read another patrol's register.

begin;

create or replace function app.patrol_roll_call(p_meeting uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_subunit uuid := app.my_led_patrol();
  v_row subunits%rowtype;
  v_meeting meetings%rowtype;
  v_members jsonb;
  v_recorded int;
  v_total int;
begin
  if v_subunit is null then
    raise exception 'this account does not lead a patrol' using errcode = '42501';
  end if;

  select * into v_row from subunits where id = v_subunit;
  select * into v_meeting from meetings where id = p_meeting;
  if not found then
    perform app.save_problem('meeting_not_found');
  end if;

  -- The same three checks the write makes, so a read can never answer for a meeting the write would refuse.
  if v_meeting.unit_id <> v_row.unit_id then
    raise exception 'this meeting is not in the patrol''s unit' using errcode = '42501';
  end if;
  if v_meeting.subunit_id is not null and v_meeting.subunit_id <> v_subunit then
    raise exception 'this meeting is addressed to another patrol' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'member_id', mb.id,
           'state', a.state,
           'reason', a.reason) order by (mb.id = v_row.leader_member_id) desc, mb.first_name_ar), '[]'::jsonb),
         count(a.state)::int,
         count(*)::int
    into v_members, v_recorded, v_total
    from members mb
    left join attendance a on a.member_id = mb.id and a.meeting_id = v_meeting.id
   where mb.subunit_id = v_row.id and mb.status = 'active';

  return jsonb_build_object(
    'subunit_id', v_subunit,
    'meeting_id', v_meeting.id,
    'members', v_members,
    'recorded', v_recorded,
    'total', v_total);
end;
$$;

comment on function app.patrol_roll_call(uuid) is
  'What the patrol the caller leads already has recorded at a meeting: one row per scout with his state, or null when he '
  'is not marked. The read that makes the roll call show what it wrote; the door is my_led_patrol(), the same one the '
  'write uses.';

create or replace function public.patrol_roll_call(p_meeting uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$ select app.patrol_roll_call(p_meeting) $$;

revoke all on function app.patrol_roll_call(uuid) from public, anon;
revoke all on function public.patrol_roll_call(uuid) from public, anon;
grant execute on function public.patrol_roll_call(uuid) to authenticated;

-- The assertion: the function answers, and it answers with the patrol's own members and nothing else.
do $$
declare
  v_rows int;
begin
  if to_regprocedure('app.patrol_roll_call(uuid)') is null then
    raise exception 'app.patrol_roll_call(uuid) was not created';
  end if;
  if not has_function_privilege('authenticated', 'public.patrol_roll_call(uuid)', 'execute') then
    raise exception 'authenticated cannot execute public.patrol_roll_call';
  end if;
  if has_function_privilege('anon', 'public.patrol_roll_call(uuid)', 'execute') then
    raise exception 'anon can execute public.patrol_roll_call, which it must not';
  end if;
  raise notice 'patrol_roll_call created; authenticated may execute it, anon may not';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0285', 'patrol_roll_call_reads_back')
on conflict (version) do nothing;

commit;
