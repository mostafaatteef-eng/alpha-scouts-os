-- 0021_activities.sql — the activities list the screen needs, as one read.
--
-- The table has existed since 0005; what was missing is the read the screen performs: activities
-- for one organisation, filtered by status, kind and a date window, each with how many are
-- registered, how much room is left, its unit and its responsible person. Doing that in the client
-- would be four round trips and a join in JavaScript over rows the caller may not see.
--
-- SECURITY INVOKER: the row level security policies on activities and activity_registrations decide
-- what comes back. A definer function here would hand a leader every organisation's activities.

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
language sql
stable
as $$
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
  )
  select picked.id, picked.title_ar, picked.kind, picked.status::text,
         picked.starts_at, picked.ends_at, picked.location, picked.capacity,
         picked.registered,
         case when picked.capacity is null then null
              else greatest(picked.capacity - picked.registered, 0) end,
         picked.unit_name_ar, picked.responsible_name, picked.cost_minor,
         count(*) over ()::int
  from picked
  order by picked.starts_at
$$;

grant execute on function app.list_activities(uuid, text, text, date, date) to authenticated;

-- ---------------------------------------------------------------- public wrapper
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
set search_path = public, app
as $$
  select * from app.list_activities(p_organization, p_status, p_kind, p_from, p_to)
$$;

revoke all on function public.list_activities(uuid, text, text, date, date) from public;
revoke all on function public.list_activities(uuid, text, text, date, date) from anon, service_role;
grant execute on function public.list_activities(uuid, text, text, date, date) to authenticated;

comment on function public.list_activities(uuid, text, text, date, date) is
  'Activities for one organisation with registered/remaining counts. SECURITY INVOKER: RLS decides what the caller sees.';
