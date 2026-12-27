-- 0123_member_for_edit_scope_guard.sql
-- member_for_edit is SECURITY DEFINER, so its authorization must enforce the member's scope itself.
-- The table's RLS does not protect a SECURITY DEFINER function from cross-unit reads.
create or replace function app.member_for_edit(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_body jsonb;
begin
  if not (
    app.is_admin()
    or (app.has_permission('members.view', null) and app.can_access_member(p_member))
  ) then
    raise exception 'not allowed to read a member' using errcode = '42501';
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
  from members m
  left join member_guardians mg on mg.member_id = m.id and mg.is_primary
  left join guardians g on g.id = mg.guardian_id
  where m.id = p_member
    and (app.is_admin() or app.can_access_member(m.id))
  limit 1;

  if v_body is null then
    perform app.save_problem('member_not_found');
  end if;
  return v_body;
end $$;

revoke all on function app.member_for_edit(uuid) from public;
grant execute on function app.member_for_edit(uuid) to authenticated;

comment on function app.member_for_edit(uuid) is
  'Returns a member form/profile payload only after checking both members.view and the member-specific access scope. SECURITY DEFINER means RLS is not a substitute for this check.';
