-- 0347_decide_takes_the_word_not_the_type.sql — the decision is a word, and PostgREST could not bind it to the enum.
--
-- 0346 exposed the admission writes. Three of them answered; `decide_admission` answered 400 on the live site while
-- `record_admission` and `admission_queue` answered 200. The difference is the parameter type: the decision is an
-- `app.admission_decision`, and the caller sends the word `accepted`. So the public door takes text and casts it here,
-- where the failure is a clear message rather than a bad request.

begin;

drop function if exists public.decide_admission(uuid, app.admission_decision, text, uuid, uuid);

create or replace function public.decide_admission(
  p_application uuid,
  p_decision text,
  p_reason text,
  p_stage uuid default null,
  p_unit uuid default null
)
returns table (member_id uuid, membership_number text)
language plpgsql
security invoker
set search_path = pg_catalog, public, app
as $$
begin
  if p_decision not in ('accepted', 'rejected') then
    raise exception 'a decision is accepted or rejected, not %', coalesce(p_decision, 'nothing')
      using errcode = '22023';
  end if;
  return query
    select * from app.decide_admission(p_application, p_decision::app.admission_decision, p_reason, p_stage, p_unit);
end $$;

revoke all on function public.decide_admission(uuid, text, text, uuid, uuid) from public, anon;
grant execute on function public.decide_admission(uuid, text, text, uuid, uuid) to authenticated;

do $$
begin
  if to_regprocedure('public.decide_admission(uuid,text,text,uuid,uuid)') is null then
    raise exception 'the decision door is missing' using errcode = '55000';
  end if;
  if to_regprocedure('public.decide_admission(uuid,app.admission_decision,text,uuid,uuid)') is not null then
    raise exception 'two doors, and the caller cannot tell them apart' using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0347', 'decide_takes_the_word', 'asos-agent')
on conflict (version) do nothing;

commit;
