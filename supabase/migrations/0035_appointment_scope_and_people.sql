-- 0035_appointment_scope_and_people.sql — close four holes found in review, and make the overlap check
-- hold under concurrency.
--
-- 1. **The permission check had no scope.** `create_appointment` asked
--    `has_permission('organization.assign')` with a null scope, and in `has_permission` a null scope
--    matches any grant — so a grant on one unit allowed appointing anywhere, including to the group's
--    top posts. The check now names the scope it is about, and appointing at organisation level requires
--    an organisation-level grant.
-- 2. **Ending an appointment that has not started** produced `ends_on < starts_on`. A post that has not
--    begun is cancelled, not ended: the row is removed and the cancellation is audited.
-- 3. **`list_people` ignored its organisation argument** and returned every active profile in every
--    organisation, with no permission check. It now requires `organization.view` and returns people who
--    actually belong to that organisation.
-- 4. **The overlap check was not serialised.** Two simultaneous requests could both pass it. The post's
--    catalogue row is now locked for the duration of the check, which serialises appointments per post.

-- ---------------------------------------------------------------- a permission that names its scope

create or replace function app.can_assign(p_scope_type app.scope_type, p_scope_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  with me as (select app.current_user_id() as uid),
  denied as (
    select 1 from permission_overrides o, me
    where o.user_id = me.uid and o.permission_code = 'organization.assign' and o.effect = 'deny'
      and (o.expires_at is null or o.expires_at > now())
      and (o.scope_type = 'organization' or p_scope_id is null or o.scope_id = p_scope_id)
  ),
  org_level as (
    select 1 from user_roles ur
    join role_permissions rp on rp.role_code = ur.role_code
    where ur.user_id = (select uid from me)
      and rp.permission_code = 'organization.assign'
      and ur.scope_type = 'organization'
      and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
    union all
    select 1 from permission_overrides o
    where o.user_id = (select uid from me) and o.permission_code = 'organization.assign'
      and o.effect = 'allow' and o.scope_type = 'organization'
      and (o.expires_at is null or o.expires_at > now())
    union all
    select 1 from delegations d
    join role_permissions rp on rp.role_code = d.role_code
    where d.to_user_id = (select uid from me) and d.revoked_at is null
      and now() between d.starts_at and d.ends_at
      and d.scope_type = 'organization' and rp.permission_code = 'organization.assign'
  )
  select case
    when exists (select 1 from denied) then false
    -- appointing at the top of the organisation is an organisation-level act
    when p_scope_type = 'organization' then exists (select 1 from org_level)
    else app.has_permission('organization.assign', p_scope_id)
  end
$$;

revoke all on function app.can_assign(app.scope_type, uuid) from public;
grant execute on function app.can_assign(app.scope_type, uuid) to authenticated;

-- ---------------------------------------------------------------- creating, with the scope named

create or replace function app.create_appointment(
  p_profile uuid,
  p_position_code text,
  p_scope_type app.scope_type,
  p_scope_id uuid,
  p_starts_on date,
  p_ends_on date default null,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_position position_definitions%rowtype;
  v_unit uuid;
  v_section uuid;
  v_org uuid;
  v_id uuid;
  v_overlap int;
  v_active boolean;
begin
  if not app.can_assign(p_scope_type, p_scope_id) then
    raise exception 'not allowed to appoint in this scope' using errcode = '42501';
  end if;

  select * into v_position from position_definitions where code = p_position_code;
  if not found then
    raise exception 'unknown position code %', p_position_code using errcode = '22023';
  end if;
  if v_position.role_code is null then
    raise exception 'the position % has no role, so it grants nothing; define its role first', p_position_code
      using errcode = '22023';
  end if;

  if p_scope_type = 'organization' then
    v_org := v_position.organization_id;
  elsif p_scope_type = 'section' then
    v_section := p_scope_id;
    select s.organization_id, s.is_active into v_org, v_active from organizational_sections s where s.id = p_scope_id;
    if v_org is null then raise exception 'unknown section' using errcode = '22023'; end if;
    if not v_active then
      raise exception 'this section is archived; no appointment can be made in it' using errcode = '22023';
    end if;
  elsif p_scope_type = 'unit' then
    v_unit := p_scope_id;
    select s.organization_id, u.is_active
      into v_org, v_active
      from units u join organizational_sections s on s.id = u.section_id
     where u.id = p_scope_id;
    if v_org is null then raise exception 'unknown unit' using errcode = '22023'; end if;
    if not v_active then
      raise exception 'this unit is archived; no appointment can be made in it' using errcode = '22023';
    end if;
  else
    raise exception 'unknown scope type' using errcode = '22023';
  end if;

  if p_starts_on is null then
    raise exception 'an appointment needs a start date' using errcode = '22023';
  end if;
  if p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception 'an appointment cannot end before it starts' using errcode = '22023';
  end if;

  -- Serialise on the post: two simultaneous requests for the same post in the same scope would both pass
  -- the overlap check without this lock, and the unique index only covers open-ended appointments.
  perform 1 from position_definitions where id = v_position.id for update;

  select count(*) into v_overlap
    from leadership_positions lp
   where lp.position_definition_id = v_position.id
     and coalesce(lp.unit_id, lp.section_id, '00000000-0000-0000-0000-000000000000'::uuid)
         = coalesce(v_unit, v_section, '00000000-0000-0000-0000-000000000000'::uuid)
     and (lp.ends_on is null or lp.ends_on >= p_starts_on)
     and (p_ends_on is null or lp.starts_on <= p_ends_on);
  if v_overlap > 0 then
    raise exception 'this post already has a holder in this scope for an overlapping period'
      using errcode = '22023';
  end if;

  insert into leadership_positions (
    unit_id, section_id, user_id, title_ar, title_en, position_definition_id,
    starts_on, ends_on, created_by
  ) values (
    v_unit, v_section, p_profile,
    coalesce(v_position.title_ar, p_position_code), coalesce(v_position.title_en, p_position_code),
    v_position.id, p_starts_on, p_ends_on, app.current_user_id()
  )
  returning id into v_id;

  perform app.audit_write('organization.appointment_created', 'leadership_positions', v_id, 'create', 'success',
    jsonb_build_object('position', p_position_code, 'scope_type', p_scope_type::text,
                       'scope_id', p_scope_id, 'starts_on', p_starts_on, 'ends_on', p_ends_on,
                       'reason', nullif(btrim(coalesce(p_reason, '')), '')),
    'internal');

  return v_id;
end $$;

revoke all on function app.create_appointment(uuid, text, app.scope_type, uuid, date, date, text) from public;
grant execute on function app.create_appointment(uuid, text, app.scope_type, uuid, date, date, text) to authenticated;

-- ---------------------------------------------------------------- ending, and cancelling what never began

create or replace function app.end_appointment(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_row leadership_positions%rowtype;
begin
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'ending an appointment needs a reason' using errcode = '22023';
  end if;

  select * into v_row from leadership_positions where id = p_id for update;
  if not found then raise exception 'unknown appointment' using errcode = '22023'; end if;

  if not app.can_assign(
    case when v_row.unit_id is not null then 'unit'::app.scope_type
         when v_row.section_id is not null then 'section'::app.scope_type
         else 'organization'::app.scope_type end,
    coalesce(v_row.unit_id, v_row.section_id)
  ) then
    raise exception 'not allowed to end an appointment in this scope' using errcode = '42501';
  end if;

  if v_row.starts_on > app.cairo_today() then
    -- a post that has not begun cannot "end": ending it would leave ends_on before starts_on. It is
    -- cancelled, and the cancellation is what the audit records.
    delete from leadership_positions where id = p_id;
    perform app.audit_write('organization.appointment_cancelled', 'leadership_positions', p_id, 'cancel', 'success',
      jsonb_build_object('reason', btrim(p_reason), 'starts_on', v_row.starts_on), 'internal');
    return;
  end if;

  update leadership_positions
     set ends_on = greatest(app.cairo_today() - 1, v_row.starts_on),
         ended_reason = btrim(p_reason)
   where id = p_id;

  perform app.audit_write('organization.appointment_ended', 'leadership_positions', p_id, 'end', 'success',
    jsonb_build_object('reason', btrim(p_reason)), 'internal');
end $$;

revoke all on function app.end_appointment(uuid, text) from public;
grant execute on function app.end_appointment(uuid, text) to authenticated;

-- ---------------------------------------------------------------- the reads check permission and organisation

create or replace function app.list_people(p_organization uuid)
returns table (profile_id uuid, name_ar text, name_en text, account_status text)
language plpgsql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
begin
  if not app.has_permission('organization.view') then
    raise exception 'not allowed to read the people of this organisation' using errcode = '42501';
  end if;
  return query
    select distinct p.id, p.full_name_ar, p.full_name_en, a.status::text
    from profiles p
    join accounts a on a.user_id = p.id
    where p.is_active
      and (
        exists (select 1 from members m where m.user_id = p.id and m.organization_id = p_organization)
        or exists (
          select 1 from user_roles ur
          where ur.user_id = p.id
            and (ur.scope_type = 'organization'
                 or ur.scope_id in (select id from units where section_id in
                      (select id from organizational_sections where organization_id = p_organization))
                 or ur.scope_id in (select id from organizational_sections where organization_id = p_organization))
        )
      )
    order by p.full_name_ar;
end $$;

revoke all on function app.list_people(uuid) from public;
grant execute on function app.list_people(uuid) to authenticated;

create or replace function app.list_appointments(p_organization uuid, p_include_ended boolean default false)
returns table (
  appointment_id uuid, profile_id uuid, person_name_ar text, person_name_en text,
  position_code text, position_title_ar text, position_title_en text, role_code text,
  scope_type app.scope_type, scope_id uuid, scope_name_ar text, scope_name_en text,
  starts_on date, ends_on date, is_active boolean, ended_reason text
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
begin
  if not app.has_permission('organization.view') then
    raise exception 'not allowed to read the appointments of this organisation' using errcode = '42501';
  end if;
  return query
    select lp.id, lp.user_id, p.full_name_ar, p.full_name_en,
           pd.code, pd.title_ar, pd.title_en, pd.role_code,
           case when lp.unit_id is not null then 'unit'::app.scope_type
                when lp.section_id is not null then 'section'::app.scope_type
                else 'organization'::app.scope_type end,
           coalesce(lp.unit_id, lp.section_id),
           coalesce(u.name_ar, s.name_ar, o.name_ar),
           coalesce(u.name_en, s.name_en, o.name_en),
           lp.starts_on, lp.ends_on,
           (lp.starts_on <= app.cairo_today() and (lp.ends_on is null or lp.ends_on >= app.cairo_today())),
           lp.ended_reason
    from leadership_positions lp
    join profiles p on p.id = lp.user_id
    left join position_definitions pd on pd.id = lp.position_definition_id
    left join units u on u.id = lp.unit_id
    left join organizational_sections s on s.id = coalesce(lp.section_id, u.section_id)
    join organizations o on o.id = coalesce(pd.organization_id, s.organization_id)
    where o.id = p_organization
      and (p_include_ended or lp.ends_on is null or lp.ends_on >= app.cairo_today())
    order by (lp.ends_on is null or lp.ends_on >= app.cairo_today()) desc, lp.starts_on desc;
end $$;

revoke all on function app.list_appointments(uuid, boolean) from public;
grant execute on function app.list_appointments(uuid, boolean) to authenticated;
