-- 0038_remove_leader_assign.sql — take organization.assign back off the leader role.
--
-- 0037 was applied with `leader -> organization.assign` on it. The harness then failed:
--
--   FAIL appointments: the holder gains the post role permission while the appointment is active
--        — leaderA must not hold assign from a role; only the appointment can grant it
--
-- That check is a precondition, not an opinion: the appointment test proves a leader gains
-- organization.assign *because of an appointment*, and it can only prove that if the role does not
-- already carry it. Two ways out — change the harness baseline, or stop mapping the permission to a
-- role. The harness was not changed: appointments are the model's intended path, and a role-level
-- grant would make every unit leader see the assign control from the flat `my_permissions` list
-- regardless of scope.
--
-- 0037 in the repository no longer contains the row, so a rebuild from migrations never creates it.
-- This migration exists only to correct a database that already ran the earlier version.

select set_config('request.jwt.claims', '{"role":"service_role"}', false);

do $$
declare v_removed int;
begin
  with removed as (
    delete from public.role_permissions
    where role_code = 'leader' and permission_code = 'organization.assign'
    returning role_code, permission_code
  )
  select count(*) into v_removed from removed;

  if v_removed > 0 then
    perform app.audit_write(
      'authorization.permission_unmapped',
      'role_permissions',
      null,
      'delete',
      'success',
      jsonb_build_object(
        'role_code', 'leader',
        'permission_code', 'organization.assign',
        'source', 'migration 0038',
        'why', 'the appointment is the only path that grants organization.assign'
      ),
      'internal',
      'withdrawn so the appointment proof holds'
    );
  end if;
end $$;
