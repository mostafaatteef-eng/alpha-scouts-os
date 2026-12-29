-- 0292_an_ended_appointment_is_not_active.sql
-- ASOS-04-023, from Phase 04's walk of 1798550394024: an appointment that was ended today still reads «نشط» on the
-- appointments screen, and the screen offers «إنهاء» on it again, while the permissions it granted are already gone.
--
-- `app.list_appointments` computed the state from the dates alone: `starts_on <= today and (ends_on is null or ends_on
-- >= today)`. Ending an appointment sets `ends_on = today` and writes `ended_at` and `ended_reason` — so an appointment
-- ended this morning satisfied the date test all day and reported itself active. The read path stated something the data
-- did not, which is the same defect as the roll-call note and the register line.
--
-- The rule now names the fact that ends an appointment: `ended_at is null`. A post that has been ended is not active,
-- whatever its dates say; a post whose end date has passed is not active either; a post that has not begun is not active.
--
-- The read is otherwise unchanged, including its `organization.view` gate.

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
           -- The fact that ends an appointment is `ended_at`, not the date the end was recorded on.
           (lp.ended_at is null
            and lp.starts_on <= app.cairo_today()
            and (lp.ends_on is null or lp.ends_on >= app.cairo_today())),
           lp.ended_reason
    from leadership_positions lp
    join profiles p on p.id = lp.user_id
    left join position_definitions pd on pd.id = lp.position_definition_id
    left join units u on u.id = lp.unit_id
    left join organizational_sections s on s.id = coalesce(lp.section_id, u.section_id)
    join organizations o on o.id = coalesce(pd.organization_id, s.organization_id)
    where o.id = p_organization
      and (p_include_ended or lp.ends_on is null or lp.ends_on >= app.cairo_today())
    order by (lp.ended_at is null and (lp.ends_on is null or lp.ends_on >= app.cairo_today())) desc, lp.starts_on desc;
end;
$$;

comment on function app.list_appointments(uuid, boolean) is
  'The appointments of one organisation with the state the data supports: active only while it has not been ended, has '
  'begun, and has not passed its end date (0035, 0292).';

revoke all on function app.list_appointments(uuid, boolean) from public;
grant execute on function app.list_appointments(uuid, boolean) to authenticated;

do $$
declare
  v_src text;
begin
  select p.prosrc into v_src from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'list_appointments';

  if v_src is null then raise exception 'app.list_appointments does not exist after 0292'; end if;
  if v_src not like '%ended_at is null%' then
    raise exception 'list_appointments still decides the state from the dates alone';
  end if;
  if v_src not like '%organization.view%' then
    raise exception 'list_appointments lost its organization.view gate';
  end if;
  raise notice 'list_appointments: state names ended_at, gate intact';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0292', 'an_ended_appointment_is_not_active')
on conflict (version) do nothing;

commit;
