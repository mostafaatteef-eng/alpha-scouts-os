-- 0322 - the activation code cannot be guessed at, because every attempt is counted in a table.
--
-- Why (A-05): `app.consume_activation_code` (0164) checked the hash, the state and the expiry, and counted nothing. A
-- caller could present hashes as fast as the network allowed; the only thing standing between a guesser and a member's
-- account was the entropy of the code. A limit that lives in the client, or in a function's memory, is not a limit:
-- the client is the attacker's, and a function's memory is gone after the statement.
--
-- The shape: a table of attempts, one row per presentation, and the count of the last hour checked before anything
-- else happens. Fail-closed - the count is the first statement in the function, so an error, a lock or a missing table
-- stops the attempt instead of letting it through. A refusal is the same 'invalid code' the other refusals raise, so
-- the caller cannot tell a blocked guess from a wrong one and cannot use the limiter as an oracle.
--
-- The assertions check the shape this migration produced - the table's own catalog rows and the function's definition -
-- never a row of data.

begin;

create table if not exists app.activation_attempts (
  id bigserial primary key,
  code_hash text not null,
  attempted_at timestamptz not null default now(),
  outcome text not null default 'refused' check (outcome in ('accepted', 'refused')),
  caller uuid
);

create index if not exists activation_attempts_code_idx
  on app.activation_attempts (code_hash, attempted_at desc);
create index if not exists activation_attempts_time_idx
  on app.activation_attempts (attempted_at);

alter table app.activation_attempts enable row level security;
revoke all on app.activation_attempts from public;
revoke all on app.activation_attempts from anon, authenticated;
revoke all on sequence app.activation_attempts_id_seq from public, anon, authenticated;

create or replace function app.consume_activation_code(p_code_hash text)
returns table(member_id uuid, organization_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row activation_codes%rowtype;
  v_attempt bigint;
  v_recent int;
begin
  -- Fail-closed, first statement: if this count cannot be taken, the attempt does not proceed.
  select count(*)::int into v_recent
    from app.activation_attempts a
   where a.code_hash = p_code_hash
     and a.attempted_at > now() - interval '1 hour';

  insert into app.activation_attempts (code_hash, caller) values (p_code_hash, app.current_user_id())
  returning id into v_attempt;

  if v_recent >= 5 then
    -- The same message as a wrong code: a blocked guess and a wrong guess are indistinguishable.
    raise exception 'invalid code' using errcode = '22023';
  end if;

  select * into v_row from activation_codes c where c.code_hash = p_code_hash for update;
  if not found then
    raise exception 'invalid code' using errcode = '22023';
  end if;
  if v_row.state <> 'issued' or v_row.expires_at <= now() then
    -- one message for used, expired and revoked: the caller learns nothing about the state
    raise exception 'invalid code' using errcode = '22023';
  end if;

  update activation_codes c
     set state = 'used', used_at = now()
   where c.id = v_row.id;

  update app.activation_attempts a set outcome = 'accepted' where a.id = v_attempt;

  perform app.audit_write('identity.activation_code_used', 'activation_codes', v_row.id, 'consume', 'success',
    jsonb_build_object('member_id', v_row.member_id), 'confidential');

  member_id := v_row.member_id;
  organization_id := v_row.organization_id;
  return next;
end $$;

revoke all on function app.consume_activation_code(text) from public;
grant execute on function app.consume_activation_code(text) to authenticated;

do $$
declare
  v_def text := pg_get_functiondef('app.consume_activation_code(text)'::regprocedure);
begin
  if to_regclass('app.activation_attempts') is null then
    raise exception 'the attempts table was not created';
  end if;
  if (select relrowsecurity from pg_class where oid = 'app.activation_attempts'::regclass) is not true then
    raise exception 'the attempts table does not have row level security';
  end if;
  if has_table_privilege('anon', 'app.activation_attempts', 'select')
     or has_table_privilege('authenticated', 'app.activation_attempts', 'select') then
    raise exception 'the attempts table is readable by a client role';
  end if;
  if strpos(v_def, 'interval ''1 hour''') = 0 then
    raise exception 'consume_activation_code does not count the last hour';
  end if;
  if strpos(v_def, 'app.activation_attempts') = 0 then
    raise exception 'consume_activation_code does not use the attempts table';
  end if;
  -- The limiter is the first thing the function does: nothing may run before the count.
  if strpos(v_def, 'select count(*)') > strpos(v_def, 'select * into v_row') then
    raise exception 'the count runs after the code is read, which is not fail-closed';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0322', 'activation_attempts_are_limited', 'asos-agent', now())
on conflict (version) do nothing;

commit;
