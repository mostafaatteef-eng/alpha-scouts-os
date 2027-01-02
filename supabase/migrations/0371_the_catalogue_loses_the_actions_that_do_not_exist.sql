-- 0371 — the catalogue loses the actions that do not exist.
--
-- The owner's decision, 2 January 2027, on the nine permissions the classification put in bucket أ. They were checked one
-- by one before this file was written, and none of them names an action the product has:
--   · `activities.reject` / `activities.submit` — `app.activity_status` is draft / approved / open / closed / cancelled.
--     There is no rejected and no submitted state; the real transitions (approve, open, close, cancel) are guarded by
--     `activities.update`.
--   · `attendance.reject` — `app.attendance_state` is present / absent / excused / late.
--   · `audit.assign` — the audit log is append-only through a trigger; nothing is assigned.
--   · `guardians.archive` — `guardians` has no archive column, and the archive functions the product has are for
--     announcements, roles, sections, units, members, documents, inventory, finance and transport.
--   · `meetings.assign` / `meetings.reject` — a meeting carries a unit, a title, a window, a place and its creator.
--   · `members.submit` — the submit that exists belongs to `applications` (`app.application_status` has `submitted`),
--     not to a member.
--   · `organization.submit` — an organisation has no submit.
--
-- A permission wired to an action that does not exist is decoration; wiring it to a nearby action (cancellation as
-- "rejection", for instance) would change what the screen means, which is the owner's decision and not this file's.
-- So they are removed, exactly as the 99 of 0370 were, with the same guards: every code has to be there, no emergency
-- access grant may name one, and the arithmetic is asserted here rather than assumed.
--
-- (The patch numbered 0371 that was rejected on 1 January was never a file in this directory; this is the first file
-- to carry that number.)
--
-- The list is preserved in `docs/REMOVED_PERMISSIONS.md`, alongside the 99 that went in 0370.

begin;

do $$
declare
  v_codes text[] := array[
    'activities.reject',
    'activities.submit',
    'attendance.reject',
    'audit.assign',
    'guardians.archive',
    'meetings.assign',
    'meetings.reject',
    'members.submit',
    'organization.submit'
  ];
  v_missing int;
  v_before int;
  v_after int;
  v_grants int;
begin
  select count(*) into v_before from permissions;

  select count(*) into v_missing
    from unnest(v_codes) c
   where not exists (select 1 from permissions p where p.code = c);
  if v_missing > 0 then
    raise exception '0371: % of the permissions this file removes are not in the catalogue', v_missing
      using errcode = '55000';
  end if;

  select count(*) into v_grants from emergency_access_grants where permission_code = any (v_codes);
  if v_grants > 0 then
    raise exception '0371: % emergency access grant(s) name a permission this file removes; decide them first', v_grants
      using errcode = '55000';
  end if;

  delete from permissions where code = any (v_codes);

  select count(*) into v_after from permissions;
  if v_after <> v_before - array_length(v_codes, 1) then
    raise exception '0371: removed % of %, leaving % instead of %',
      v_before - v_after, array_length(v_codes, 1), v_after, v_before - array_length(v_codes, 1)
      using errcode = '55000';
  end if;

  if exists (select 1 from permissions where code = any (v_codes)) then
    raise exception '0371: a permission this file removes is still in the catalogue' using errcode = '55000';
  end if;
  if exists (select 1 from role_permissions where permission_code = any (v_codes)) then
    raise exception '0371: a role still carries a permission this file removed' using errcode = '55000';
  end if;
  if not exists (select 1 from permissions where code = 'safeguarding.manage') then
    raise exception '0371: safeguarding.manage is missing, and it is the row 0370 kept on purpose' using errcode = '55000';
  end if;

  raise notice '0371: % permissions removed, % left in the catalogue', array_length(v_codes, 1), v_after;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0371', 'the_catalogue_loses_the_actions_that_do_not_exist', 'asos-agent')
on conflict (version) do nothing;

commit;
