-- 0189 — the consent system is withdrawn.
--
-- The owner decided on 28 December 2026 that the digital consent system comes out of the product. This migration does
-- the database half: the registration gate stops asking for consent, and the seeded legal text is withdrawn rather
-- than deleted. Nothing is dropped — the tables stay, with their comments, until he has seen the row counts and
-- authorised a drop.
--
-- The row counts at the moment of this migration, measured on production:
--   consents 0 · guardian_consents 0 · consent_withdrawals 0 · consent_requests 0
--   consent_verification_codes 0 · consent_texts 1 · consent_settings 1
-- So no member, guardian or activity ever recorded a consent through this system. The only content is the seeded text
-- and one settings row, and both are copied into archive tables below before anything changes.

create table if not exists consent_texts_archive_20261228 as select * from consent_texts;
create table if not exists consent_settings_archive_20261228 as select * from consent_settings;

-- The archive tables live in public, so they carry the same protection every public table here carries: RLS on, and a
-- policy that lets an administrator read them and nobody write them. They are the record, not a working table.
alter table consent_texts_archive_20261228 enable row level security;
alter table consent_settings_archive_20261228 enable row level security;
drop policy if exists consent_texts_archive_read on consent_texts_archive_20261228;
create policy consent_texts_archive_read on consent_texts_archive_20261228 for select to authenticated
  using (app.has_permission('configuration'));
drop policy if exists consent_settings_archive_read on consent_settings_archive_20261228;
create policy consent_settings_archive_read on consent_settings_archive_20261228 for select to authenticated
  using (app.has_permission('configuration'));

comment on table consent_texts_archive_20261228 is
  'Copy of consent_texts taken 2026-12-28 before the consent system was withdrawn by the owner''s decision. Kept as the record of the seeded legal text.';
comment on table consent_settings_archive_20261228 is
  'Copy of consent_settings taken 2026-12-28 before the consent system was withdrawn by the owner''s decision.';

-- Superseded, not deleted: the table's own trigger allows exactly one move for a published text, and this is it. Nothing
-- reads a text that is not 'published', and the row survives as the record of what was once shown to a guardian.
update consent_texts set status = 'superseded' where status = 'published';

comment on table consent_texts is
  'Withdrawn 2026-12-28: the digital consent system was removed from the product by the owner''s decision. Rows are kept as the record of the legal text; nothing publishes from here.';

-- ---------------------------------------------------------------- the gate
--
-- Same function, minus the consent condition. Everything else it refuses (activity not open, member not active, out of
-- scope, out of unit, already registered) stays exactly as it was: those are the conditions the owner has not touched.

create or replace function app.activity_registration_gate(p_activity uuid, p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_member members%rowtype;
  v_registered integer;
  v_current activity_registrations%rowtype;
begin
  select * into v_activity from activities a where a.id = p_activity;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'activity_not_found');
  end if;
  select * into v_member from members m where m.id = p_member;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'member_not_found');
  end if;

  select * into v_current from activity_registrations r
   where r.activity_id = p_activity and r.member_id = p_member;

  if found and v_current.state in ('registered', 'waitlisted', 'attended') then
    return jsonb_build_object('allowed', false, 'code', 'already_registered', 'state', v_current.state::text);
  end if;

  if v_activity.status not in ('approved', 'open') then
    return jsonb_build_object('allowed', false, 'code', 'activity_not_open', 'status', v_activity.status::text);
  end if;

  if v_member.status <> 'active' then
    return jsonb_build_object('allowed', false, 'code', 'member_not_active', 'member_status', v_member.status::text);
  end if;

  if not app.member_in_scope(p_member) then
    return jsonb_build_object('allowed', false, 'code', 'member_out_of_scope');
  end if;

  -- An activity with a unit is that unit's. An activity without one is the group's, and anybody active may come.
  if v_activity.unit_id is not null and v_member.unit_id <> v_activity.unit_id then
    return jsonb_build_object('allowed', false, 'code', 'member_out_of_unit');
  end if;

  select count(*)::int into v_registered
    from activity_registrations r
   where r.activity_id = p_activity and r.state in ('registered', 'attended');

  return jsonb_build_object(
    'allowed', true,
    'consent_id', null,
    'consent_state', 'not_required',
    'full', v_activity.capacity is not null and v_registered >= v_activity.capacity,
    'recorded_via', 'electronic'
  );
end $$;

comment on function app.activity_registration_gate(uuid, uuid) is
  'May this member be registered for this activity? Since 2026-12-28 consent is no longer one of the conditions.';

revoke all on function app.activity_registration_gate(uuid, uuid) from public;
grant execute on function app.activity_registration_gate(uuid, uuid) to authenticated;
