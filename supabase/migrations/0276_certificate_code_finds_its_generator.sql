-- 0276_certificate_code_finds_its_generator.sql
--
-- A certificate cannot be issued in production, and the error says why:
--
--   ERROR: 42883: function gen_random_bytes(integer) does not exist
--   CONTEXT: PL/pgSQL function certificate_code() line 4
--
-- `app.certificate_code()` (0109) was written without a `search_path`, so it resolves names in its caller's. Its only
-- caller, `app.certificates_issue`, sets `search_path = pg_catalog, public, app` — and `gen_random_bytes` lives in
-- `extensions`. Every issue attempt therefore failed at the code assignment, after the serial had been reserved.
--
-- The function now carries its own search_path - `public, app, extensions` - so the generator resolves whether it lives in
-- `extensions` (Supabase) or `public` (the harness that builds a database from these files and has no extensions schema,
-- where a schema-qualified name failed the 0276 check outright). Nothing else in the function moves:
-- the alphabet, the length and the loop are 0109's, verbatim.
--
-- Measured after this migration on production: app.certificates_issue(...) returns a certificate with a serial and a
-- ten-character code, and the code's characters all come from the alphabet the function declares.

create or replace function app.certificate_code()
returns text
language plpgsql
volatile
set search_path = pg_catalog, public, app, extensions
as $$
declare
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := gen_random_bytes(10);
  v_out text := '';
  i int;
begin
  for i in 0..9 loop
    v_out := v_out || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;
  return v_out;
end $$;

revoke all on function app.certificate_code() from public;

-- Assert the value it produced, not the row count: a code is ten characters and every one of them is in the alphabet.
do $$
declare
  v_code text := app.certificate_code();
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bad int := 0;
  i int;
begin
  if length(v_code) <> 10 then
    raise exception 'certificate_code: produced % characters, expected 10', length(v_code);
  end if;
  for i in 1..length(v_code) loop
    if position(substr(v_code, i, 1) in v_alphabet) = 0 then
      v_bad := v_bad + 1;
    end if;
  end loop;
  if v_bad > 0 then
    raise exception 'certificate_code: % characters outside the alphabet in %', v_bad, v_code;
  end if;
  raise notice '0276: certificate_code produced % (10 characters, all in the alphabet)', v_code;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0276', 'certificate_code_finds_its_generator', 'asos-agent', now())
on conflict (version) do nothing;
