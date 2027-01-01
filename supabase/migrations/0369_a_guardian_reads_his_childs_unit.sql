-- 0369 — a guardian reads the activities of his child's unit, and only those.
--
-- The owner's decision, 1 January 2027, after the permissions matrix: «ولي الأمر يقرأ الأنشطة — بس بنطاق وحدة ابنه، مش
-- المؤسسة كلها». Measured before this file, on production: the `parent` role carries documents.create / documents.update
-- / documents.view and nothing else, so a guardian reads no activity row at all today, and `app.list_activities` refuses
-- him at its permission bar.
--
-- Why this is a predicate and not a line in `role_permissions`: a guardian's `user_roles` row is scoped to the
-- organisation, and `app.has_permission(code, p_scope)` passes any scope for an organisation-scoped assignment. Adding
-- `activities.view` to the `parent` role would therefore hand every guardian the whole organisation's activities — the
-- exact opposite of the decision. The scope has to come from the child, so it comes from `member_guardians` →
-- `members.unit_id`, which is the same shape `app.can_read_activity` already uses for the caller's own units.
--
-- A draft is not for a guardian: an activity another unit has not announced yet is not his child's news. The guardian
-- branch therefore requires a status other than `draft`, which is why the predicate now takes the status as well. The
-- other branches are unchanged, and the default keeps every existing call valid.

begin;

-- ---------------------------------------------------------------- the units a guardian's children belong to
create or replace function app.my_guardian_units()
returns table (unit_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select distinct m.unit_id
    from member_guardians mg
    join members m on m.id = mg.member_id
    join guardians g on g.id = mg.guardian_id
   where g.user_id = app.current_user_id()
     and m.unit_id is not null
     and m.status not in ('withdrawn', 'alumni')
$$;

revoke all on function app.my_guardian_units() from public, anon;
grant execute on function app.my_guardian_units() to authenticated;

comment on function app.my_guardian_units() is
  'The units of the members this guardian is linked to (0369). Empty for anybody who is not a guardian, so it can be a '
  'clause in a read predicate without a second role check.';

-- ---------------------------------------------------------------- the predicate, with the guardian branch
--
-- The two-argument form 0368 created is dropped rather than left beside this one: with a default on the third argument
-- both would answer a two-argument call and Postgres would refuse it as ambiguous. The policy comes off first, because
-- it is the only thing that depends on the old signature.
drop policy if exists activities_read on public.activities;
drop function if exists app.can_read_activity(uuid, uuid);

create or replace function app.can_read_activity(p_unit uuid, p_responsible uuid, p_status text default null)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select case
    when app.current_user_id() is null then false
    when app.is_admin() then true
    when p_responsible is not null and p_responsible = app.current_user_id() then true
    when (select app.scope_reaches_any(array['activities.view', 'activities.update'])) then true
    when p_unit is not null and exists (
      select 1 from app.my_permitted_units(array['activities.view', 'activities.update']) mu
       where mu.unit_id = p_unit
    ) then true
    -- 0369: a guardian, inside his child's unit, on an activity that has been announced.
    when p_unit is not null
     and coalesce(p_status, 'draft') <> 'draft'
     and exists (select 1 from app.my_guardian_units() gu where gu.unit_id = p_unit) then true
    else false
  end
$$;

revoke all on function app.can_read_activity(uuid, uuid, text) from public, anon;
grant execute on function app.can_read_activity(uuid, uuid, text) to authenticated;

comment on function app.can_read_activity(uuid, uuid, text) is
  'Whether the caller may read this activity: admin, responsible person, organisation-wide grant, a unit he holds, or a '
  'guardian inside his child''s unit on an announced activity (0368, 0369). The predicate app.list_activities carries.';

create policy activities_read on public.activities for select to authenticated
  using (app.can_read_activity(unit_id, responsible_user_id, status::text));

comment on policy activities_read on public.activities is
  'The row is read inside the caller''s scope (0368), and a guardian reads his child''s unit (0369): the same predicate '
  'as app.list_activities, not using (true) as it was from 0009.';

-- ---------------------------------------------------------------- the list, with the same branch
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
  v_guardian boolean;
begin
  if v_who is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  v_guardian := exists (select 1 from app.my_guardian_units());

  if not (app.is_admin() or app.has_permission('activities.view', null) or v_guardian) then
    raise exception 'not allowed to read the activities list' using errcode = '42501';
  end if;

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
         -- 0369: and the guardian, in his child's unit, on what has been announced.
         or (a.unit_id is not null
             and a.status::text <> 'draft'
             and a.unit_id in (select gu.unit_id from app.my_guardian_units() gu))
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

revoke all on function app.list_activities(uuid, text, text, date, date) from public, anon;
grant execute on function app.list_activities(uuid, text, text, date, date) to authenticated;

comment on function app.list_activities(uuid, text, text, date, date) is
  'Activities for one organisation with registered/remaining counts, scoped to the caller: his units, the activities he '
  'is responsible for, or a guardian''s child''s unit for announced ones (0356, 0357, 0369).';

-- ---------------------------------------------------------------- the shape this file produced, executed
--
-- The rule since 0351/0356: a body that is only read is not a body that runs. This probe builds a guardian with a child
-- in unit A, asks the predicate and the list as that guardian, and rolls the whole fixture back.
do $$
declare
  v_org uuid;
  v_unit_a uuid;
  v_unit_b uuid;
  v_admin uuid;
  v_guardian_user uuid;
  v_guardian uuid;
  v_member uuid;
  v_claims text;
  v_a uuid;
  v_b uuid;
  v_answer boolean;
  v_rows int;
  v_titles text;
begin
  select id into v_org from organizations order by created_at limit 1;
  select id into v_unit_a from units where is_active order by name_ar, id limit 1;
  select id into v_unit_b from units where is_active and id <> v_unit_a order by name_ar, id limit 1;
  select ur.user_id into v_admin from user_roles ur where ur.role_code = 'admin' order by ur.granted_at limit 1;

  if v_org is null or v_unit_a is null or v_unit_b is null or v_admin is null then
    raise notice '0369: no organisation, two units and an administrator yet, so the guardian probe did not run here';
    return;
  end if;

  select p.id into v_guardian_user from profiles p where p.id <> v_admin and p.is_active order by p.created_at limit 1;
  if v_guardian_user is null then
    raise notice '0369: no second active person yet, so the guardian probe did not run here';
    return;
  end if;

  v_claims := nullif(current_setting('request.jwt.claims', true), '');

  begin
    insert into guardians (user_id, full_name, phone)
    values (v_guardian_user, '0369 probe guardian', '+201000000369')
    returning id into v_guardian;

    insert into members (organization_id, scout_code, first_name_ar, last_name_ar, gender, birth_date,
                         stage_id, unit_id, status, is_synthetic)
    select v_org, 'P0369-' || substr(v_guardian::text, 1, 8), 'probe', 'child', 'male', '2015-01-01',
           u.stage_id, v_unit_a, 'active', true
      from units u where u.id = v_unit_a
    returning id into v_member;

    insert into member_guardians (member_id, guardian_id, relation, is_primary)
    values (v_member, v_guardian, 'father', true);

    insert into activities (organization_id, unit_id, kind, title_ar, starts_at, status)
    values (v_org, v_unit_a, 'trip', '0369 probe child unit', date_trunc('hour', now()) + interval '20 days', 'open')
    returning id into v_a;
    insert into activities (organization_id, unit_id, kind, title_ar, starts_at, status)
    values (v_org, v_unit_b, 'trip', '0369 probe other unit', date_trunc('hour', now()) + interval '21 days', 'open')
    returning id into v_b;

    perform set_config('request.jwt.claims',
      json_build_object('sub', v_guardian_user::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);

    -- 1. the predicate, in the two directions the decision names
    v_answer := app.can_read_activity(v_unit_a, null, 'open');
    if not v_answer then
      raise exception '0369: a guardian cannot read an announced activity of his child''s unit';
    end if;
    v_answer := app.can_read_activity(v_unit_b, null, 'open');
    if v_answer then
      raise exception '0369: a guardian reads another unit''s activity';
    end if;
    v_answer := app.can_read_activity(v_unit_a, null, 'draft');
    if v_answer then
      raise exception '0369: a guardian reads an unannounced draft of his child''s unit';
    end if;

    -- 2. the table, through the policy, as the role the screens run as
    set local role authenticated;
    execute 'select count(*) from public.activities where id = $1' into v_rows using v_a;
    if v_rows <> 1 then
      raise exception '0369: the policy hides the child''s unit activity from the guardian (% rows)', v_rows;
    end if;
    execute 'select count(*) from public.activities where id = $1' into v_rows using v_b;
    if v_rows <> 0 then
      raise exception '0369: the policy shows another unit''s activity to the guardian (% rows)', v_rows;
    end if;
    reset role;

    -- 3. the list, executed rather than read
    select string_agg(activity_id::text, ',' order by activity_id) into v_titles
      from app.list_activities(v_org);
    if v_titles is null or position(v_a::text in v_titles) = 0 then
      raise exception '0369: the list does not return the child''s unit activity to the guardian';
    end if;
    if position(v_b::text in v_titles) > 0 then
      raise exception '0369: the list returns another unit''s activity to the guardian';
    end if;

    -- 4. and the administrator is untouched
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_admin::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    select count(*) into v_rows from app.list_activities(v_org) where activity_id in (v_a, v_b);
    if v_rows <> 2 then
      raise exception '0369: the administrator no longer reads both activities (% of 2)', v_rows;
    end if;

    raise exception '0369 probe rollback' using errcode = 'P0001';
  exception when sqlstate 'P0001' then
    null;
  end;

  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  raise notice '0369: a guardian reads his child''s unit and nothing else, and the administrator is unchanged';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0369', 'a_guardian_reads_his_childs_unit', 'asos-agent')
on conflict (version) do nothing;

commit;
