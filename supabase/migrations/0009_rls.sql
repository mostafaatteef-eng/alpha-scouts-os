-- 0009_rls.sql — row level security. Deny by default: RLS is enabled on every table
-- and each policy names the roles and scopes allowed to read or write a row.
-- Rule 14: these policies are the authorization boundary, not the UI.

do $$
declare t text;
begin
  foreach t in array array[
    'organizations','configuration','profiles','roles','permissions','role_permissions','user_roles',
    'organizational_sections','scout_stages','units','leadership_positions',
    'members','guardians','member_guardians','member_health','documents',
    'meetings','attendance','activities','consents','activity_registrations',
    'badges','member_badges','skills','curricula','curriculum_items','community_service',
    'financial_accounts','budgets','transactions',
    'inventory_items','inventory_movements','safeguarding_incidents','tasks','task_assignments',
    'leadership_evaluations','notifications','reports','audit_log'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- reference data
create policy org_read on organizations for select to authenticated using (true);
create policy org_write on organizations for all to authenticated using (app.is_admin()) with check (app.is_admin());

create policy config_read on configuration for select to authenticated using (true);
create policy config_write on configuration for all to authenticated using (app.is_admin()) with check (app.is_admin());

create policy roles_read on roles for select to authenticated using (true);
create policy roles_write on roles for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy perms_read on permissions for select to authenticated using (true);
create policy perms_write on permissions for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy role_perms_read on role_permissions for select to authenticated using (true);
create policy role_perms_write on role_permissions for all to authenticated using (app.is_admin()) with check (app.is_admin());

create policy sections_read on organizational_sections for select to authenticated using (true);
create policy sections_write on organizational_sections for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy stages_read on scout_stages for select to authenticated using (true);
create policy stages_write on scout_stages for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy units_read on units for select to authenticated using (true);
create policy units_write on units for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy positions_read on leadership_positions for select to authenticated using (true);
create policy positions_write on leadership_positions for all to authenticated using (app.is_admin()) with check (app.is_admin());

create policy badges_read on badges for select to authenticated using (true);
create policy badges_write on badges for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy skills_read on skills for select to authenticated using (true);
create policy skills_write on skills for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy curricula_read on curricula for select to authenticated using (true);
create policy curricula_write on curricula for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy curriculum_items_read on curriculum_items for select to authenticated using (true);
create policy curriculum_items_write on curriculum_items for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy reports_read on reports for select to authenticated using (true);
create policy reports_write on reports for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy inventory_read on inventory_items for select to authenticated using (true);
create policy inventory_write on inventory_items for all to authenticated using (app.is_admin()) with check (app.is_admin());
create policy inventory_moves_read on inventory_movements for select to authenticated using (true);
create policy inventory_moves_write on inventory_movements for all to authenticated using (app.is_admin()) with check (app.is_admin());

-- ---------------------------------------------------------------- identity
create policy profiles_read on profiles for select to authenticated
  using (id = app.current_user_id() or app.is_admin());
create policy profiles_write_self on profiles for update to authenticated
  using (id = app.current_user_id()) with check (id = app.current_user_id());
create policy profiles_admin on profiles for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy user_roles_read on user_roles for select to authenticated
  using (user_id = app.current_user_id() or app.is_admin());
create policy user_roles_admin on user_roles for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

-- ---------------------------------------------------------------- members and families
create policy members_read on members for select to authenticated
  using (app.can_access_member(id));
create policy members_write on members for all to authenticated
  using (app.is_admin() or app.can_access_unit(unit_id))
  with check (app.is_admin() or app.can_access_unit(unit_id));

create policy guardians_read on guardians for select to authenticated
  using (app.is_admin() or user_id = app.current_user_id() or exists (
    select 1 from member_guardians mg where mg.guardian_id = guardians.id and app.can_access_member(mg.member_id)
  ));
create policy guardians_write on guardians for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy member_guardians_read on member_guardians for select to authenticated
  using (app.can_access_member(member_id));
create policy member_guardians_write on member_guardians for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

-- Health data: administration and the safety role only, never a plain leader.
create policy health_read on member_health for select to authenticated
  using ((app.is_admin() or app.has_role('safety')) and app.can_access_member(member_id));
create policy health_write on member_health for all to authenticated
  using ((app.is_admin() or app.has_role('safety')) and app.can_access_member(member_id))
  with check ((app.is_admin() or app.has_role('safety')) and app.can_access_member(member_id));

create policy documents_read on documents for select to authenticated
  using (app.is_admin() or (owner_type = 'member' and app.can_access_member(owner_id)));
create policy documents_write on documents for all to authenticated
  using (app.is_admin() or (owner_type = 'member' and app.can_access_unit((select unit_id from members where id = owner_id))))
  with check (app.is_admin() or (owner_type = 'member' and app.can_access_unit((select unit_id from members where id = owner_id))));

-- ---------------------------------------------------------------- programme
create policy meetings_read on meetings for select to authenticated
  using (app.is_admin() or app.can_access_unit(unit_id));
create policy meetings_write on meetings for all to authenticated
  using (app.is_admin() or app.can_access_unit(unit_id))
  with check (app.is_admin() or app.can_access_unit(unit_id));

create policy attendance_read on attendance for select to authenticated
  using (app.is_admin()
     or app.can_access_unit((select unit_id from meetings m where m.id = meeting_id))
     or exists (select 1 from members m2 where m2.id = member_id and m2.user_id = app.current_user_id())
     or exists (select 1 from members m3 join member_guardians mg on mg.member_id = m3.id
                join guardians g on g.id = mg.guardian_id
                where m3.id = member_id and g.user_id = app.current_user_id()));
create policy attendance_write on attendance for all to authenticated
  using (app.is_admin() or app.can_access_unit((select unit_id from meetings m where m.id = meeting_id)))
  with check (app.is_admin() or app.can_access_unit((select unit_id from meetings m where m.id = meeting_id)));

create policy activities_read on activities for select to authenticated using (true);
create policy activities_write on activities for all to authenticated
  using (app.is_admin() or (unit_id is not null and app.can_access_unit(unit_id)))
  with check (app.is_admin() or (unit_id is not null and app.can_access_unit(unit_id)));

create policy consents_read on consents for select to authenticated
  using (app.can_access_member(member_id));
create policy consents_write on consents for all to authenticated
  using (app.is_admin() or exists (select 1 from members m where m.id = member_id and app.can_access_unit(m.unit_id)))
  with check (app.is_admin() or exists (select 1 from members m where m.id = member_id and app.can_access_unit(m.unit_id)));

create policy registrations_read on activity_registrations for select to authenticated
  using (app.can_access_member(member_id));
create policy registrations_write on activity_registrations for all to authenticated
  using (app.is_admin() or exists (select 1 from members m where m.id = member_id and app.can_access_unit(m.unit_id)))
  with check (app.is_admin() or exists (select 1 from members m where m.id = member_id and app.can_access_unit(m.unit_id)));

create policy member_badges_read on member_badges for select to authenticated
  using (app.can_access_member(member_id));
create policy member_badges_write on member_badges for all to authenticated
  using (app.is_admin() or exists (select 1 from members m where m.id = member_id and app.can_access_unit(m.unit_id)))
  with check (app.is_admin() or exists (select 1 from members m where m.id = member_id and app.can_access_unit(m.unit_id)));

create policy service_read on community_service for select to authenticated
  using (app.can_access_member(member_id));
create policy service_write on community_service for all to authenticated
  using (app.is_admin() or exists (select 1 from members m where m.id = member_id and app.can_access_unit(m.unit_id)))
  with check (app.is_admin() or exists (select 1 from members m where m.id = member_id and app.can_access_unit(m.unit_id)));

-- ---------------------------------------------------------------- finance
create policy accounts_read on financial_accounts for select to authenticated
  using (app.is_admin() or app.has_role('finance'));
create policy accounts_write on financial_accounts for all to authenticated
  using (app.is_admin() or app.has_role('finance')) with check (app.is_admin() or app.has_role('finance'));

create policy budgets_read on budgets for select to authenticated
  using (app.is_admin() or app.has_role('finance'));
create policy budgets_write on budgets for all to authenticated
  using (app.is_admin() or app.has_role('finance')) with check (app.is_admin() or app.has_role('finance'));

create policy transactions_read on transactions for select to authenticated
  using (app.is_admin() or app.has_role('finance')
     or (member_id is not null and exists (
          select 1 from members m where m.id = member_id and m.user_id = app.current_user_id())));
create policy transactions_write on transactions for all to authenticated
  using (app.is_admin() or app.has_role('finance')) with check (app.is_admin() or app.has_role('finance'));

-- ---------------------------------------------------------------- operations
create policy incidents_read on safeguarding_incidents for select to authenticated
  using (app.is_admin() or app.has_role('safety'));
create policy incidents_write on safeguarding_incidents for all to authenticated
  using (app.is_admin() or app.has_role('safety')) with check (app.is_admin() or app.has_role('safety'));

create policy tasks_read on tasks for select to authenticated
  using (app.is_admin() or exists (select 1 from task_assignments ta where ta.task_id = tasks.id and ta.user_id = app.current_user_id()));
create policy tasks_write on tasks for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy task_assignments_read on task_assignments for select to authenticated
  using (user_id = app.current_user_id() or app.is_admin());
create policy task_assignments_write on task_assignments for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy evaluations_read on leadership_evaluations for select to authenticated
  using (leader_user_id = app.current_user_id() or evaluator_user_id = app.current_user_id() or app.is_admin());
create policy evaluations_write on leadership_evaluations for all to authenticated
  using (evaluator_user_id = app.current_user_id() or app.is_admin())
  with check (evaluator_user_id = app.current_user_id() or app.is_admin());

create policy notifications_read on notifications for select to authenticated
  using (user_id = app.current_user_id());
create policy notifications_update on notifications for update to authenticated
  using (user_id = app.current_user_id()) with check (user_id = app.current_user_id());

create policy audit_read on audit_log for select to authenticated
  using (app.is_admin());
