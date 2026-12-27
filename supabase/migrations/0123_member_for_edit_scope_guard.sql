-- 0123_member_for_edit_scope_guard.sql
-- The member profile RPC is SECURITY DEFINER; its scope must match the member registry.
-- members.view role/override scopes are expanded by member_registry_units().
-- Appointment, self and guardian access remain covered by can_access_member().
create or replace function app.member_for_edit(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_body jsonb;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'member_id', m.id,
    'scout_code', m.scout_code,
    'first_name_ar', m.first_name_ar,
    'last_name_ar', m.last_name_ar,
    'first_name_en', m.first_name_en,
    'last_name_en', m.last_name_en,
    'gender', m.gender::text,
    'birth_date', to_char(m.birth_date, 'YYYY-MM-DD'),
    'stage_id', m.stage_id,
    'unit_id', m.unit_id,
    'status', m.status::text,
    'joined_on', to_char(m.joined_on, 'YYYY-MM-DD'),
    'school', m.school,
    'notes', m.notes,
    'guardian_name', g.full_name,
    'guardian_phone', g.phone,
    'guardian_email', g.email,
    'guardian_relation', mg.relation
  )
  into v_body
  from public.members m
  left join public.member_guardians mg
    on mg.member_id = m.id and mg.is_primary
  left join public.guardians g
    on g.id = mg.guardian_id
  where m.id = p_member
    and (
      app.is_admin()
      or app.can_access_member(m.id)
      or m.unit_id in (select unit_id from app.member_registry_units())
    )
  limit 1;

  if v_body is null then
    perform app.save_problem('member_not_found');
  end if;

  return v_body;
end $$;

revoke all on function app.member_for_edit(uuid) from public;
grant execute on function app.member_for_edit(uuid) to authenticated;

comment on function app.member_for_edit(uuid) is
  'Returns a member profile only for admins, members with registry role/override scope, appointments, the member themselves, or linked guardians. The scope mirrors app.search_members and cannot be delegated by SECURITY DEFINER.';
