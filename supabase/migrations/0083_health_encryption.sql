-- 0083_health_encryption.sql — the four `_enc` columns start holding ciphertext, or hold nothing.
--
-- The columns were named `_enc` in 0004 and nothing ever encrypted them: a column called `allergies_enc` that holds
-- «بنسلين» in plain text is worse than an honest `allergies`, because the name tells every reader the data is safe.
-- The owner's decision (2026-12-27): health data is stored encrypted, the key lives outside the repository, and a
-- missing key stops the write rather than falling back to plain text.
--
-- What this migration does **not** do: it does not store a national ID. The owner decided no national ID is kept for
-- now — there is no screen that shows it and no operation that needs it — so `members.national_id_enc` stays empty by
-- policy, and a future feature that needs it comes with its own permission (`members.view_national_id`) and its own
-- migration. The encryption functions below would cover it; nothing calls them for it today.
--
-- The key lives in a table no client can read.
--
-- The first draft read it from `current_setting('app.enc_key')`. That is a hole: a setting made at database or role
-- level is readable by any session of that role, so `select current_setting('app.enc_key')` would have handed the key
-- to whoever asked. The key now sits in `app.encryption_keys`, a table in the `app` schema with row level security on
-- and forced, no policy at all, and no grant to any client role — so the only reader is a `security definer` function
-- owned by the migration's role. `authenticated` cannot select it, cannot read `app.enc_key()`, and finds nothing in
-- any setting.
--
-- **Losing the key loses the data.** The ciphertext is not recoverable without it, so the backup that holds these rows
-- must be paired with a backup of the key kept somewhere else. A restore without the key restores unreadable bytes.
--
-- The row is written once, by the deploy step: `insert into app.encryption_keys (id, key_material) values
-- ('health', '<48 random bytes>')`. `db/scripts/check-encryption-key.mjs` verifies it afterwards by reading the length
-- and the privileges, never the value, so the key cannot leak through a deploy report or a log.
--
-- Boundary, stated so nobody reads more into this than it does: the key is in the same database as the ciphertext, so
-- this protects against reading the rows through the interface (a grant too wide, a policy wrong, a field shown where it
-- should not be) — not against a full dump of the database taken together with the key.
--
-- pgcrypto is the primitive. It ships with PostgreSQL and with Supabase; the verification harness loads the same
-- extension into its in-process database, so the checks below prove the ciphertext rather than describing it.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- the key, in a table nobody can read

create table if not exists app.encryption_keys (
  id text primary key,
  key_material text not null,
  created_at timestamptz not null default now(),
  constraint encryption_keys_min_length check (length(key_material) >= 32)
);

alter table app.encryption_keys enable row level security;
alter table app.encryption_keys force row level security;
revoke all on app.encryption_keys from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on app.encryption_keys from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on app.encryption_keys from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    -- The deploy step writes the key; the API role does not read it back.
    execute 'revoke all on app.encryption_keys from service_role';
  end if;
end $$;

create or replace function app.enc_key()
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_key text;
begin
  select key_material into v_key from app.encryption_keys where id = 'health';
  if v_key is null or length(btrim(v_key)) < 32 then
    -- Fail closed. No plaintext fallback, no empty key, no "encryption skipped because the key was missing".
    raise exception 'encryption key is not configured' using errcode = '55000';
  end if;
  return btrim(v_key);
end $$;

revoke all on function app.enc_key() from public;

-- ---------------------------------------------------------------- who may touch a member's health record

create or replace function app.can_touch_health(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select (app.is_admin() or app.has_role('safety')) and app.can_access_member(p_member)
$$;

revoke all on function app.can_touch_health(uuid) from public;

-- ---------------------------------------------------------------- the only way in

create or replace function app.member_health_read(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row member_health%rowtype;
begin
  if not app.can_touch_health(p_member) then
    raise exception 'not allowed to read a health record' using errcode = '42501';
  end if;
  select * into v_row from member_health where member_id = p_member;
  if not found then
    return jsonb_build_object('member_id', p_member, 'recorded', false);
  end if;
  return jsonb_build_object(
    'member_id', v_row.member_id,
    'recorded', true,
    'allergies', case when v_row.allergies_enc is null then null
                      else pgp_sym_decrypt(v_row.allergies_enc, app.enc_key()) end,
    'conditions', case when v_row.conditions_enc is null then null
                       else pgp_sym_decrypt(v_row.conditions_enc, app.enc_key()) end,
    'medication', case when v_row.medication_enc is null then null
                       else pgp_sym_decrypt(v_row.medication_enc, app.enc_key()) end,
    'emergency_contact', case when v_row.emergency_contact_enc is null then null
                              else pgp_sym_decrypt(v_row.emergency_contact_enc, app.enc_key()) end,
    'updated_at', v_row.updated_at
  );
end $$;

create or replace function app.member_health_write(p_member uuid, p_record jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_key text;
  v_blank jsonb := coalesce(p_record, '{}'::jsonb);
begin
  if not app.can_touch_health(p_member) then
    raise exception 'not allowed to write a health record' using errcode = '42501';
  end if;
  if not exists (select 1 from members where id = p_member) then
    raise exception 'member_not_found' using errcode = '22023';
  end if;

  -- Read before writing: a database with no key must not accept a row it could never read back.
  v_key := app.enc_key();

  insert into member_health (member_id, allergies_enc, conditions_enc, medication_enc, emergency_contact_enc,
                             updated_by, updated_at)
  values (
    p_member,
    case when nullif(btrim(coalesce(v_blank ->> 'allergies', '')), '') is null then null
         else pgp_sym_encrypt(btrim(v_blank ->> 'allergies'), v_key) end,
    case when nullif(btrim(coalesce(v_blank ->> 'conditions', '')), '') is null then null
         else pgp_sym_encrypt(btrim(v_blank ->> 'conditions'), v_key) end,
    case when nullif(btrim(coalesce(v_blank ->> 'medication', '')), '') is null then null
         else pgp_sym_encrypt(btrim(v_blank ->> 'medication'), v_key) end,
    case when nullif(btrim(coalesce(v_blank ->> 'emergency_contact', '')), '') is null then null
         else pgp_sym_encrypt(btrim(v_blank ->> 'emergency_contact'), v_key) end,
    app.current_user_id(),
    now()
  )
  on conflict (member_id) do update set
    allergies_enc = excluded.allergies_enc,
    conditions_enc = excluded.conditions_enc,
    medication_enc = excluded.medication_enc,
    emergency_contact_enc = excluded.emergency_contact_enc,
    updated_by = excluded.updated_by,
    updated_at = now();

  perform app.audit_write('member_health', 'member_health', p_member, 'update', 'success',
    jsonb_build_object('fields', (select jsonb_agg(key) from jsonb_object_keys(v_blank) as key)));

  return app.member_health_read(p_member);
end $$;

revoke all on function app.member_health_read(uuid) from public;
revoke all on function app.member_health_write(uuid, jsonb) from public;
grant execute on function app.member_health_read(uuid) to authenticated;
grant execute on function app.member_health_write(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- public wrappers, invoker rights

create or replace function public.member_health_read(p_member uuid)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.member_health_read(p_member) $$;

create or replace function public.member_health_write(p_member uuid, p_record jsonb)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.member_health_write(p_member, p_record) $$;

revoke all on function public.member_health_read(uuid) from public;
revoke all on function public.member_health_write(uuid, jsonb) from public;
grant execute on function public.member_health_read(uuid) to authenticated;
grant execute on function public.member_health_write(uuid, jsonb) to authenticated;
