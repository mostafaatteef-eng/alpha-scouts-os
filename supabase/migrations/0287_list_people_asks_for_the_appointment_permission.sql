-- 0287_list_people_asks_for_the_appointment_permission.sql
-- 0286 made list_people see the organisation's people, and in doing so it removed the only thing that had been refusing
-- a caller without a permission: the inner join on `accounts`, whose table is protected. The gate caught it —
-- «appointments: listing the people of the organisation needs a permission» went from refused to read.
--
-- The door is now explicit and it is the one the screen stands on: `organization.assign`, the same key that
-- `create_appointment` asks for. A leader holds it only while he is appointed, which is the model the appointments
-- module was built on.

begin;

create or replace function app.list_people(p_organization uuid)
returns table (profile_id uuid, name_ar text, name_en text, account_status text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('organization.assign', p_organization)) then
    raise exception 'not allowed to list the people of this organisation' using errcode = '42501';
  end if;

  return query
    select p.id, p.full_name_ar, p.full_name_en, coalesce(a.status::text, 'none')
      from profiles p
      left join accounts a on a.user_id = p.id
     where p.is_active
       and (
         exists (select 1 from members m where m.user_id = p.id and m.organization_id = p_organization)
         or exists (select 1 from user_roles ur where ur.user_id = p.id and ur.scope_id = p_organization)
       )
     order by p.full_name_ar;
end;
$$;

comment on function app.list_people(uuid) is
  'The people who can be appointed inside one organisation, for a caller who holds organization.assign there. An active '
  'profile that belongs to the organisation through members or user_roles, with the account status when the person has an '
  'account and ''none'' when he does not (0286, 0287).';

revoke all on function app.list_people(uuid) from public;
grant execute on function app.list_people(uuid) to authenticated;

do $$
declare
  v_ok boolean;
begin
  select prosrc like '%organization.assign%' into v_ok
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'list_people';
  if not coalesce(v_ok, false) then
    raise exception 'list_people does not ask for organization.assign';
  end if;
  raise notice 'list_people asks for organization.assign before it answers';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0287', 'list_people_asks_for_the_appointment_permission')
on conflict (version) do nothing;

commit;
