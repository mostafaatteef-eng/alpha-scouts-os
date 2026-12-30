-- 0312_the_admin_registers_a_guardian_in_one_step.sql — one call where the screen made two, and a half.
--
-- The guardian screen can link a person to a scout (`guardian_link`, 0068/0069), and 0300 added
-- `issue_guardian_code` so a guardian can open an account at all. Nothing joins them. So an administrator
-- who registers a guardian does it in two calls that can disagree: the link lands and the code does not, or
-- the code is generated in the browser and the second call fails, and the person is left holding a slip for
-- a code that was never issued. The screen also cannot ask for a guardian code at all — 0306 created the
-- public wrapper for *consuming* a guardian code and not for issuing one, and PostgREST exposes `public`
-- only, so the admin's browser has no way to reach `app.issue_guardian_code`.
--
-- This is the one step. `app.register_guardian` links the person to the scout and issues his code inside one
-- transaction: if the code cannot be issued the link is rolled back with it, so "registered" and "has a code"
-- are the same fact or neither. The hash arrives as a parameter, exactly as 0029 decided for the member path:
-- the plaintext code is generated in the browser, shown to the administrator once, and never reaches the
-- database, the query log or a backup. Nothing here can recover it from the hash.
--
-- The second half is the same shape for a stage leader, who is not a guardian: `app.register_stage_leader`
-- creates the staff account (`admin_create_account`, 0168/0170/0265) and the appointment that gives it a
-- scope (`create_appointment`) in one transaction, so an account that grants nothing and an appointment with
-- no account cannot exist as two separate successes. The temporary password is the caller's, as it is for the
-- accounts screen: it is shown once and never stored.
--
-- Both public wrappers are invoker functions, so the caller's own rights are what the inner routines check,
-- and both are executable by an authenticated caller alone. What they assert at the end is the shape this
-- file produced — the functions exist, the browser can reach them, and an anonymous caller cannot.

create or replace function app.register_guardian(
  p_member uuid,
  p_full_name text,
  p_phone text,
  p_code_hash text,
  p_email text default null,
  p_relation text default 'guardian',
  p_make_primary boolean default false,
  p_valid_days int default 7
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_link jsonb;
  v_guardian uuid;
  v_code record;
begin
  -- The permission is checked once, here, before anything is written. `guardian_link` and
  -- `issue_guardian_code` check their own doors as well; this one exists so a caller without the right to
  -- link a guardian is refused before the first row rather than after it.
  if not app.has_permission('guardians.update') then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if p_member is null then
    raise exception 'a member is required to register a guardian' using errcode = '22023';
  end if;

  v_link := app.guardian_link(
    p_member => p_member,
    p_guardian_id => null,
    p_full_name => p_full_name,
    p_phone => p_phone,
    p_email => p_email,
    p_relation => p_relation,
    p_make_primary => p_make_primary
  );
  v_guardian := (v_link ->> 'guardian_id')::uuid;
  if v_guardian is null then
    raise exception 'the guardian link answered no guardian' using errcode = 'P0001';
  end if;

  select * into v_code
  from app.issue_guardian_code(v_guardian, p_code_hash, 'guardian_message', p_valid_days);

  return jsonb_build_object(
    'guardian_id', v_guardian,
    'member_id', p_member,
    'code_id', v_code.code_id,
    'expires_at', v_code.expires_at
  );
end $$;

comment on function app.register_guardian(uuid, text, text, text, text, text, boolean, int) is
  'Links a guardian to a member and issues his activation code in one transaction (0312). The code hash is the caller''s; the plaintext never reaches the database.';

create or replace function public.register_guardian(
  p_member uuid,
  p_full_name text,
  p_phone text,
  p_code_hash text,
  p_email text default null,
  p_relation text default 'guardian',
  p_make_primary boolean default false,
  p_valid_days int default 7
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.register_guardian(p_member, p_full_name, p_phone, p_code_hash, p_email, p_relation, p_make_primary, p_valid_days)
$$;

revoke all on function public.register_guardian(uuid, text, text, text, text, text, boolean, int)
  from public, anon;
grant execute on function public.register_guardian(uuid, text, text, text, text, text, boolean, int)
  to authenticated;

-- ---------------------------------------------------------------- the stage leader, the same one step

create or replace function app.register_stage_leader(
  p_full_name text,
  p_phone text,
  p_password text,
  p_position_code text,
  p_scope_id uuid,
  p_starts_on date,
  p_role text default 'leader',
  p_scope_type text default 'unit',
  p_ends_on date default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_account record;
  v_appointment uuid;
begin
  -- `admin_create_account` decides with `roles` and `create_appointment` with `organization.assign`; both
  -- run below as the caller, so an administrator who may do one and not the other gets the refusal from the
  -- half he may not do, and the transaction leaves neither behind.
  select * into v_account
  from app.admin_create_account(
    p_full_name => p_full_name,
    p_role => p_role,
    p_password => p_password,
    p_phone => p_phone,
    p_scope_type => p_scope_type,
    p_scope_id => p_scope_id
  );

  v_appointment := app.create_appointment(
    p_profile => v_account.user_id,
    p_position_code => p_position_code,
    p_scope_type => p_scope_type,
    p_scope_id => p_scope_id,
    p_starts_on => p_starts_on,
    p_ends_on => p_ends_on
  );

  return jsonb_build_object(
    'user_id', v_account.user_id,
    'login_email', v_account.login_email,
    'appointment_id', v_appointment
  );
end $$;

comment on function app.register_stage_leader(text, text, text, text, uuid, date, text, text, date) is
  'Creates a stage leader''s account and the appointment that gives it a scope in one transaction (0312). The temporary password is the caller''s and is never stored here.';

create or replace function public.register_stage_leader(
  p_full_name text,
  p_phone text,
  p_password text,
  p_position_code text,
  p_scope_id uuid,
  p_starts_on date,
  p_role text default 'leader',
  p_scope_type text default 'unit',
  p_ends_on date default null
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.register_stage_leader(p_full_name, p_phone, p_password, p_position_code, p_scope_id, p_starts_on, p_role, p_scope_type, p_ends_on)
$$;

revoke all on function public.register_stage_leader(text, text, text, text, uuid, date, text, text, date)
  from public, anon;
grant execute on function public.register_stage_leader(text, text, text, text, uuid, date, text, text, date)
  to authenticated;

-- ---------------------------------------------------------------- what this file produced

-- The value asserted is the one this migration made: both doors exist, an authenticated caller can reach
-- them, and an anonymous one cannot. Whether any guardian is registered, and how many codes are live, is
-- production's business and is deliberately not asserted here.
do $do$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'register_guardian'
      and pg_get_function_identity_arguments(p.oid)
          = 'p_member uuid, p_full_name text, p_phone text, p_code_hash text, p_email text, p_relation text, p_make_primary boolean, p_valid_days integer'
  ) then
    raise exception '0312: public.register_guardian is missing, so the screen still cannot register a guardian in one call';
  end if;

  if not has_function_privilege(
    'authenticated',
    'public.register_guardian(uuid, text, text, text, text, text, boolean, integer)',
    'execute'
  ) then
    raise exception '0312: an authenticated caller cannot execute public.register_guardian';
  end if;

  if has_function_privilege(
    'anon',
    'public.register_guardian(uuid, text, text, text, text, text, boolean, integer)',
    'execute'
  ) then
    raise exception '0312: an anonymous caller can execute public.register_guardian';
  end if;

  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'register_stage_leader'
      and pg_get_function_identity_arguments(p.oid)
          = 'p_full_name text, p_phone text, p_password text, p_position_code text, p_scope_id uuid, p_starts_on date, p_role text, p_scope_type text, p_ends_on date'
  ) then
    raise exception '0312: public.register_stage_leader is missing';
  end if;

  if not has_function_privilege(
    'authenticated',
    'public.register_stage_leader(text, text, text, text, uuid, date, text, text, date)',
    'execute'
  ) then
    raise exception '0312: an authenticated caller cannot execute public.register_stage_leader';
  end if;

  if has_function_privilege(
    'anon',
    'public.register_stage_leader(text, text, text, text, uuid, date, text, text, date)',
    'execute'
  ) then
    raise exception '0312: an anonymous caller can execute public.register_stage_leader';
  end if;
end $do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0312', 'the_admin_registers_a_guardian_in_one_step')
on conflict (version) do nothing;

commit;
