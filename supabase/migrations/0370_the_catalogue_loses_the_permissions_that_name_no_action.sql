-- 0370 — the catalogue loses the permissions that name no action.
--
-- The owner's decision, 2 January 2027, after the permissions matrix and the classification that followed it: a
-- permission the product never checks is not a permission, it is a promise the database does not keep. 173 of the 250
-- catalogue rows were never read by a function, a policy or a screen.
--
-- What was measured before this file, and how the 173 were sorted:
--   · 64 are duplicates or aliases of a permission that IS enforced — `activities.approve` next to the transition that
--     checks `activities.update`, `messages.*` next to the live `messaging.*`, `communication.*` next to
--     `messaging.*`/`announcements.*`. Those stay untouched: the owner's decision is to leave them for now.
--   · 9 looked like real actions with no enforcement. Checked one by one before writing any migration: none of them
--     names an action the product has. `activity_status` has no `rejected` or `submitted`, `attendance_state` has no
--     `rejected`, the audit log is append-only so nothing is assigned, `guardians` has no archive column and no archive
--     function, a meeting has no assignment or rejection, and the submit that exists belongs to `applications`, not to
--     `members`. They are not removed here — they wait for the owner's word, together with this finding.
--   · 100 name nothing at all. This file removes them, all but one.
--
-- **Kept deliberately**: `safeguarding.manage`. It is referenced twice in the repository — `0012_permission_catalog.sql`
-- excludes it from the safety role by name, and `db/scripts/verify-schema.mjs` asserts the emergency-access path with
-- it. A row that code names by hand is not the same as a row nothing names, so it stays until those two references are
-- dealt with, and the owner hears about it before anything else touches it.
--
-- The list is preserved in `docs/REMOVED_PERMISSIONS.md`, because a catalogue row deleted without a record is a
-- decision that cannot be reviewed later.

begin;

do $$
declare
  v_codes text[] := array[
    'activities.review',
    'attendance.archive',
    'attendance.review',
    'attendance.submit',
    'audit.approve',
    'audit.archive',
    'audit.manage',
    'audit.reject',
    'audit.review',
    'audit.submit',
    'audit.update',
    'consent.approve',
    'consent.archive',
    'consent.assign',
    'consent.export',
    'consent.manage',
    'consent.reject',
    'consent.review',
    'consent.submit',
    'documents.approve',
    'documents.archive',
    'documents.assign',
    'documents.create',
    'documents.export',
    'documents.manage',
    'documents.reject',
    'documents.review',
    'documents.submit',
    'documents.update',
    'documents.view',
    'finance.assign',
    'finance.reject',
    'finance.review',
    'finance.submit',
    'guardians.review',
    'guardians.submit',
    'health.approve',
    'health.archive',
    'health.assign',
    'health.reject',
    'health.review',
    'health.submit',
    'inventory.approve',
    'inventory.assign',
    'inventory.reject',
    'inventory.review',
    'inventory.submit',
    'media.archive',
    'media.assign',
    'media.reject',
    'media.review',
    'media.submit',
    'meetings.archive',
    'meetings.review',
    'meetings.submit',
    'members.review',
    'organization.review',
    'progression.archive',
    'progression.assign',
    'progression.review',
    'progression.submit',
    'reports.archive',
    'reports.assign',
    'reports.create',
    'reports.manage',
    'reports.reject',
    'reports.review',
    'reports.submit',
    'reports.update',
    'reports.view',
    'safeguarding.approve',
    'safeguarding.archive',
    'safeguarding.assign',
    'safeguarding.create',
    'safeguarding.reject',
    'safeguarding.review',
    'safeguarding.submit',
    'safeguarding.update',
    'safeguarding.view',
    'settings.approve',
    'settings.archive',
    'settings.assign',
    'settings.create',
    'settings.export',
    'settings.reject',
    'settings.review',
    'settings.submit',
    'settings.update',
    'settings.view',
    'tasks.archive',
    'tasks.create',
    'tasks.manage',
    'tasks.reject',
    'tasks.review',
    'tasks.submit',
    'tasks.update',
    'users.review',
    'users.submit',
    'users.update'
  ];
  v_missing int;
  v_before int;
  v_after int;
  v_grants int;
begin
  select count(*) into v_before from permissions;

  -- The file assumes every code it removes is there. If the catalogue has moved, it stops rather than removing less
  -- than it says it did.
  select count(*) into v_missing
    from unnest(v_codes) c
   where not exists (select 1 from permissions p where p.code = c);
  if v_missing > 0 then
    raise exception '0370: % of the permissions this file removes are not in the catalogue', v_missing
      using errcode = '55000';
  end if;

  -- An emergency access grant is a time-boxed, reasoned decision somebody approved. It does not cascade, and it is not
  -- this file's to delete: if one names a permission being removed, the file stops and says so.
  select count(*) into v_grants from emergency_access_grants where permission_code = any (v_codes);
  if v_grants > 0 then
    raise exception '0370: % emergency access grant(s) name a permission this file removes; decide them first', v_grants
      using errcode = '55000';
  end if;

  delete from permissions where code = any (v_codes);

  select count(*) into v_after from permissions;
  if v_after <> v_before - array_length(v_codes, 1) then
    raise exception '0370: removed % of %, leaving % instead of %',
      v_before - v_after, array_length(v_codes, 1), v_after, v_before - array_length(v_codes, 1)
      using errcode = '55000';
  end if;

  if exists (select 1 from permissions where code = any (v_codes)) then
    raise exception '0370: a permission this file removes is still in the catalogue' using errcode = '55000';
  end if;
  if exists (select 1 from role_permissions where permission_code = any (v_codes)) then
    raise exception '0370: a role still carries a permission this file removed' using errcode = '55000';
  end if;
  if not exists (select 1 from permissions where code = 'safeguarding.manage') then
    raise exception '0370: safeguarding.manage was removed, and it is the one this file keeps' using errcode = '55000';
  end if;

  raise notice '0370: % permissions removed, % left in the catalogue', array_length(v_codes, 1), v_after;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0370', 'the_catalogue_loses_the_permissions_that_name_no_action', 'asos-agent')
on conflict (version) do nothing;

commit;
