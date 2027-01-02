-- The patrol archive refused a patrol that held nobody: its one member was archived, and the check counted him anyway.
--
-- `archive_subunit` (0411) refuses while the group holds active members, and `archive_unit` has made the same check
-- since it was written. Both read `status in ('applicant','active')` and neither looked at `archived_at`, so a member
-- who has left the register still counted as a person inside the group — and the group could never be retired, which is
-- the opposite of what the check is for.
--
-- A member is in the register or not: `archived_at` is the product's own answer to that, and it is the answer the
-- register list itself uses. The two checks read it now. Nothing is widened; the refusal stays for a scout who is
-- actually there.
--
-- Both routines keep the gate their sibling `archive_section` uses, `organization.archive` — the permission the role
-- templates deliberately withhold from a role that may only edit the organisation. 0411 had copied the wrong gate from
-- a stale definition of `archive_unit`; the schema run caught it ("a role that may edit the organisation still cannot
-- archive it" failed), and this file restores it for both.

begin;

create or replace function app.archive_subunit(p_subunit uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_members int;
begin
  if not app.has_permission('organization.archive') then
    raise exception 'not allowed to archive a patrol' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'archiving a patrol needs a reason' using errcode = '22023';
  end if;

  -- Archived members are not in the register, so they do not hold a place in the group.
  select count(*) into v_members
    from members
   where subunit_id = p_subunit
     and status in ('applicant', 'active')
     and archived_at is null;
  if v_members > 0 then
    raise exception 'this patrol still holds % active members; move them first', v_members using errcode = '22023';
  end if;

  update subunits set is_active = false, updated_at = now() where id = p_subunit and is_active;
  if not found then
    raise exception 'unknown or already archived patrol' using errcode = '22023';
  end if;

  perform app.audit_write('organization.subunit_archived', 'subunits', p_subunit, 'archive', 'success',
    jsonb_build_object('reason', btrim(p_reason)), 'internal');
end $$;

create or replace function app.archive_unit(p_unit uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_members int;
  v_subunits int;
begin
  if not app.has_permission('organization.archive') then
    raise exception 'not allowed to archive a unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'archiving a unit needs a reason' using errcode = '22023';
  end if;

  select count(*) into v_members
    from members
   where unit_id = p_unit
     and status in ('applicant', 'active')
     and archived_at is null;
  if v_members > 0 then
    raise exception 'this unit still holds % active members; move them first', v_members using errcode = '22023';
  end if;

  select count(*) into v_subunits from subunits where unit_id = p_unit and is_active;
  if v_subunits > 0 then
    raise exception 'this unit still has % active subunits; archive them first', v_subunits using errcode = '22023';
  end if;

  update units set is_active = false where id = p_unit;
  if not found then
    raise exception 'unknown unit' using errcode = '22023';
  end if;

  perform app.audit_write('organization.unit_archived', 'units', p_unit, 'archive', 'success',
    jsonb_build_object('reason', btrim(p_reason)), 'internal');
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0412', 'an_archived_member_does_not_hold_a_place')
on conflict (version) do nothing;

commit;
