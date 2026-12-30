-- 0310_a_success_clears_the_identifier_not_the_address.sql: the address count is a window, not a since-last-success.
--
-- What 0309 left undone. 0309 replaced the lockout with a delay ladder and started counting the address as well as the
-- identifier. But `record_login_attempt` was still 0013's one-line insert, so a successful sign-in writes a row that
-- carries both the identifier hash and the address. `app.login_backoff` (0309) measures both counts from the last
-- success, so that single row clears the address count as well as the identifier's.
--
-- The two counts are not the same kind of number, and that is what the shared rule missed:
--
--   the identifier count is a courtesy. A person who mistypes twice and then gets it right should not carry the delay
--   afterwards, so their own success resets their own count. Measured from the last success, which is 0309's shape.
--
--   the address count is a spray signal. It counts many failures from one address, whatever the identifiers. If one
--   success from that address reset it, an attacker would clear the spray ceiling by signing in to their own account
--   between rounds, and the address dimension 0309 added would never reach its ceiling where it matters.
--
-- So a success is recorded without the address. It still clears the identifier, because the count is measured from the
-- last success on that hash. The address keeps its fifteen minutes of failures.
--
-- The consequence, said plainly because it is real: `login_attempts` no longer records which address a successful
-- sign-in came from. Failures keep their address, which is what the limiter and any review of a spray need. A record of
-- successes by address, if it is ever wanted, belongs in its own table and not in a counter that a success can reset.
--
-- Nothing else about the sign-in path changes. Same signature, same one row per attempt, same callers (the
-- `membership-signin` edge function through `public.record_login_attempt`, and the two resolvers in 0168 and 0171
-- through `app.record_login_attempt`). The grants are 0308's and are not touched here: `create or replace` keeps the
-- existing ACL, which is service_role only.

create or replace function app.record_login_attempt(p_identifier text, p_ip inet, p_succeeded boolean)
returns void
language sql
security definer
set search_path = pg_catalog, public, app
as $$
  insert into login_attempts (identifier_hash, ip, succeeded)
  values (
    encode(sha256(convert_to(lower(trim(p_identifier)), 'UTF8')), 'hex'),
    -- A success is stored without an address on purpose: it resets the identifier, never the address.
    case when p_succeeded then null else p_ip end,
    p_succeeded
  )
$$;

comment on function app.record_login_attempt(text, inet, boolean) is
  'Records one sign-in attempt. A success is stored without the address: it clears the identifier count and leaves the address count alone.';

-- The file asserts the value it produced, not a row count, and it uses a documentation address (203.0.113.0/24), never
-- production data. Both rows it writes are deleted before the block ends, so applying this migration leaves no trace.
do $$
declare
  v_hash text := encode(sha256(convert_to('0310-self-check', 'UTF8')), 'hex');
  v_ip inet;
  v_succeeded boolean;
begin
  perform app.record_login_attempt('0310-self-check', '203.0.113.9'::inet, true);
  select la.ip, la.succeeded into v_ip, v_succeeded
  from login_attempts la where la.identifier_hash = v_hash order by la.id desc limit 1;
  delete from login_attempts where identifier_hash = v_hash;

  if v_succeeded is not true then
    raise exception '0310 self-check: a success was not recorded as a success (succeeded = %)', v_succeeded;
  end if;
  if v_ip is not null then
    raise exception '0310 self-check: a success recorded the address %, and would clear the address count', v_ip;
  end if;

  perform app.record_login_attempt('0310-self-check', '203.0.113.9'::inet, false);
  select la.ip into v_ip
  from login_attempts la where la.identifier_hash = v_hash order by la.id desc limit 1;
  delete from login_attempts where identifier_hash = v_hash;

  if v_ip is distinct from '203.0.113.9'::inet then
    raise exception '0310 self-check: a failure did not keep its address (ip = %)', coalesce(v_ip::text, 'null');
  end if;
end $$;

-- The version row is part of the migration: a file that ran without recording itself leaves production looking
-- unapplied for ever, and the drift gate reading a database that is already changed.
insert into supabase_migrations.schema_migrations (version, name)
values ('0310', 'a_success_clears_the_identifier_not_the_address')
on conflict (version) do nothing;
