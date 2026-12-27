-- 0171_staff_login_code.sql
-- The owner's decision, 2026-12-27: an account signs in with a generated code, the same way a scout signs in with a
-- membership number. No phone number is required, and none is coming from him — so the identifier cannot depend on
-- contact data that does not exist. Phone stays as an optional field (a leader's number is useful to have) and
-- nothing may depend on it.
--
-- What changes:
--   * `staff_accounts.login_code` — unique, generated server-side, never chosen by the caller.
--   * `staff_accounts.phone` — nullable now (0168 had it NOT NULL and unique; unique already allows many NULLs).
--   * `app.generate_login_code(prefix)` — an unambiguous alphabet: no 0/O, 1/I/L, so a code read off a screen and
--     typed back cannot be mistyped into someone else's account.
--   * `app.admin_create_account` — new shape: (name, role, password, phone?, scope...). It generates the code,
--     derives the non-deliverable address from the code, and returns the code to the caller once, for the admin to
--     hand over. The 0168 signature is dropped, not overloaded: two functions with the same name and different
--     argument order is the kind of thing that silently calls the wrong one.
--   * `app.resolve_code_login` + `public.resolve_code_login` — the sign-in path resolves a code to the account's
--     synthetic address. service_role only, exactly like `resolve_membership_login`: a browser must never be able
--     to ask whether a code exists.
--
-- The address becomes `c<code>@login.alpha-scouts.invalid` (RFC 2606: `.invalid` is never routed), so no SMS and no
-- email is sent, and a code that is handed over on paper is all a leader needs.

alter table staff_accounts add column if not exists login_code text;
alter table staff_accounts alter column phone drop not null;

create unique index if not exists staff_accounts_login_code_key on staff_accounts (login_code);

create or replace function app.generate_login_code(p_prefix text default 'L')
returns text
language plpgsql
volatile
as $$
declare
  v_alphabet text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_code text := '';
  i int;
begin
  for i in 1..6 loop
    v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
  end loop;
  return upper(coalesce(p_prefix, 'L')) || '-' || v_code;
end $$;

create or replace function app.code_login_email(p_code text)
returns text
language sql
immutable
as $$
  select case when nullif(upper(btrim(coalesce(p_code, ''))), '') is null then null
              else 'c' || lower(replace(btrim(p_code), ' ', '')) || '@login.alpha-scouts.invalid' end
$$;

-- The 0168 routine returns two columns and this one returns three, and PostgreSQL will not change a function's
-- row type in place: it is dropped first, in the same transaction that creates its replacement.
drop function if exists app.admin_create_account(text, text, text, text, text, uuid);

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
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated',
    v_email, extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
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

create or replace function app.resolve_code_login(p_code text, p_ip inet default null)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_email text;
begin
  if v_code = '' then return null; end if;

  select u.email into v_email
    from staff_accounts s
    join auth.users u on u.id = s.user_id
   where s.login_code = v_code
     and s.disabled_at is null
     and (u.banned_until is null or u.banned_until < now())
   limit 1;

  perform app.record_login_attempt(v_code, p_ip, v_email is not null);
  return v_email;
end $$;

revoke all on function app.resolve_code_login(text, inet) from public, anon, authenticated;
grant execute on function app.resolve_code_login(text, inet) to service_role;

create or replace function public.resolve_code_login(p_code text, p_ip inet default null)
returns text
language sql
security definer
set search_path = app, public
as $$ select app.resolve_code_login(p_code, p_ip) $$;

revoke all on function public.resolve_code_login(text, inet) from public, anon, authenticated;
grant execute on function public.resolve_code_login(text, inet) to service_role;

comment on function public.resolve_code_login(text, inet) is
  'Narrow wrapper for the code sign-in path. service_role only (0171).';


-- ---------------------------------------------------------------- one resolver for both identifiers

-- The sign-in screen calls one edge function (`membership-signin`), which resolves the identifier with this routine and
-- then asks GoTrue for a token with the account's address. It does not know, and must not need to know, whether the
-- person typed a scout's membership number or a leader's login code: both resolve to a user id here, and the rest of
-- the path is identical. Extending this routine instead of adding a second function is what lets the accounts feature
-- work without deploying a new edge function — the deployed one keeps calling the same name.
create or replace function app.resolve_membership_login(p_code text, p_ip inet default null)
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_hash text := encode(sha256(convert_to(lower(trim(p_code)), 'UTF8')), 'hex');
  v_recent_failures int;
  v_user uuid;
begin
  select count(*) into v_recent_failures
  from login_attempts la
  where la.identifier_hash = v_hash
    and la.succeeded = false
    and la.created_at > now() - interval '15 minutes';

  -- Same answer for "no such account" and "too many attempts": nothing to learn.
  if v_recent_failures >= 5 then
    return null;
  end if;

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

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0171', 'staff_login_code', 'asos-agent', now())
on conflict (version) do nothing;
