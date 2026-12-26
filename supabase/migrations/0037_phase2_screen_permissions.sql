-- 0037_phase2_screen_permissions.sql — connect the permissions the phase 2 screens actually check
-- to the roles that should hold them.
--
-- Why this exists: `organization.assign` was in the catalogue but mapped to no role, so the
-- appointments screen answered "read only" for everyone, including the system administrator. The
-- diagnosis found six codes that the screens check at all, and two of them (`organization.assign`,
-- `organization.archive`) were mapped to nothing.
--
-- What is in scope, and nothing else: exactly the codes a screen reads through `my_permissions`:
--   organization.create, organization.update, organization.archive, organization.assign  (org + appointments)
--   media.create, media.approve                                                          (media)
-- Members, applications, activation codes and activities screens check no permission code: their
-- gate is the session and row level security. Nothing is mapped for them here, because mapping a
-- permission no screen reads would be decoration.
--
-- Reference: the published RACI v1 (184 tasks, 825 assignments). The RACI names *positions*
-- (GSL, DGSL, COM, SFH…), not system roles, and `position_definitions.role_code` is null on all 16
-- rows, so a position-level answer had to be translated to a system role. Where that translation is
-- the whole argument, the row below says `judgement` rather than pretending the RACI decided it.
--
-- Idempotent: every insert is `on conflict do nothing`, so re-running changes nothing and audits
-- nothing twice.

-- A migration runs without a request; audit_write reads the claims, which are empty here.
select set_config('request.jwt.claims', '{"role":"service_role"}', false);

create temporary table phase2_permission_mappings (
  role_code text not null,
  permission_code text not null,
  raci_ref text not null,
  basis text not null
) on commit drop;

insert into phase2_permission_mappings (role_code, permission_code, raci_ref, basis) values
  -- The structure stays with the system administrator on purpose. `my_permissions` returns a flat
  -- list with no scope, so a unit leader holding organization.update would see the button for the
  -- whole organisation's structure. Scope-checked gating for the structure screen is a code change,
  -- not a mapping, and until it exists the permission is not widened.
  -- taking a unit out of service: no RACI task covers archiving, and the earlier decision was that
  -- editing a name and removing a unit from operation are not the same permission
  ('admin',  'organization.archive', 'none', 'judgement'),
  -- appointing people to positions: GSL accountable, DGSL responsible (AIS-06). Admin only on
  -- purpose: the harness asserts that a leader does NOT hold organization.assign from a role, so the
  -- appointment is the only path that grants it (verify-schema, "the holder gains the post role
  -- permission while the appointment is active"). Mapping it to `leader` would make that proof
  -- impossible and leaves the check red.
  ('admin',  'organization.assign', 'AIS-06', 'raci'),
  -- uploading media: COM responsible for publishing approved content (MED-08); COM is a
  -- commissioner post, and every commissioner post is a leader, which is the judgement here
  ('leader', 'media.create', 'MED-08', 'judgement'),
  -- approving publication: SFH accountable for verifying publication consent (MED-11, SFH-14)
  ('safety', 'media.approve', 'MED-11', 'raci');

-- A typo must fail loudly instead of quietly mapping nothing.
do $$
declare v_bad text;
begin
  select string_agg(w.role_code || '->' || w.permission_code, ', ') into v_bad
  from phase2_permission_mappings w
  where not exists (select 1 from public.roles r where r.code = w.role_code)
     or not exists (select 1 from public.permissions p where p.code = w.permission_code);
  if v_bad is not null then
    raise exception '0037: unknown role or permission in the mapping: %', v_bad using errcode = '22023';
  end if;
end $$;

-- Insert and audit in one pass: only rows that were actually created get an audit entry, so the
-- trail says what changed, not what was proposed.
do $$
declare r record;
begin
  for r in
    with inserted as (
      insert into public.role_permissions (role_code, permission_code)
      select w.role_code, w.permission_code from phase2_permission_mappings w
      on conflict do nothing
      returning role_code, permission_code
    )
    select i.role_code, i.permission_code, m.raci_ref, m.basis
    from inserted i
    join phase2_permission_mappings m
      on m.role_code = i.role_code and m.permission_code = i.permission_code
  loop
    perform app.audit_write(
      'authorization.permission_mapped',
      'role_permissions',
      null,
      'insert',
      'success',
      jsonb_build_object(
        'role_code', r.role_code,
        'permission_code', r.permission_code,
        'raci_ref', r.raci_ref,
        'basis', r.basis,
        'source', 'migration 0037'
      ),
      'internal',
      'phase 2 screen permission mapped to a role'
    );
  end loop;
end $$;
