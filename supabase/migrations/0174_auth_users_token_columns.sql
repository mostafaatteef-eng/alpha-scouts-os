-- 0174_auth_users_token_columns.sql
--
-- An account created by `app.admin_create_account` could not sign in. Measured on production (2026-12-28):
--
--   POST /auth/v1/token?grant_type=password  ->  500 {"code":500,"error_code":"unexpected_failure",
--                                                   "msg":"Database error querying schema"}
--
-- and through the product's own door, `membership-signin` answered 401 invalid_credentials for the code and password
-- the accounts screen had just handed out. `public.resolve_code_login('L-CW2YTM')` resolved the address correctly, so
-- the account existed and the code was right: GoTrue could not read the row.
--
-- GoTrue scans the token columns of `auth.users` into Go strings. The routine inserted a row with those columns left
-- NULL, and a NULL into a non-pointer string is a scan error, which GoTrue reports as "Database error querying schema".
-- Every account this routine has ever created is in that state, so the sign-in path it exists for has never worked.
--
-- Two parts: repair the rows already written, and stop writing new ones that way.
--
-- Repair is limited to the accounts this routine owns (`staff_accounts`), so nothing else in `auth.users` is touched.

do $$
begin
  -- Guarded and dynamic on purpose: the columns are GoTrue's, and a database built only from this repository's
  -- migrations (the PGlite harness the gate runs on) has a minimal `auth.users` without them. There the repair has
  -- nothing to repair anyway; on Supabase it is what makes the accounts already created signable-in.
  if exists (select 1 from information_schema.columns
              where table_schema = 'auth' and table_name = 'users' and column_name = 'confirmation_token') then
    execute $repair$
      update auth.users u
         set confirmation_token = coalesce(u.confirmation_token, ''),
             recovery_token = coalesce(u.recovery_token, ''),
             email_change_token_new = coalesce(u.email_change_token_new, ''),
             email_change = coalesce(u.email_change, ''),
             email_change_token_current = coalesce(u.email_change_token_current, ''),
             phone_change = coalesce(u.phone_change, ''),
             phone_change_token = coalesce(u.phone_change_token, ''),
             reauthentication_token = coalesce(u.reauthentication_token, ''),
             email_change_confirm_status = coalesce(u.email_change_confirm_status, 0),
             is_sso_user = coalesce(u.is_sso_user, false),
             is_anonymous = coalesce(u.is_anonymous, false)
       where u.id in (select s.user_id from staff_accounts s)
    $repair$;
  end if;
end $$;

create or replace function app.admin_create_account(
  p_full_name text,
  p_role text,
  p_password text,
  p_phone text default null,
  p_scope_type text default 'organization',
  p_scope_id uuid default null
)
returns table (user_id uuid, login_code text, login_email text)
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_phone text := app.normalize_phone(p_phone);
  v_code text;
  v_email text;
  v_user uuid := gen_random_uuid();
  v_role_ok boolean;
  v_try int := 0;
begin
  if not (app.has_permission('roles') or app.is_admin()) then
    raise exception 'not allowed to create accounts' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_full_name, '')), '') is null then
    raise exception 'an account needs a name' using errcode = '22023';
  end if;
  if length(coalesce(p_password, '')) < 12 then
    raise exception 'password_too_short' using errcode = '22023';
  end if;
  select exists (select 1 from roles r where r.code = p_role) into v_role_ok;
  if not v_role_ok then
    raise exception 'role_unknown' using errcode = '22023';
  end if;
  if v_phone is not null and exists (select 1 from staff_accounts s where s.phone = v_phone) then
    raise exception 'phone_taken' using errcode = '23505';
  end if;

  -- A code is six characters from a 32-letter alphabet: a collision is unlikely and still possible, so it is retried
  -- rather than trusted.
  loop
    v_code := app.generate_login_code(case when p_role = 'parent' then 'G' else 'L' end);
    exit when not exists (select 1 from staff_accounts s where s.login_code = v_code);
    v_try := v_try + 1;
    if v_try > 8 then raise exception 'code_generation_failed' using errcode = '55000'; end if;
  end loop;

  v_email := app.code_login_email(v_code);

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
    phone_change, phone_change_token, reauthentication_token,
    email_change_confirm_status, is_sso_user, is_anonymous,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated',
    v_email, extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    '', '', '', '', '',
    '', '', '',
    0, false, false,
    jsonb_build_object('provider', 'email', 'providers', array['email']),
    jsonb_build_object('full_name', p_full_name, 'login_code', v_code, 'must_change_password', true),
    now(), now()
  );

  insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (
    gen_random_uuid(), v_user, v_user,
    jsonb_build_object('sub', v_user::text, 'email', v_email, 'email_verified', true),
    'email', null, now(), now()
  );

  insert into profiles (id, full_name_ar, phone, locale, is_active)
  values (v_user, btrim(p_full_name), v_phone, 'ar', true)
  on conflict (id) do nothing;

  insert into staff_accounts (user_id, full_name, phone, login_code, must_change_password, created_by)
  values (v_user, btrim(p_full_name), v_phone, v_code, true, app.current_user_id());

  insert into user_roles (user_id, role_code, scope_type, scope_id)
  values (v_user, p_role, p_scope_type::app.scope_type, p_scope_id)
  on conflict do nothing;

  return query select v_user, v_code, v_email;
end $$;

revoke all on function app.admin_create_account(text, text, text, text, text, uuid) from public, anon;
grant execute on function app.admin_create_account(text, text, text, text, text, uuid) to authenticated;
