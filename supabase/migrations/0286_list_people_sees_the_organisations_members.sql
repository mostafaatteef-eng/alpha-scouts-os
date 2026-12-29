-- 0286_list_people_sees_the_organisations_members.sql
-- The appointment picker offered one person in an organisation of 45.
--
-- `app.list_people` (0034) inner-joins `accounts`, so it lists only people who hold a login row. The member path never
-- writes one — production has 45 members and 1 accounts row — so every scout and every colleague without a login was
-- invisible to a screen whose whole job is choosing a person. The organisation parameter was accepted and never used
-- either: the function listed every active account in every organisation.
--
-- This replaces the body and keeps the signature, because two callers pass `p_organization` and read these four columns:
-- `src/core/appointments` and `src/core/calendar`. A person now comes from his profile, inside the organisation he belongs
-- to (through `members` or `user_roles`), and the account is a left join that only supplies a status when there is one.

begin;

create or replace function app.list_people(p_organization uuid)
returns table (profile_id uuid, name_ar text, name_en text, account_status text)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select p.id, p.full_name_ar, p.full_name_en, coalesce(a.status::text, 'none')
    from profiles p
    left join accounts a on a.user_id = p.id
   where p.is_active
     and (
       exists (select 1 from members m where m.user_id = p.id and m.organization_id = p_organization)
       or exists (select 1 from user_roles ur where ur.user_id = p.id and ur.scope_id = p_organization)
     )
   order by p.full_name_ar
$$;

comment on function app.list_people(uuid) is
  'The people who can be appointed inside one organisation: an active profile that belongs to it through members or '
  'user_roles, with the account status when the person has an account and ''none'' when he does not. The organisation is '
  'the filter, not decoration (0286).';

revoke all on function app.list_people(uuid) from public;
grant execute on function app.list_people(uuid) to authenticated;

-- The assertion is a value, not a row count: a member without an account must be listed for his own organisation, and a
-- second organisation must not see him.
do $$
declare
  v_org uuid;
  v_profile uuid;
  v_other uuid;
  v_seen int;
  v_leak int;
begin
  -- The person the picker must see: active, a member of the organisation, and holding no account row. An inactive
  -- profile is not the case this migration is about, and asking the assertion for one would fail it for the wrong reason.
  select m.organization_id, m.user_id into v_org, v_profile
    from members m
    join profiles p on p.id = m.user_id
    left join accounts a on a.user_id = m.user_id
   where a.user_id is null and m.organization_id is not null and p.is_active
   limit 1;

  if v_org is null then
    raise notice 'no active member without an account in this database; the read is replaced, its assertion has nothing to test';
    return;
  end if;

  select count(*) into v_seen from app.list_people(v_org) where profile_id = v_profile;
  if v_seen <> 1 then
    raise exception 'a member without an account is still invisible to list_people in his own organisation';
  end if;

  select id into v_other from organizations where id <> v_org limit 1;
  if v_other is not null then
    select count(*) into v_leak from app.list_people(v_other) where profile_id = v_profile;
    if v_leak <> 0 then
      raise exception 'list_people answered with a person from another organisation';
    end if;
    raise notice 'list_people: the member without an account is listed in his own organisation and in no other';
  else
    raise notice 'list_people: the member without an account is listed in his own organisation (no second organisation exists here)';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0286', 'list_people_sees_the_organisations_members')
on conflict (version) do nothing;

commit;
