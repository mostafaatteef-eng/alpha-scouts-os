-- 0357 — the camps list asks the helper that exists.
--
-- 0356 re-issued `app.list_activities` with the caller's unit scope and called `app.permitted_unit_ids()`, which does
-- not exist: the helper this project actually has is `app.my_permitted_units(permissions, sources)` (0066). The
-- migration applied and its assertions passed, because they read the function's text for a name and never executed it
-- — the same shape of defect as 0351. Measured the moment it was called on production: `42883 function
-- app.permitted_unit_ids() does not exist`, which is an error for every caller, administrators included, so the
-- activities and camps screens were broken between 0356 and this file.
--
-- This file re-issues the function with the helper that exists, and its assertion now proves the dependency instead of
-- the spelling: `to_regprocedure` has to resolve the helper, and the body has to name it.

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
         or (a.unit_id is not null and a.unit_id in (
              select mu.unit_id from app.my_permitted_units(array['activities.view', 'activities.update']) mu
            ))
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


-- ---------------------------------------------------------------- the shape this file produced
do $$
declare
  v_def text;
  v_probe uuid;
  v_claims text;
begin
  if to_regprocedure('app.my_permitted_units(text[],text[])') is null then
    raise exception '0357: the helper this file calls does not exist';
  end if;
  if to_regprocedure('app.permitted_unit_ids()') is not null then
    raise exception '0357: app.permitted_unit_ids now exists — this file assumed it did not, and the two must be reconciled';
  end if;

  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'list_activities';
  if v_def not like '%my_permitted_units%' then
    raise exception '0357: the list still does not call the helper that exists';
  end if;
  if v_def like '%permitted_unit_ids%' then
    raise exception '0357: the list still names the function that does not exist';
  end if;

  -- The proof that this file's predecessor lacked: the body runs. `pg_get_functiondef` returns the source whether or
  -- not it can be planned, so the function is called here as an administrator against an organisation that has no
  -- activities. That returns no rows and writes nothing, and it is the call that failed with 42883 before this file.
  select ur.user_id into v_probe from user_roles ur where ur.role_code = 'admin' order by ur.granted_at limit 1;
  if v_probe is not null then
    v_claims := nullif(current_setting('request.jwt.claims', true), '');
    perform set_config('request.jwt.claims', json_build_object('sub', v_probe::text)::text, true);
    begin
      perform * from app.list_activities('00000000-0000-0000-0000-000000000000'::uuid);
    exception
      when others then
        perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
        raise exception '0357: app.list_activities does not run: %', sqlerrm;
    end;
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  end if;

  raise notice '0357: the camps list runs, and it asks the helper that exists';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0357', 'the_camps_list_asks_the_helper_that_exists')
on conflict (version) do nothing;

commit;
