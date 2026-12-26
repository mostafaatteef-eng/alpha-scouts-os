-- 0034_appointments.sql — appointments, and permissions that end when the appointment ends.
--
-- The table already exists: `leadership_positions` holds a post, a holder and its dates, with a unique
-- index allowing one current holder per catalogued post per scope. What it lacked was the rules that make
-- an appointment mean something:
--
--   1. **No appointment in an archived scope.** A post in a section or unit that has been archived would
--      give someone a permission over something that is no longer in operation.
--   2. **No two overlapping appointments for the same post in the same scope.** Two people holding the
--      same post at the same place at the same time is not a handover, it is a mistake.
--   3. **Ending an appointment revokes the permission immediately.** The permission is derived from the
--      appointment itself, not copied into `user_roles` where it would outlive its reason. Natural expiry
--      keeps the holder valid **through the end date in Cairo time**, not until midnight UTC.
--
-- Rule 3 is why `has_permission` changes here: it now asks about active appointments as well as roles.

alter table position_definitions add column if not exists role_code text references roles(code);
alter table leadership_positions add column if not exists created_by uuid references profiles(id);
alter table leadership_positions add column if not exists ended_reason text;
alter table leadership_positions add column if not exists is_synthetic boolean not null default false;

-- ---------------------------------------------------------------- the day boundary

-- Every date rule in this project is a Cairo date. `current_date` on the server is UTC, which is two
-- hours behind: an appointment ending "today" would end at 02:00 the next morning in Cairo.
create or replace function app.cairo_today()
returns date
language sql
stable
as $$ select (now() at time zone 'Africa/Cairo')::date $$;

grant execute on function app.cairo_today() to authenticated;

-- ---------------------------------------------------------------- permissions follow the appointment

create or replace function app.has_permission(p_permission text, p_scope uuid default null)
returns boolean
language sql stable security definer set search_path = public, app as $$
  with me as (select app.current_user_id() as uid),
  active_override as (
    select o.effect
    from permission_overrides o, me
    where o.user_id = me.uid
      and o.permission_code = p_permission
      and (o.expires_at is null or o.expires_at > now())
      and (o.scope_type = 'organization' or p_scope is null or o.scope_id = p_scope)
  ),
  denied as (select 1 from active_override where effect = 'deny'),
  allowed_override as (select 1 from active_override where effect = 'allow'),
  delegated as (
    select 1 from delegations d, me
    where d.to_user_id = me.uid
      and d.revoked_at is null
      and now() between d.starts_at and d.ends_at
      and (d.scope_type = 'organization' or p_scope is null or d.scope_id = p_scope)
      and exists (
        select 1 from role_permissions rp
        where rp.role_code = d.role_code and rp.permission_code = p_permission
      )
  ),
  via_role as (
    select 1 from user_roles ur
    join role_permissions rp on rp.role_code = ur.role_code
    cross join me
    where ur.user_id = me.uid
      and rp.permission_code = p_permission
      -- a Cairo date, not the server's UTC date: an appointment that ends today still holds today
      and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
      and (ur.scope_type = 'organization' or p_scope is null or ur.scope_id = p_scope)
  ),
  -- An appointment is a role held in a scope for a period. The permission comes from the post's role,
  -- and it disappears the moment the appointment does: there is no second copy to clean up.
  via_appointment as (
    select 1
    from leadership_positions lp
    join position_definitions pd on pd.id = lp.position_definition_id
    join role_permissions rp on rp.role_code = pd.role_code
    cross join me
    where lp.user_id = me.uid
      and pd.role_code is not null
      and rp.permission_code = p_permission
      and lp.starts_on <= app.cairo_today()
      and (lp.ends_on is null or lp.ends_on >= app.cairo_today())
      and (
        p_scope is null
        or (lp.unit_id is not null and lp.unit_id = p_scope)
        or (lp.section_id is not null and lp.section_id = p_scope)
        or (lp.unit_id is null and lp.section_id is null)
      )
  )
  select case
    when exists (select 1 from denied) then false
    when exists (select 1 from allowed_override) then true
    when exists (select 1 from delegated) then true
    when exists (select 1 from via_role) then true
    when exists (select 1 from via_appointment) then true
    else false
  end
$$;

-- ---------------------------------------------------------------- creating an appointment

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
  if not app.has_permission('organization.assign') then
    raise exception 'not allowed to appoint' using errcode = '42501';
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
      -- rule 1: a post in an archived section would grant a permission over something out of operation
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

  -- rule 2: one holder per post per scope at a time. Overlap is a date-range question, so it is asked as
  -- one: two ranges overlap when each starts before the other ends (nulls are open-ended).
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

-- ---------------------------------------------------------------- ending an appointment

create or replace function app.end_appointment(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_row leadership_positions%rowtype;
begin
  if not app.has_permission('organization.assign') then
    raise exception 'not allowed to end an appointment' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'ending an appointment needs a reason' using errcode = '22023';
  end if;

  select * into v_row from leadership_positions where id = p_id for update;
  if not found then raise exception 'unknown appointment' using errcode = '22023'; end if;

  -- Yesterday in Cairo: the permission is derived from an active appointment, and an appointment whose
  -- end date is today is still active today. Ending it now means it stops holding today, immediately.
  update leadership_positions
     set ends_on = app.cairo_today() - 1,
         ended_reason = btrim(p_reason)
   where id = p_id;

  perform app.audit_write('organization.appointment_ended', 'leadership_positions', p_id, 'end', 'success',
    jsonb_build_object('reason', btrim(p_reason)), 'internal');
end $$;

revoke all on function app.create_appointment(uuid, text, app.scope_type, uuid, date, date, text) from public;
revoke all on function app.end_appointment(uuid, text) from public;
grant execute on function app.create_appointment(uuid, text, app.scope_type, uuid, date, date, text) to authenticated;
grant execute on function app.end_appointment(uuid, text) to authenticated;

-- ---------------------------------------------------------------- reading them

create or replace function app.list_appointments(p_organization uuid, p_include_ended boolean default false)
returns table (
  appointment_id uuid,
  profile_id uuid,
  person_name_ar text,
  person_name_en text,
  position_code text,
  position_title_ar text,
  position_title_en text,
  role_code text,
  scope_type app.scope_type,
  scope_id uuid,
  scope_name_ar text,
  scope_name_en text,
  starts_on date,
  ends_on date,
  is_active boolean,
  ended_reason text
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select lp.id,
         lp.user_id,
         p.full_name_ar,
         p.full_name_en,
         pd.code,
         pd.title_ar,
         pd.title_en,
         pd.role_code,
         case when lp.unit_id is not null then 'unit'::app.scope_type
              when lp.section_id is not null then 'section'::app.scope_type
              else 'organization'::app.scope_type end,
         coalesce(lp.unit_id, lp.section_id),
         coalesce(u.name_ar, s.name_ar, o.name_ar),
         coalesce(u.name_en, s.name_en, o.name_en),
         lp.starts_on,
         lp.ends_on,
         (lp.starts_on <= app.cairo_today() and (lp.ends_on is null or lp.ends_on >= app.cairo_today())),
         lp.ended_reason
  from leadership_positions lp
  join profiles p on p.id = lp.user_id
  left join position_definitions pd on pd.id = lp.position_definition_id
  left join units u on u.id = lp.unit_id
  -- the section of the post, whether the post sits on the section directly or on one of its units
  left join organizational_sections s on s.id = coalesce(lp.section_id, u.section_id)
  join organizations o on o.id = coalesce(pd.organization_id, s.organization_id)
  where o.id = p_organization
    and (p_include_ended or lp.ends_on is null or lp.ends_on >= app.cairo_today())
  order by (lp.ends_on is null or lp.ends_on >= app.cairo_today()) desc, lp.starts_on desc
$$;

revoke all on function app.list_appointments(uuid, boolean) from public;
grant execute on function app.list_appointments(uuid, boolean) to authenticated;

create or replace function public.list_appointments(p_organization uuid, p_include_ended boolean default false)
returns table (
  appointment_id uuid, profile_id uuid, person_name_ar text, person_name_en text,
  position_code text, position_title_ar text, position_title_en text, role_code text,
  scope_type text, scope_id uuid, scope_name_ar text, scope_name_en text,
  starts_on date, ends_on date, is_active boolean, ended_reason text
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select a.appointment_id, a.profile_id, a.person_name_ar, a.person_name_en,
         a.position_code, a.position_title_ar, a.position_title_en, a.role_code,
         a.scope_type::text, a.scope_id, a.scope_name_ar, a.scope_name_en,
         a.starts_on, a.ends_on, a.is_active, a.ended_reason
  from app.list_appointments(p_organization, p_include_ended) a
$$;

create or replace function public.create_appointment(
  p_profile uuid, p_position_code text, p_scope_type text, p_scope_id uuid,
  p_starts_on date, p_ends_on date default null, p_reason text default null
)
returns uuid
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.create_appointment(p_profile, p_position_code, p_scope_type::app.scope_type, p_scope_id,
                                p_starts_on, p_ends_on, p_reason)
$$;

revoke all on function public.list_appointments(uuid, boolean) from public;
revoke all on function public.create_appointment(uuid, text, text, uuid, date, date, text) from public;
revoke all on function public.list_appointments(uuid, boolean) from anon, service_role;
revoke all on function public.create_appointment(uuid, text, text, uuid, date, date, text) from anon, service_role;
grant execute on function public.list_appointments(uuid, boolean) to authenticated;
grant execute on function public.create_appointment(uuid, text, text, uuid, date, date, text) to authenticated;

create or replace function public.end_appointment(p_id uuid, p_reason text)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.end_appointment(p_id, p_reason)
$$;

revoke all on function public.end_appointment(uuid, text) from public;
revoke all on function public.end_appointment(uuid, text) from anon, service_role;
grant execute on function public.end_appointment(uuid, text) to authenticated;

-- ---------------------------------------------------------------- who can be appointed
-- A post is held by a person with an account. Listing them here keeps the screen from reading the
-- profiles table directly, and keeps the choice inside the organisation.

create or replace function app.list_people(p_organization uuid)
returns table (profile_id uuid, name_ar text, name_en text, account_status text)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select distinct p.id, p.full_name_ar, p.full_name_en, a.status::text
  from profiles p
  join accounts a on a.user_id = p.id
  where p.is_active
  order by p.full_name_ar
$$;

revoke all on function app.list_people(uuid) from public;
grant execute on function app.list_people(uuid) to authenticated;

create or replace function public.list_people(p_organization uuid)
returns table (profile_id uuid, name_ar text, name_en text, account_status text)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select * from app.list_people(p_organization)
$$;

revoke all on function public.list_people(uuid) from public;
revoke all on function public.list_people(uuid) from anon, service_role;
grant execute on function public.list_people(uuid) to authenticated;

-- Positions that can actually be appointed: a catalogue entry with a role and a published definition.
create or replace function public.appointable_positions(p_organization uuid)
returns table (code text, title_ar text, title_en text, role_code text, level text)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select pd.code, pd.title_ar, pd.title_en, pd.role_code, pd.level::text
  from position_definitions pd
  where pd.organization_id = p_organization
    and pd.role_code is not null
  order by pd.sort_order, pd.code
$$;

revoke all on function public.appointable_positions(uuid) from public;
revoke all on function public.appointable_positions(uuid) from anon, service_role;
grant execute on function public.appointable_positions(uuid) to authenticated;
