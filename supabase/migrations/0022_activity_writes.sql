-- 0022_activity_writes.sql — recording an activity, and editing one while it is still a draft.
--
-- The six-step form has to be able to save a draft between steps and then submit it. Both writes go
-- through the server: the browser sends what the person typed, the function decides whether they may
-- write, what the activity's state may be, and what a valid row looks like. A draft is not a
-- different table; it is the same row with status 'draft', which is what lets the list show it and
-- the form reopen it.
--
-- SECURITY DEFINER, with an explicit permission check as the first statement: these write rows, and
-- row level security cannot express "may create an activity" (there is no row yet to check). The
-- check is the same one the UI uses, evaluated on the server.

create or replace function app.create_activity(p_organization uuid, p_payload jsonb)
returns table (activity_id uuid, status text)
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_id uuid;
  v_status app.activity_status;
  v_title text := btrim(coalesce(p_payload->>'title_ar', ''));
  v_kind text := btrim(coalesce(p_payload->>'kind', ''));
begin
  if not (app.is_admin() or app.has_permission('activities.create', null)) then
    raise exception 'not permitted to create an activity' using errcode = '42501';
  end if;
  if v_title = '' then
    raise exception 'the activity needs an Arabic title' using errcode = '22023';
  end if;
  if v_kind = '' then
    raise exception 'the activity needs a kind' using errcode = '22023';
  end if;
  if nullif(p_payload->>'starts_at', '') is null then
    raise exception 'the activity needs a start time' using errcode = '22023';
  end if;
  if not exists (select 1 from organizations o where o.id = p_organization) then
    raise exception 'unknown organisation' using errcode = '22023';
  end if;

  -- An activity is born a draft or approved. It cannot be born open or closed: opening registration
  -- is a separate decision with its own permission, not something a form chooses on the way in.
  v_status := coalesce(nullif(p_payload->>'status', '')::app.activity_status, 'draft');
  if v_status not in ('draft', 'approved') then
    raise exception 'an activity is created as a draft or approved, not %', v_status using errcode = '22023';
  end if;

  insert into activities (
    organization_id, unit_id, kind, title_ar, title_en,
    starts_at, ends_at, location, capacity, cost_minor, status, responsible_user_id
  ) values (
    p_organization,
    nullif(p_payload->>'unit_id', '')::uuid,
    v_kind,
    v_title,
    nullif(btrim(coalesce(p_payload->>'title_en', '')), ''),
    (p_payload->>'starts_at')::timestamptz,
    nullif(p_payload->>'ends_at', '')::timestamptz,
    nullif(btrim(coalesce(p_payload->>'location', '')), ''),
    nullif(p_payload->>'capacity', '')::smallint,
    coalesce(nullif(p_payload->>'cost_minor', '')::int, 0),
    v_status,
    app.current_user_id()
  )
  returning id, activities.status into v_id, v_status;

  return query select v_id, v_status::text;
end;
$$;

create or replace function app.update_activity_draft(p_activity uuid, p_payload jsonb)
returns table (activity_id uuid, status text)
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_status app.activity_status;
begin
  if not (app.is_admin() or app.has_permission('activities.create', null)) then
    raise exception 'not permitted to edit an activity' using errcode = '42501';
  end if;

  select a.status into v_status from activities a where a.id = p_activity;
  if v_status is null then
    raise exception 'activity not found' using errcode = 'P0002';
  end if;
  if v_status <> 'draft' then
    raise exception 'only a draft can be edited this way; % is %', p_activity, v_status using errcode = '22023';
  end if;

  update activities a set
    title_ar = coalesce(nullif(btrim(coalesce(p_payload->>'title_ar', '')), ''), a.title_ar),
    title_en = coalesce(nullif(btrim(coalesce(p_payload->>'title_en', '')), ''), a.title_en),
    kind = coalesce(nullif(btrim(coalesce(p_payload->>'kind', '')), ''), a.kind),
    starts_at = coalesce(nullif(p_payload->>'starts_at', '')::timestamptz, a.starts_at),
    ends_at = coalesce(nullif(p_payload->>'ends_at', '')::timestamptz, a.ends_at),
    location = coalesce(nullif(btrim(coalesce(p_payload->>'location', '')), ''), a.location),
    capacity = coalesce(nullif(p_payload->>'capacity', '')::smallint, a.capacity),
    cost_minor = coalesce(nullif(p_payload->>'cost_minor', '')::int, a.cost_minor),
    unit_id = coalesce(nullif(p_payload->>'unit_id', '')::uuid, a.unit_id)
  where a.id = p_activity;

  return query select p_activity, v_status::text;
end;
$$;

grant execute on function app.create_activity(uuid, jsonb) to authenticated;
grant execute on function app.update_activity_draft(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- public wrappers
create or replace function public.create_activity(p_organization uuid, p_payload jsonb)
returns table (activity_id uuid, status text)
language sql
security invoker
set search_path = public, app
as $$ select * from app.create_activity(p_organization, p_payload) $$;

create or replace function public.update_activity_draft(p_activity uuid, p_payload jsonb)
returns table (activity_id uuid, status text)
language sql
security invoker
set search_path = public, app
as $$ select * from app.update_activity_draft(p_activity, p_payload) $$;

revoke all on function public.create_activity(uuid, jsonb) from public;
revoke all on function public.update_activity_draft(uuid, jsonb) from public;
revoke all on function public.create_activity(uuid, jsonb) from anon, service_role;
revoke all on function public.update_activity_draft(uuid, jsonb) from anon, service_role;
grant execute on function public.create_activity(uuid, jsonb) to authenticated;
grant execute on function public.update_activity_draft(uuid, jsonb) to authenticated;

comment on function public.create_activity(uuid, jsonb) is
  'Records an activity as draft or approved. The implementation is SECURITY DEFINER and checks permission itself.';
comment on function public.update_activity_draft(uuid, jsonb) is
  'Edits an activity that is still a draft. The implementation checks permission and state itself.';
