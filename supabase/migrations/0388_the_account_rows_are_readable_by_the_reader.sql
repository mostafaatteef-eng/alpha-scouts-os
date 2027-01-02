-- 0388 — the account rows are readable by the reader that reads them.
--
-- 0387 created `public.member_accounts` with row level security and a select policy, and did not grant select to
-- `authenticated`. This project revokes the default grants (0023), so a policy without a grant is a table nobody can
-- read: `people_directory` is `security invoker`, and measured on production as the owner's own signed-in session it
-- answered
--
--   403  42501  permission denied for table member_accounts
--   hint: GRANT SELECT ON public.member_accounts TO authenticated;
--
-- The registry caught that failure and drew every person as «بلا حساب», and the accounts screen reads a
-- `security_invoker` view over the same table, so it was going to fail the same way. This file grants the read, and its
-- assertion performs it as `authenticated` rather than reading the grant list, because the grant list is what said the
-- table was fine.
--
-- The audit behind the guard at the end, run on production before this file: `accounts_overview` is the only
-- `security_invoker` view in `public`, its base tables are `staff_accounts` (granted), `members` (granted) and
-- `member_accounts` (the one gap), and of the six tables the two reads touch — members, staff_accounts, user_roles,
-- member_accounts, profiles, accounts_overview — member_accounts was the only one without the select grant.

begin;

grant select on public.member_accounts to authenticated;

do $$
declare
  v_claims text;
  v_who uuid;
  v_state text;
  v_rows int;
  v_gaps text;
begin
  if not has_table_privilege('authenticated', 'public.member_accounts', 'SELECT') then
    raise exception '0388: authenticated still cannot select from member_accounts';
  end if;

  -- Every table under a `security_invoker` view must be readable by the role the view runs as, or the view is a
  -- 42501 waiting for its first screen. This is the guard the parent asked for: not one screen at a time.
  with inview as (
    select c.oid, c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'v'
       and coalesce((select option_value from pg_options_to_table(c.reloptions)
                      where option_name = 'security_invoker'), 'false') = 'true'
  ), base as (
    select distinct v.relname as view_name, d.refobjid as base_oid
      from pg_rewrite r
      join pg_class v on v.oid = r.ev_class
      join pg_depend d on d.objid = r.oid and d.classid = 'pg_rewrite'::regclass
                      and d.refclassid = 'pg_class'::regclass
      join inview i on i.oid = v.oid
     where d.refobjid <> v.oid
  )
  select string_agg(b.view_name || ' -> ' || b.base_oid::regclass::text, ', ')
    into v_gaps
    from base b
   where not has_table_privilege('authenticated', b.base_oid, 'SELECT');
  if v_gaps is not null then
    raise exception '0388: a security_invoker view reads a table authenticated cannot read: %', v_gaps;
  end if;

  -- The read itself, as the reader. Not the grant list: the call that answered 42501.
  select ur.user_id into v_who from user_roles ur where ur.role_code = 'admin' order by ur.granted_at limit 1;
  if v_who is not null then
    v_claims := nullif(current_setting('request.jwt.claims', true), '');
    perform set_config('request.jwt.claims', json_build_object('sub', v_who::text)::text, true);
    execute 'set local role authenticated';
    begin
      select count(*) into v_rows from public.people_directory(500, 0);
      if v_rows = 0 then
        raise exception '0388: people_directory answered no rows to an administrator';
      end if;
      select count(*) into v_rows from public.accounts_overview;
      if v_rows = 0 then
        raise exception '0388: accounts_overview answered no rows to an administrator';
      end if;
      -- The state the registry draws. A pending account must reach the reader as pending, not as nothing.
      select ma.state::text into v_state from public.member_accounts ma limit 1;
      if v_state is distinct from 'pending' then
        raise exception '0388: the account rows do not reach the reader as pending (got %)', coalesce(v_state, 'null');
      end if;
    exception
      when others then
        execute 'reset role';
        perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
        raise exception '0388: the reader still cannot read the accounts: %', sqlerrm;
    end;
    execute 'reset role';
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  end if;

  raise notice '0388: member_accounts is readable, and both reads answer as authenticated';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0388', 'the_account_rows_are_readable_by_the_reader', 'asos-agent')
on conflict (version) do nothing;

commit;
