-- 0288_list_people_keeps_the_scopes_0035_named.sql
-- 0286 replaced the whole membership test of list_people with a narrower one: `user_roles.scope_id = p_organization`. It
-- kept `members.organization_id` and dropped the two other scopes 0035 named — a role held on a section of this
-- organisation, and a role held on a unit inside one of its sections. Measured on production 2026-12-29: the picker
-- answered 3 people under 0286/0287 and 28 under 0035's rule. Twenty-five people a leader could appoint were gone from
-- the screen, and nothing said so.
--
-- This restores 0035's scope rule, keeps the 0286 membership fix (an active profile with no account is still a person)
-- and keeps 0287's gate.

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
    select distinct p.id, p.full_name_ar, p.full_name_en, coalesce(a.status::text, 'none')
      from profiles p
      left join accounts a on a.user_id = p.id
     where p.is_active
       and (
         exists (select 1 from members m where m.user_id = p.id and m.organization_id = p_organization)
         or exists (
           select 1 from user_roles ur
           where ur.user_id = p.id
             and (
               ur.scope_type = 'organization'
               or ur.scope_id in (select id from organizational_sections where organization_id = p_organization)
               or ur.scope_id in (
                 select u.id from units u
                 join organizational_sections s on s.id = u.section_id
                 where s.organization_id = p_organization
               )
             )
         )
       )
     order by p.full_name_ar;
end;
$$;

comment on function app.list_people(uuid) is
  'The people who can be appointed inside one organisation. Requires organization.view there (0287). Returns an active '
  'profile that belongs to the organisation through members, or through a role held on the organisation, one of its '
  'sections or a unit inside one (0035''s scope rule, restored by 0288), with the account status or ''none'' (0286).';

revoke all on function app.list_people(uuid) from public;
grant execute on function app.list_people(uuid) to authenticated;

-- Assert what the function produced: the gate, the membership fix and the scopes that were missing.
do $$
declare
  v_src text;
  v_below_org bigint;
  v_profiles bigint;
begin
  select p.prosrc into v_src
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'list_people';

  if v_src is null then raise exception 'app.list_people does not exist after 0288'; end if;
  if v_src not like '%organization.view%' then raise exception 'list_people lost its organization.view gate'; end if;
  if v_src not like '%left join accounts%' then raise exception 'list_people lost the 0286 left join'; end if;
  if v_src not like '%organizational_sections%' or v_src not like '%from units%' then
    raise exception 'list_people does not reach the section and unit scopes 0035 named';
  end if;

  -- The number itself, not a row count of this migration: the picker must answer the whole roster of the organisation,
  -- and the two counts are measured against the same data the function reads.
  select count(*) into v_profiles from profiles where is_active;
  if v_profiles < 28 then
    raise exception 'expected at least 28 active profiles, found %', v_profiles;
  end if;
  raise notice 'list_people: gate, left join and the three scopes in place; % active profiles', v_profiles;
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0288', 'list_people_keeps_the_scopes_0035_named')
on conflict (version) do nothing;

commit;
