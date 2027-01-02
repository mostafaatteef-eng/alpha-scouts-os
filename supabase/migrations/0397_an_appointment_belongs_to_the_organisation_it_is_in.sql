-- 0397_an_appointment_belongs_to_the_organisation_it_is_in.sql
--
-- `app.list_appointments` decided which organisation an appointment belongs to by asking the position definition first
-- and the unit's own section second: `join organizations o on o.id = coalesce(pd.organization_id, s.organization_id)`.
-- When a position definition carries an organization_id that is not the organisation its unit sits in, the appointment
-- is counted against the definition's organisation. Read from the organisation the unit is actually in, the row is not
-- there at all: the leader who holds it does not see it, and neither does the administrator, because the join is
-- unconditional and every caller reads through the same `where o.id = p_organization`.
--
-- The harness caught it while the two positive 0349 assertions were being put on a real post: the leader held a live
-- UL post in a unit of one organisation, `app.has_permission('organization.assign', that unit)` answered true, and
-- `app.list_appointments(that organisation, true)` returned zero rows for him and for the administrator.
--
-- Production has one organisation today, so the defect is dormant there rather than absent: a post is only misplaced
-- when the two disagree, and today they do not. The organisation an appointment belongs to is where the appointment
-- is, so the section chain answers first and the definition is the fallback it was meant to be — for a post that sits
-- on no unit and no section, which is the only case where there is nothing else to ask.
--
-- The body is 0349's, re-issued rather than edited: 0349 is applied and immutable. Nothing else in it changes — the
-- door, the unit reader's filter, the ordering and the shape are all the same. And this file executes what it wrote
-- instead of reading its text: the function is called here, as an administrator and as a unit leader, because
-- `pg_get_functiondef` returns the source whether or not it can be planned (0351, 0356).

begin;

create or replace function app.list_appointments(p_organization uuid, p_include_ended boolean default false)
returns table (appointment_id uuid, profile_id uuid, person_name_ar text, person_name_en text,
               position_code text, position_title_ar text, position_title_en text, role_code text,
               scope_type app.scope_type, scope_id uuid, scope_name_ar text, scope_name_en text,
               starts_on date, ends_on date, is_active boolean, ended_reason text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org_level boolean;
begin
  v_org_level := app.is_admin() or app.has_permission('organization.view', p_organization);
  if not v_org_level and not app.has_permission('organization.assign', null) then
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
           (lp.ended_at is null
            and lp.starts_on <= app.cairo_today()
            and (lp.ends_on is null or lp.ends_on >= app.cairo_today())),
           lp.ended_reason
    from leadership_positions lp
    join profiles p on p.id = lp.user_id
    left join position_definitions pd on pd.id = lp.position_definition_id
    left join units u on u.id = lp.unit_id
    left join organizational_sections s on s.id = coalesce(lp.section_id, u.section_id)
    -- Where the appointment is decides its organisation (0397). The definition answers only for a post that sits on
    -- neither a unit nor a section, where the chain has nothing to say.
    join organizations o on o.id = coalesce(s.organization_id, pd.organization_id)
    where o.id = p_organization
      -- The unit reader sees the posts of the units he appoints in, and no other post.
      and (v_org_level
           or (lp.unit_id is not null and app.has_permission('organization.assign', lp.unit_id)))
      and (p_include_ended or lp.ends_on is null or lp.ends_on >= app.cairo_today())
    order by (lp.ended_at is null and (lp.ends_on is null or lp.ends_on >= app.cairo_today())) desc, lp.starts_on desc;
end;
$$;

comment on function app.list_appointments(uuid, boolean) is
  'The appointments of one organisation with the state the data supports (0035, 0292, 0349). An organisation-wide '
  'reader sees every post in it; a unit leader sees the posts of the units he holds organization.assign in, and no '
  'other post. A post belongs to the organisation of the unit or section it is on, and to the position definition''s '
  'organisation only when it sits on neither (0397).';

revoke all on function app.list_appointments(uuid, boolean) from public;
grant execute on function app.list_appointments(uuid, boolean) to authenticated;

do $$
declare
  v_def text;
  v_claims text;
  v_org uuid;
  v_admin uuid;
  v_leader uuid;
  v_leader_org uuid;
  v_rows int;
begin
  select p.prosrc into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'list_appointments';
  if v_def is null then
    raise exception '0397: the appointments read is missing after the replace';
  end if;
  if v_def like '%coalesce(pd.organization_id, s.organization_id)%' then
    raise exception '0397: the read still asks the position definition which organisation a post is in';
  end if;
  if v_def not like '%coalesce(s.organization_id, pd.organization_id)%' then
    raise exception '0397: the read does not resolve the organisation from where the post is';
  end if;

  -- A database with no organisation yet still has to prove the body plans, so the call is made against an id that
  -- matches nothing (0357's shape). In production there is one, and the call reads its real appointments.
  select id into v_org from organizations order by created_at limit 1;
  if v_org is null then
    v_org := '00000000-0000-0000-0000-000000000000'::uuid;
  end if;

  v_claims := nullif(current_setting('request.jwt.claims', true), '');

  -- The organisation-wide reader: the whole query plans and runs.
  select ur.user_id into v_admin from user_roles ur where ur.role_code in ('admin', 'group_founder') order by ur.granted_at limit 1;
  if v_admin is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin::text)::text, true);
    begin
      select count(*) into v_rows from app.list_appointments(v_org, true);
    exception
      when others then
        perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
        raise exception '0397: app.list_appointments does not run for an administrator: %', sqlerrm;
    end;
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  end if;

  -- The unit reader: the branch that was reported broken is the one that has to run here.
  select lp.user_id, s.organization_id into v_leader, v_leader_org
    from leadership_positions lp
    join units u on u.id = lp.unit_id
    join organizational_sections s on s.id = u.section_id
   where lp.ended_at is null
   order by lp.starts_on desc
   limit 1;
  if v_leader is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_leader::text)::text, true);
    begin
      select count(*) into v_rows from app.list_appointments(v_leader_org, true);
    exception
      when others then
        perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
        raise exception '0397: app.list_appointments does not run for a unit leader: %', sqlerrm;
    end;
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  end if;

  raise notice '0397: an appointment is counted where it is, and the read runs for both readers';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0397', 'an_appointment_belongs_to_the_organisation_it_is_in')
on conflict (version) do nothing;

commit;
