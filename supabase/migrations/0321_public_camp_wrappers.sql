-- 0321_public_camp_wrappers.sql — the camp functions get the door the client actually knocks on.
--
-- Measured on production on 2026-12-30 while walking the camp screen: the page answered «حصلت مشكلة في قراءة بيانات
-- المعسكر». The functions themselves were fine — called as the same account from SQL they returned the camp and its
-- participants. What was missing is the layer between: PostgREST exposes `public` only, and 0289-0291 and 0320 wrote
-- their functions in `app`. `public.my_children` (0180) has such a wrapper; the camp functions did not, so every
-- `db.rpc('camp_*')` was a request for a function PostgREST could not see.
--
-- These wrappers are the same shape as the ones that already exist: `security invoker`, the caller's own rights decide
-- what the inner function answers, no new logic and no new permission. Anonymous callers get nothing.

begin;

create or replace function public.camp_detail(p_activity uuid)
returns jsonb language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select app.camp_detail(p_activity) $$;

create or replace function public.camp_risks(p_activity uuid)
returns table (id uuid, sort_order int, hazard_ar text, likelihood smallint, severity smallint,
               mitigation_ar text, owner_profile_id uuid, owner_name text, reviewed_on date)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.camp_risks(p_activity) $$;

create or replace function public.camp_budget(p_activity uuid)
returns table (id uuid, sort_order int, category text, label_ar text, planned_egp numeric, actual_egp numeric, note text)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.camp_budget(p_activity) $$;

create or replace function public.camp_budget_totals(p_activity uuid)
returns table (planned_egp numeric, actual_egp numeric, remaining_egp numeric, lines int, lines_without_actual int)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.camp_budget_totals(p_activity) $$;

create or replace function public.camp_evaluation(p_activity uuid)
returns table (id uuid, summary_ar text, what_worked_ar text, what_to_change_ar text,
               attendance_count int, incidents_count int, evaluated_by uuid, evaluated_by_name text,
               evaluated_on date, updated_at timestamptz)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.camp_evaluation(p_activity) $$;

create or replace function public.camp_consents(p_activity uuid)
returns table (member_id uuid, scout_code text, name_ar text, registration_state text,
               consent_status text, recorded_channel text, answered_at timestamptz, recorded_by_name text)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.camp_consents(p_activity) $$;

create or replace function public.camp_consent_record(p_activity uuid, p_member uuid, p_answer text)
returns text language sql volatile security invoker set search_path = pg_catalog, public, app
as $$ select app.camp_consent_record(p_activity, p_member, p_answer) $$;

revoke all on function public.camp_detail(uuid) from public, anon;
revoke all on function public.camp_risks(uuid) from public, anon;
revoke all on function public.camp_budget(uuid) from public, anon;
revoke all on function public.camp_budget_totals(uuid) from public, anon;
revoke all on function public.camp_evaluation(uuid) from public, anon;
revoke all on function public.camp_consents(uuid) from public, anon;
revoke all on function public.camp_consent_record(uuid, uuid, text) from public, anon;

grant execute on function public.camp_detail(uuid) to authenticated;
grant execute on function public.camp_risks(uuid) to authenticated;
grant execute on function public.camp_budget(uuid) to authenticated;
grant execute on function public.camp_budget_totals(uuid) to authenticated;
grant execute on function public.camp_evaluation(uuid) to authenticated;
grant execute on function public.camp_consents(uuid) to authenticated;
grant execute on function public.camp_consent_record(uuid, uuid, text) to authenticated;

-- The value this migration produced: every camp function the client calls is reachable from the exposed schema, and
-- none of them is reachable by an anonymous caller.
do $$
declare
  v_missing text;
begin
  select string_agg(name, ', ') into v_missing
    from unnest(array['camp_detail', 'camp_risks', 'camp_budget', 'camp_budget_totals', 'camp_evaluation',
                      'camp_consents', 'camp_consent_record']) as name
   where not exists (
     select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = name);
  if v_missing is not null then
    raise exception '0321: still not reachable from public: %', v_missing;
  end if;

  if has_function_privilege('anon', 'public.camp_consent_record(uuid, uuid, text)', 'execute') then
    raise exception '0321: an anonymous caller can record a consent';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0321', 'public_camp_wrappers', 'asos-agent', now())
on conflict (version) do nothing;

commit;
