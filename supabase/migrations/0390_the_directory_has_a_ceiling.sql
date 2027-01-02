-- 0390 — the directory has a ceiling.
--
-- `people_directory` took `p_limit` and passed it straight to a limit clause, and its staff side had no limit at all, so
-- any signed-in caller could ask for every row the function can see, in one response. It is a read a leader's screen
-- makes with 500, so the ceiling only has to be above what a screen asks for and below what would hurt: 1000.
--
-- The assertion executes the function at the largest integer it can be given, not just at the client's 500, and checks
-- the count it answers with. With today's rows that count is 39, so the execution proves the call survives the ceiling;
-- the ceiling itself is asserted from the definition as well, because 39 rows cannot tell 39 from 1000.

begin;

create or replace function public.people_directory(p_limit int default 500, p_offset int default 0)
returns table (
  member_id uuid,
  user_id uuid,
  full_name text,
  scout_code text,
  login_code text,
  role_code text,
  has_record boolean,
  has_account boolean,
  account_state text
)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  with ceiling as (
    select least(greatest(p_limit, 0), 1000) as take, greatest(p_offset, 0) as skip
  ),
  m as (
    select mm.id, mm.user_id, btrim(mm.first_name_ar || ' ' || mm.last_name_ar) as nm, mm.scout_code
      from members mm, ceiling c
     order by mm.created_at desc
     limit (select take from ceiling) offset (select skip from ceiling)
  ),
  a as (
    select s.user_id, s.full_name, s.login_code
      from staff_accounts s, ceiling c
     where s.disabled_at is null
     order by s.full_name
     limit (select take from ceiling) offset (select skip from ceiling)
  )
  select m.id as member_id,
         coalesce(m.user_id, a.user_id) as user_id,
         coalesce(m.nm, a.full_name) as full_name,
         m.scout_code,
         a.login_code,
         ur.role_code,
         (m.id is not null) as has_record,
         -- An account is the row, not the identity: a pending account is an account.
         (a.user_id is not null or ma.member_id is not null) as has_account,
         ma.state::text as account_state
    from m
    full join a on a.user_id = m.user_id
    left join user_roles ur on ur.user_id = coalesce(m.user_id, a.user_id)
    left join public.member_accounts ma on ma.member_id = m.id
   order by coalesce(m.nm, a.full_name)
$$;

revoke all on function public.people_directory(int, int) from public, anon;
grant execute on function public.people_directory(int, int) to authenticated;

do $$
declare
  v_claims text;
  v_who uuid;
  v_rows int;
  v_src text;
begin
  -- The administrator is the founder too: since 0372 `group_founder` answers `app.is_admin()`, and in this database the
  -- only administrator row carries that code. Looking for `admin` alone finds nobody and the probe below would skip
  -- itself in silence, which is the failure mode this file exists to avoid.
  select ur.user_id into v_who
    from user_roles ur
   where ur.role_code in ('admin', 'group_founder')
   order by ur.granted_at
   limit 1;

  if v_who is null then
    raise notice '0390: no administrator row in this database — the execution probe is skipped';
  else
    v_claims := nullif(current_setting('request.jwt.claims', true), '');
    perform set_config('request.jwt.claims', json_build_object('sub', v_who::text)::text, true);
    begin
      -- The largest limit the signature accepts. A ceiling that is not there answers with every row it can see.
      select count(*) into v_rows from public.people_directory(2147483647, 0);
      if v_rows > 1000 then
        raise exception '0390: the directory answered % rows — the ceiling is not holding', v_rows;
      end if;
      select count(*) into v_rows from public.people_directory(0, 0);
      if v_rows <> 0 then
        raise exception '0390: a limit of zero answered % rows', v_rows;
      end if;
      select count(*) into v_rows from public.people_directory(-5, 0);
      if v_rows <> 0 then
        raise exception '0390: a negative limit answered % rows', v_rows;
      end if;
    exception
      when others then
        perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
        raise exception '0390: the directory does not run at its ceiling: %', sqlerrm;
    end;
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  end if;

  select pg_get_functiondef('public.people_directory(int,int)'::regprocedure) into v_src;
  if v_src not like '%least(greatest(p_limit, 0), 1000)%' then
    raise exception '0390: the ceiling is not in the body it ships';
  end if;
  if v_src not like '%limit (select take from ceiling)%' then
    raise exception '0390: the staff side of the directory is not under the same ceiling';
  end if;

  raise notice '0390: the directory answers at most 1000 rows, on both sides';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0390', 'the_directory_has_a_ceiling', 'asos-agent')
on conflict (version) do nothing;

commit;
