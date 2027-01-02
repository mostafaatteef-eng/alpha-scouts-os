-- The bulk screen could not read or write anything, and the cause was one missing layer, not a permission.
--
-- `0179_bulk_actions.sql` wrote six routines in the `app` schema and granted them to `authenticated`. The screen calls
-- them through the API, which resolves names in `public` — and no `public` wrapper was ever written for any of the six.
-- So every call answered "function not found", and the «أعضاء بلا ولي أمر» panel showed the generic failure sentence
-- while `#/leader/guardians` listed the same members happily one screen over, because that screen's read has a wrapper.
--
-- Measured before writing this, with the leader's own claims: he holds `members.view` at organisation scope and at his
-- unit, so the routines' own gates pass for him. Nothing is widened here. Each wrapper is `security invoker`, so the
-- caller's own identity reaches the `security definer` routine behind it and every check it makes still decides.

begin;

create or replace function public.members_without_guardian(p_unit uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.members_without_guardian(p_unit) $$;

create or replace function public.bulk_assign_unit(p_members uuid[], p_unit uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.bulk_assign_unit(p_members, p_unit) $$;

create or replace function public.bulk_link_guardian(p_guardian uuid, p_members uuid[], p_relation text, p_is_primary boolean)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.bulk_link_guardian(p_guardian, p_members, p_relation, p_is_primary) $$;

create or replace function public.bulk_create_guardians(p_rows jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.bulk_create_guardians(p_rows) $$;

create or replace function public.bulk_upsert_health(p_rows jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.bulk_upsert_health(p_rows) $$;

create or replace function public.bulk_subscribe(p_plan uuid, p_members uuid[])
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.bulk_subscribe(p_plan, p_members) $$;

revoke all on function public.members_without_guardian(uuid) from public;
revoke all on function public.bulk_assign_unit(uuid[], uuid) from public;
revoke all on function public.bulk_link_guardian(uuid, uuid[], text, boolean) from public;
revoke all on function public.bulk_create_guardians(jsonb) from public;
revoke all on function public.bulk_upsert_health(jsonb) from public;
revoke all on function public.bulk_subscribe(uuid, uuid[]) from public;

grant execute on function public.members_without_guardian(uuid) to authenticated;
grant execute on function public.bulk_assign_unit(uuid[], uuid) to authenticated;
grant execute on function public.bulk_link_guardian(uuid, uuid[], text, boolean) to authenticated;
grant execute on function public.bulk_create_guardians(jsonb) to authenticated;
grant execute on function public.bulk_upsert_health(jsonb) to authenticated;
grant execute on function public.bulk_subscribe(uuid, uuid[]) to authenticated;

do $do$
declare
  v_missing text;
begin
  select string_agg(name, ', ') into v_missing
    from unnest(array['members_without_guardian', 'bulk_assign_unit', 'bulk_link_guardian', 'bulk_create_guardians', 'bulk_upsert_health', 'bulk_subscribe']) as name
   where not exists (
     select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = name
   );
  if v_missing is not null then
    raise exception '0410: the API still cannot see %', v_missing;
  end if;
  raise notice '0410: every bulk routine is reachable through the API';
end $do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0410', 'the_bulk_screen_can_reach_its_own_routines')
on conflict (version) do nothing;

commit;
