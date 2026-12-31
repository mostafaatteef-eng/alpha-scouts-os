-- 0338_the_camp_screen_can_write_what_it_shows.sql — the three camp registers get the door the screen knocks on.
--
-- Measured on production on 2026-12-31 (Phase 04 gate, ASOS-04-030): the camp screen rendered the four sections and
-- carried no input and no button, because there was nothing it could call. 0321 gave the *reads* their `public`
-- wrappers; the three *writes* stayed in `app` only, and PostgREST exposes `public`. `app.camp_risk_save`,
-- `app.camp_budget_save` and `app.camp_evaluation_save` already exist, already check `activities.update` (or admin),
-- and already record who wrote what: nothing new is decided here.
--
-- These wrappers are the same shape as 0321's: `security invoker`, the caller's own rights decide, no new logic and no
-- new permission. Anonymous callers get nothing.

begin;

create or replace function public.camp_risk_save(p_activity uuid, p_rows jsonb)
returns int language sql volatile security invoker set search_path = pg_catalog, public, app
as $$ select app.camp_risk_save(p_activity, p_rows) $$;

create or replace function public.camp_budget_save(p_activity uuid, p_rows jsonb)
returns int language sql volatile security invoker set search_path = pg_catalog, public, app
as $$ select app.camp_budget_save(p_activity, p_rows) $$;

create or replace function public.camp_evaluation_save(p_activity uuid, p_payload jsonb)
returns uuid language sql volatile security invoker set search_path = pg_catalog, public, app
as $$ select app.camp_evaluation_save(p_activity, p_payload) $$;

revoke all on function public.camp_risk_save(uuid, jsonb) from public, anon;
revoke all on function public.camp_budget_save(uuid, jsonb) from public, anon;
revoke all on function public.camp_evaluation_save(uuid, jsonb) from public, anon;

grant execute on function public.camp_risk_save(uuid, jsonb) to authenticated;
grant execute on function public.camp_budget_save(uuid, jsonb) to authenticated;
grant execute on function public.camp_evaluation_save(uuid, jsonb) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0338', 'camp_save_wrappers', 'asos-agent')
on conflict (version) do nothing;

commit;
