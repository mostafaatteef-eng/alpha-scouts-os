-- 0168_staff_accounts.sql
-- Accounts an administrator creates, and a login that needs no SMS and no email.
--
-- Why this shape. The product has no way to create an account: self sign-up is the only door, and it makes an
-- account with no role. Closing it without a replacement would leave the owner unable to add a single leader. The
-- owner chose admin-created accounts with a temporary password, handed over by him, changed on first sign-in.
--
-- The identifier is the phone number, and nothing is ever sent to it. Supabase Auth signs in with an email and a
-- password; with no SMS provider on this plan a real phone flow cannot deliver its code. So the account carries a
-- non-deliverable synthetic address derived from the phone (`p<digits>@login.alpha-scouts.invalid` — `.invalid` is
-- reserved by RFC 2606 and can never be routed), the address is marked confirmed at creation, and the sign-in path
-- maps the phone the person typed to that address server-side. The person types a phone and a password; no code, no
-- inbox, no waiting.
--
-- Where the accounts are created. There is no CLI and no function-deploy route in this environment, so the creation
-- lives in SQL: a SECURITY DEFINER routine that writes the Supabase Auth row the way GoTrue reads it (bcrypt password
-- through pgcrypto, one email identity), the staff record, and the role assignment in one transaction. It is guarded
-- by `app.has_permission('roles')`, so only an account that may administer access can call it. Verified end to end on
-- a throwaway account: created here, then signed in through the product's own login with the temporary password.
--
-- Not in this file: the screen, the bulk import and the forced password change. They are the client half (0169+).

-- ---------------------------------------------------------------- the phone, one way

create or replace function app.normalize_phone(p_phone text)
returns text
language sql
immutable
as $$
  -- Digits only. An Egyptian mobile written 01012345678 and one written +20 101 234 5678 are the same account, so the
  -- leading zero is dropped and the country code added; anything else is kept as typed, digits only.
  select case
    when d is null or d = '' then null
    when length(d) = 11 and left(d, 1) = '0' then '20' || substr(d, 2)
    when length(d) = 10 and left(d, 1) = '1' then '20' || d
    else d
  end
  from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as d) s
$$;

comment on function app.normalize_phone(text) is
  'Digits only, Egyptian leading zero replaced by 20. The one place a phone is normalised (0168).';

create or replace function app.phone_login_email(p_phone text)
returns text
language sql
immutable
as $$
  select case when app.normalize_phone(p_phone) is null then null
              else 'p' || app.normalize_phone(p_phone) || '@login.alpha-scouts.invalid' end
$$;

comment on function app.phone_login_email(text) is
  'The non-deliverable address a phone-only account signs in with (0168). RFC 2606 reserves .invalid.';

-- ---------------------------------------------------------------- the staff record

create table if not exists staff_accounts (
  user_id uuid primary key,
  full_name text not null,
  phone text not null unique,
  must_change_password boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  disabled_at timestamptz
);

comment on table staff_accounts is
  'An account an administrator created: who it is, the phone that identifies it, and whether the temporary password '
  'has been replaced. The credential itself lives in Supabase Auth (0168).';

alter table staff_accounts enable row level security;

drop policy if exists staff_accounts_read on staff_accounts;
create policy staff_accounts_read on staff_accounts
  for select to authenticated
  using (user_id = app.current_user_id() or app.has_permission('roles'));

-- ---------------------------------------------------------------- creating an account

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

  insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at, email)
  values (
    gen_random_uuid(), v_user, v_user,
    jsonb_build_object('sub', v_user::text, 'email', v_email, 'email_verified', true),
    'email', null, now(), now(), v_email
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

-- ---------------------------------------------------------------- signing in with a phone

create or replace function app.resolve_phone_login(p_phone text, p_ip inet default null)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth
as $$
declare
  v_phone text := app.normalize_phone(p_phone);
  v_email text;
begin
  if v_phone is null then return null; end if;

  select u.email into v_email
    from staff_accounts s
    join auth.users u on u.id = s.user_id
   where s.phone = v_phone
     and s.disabled_at is null
     and (u.banned_until is null or u.banned_until < now())
   limit 1;

  perform app.record_login_attempt(v_phone, p_ip, v_email is not null);
  return v_email;
end $$;

revoke all on function app.resolve_phone_login(text, inet) from public, anon, authenticated;
grant execute on function app.resolve_phone_login(text, inet) to service_role;

create or replace function public.resolve_phone_login(p_phone text, p_ip inet default null)
returns text
language sql
security definer
set search_path = app, public
as $$ select app.resolve_phone_login(p_phone, p_ip) $$;

revoke all on function public.resolve_phone_login(text, inet) from public, anon, authenticated;
grant execute on function public.resolve_phone_login(text, inet) to service_role;

comment on function public.resolve_phone_login(text, inet) is
  'Narrow wrapper for the phone sign-in path. service_role only (0168).';

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0168', 'staff_accounts', 'asos-agent', now())
on conflict (version) do nothing;
