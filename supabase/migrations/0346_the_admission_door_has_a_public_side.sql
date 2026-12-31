-- 0346_the_admission_door_has_a_public_side.sql — the admission screen was calling functions that were not there.
--
-- Measured on the live site, 2026-12-31: saving a new application answered «تعذّر إتمام العملية» for the group leader
-- and for the owner alike. The network panel named it: `record_admission` returned **404**. The function exists as
-- `app.record_admission` (0283) but nothing ever exposed a `public.` wrapper, and PostgREST only serves `public`. The
-- same hole is in `admission_queue`, `decide_admission` and `withdraw_admission` — so the whole admission path, reading
-- and writing, was dead on the deployed project while its tests passed against the schema.
--
-- Four thin wrappers, `security invoker` like every other public function here, so the permission the inner function
-- checks is still checked as the caller.

begin;

create or replace function public.admission_queue(
  p_status app.admission_status default null,
  p_organization uuid default null
)
returns table (
  application_id uuid, reference text, full_name_ar text, gender app.gender, birth_date date,
  stage_ar text, unit_ar text, guardian_name text, guardian_phone text, guardian_relation text,
  status app.admission_status, received_at timestamptz, documents int, documents_expired int,
  decided_at timestamptz, decided_by_name text, decision_reason text, membership_number text,
  member_id uuid, is_synthetic boolean
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.admission_queue(p_status, p_organization) $$;

create or replace function public.record_admission(p_payload jsonb, p_organization uuid default null)
returns table (application_id uuid, reference text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.record_admission(p_payload, p_organization) $$;

create or replace function public.decide_admission(
  p_application uuid,
  p_decision app.admission_decision,
  p_reason text,
  p_stage uuid default null,
  p_unit uuid default null
)
returns table (member_id uuid, membership_number text)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.decide_admission(p_application, p_decision, p_reason, p_stage, p_unit) $$;

create or replace function public.withdraw_admission(p_application uuid, p_reason text)
returns void
language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.withdraw_admission(p_application, p_reason) $$;

revoke all on function public.admission_queue(app.admission_status, uuid) from public, anon;
revoke all on function public.record_admission(jsonb, uuid) from public, anon;
revoke all on function public.decide_admission(uuid, app.admission_decision, text, uuid, uuid) from public, anon;
revoke all on function public.withdraw_admission(uuid, text) from public, anon;

grant execute on function public.admission_queue(app.admission_status, uuid) to authenticated;
grant execute on function public.record_admission(jsonb, uuid) to authenticated;
grant execute on function public.decide_admission(uuid, app.admission_decision, text, uuid, uuid) to authenticated;
grant execute on function public.withdraw_admission(uuid, text) to authenticated;

do $$
declare v_missing text;
begin
  -- every function the admission screen calls must answer in `public`, or the screen dies at the call
  select string_agg(f, ', ') into v_missing
    from unnest(array['admission_queue', 'record_admission', 'decide_admission', 'withdraw_admission',
                      'admission_capabilities']) f
   where to_regprocedure('public.' || f || case f
            when 'admission_queue' then '(app.admission_status,uuid)'
            when 'record_admission' then '(jsonb,uuid)'
            when 'decide_admission' then '(uuid,app.admission_decision,text,uuid,uuid)'
            when 'withdraw_admission' then '(uuid,text)'
            else '()' end) is null;
  if v_missing is not null then
    raise exception 'the admission screen still has no public function for: %', v_missing using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0346', 'admission_public_wrappers', 'asos-agent')
on conflict (version) do nothing;

commit;
