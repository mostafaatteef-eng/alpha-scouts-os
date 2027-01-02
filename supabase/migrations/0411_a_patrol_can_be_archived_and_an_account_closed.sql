-- Two acts the product could describe but not perform.
--
-- * A patrol (a subunit) had no archive of its own. `archive_unit` and `archive_section` both exist; a patrol could only
--   be retired by writing `is_active = false` by hand, with nothing in the trail to say who did it or why.
-- * An account could be suspended only by an UPDATE. `accounts` carries `suspended_at` and `suspended_reason` and a check
--   constraint that demands both, so the shape of the act was designed — but no routine performed it, and a hand-written
--   update leaves no audit row of its own.
--
-- Both are added here with the checks their siblings already make: the same permission family, a required reason, and an
-- audit row that names the act. Neither widens anything.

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
  -- Same permission family as `archive_unit`: archiving is an update of the organisation's shape, and the role
  -- templates deliberately do not carry a separate archive permission.
  if not app.has_permission('organization.update') then
    raise exception 'not allowed to archive a patrol' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'archiving a patrol needs a reason' using errcode = '22023';
  end if;

  -- A patrol that still holds scouts would leave them in a group that appears nowhere.
  select count(*) into v_members from members where subunit_id = p_subunit and status in ('applicant', 'active');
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

create or replace function public.archive_subunit(p_subunit uuid, p_reason text)
returns void language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.archive_subunit(p_subunit, p_reason) $$;

revoke all on function app.archive_subunit(uuid, text) from public;
revoke all on function public.archive_subunit(uuid, text) from public;
grant execute on function app.archive_subunit(uuid, text) to authenticated;
grant execute on function public.archive_subunit(uuid, text) to authenticated;

create or replace function app.suspend_account(p_user uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_status app.account_status;
begin
  -- Closing an account is the same authority that creates one (0168/0171): the roles permission, or the administrator.
  if not (app.has_permission('roles') or app.is_admin()) then
    raise exception 'not allowed to close an account' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'closing an account needs a reason' using errcode = '22023';
  end if;

  select status into v_status from accounts where user_id = p_user;
  if v_status is null then
    raise exception 'unknown account' using errcode = '22023';
  end if;
  if v_status = 'suspended' then
    raise exception 'this account is already closed' using errcode = '22023';
  end if;

  update accounts
     set status = 'suspended', suspended_at = now(), suspended_reason = btrim(p_reason)
   where user_id = p_user;

  perform app.audit_write('account.suspended', 'accounts', p_user, 'suspend', 'success',
    jsonb_build_object('reason', btrim(p_reason)), 'confidential');
end $$;

create or replace function public.suspend_account(p_user uuid, p_reason text)
returns void language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.suspend_account(p_user, p_reason) $$;

revoke all on function app.suspend_account(uuid, text) from public;
revoke all on function public.suspend_account(uuid, text) from public;
grant execute on function app.suspend_account(uuid, text) to authenticated;
grant execute on function public.suspend_account(uuid, text) to authenticated;

do $do$
begin
  if to_regprocedure('public.archive_subunit(uuid,text)') is null then
    raise exception '0411: the patrol archive is not reachable through the API';
  end if;
  if to_regprocedure('public.suspend_account(uuid,text)') is null then
    raise exception '0411: closing an account is not reachable through the API';
  end if;
  raise notice '0411: a patrol can be archived and an account can be closed, both through the API';
end $do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0411', 'a_patrol_can_be_archived_and_an_account_closed')
on conflict (version) do nothing;

commit;
