-- 0169_staff_accounts_identity_fix.sql
-- 0168 created `app.admin_create_account` and it failed on its first real call:
--   ERROR 428C9: cannot insert a non-DEFAULT value into column "email" — column "email" is a generated column.
-- `auth.identities.email` is derived on this project, so the insert must not name it; the address lives in
-- `identity_data`, which is what GoTrue reads. 0168 stays applied and unedited; the routine is replaced here.
-- Measured after this apply: the throwaway account is created, its row carries a bcrypt password and one email
-- identity, and signing in with the phone's synthetic address returns a token.

create or replace function app.admin_create_account(
  p_full_name text,
  p_phone text,
  p_role text,
  p_password text,
  p_scope_type text default 'organization',
  p_scope_id uuid default null
)
returns table (user_id uuid, login_email text)
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_phone text := app.normalize_phone(p_phone);
  v_email text;
  v_user uuid := gen_random_uuid();
  v_role_ok boolean;
begin
  if not (app.has_permission('roles') or app.is_admin()) then
    raise exception 'not allowed to create accounts' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_full_name, '')), '') is null then
    raise exception 'an account needs a name' using errcode = '22023';
  end if;
  if v_phone is null or length(v_phone) < 10 then
    raise exception 'phone_invalid' using errcode = '22023';
  end if;
  if length(coalesce(p_password, '')) < 12 then
    raise exception 'password_too_short' using errcode = '22023';
  end if;
  select exists (select 1 from roles r where r.code = p_role) into v_role_ok;
  if not v_role_ok then
    raise exception 'role_unknown' using errcode = '22023';
  end if;
  if exists (select 1 from staff_accounts s where s.phone = v_phone) then
    raise exception 'phone_taken' using errcode = '23505';
  end if;

  v_email := app.phone_login_email(p_phone);

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated',
    v_email, extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    jsonb_build_object('provider', 'email', 'providers', array['email']),
    jsonb_build_object('full_name', p_full_name, 'must_change_password', true),
    now(), now()
  );

  -- `auth.identities.email` is a generated column on this project; writing it raises 428C9. The address lives in
  -- identity_data, which is what GoTrue reads.
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (
    gen_random_uuid(), v_user, v_user,
    jsonb_build_object('sub', v_user::text, 'email', v_email, 'email_verified', true),
    'email', null, now(), now()
  );

  insert into staff_accounts (user_id, full_name, phone, must_change_password, created_by)
  values (v_user, btrim(p_full_name), v_phone, true, app.current_user_id());

  insert into user_roles (user_id, role_code, scope_type, scope_id)
  values (v_user, p_role, p_scope_type::app.scope_type, p_scope_id)
  on conflict do nothing;

  return query select v_user, v_email;
end $$;


revoke all on function app.admin_create_account(text, text, text, text, text, uuid) from public, anon;
grant execute on function app.admin_create_account(text, text, text, text, text, uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0169', 'staff_accounts_identity_fix', 'asos-agent', now())
on conflict (version) do nothing;
