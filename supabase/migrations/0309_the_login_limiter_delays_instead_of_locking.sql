-- 0309_the_login_limiter_delays_instead_of_locking.sql — failures cost time, not access, and the address counts too.
--
-- Two defects, one design choice behind both.
--
-- 1. The limiter had one dimension. `resolve_membership_login` (0013, redefined in 0171) refused to resolve a valid
--    membership number after five failed attempts in fifteen minutes, whoever made them and from wherever. A membership
--    number is printed on certificates and rosters, so anyone holding one could lock its owner out of his own account
--    with five wrong passwords — a denial of service against a named child, from any address. And because no query
--    counted the address, one client could spend five attempts on every account in the register and never meet a limit.
--
-- 2. `p_ip` was accepted, written into `login_attempts`, and never read. The address index added in 0013 was used by no
--    query at all, which is what made the second half of the first defect invisible.
--
-- The policy now: a failure delays the next answer, it does not close the account. The delay ladder is 1s, 2s, 4s, 8s
-- and then 8s, computed from the worse of the two dimensions, and a successful sign-in clears the identifier's count so
-- a person who mistypes twice and then gets it right is not punished afterwards. An address that reaches 25 failures
-- gets a higher ceiling of its own, because that is what a spray looks like; it is still answered, only slowly, so a
-- group behind one network can still sign in.
--
-- The counts live here; the ladder lives in `supabase/functions/_shared/backoff.ts`, where it is covered by unit tests.
-- One definition of the data, one definition of the policy, and neither of them inside a screen.

create or replace function app.login_backoff(p_code text, p_ip inet default null)
returns table (identifier_failures integer, address_failures integer)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  with ident as (
    select encode(sha256(convert_to(lower(trim(p_code)), 'UTF8')), 'hex') as hash
  ),
  -- "Consecutive" is measured from the last success, not from a fixed window start: a person who signs in correctly
  -- starts again at zero, which is what the owner asked for.
  id_since as (
    select coalesce((select max(s.created_at) from login_attempts s
                      where s.identifier_hash = ident.hash and s.succeeded), '-infinity'::timestamptz) as at
    from ident
  ),
  ip_since as (
    select coalesce((select max(s.created_at) from login_attempts s
                      where s.ip = p_ip and s.succeeded), '-infinity'::timestamptz) as at
    where p_ip is not null
  )
  select
    (select count(*)::int
       from login_attempts la, ident, id_since w
      where la.identifier_hash = ident.hash
        and la.succeeded = false
        and la.created_at > now() - interval '15 minutes'
        and la.created_at > w.at),
    coalesce((select count(*)::int
                from login_attempts la, ip_since w
               where p_ip is not null
                 and la.ip = p_ip
                 and la.succeeded = false
                 and la.created_at > now() - interval '15 minutes'
                 and la.created_at > w.at), 0);
$$;

revoke all on function app.login_backoff(text, inet) from public;
revoke all on function app.login_backoff(text, inet) from anon, authenticated;
grant execute on function app.login_backoff(text, inet) to service_role;

-- The wrapper the edge function calls: PostgREST exposes `public`, and the helper lives in `app`.
create or replace function public.login_backoff(p_code text, p_ip inet default null)
returns table (identifier_failures integer, address_failures integer)
language sql
security definer
set search_path = app, public
as $$
  select * from app.login_backoff(p_code, p_ip)
$$;

revoke all on function public.login_backoff(text, inet) from public;
revoke all on function public.login_backoff(text, inet) from anon, authenticated;
grant execute on function public.login_backoff(text, inet) to service_role;

comment on function public.login_backoff(text, inet) is
  'Consecutive failed sign-ins for an identifier and for an address. The edge function turns them into a delay; it answers nothing about whether an account exists.';

-- The resolver no longer refuses. Everything else about it is 0171's definition, unchanged: an active member number, a
-- staff login code, and nothing else. Removing the lockout here rather than beside it keeps one definition of "who does
-- this identifier resolve to".
create or replace function app.resolve_membership_login(p_code text, p_ip inet default null)
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid;
begin
  select m.user_id into v_user
  from members m
  join accounts a on a.user_id = m.user_id
  where lower(trim(m.scout_code)) = lower(trim(p_code))
    and m.status = 'active'
    and a.status = 'active'
  limit 1;

  if v_user is not null then
    return v_user;
  end if;

  -- A staff account created by an administrator (0168/0171). The code is the identifier the owner hands over.
  select s.user_id into v_user
  from staff_accounts s
  where upper(btrim(s.login_code)) = upper(btrim(p_code))
    and s.disabled_at is null
  limit 1;

  return v_user;
end $$;

revoke all on function app.resolve_membership_login(text, inet) from public, anon, authenticated;
grant execute on function app.resolve_membership_login(text, inet) to service_role;

-- The version row is part of the migration: a file that ran without recording itself leaves production
-- looking unapplied for ever, and the drift gate reading a database that is already changed.
insert into supabase_migrations.schema_migrations (version, name)
values ('0309', 'the_login_limiter_delays_instead_of_locking')
on conflict (version) do nothing;
