-- 0362 — the two evaluation reads get their public doors.
--
-- 0359 built the member's evaluation and the leader's aggregate in `app`, and gave only the write a `public` wrapper.
-- PostgREST exposes `public` alone, so the member screen could submit an answer and could not list what it still owes,
-- and the meeting screen could not read the aggregate. Nothing here changes a rule: each function is a thin invoker
-- wrapper over the one that holds it, and the permission and scope checks stay where they are.

create or replace function public.my_pending_evaluations()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select app.my_pending_evaluations() $$;

revoke all on function public.my_pending_evaluations() from public, anon;
grant execute on function public.my_pending_evaluations() to authenticated;

comment on function public.my_pending_evaluations() is
  'The meetings the caller attended, inside the evaluation window, that he has not rated yet. Answers for the caller only: the app function resolves the member from app.current_user_id().';

create or replace function public.meeting_evaluation_summary(p_meeting uuid)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select app.meeting_evaluation_summary(p_meeting) $$;

revoke all on function public.meeting_evaluation_summary(uuid) from public, anon;
grant execute on function public.meeting_evaluation_summary(uuid) to authenticated;

comment on function public.meeting_evaluation_summary(uuid) is
  'The aggregate and the notes for one meeting, with no member identity. Refuses a reader who does not hold attendance.view for the meeting''s unit (0359).';

do $$
begin
  if to_regprocedure('public.my_pending_evaluations()') is null
     or to_regprocedure('public.meeting_evaluation_summary(uuid)') is null then
    raise exception 'an evaluation door is missing after 0362' using errcode = '55000';
  end if;
  -- an invoker wrapper is only as open as the function it calls, and the inner one is granted to authenticated only
  if not has_function_privilege('authenticated', 'app.my_pending_evaluations()', 'execute')
     or not has_function_privilege('authenticated', 'app.meeting_evaluation_summary(uuid)', 'execute') then
    raise exception 'the inner evaluation function is not executable by a signed-in person' using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0362', 'evaluation_public_doors', 'asos-agent')
on conflict (version) do nothing;

commit;
