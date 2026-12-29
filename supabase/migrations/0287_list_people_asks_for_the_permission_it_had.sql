-- 0287_list_people_asks_for_the_permission_it_had.sql
-- 0286 fixed list_people so it returns the organisation's imported people instead of the one who happens to have an
-- account. It also, without meaning to, removed the only thing refusing a caller without a permission: 0035's body
-- asked `app.has_permission('organization.view')` outright, and the join on `accounts` refused everyone else.
--
-- The gate caught it: «appointments: listing the people of the organisation needs a permission» went from refused to
-- read. The gate was right, and the intent to restore is 0035's own line: «It now requires organization.view». So the
-- door goes back exactly where 0035 put it, and the 0286 fix stays: an active profile that belongs to the organisation
-- through `members` or `user_roles`, whether or not he has an account yet.

begin;

create or replace function app.list_people(p_organization uuid)
returns table (profile_id uuid, name_ar text, name_en text, account_status text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('organization.view', p_organization)) then
    raise exception 'not allowed to read the people of this organisation' using errcode = '42501';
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
  'The people who can be appointed inside one organisation. Requires organization.view there (0035''s rule, restored by '
  '0287). Returns an active profile that belongs to the organisation through members or user_roles, with the account '
  'status when the person has an account and ''none'' when he has not (0286).';

revoke all on function app.list_people(uuid) from public;
grant execute on function app.list_people(uuid) to authenticated;

-- Assert the value the function produced, not that a statement ran.
do $$
declare
  v_src text;
begin
  select p.prosrc into v_src
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'list_people';

  if v_src is null then
    raise exception 'app.list_people does not exist after 0287';
  end if;
  if v_src not like '%organization.view%' then
    raise exception 'list_people does not ask for organization.view';
  end if;
  if v_src not like '%members m%' or v_src not like '%left join accounts%' then
    raise exception 'list_people lost the 0286 membership fix (members or left join accounts missing)';
  end if;
  raise notice 'list_people asks for organization.view and still reads the imported roster';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0287', 'list_people_asks_for_the_permission_it_had')
on conflict (version) do nothing;

commit;
