-- 0356 — the camps list takes its scope from the person.
--
-- The owner's decision on 1 January, for the leader's camps screen: a leader sees the camps of his own unit (and the
-- ones he is responsible for) with their statuses, he may create and edit a draft inside that unit, the approval stays
-- with the holder of `activities.approve`, and he must not see another unit's camps at all.
--
-- Measured before this file: `public.list_activities` (0021) is SECURITY INVOKER and says RLS decides what comes back
-- — but the policy on `activities` is `for all to authenticated using (true)`, so every signed-in person read every
-- unit's activities, camps included. `app.require_activity_scope` (0344) guards the reads that take an activity id;
-- the list took none, so it had no door to knock on.
--
-- What this does: `app.list_activities` becomes SECURITY DEFINER and applies the same predicate 0344 built —
-- `app.scope_reaches_any` for the organisation, `app.permitted_unit_ids` for a unit — plus the one case the owner named
-- separately: an activity whose `responsible_user_id` is the caller is his to see, because the screen tells him he is
-- responsible for it. The public wrapper keeps its signature, so no client changes.
--
-- What it deliberately does not do: it does not narrow the table's own RLS. `activities_read` stays `using (true)`
-- because the calendar, the dashboard, the transport list and the camp files all read that table, and narrowing it
-- without measuring each of them would break screens the owner has already seen working. The function is the door every
-- activities screen uses; the table policy is recorded here as the next thing to narrow, with its own measurement.

begin;

create or replace function app.list_activities(
  p_organization uuid,
  p_status text default null,
  p_kind text default null,
  p_from date default null,
  p_to date default null
)
returns table (
  activity_id uuid, title_ar text, kind text, status text,
  starts_at timestamptz, ends_at timestamptz, location text,
  capacity smallint, registered int, remaining int,
  unit_name_ar text, responsible_name text, cost_minor int, total_count int
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_who uuid := app.current_user_id();
  v_org boolean;
begin
  if v_who is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the activities list' using errcode = '42501';
  end if;

  -- An organisation-wide reader sees the organisation; everybody else sees the units his own grants reach, and the
  -- activities he is the responsible person for. The predicate short-circuits on this flag.
  v_org := app.scope_reaches_any(array['activities.view', 'activities.update']);

  return query
  with picked as (
    select a.id, a.title_ar, a.kind, a.status, a.starts_at, a.ends_at, a.location, a.capacity,
           a.cost_minor, u.name_ar as unit_name_ar, p.full_name_ar as responsible_name,
           (
             select count(*)::int
             from activity_registrations r
             where r.activity_id = a.id and r.state in ('registered', 'attended')
           ) as registered
      from activities a
      left join units u on u.id = a.unit_id
      left join profiles p on p.id = a.responsible_user_id
     where a.organization_id = p_organization
       and (p_status is null or a.status::text = p_status)
       and (p_kind is null or a.kind = p_kind)
       and (p_from is null or a.starts_at >= p_from::timestamptz)
       and (p_to is null or a.starts_at < (p_to + 1)::timestamptz)
       and (
         v_org
         or a.responsible_user_id = v_who
         -- An activity with no unit belongs to the group, so it is the organisation-wide readers' alone (0344).
         or (a.unit_id is not null and a.unit_id in (select app.permitted_unit_ids()))
       )
  )
  select picked.id, picked.title_ar, picked.kind, picked.status::text,
         picked.starts_at, picked.ends_at, picked.location, picked.capacity,
         picked.registered,
         case when picked.capacity is null then null
              else greatest(picked.capacity - picked.registered, 0) end,
         picked.unit_name_ar, picked.responsible_name, picked.cost_minor,
         count(*) over ()::int
    from picked
   order by picked.starts_at;
end $$;

comment on function app.list_activities(uuid, text, text, date, date) is
  'The activities (and camps) of one organisation, narrowed to the caller''s own units and the activities he is responsible for (0356). An organisation-wide activities.view reads everything.';

create or replace function public.list_activities(
  p_organization uuid,
  p_status text default null,
  p_kind text default null,
  p_from date default null,
  p_to date default null
)
returns table (
  activity_id uuid, title_ar text, kind text, status text,
  starts_at timestamptz, ends_at timestamptz, location text,
  capacity smallint, registered int, remaining int,
  unit_name_ar text, responsible_name text, cost_minor int, total_count int
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select * from app.list_activities(p_organization, p_status, p_kind, p_from, p_to) $$;

revoke all on function public.list_activities(uuid, text, text, date, date) from public;
revoke all on function public.list_activities(uuid, text, text, date, date) from anon, service_role;
grant execute on function public.list_activities(uuid, text, text, date, date) to authenticated;

comment on function public.list_activities(uuid, text, text, date, date) is
  'Activities for one organisation with registered/remaining counts, scoped to the caller (0356). The scope is applied in app.list_activities, not by RLS: activities_read is still using (true).';

-- ---------------------------------------------------------------- the shape this file produced
do $$
declare
  v_def text;
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'app' and p.proname = 'list_activities' and p.prosecdef) then
    raise exception '0356: app.list_activities is missing or is not security definer, so nothing narrows the list';
  end if;

  -- The wrapper must still be the invoker: the privilege that reads is the app function's, and a definer wrapper would
  -- put the table's rows in front of a caller who has no activities permission at all.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'list_activities' and p.prosecdef) then
    raise exception '0356: public.list_activities became security definer';
  end if;

  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'list_activities';
  if v_def not like '%permitted_unit_ids%' or v_def not like '%responsible_user_id%' then
    raise exception '0356: the list does not carry the unit scope and the responsible-person case';
  end if;

  if has_function_privilege('anon', 'public.list_activities(uuid, text, text, date, date)', 'execute') then
    raise exception '0356: anon can read the activities list';
  end if;

  raise notice '0356: the camps list takes its scope from the person';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0356', 'the_camps_list_takes_its_scope_from_the_person')
on conflict (version) do nothing;

commit;
