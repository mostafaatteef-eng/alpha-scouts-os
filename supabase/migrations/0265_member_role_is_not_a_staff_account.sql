-- 0265_member_role_is_not_a_staff_account.sql
--
-- A scout is a member record that signs in with a membership number, not a staff account. `app.admin_create_account`
-- can create any role the catalogue holds, and it writes a `user_roles` row — but it has no member to point at, so an
-- account it creates with the `member` role has no `members.user_id` link and never can. Measured state of such an
-- account (in-process database, all migrations applied, 2026-12-29):
--
--   public.my_portal()        ->  'member'      (0177/0256 route it into the scout's portal)
--   public.my_member_home(1)  ->  42501  'this account is not linked to a scout'
--
-- which is the console 403 and the screen's «الحساب ده مش مربوط بعضو» — a person sent into a portal that can only refuse
-- them. The accounts screen stopped offering the role on 2026-12-28 for exactly this reason, but a screen is not an
-- authorization boundary (rule 14): the same account could still be made by any caller holding `roles`, including the
-- screen's own CSV import if its role list ever widens.
--
-- So the refusal moves to the one place that creates the account. It sits beside `role_unknown`, before any row is
-- written: an account that cannot work is not created and then reported, it is refused with a code the caller can act
-- on. Nothing else in the routine changes — the audit trigger (0188), the code generation and the token columns
-- (0174) are untouched.
--
-- The path a member's account actually takes is activation (`activation-activate`), which creates the auth user, the
-- profile, the account row, the role at the member's own unit and the `members.user_id` link in one go. That path is
-- unchanged, and it is the one this refusal points the administrator back to.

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
  -- The scout's role belongs to a member record, and this routine cannot write the link that makes one (0265).
  if p_role = 'member' then
    raise exception 'member_role_needs_activation' using errcode = '22023';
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

comment on function app.admin_create_account(text, text, text, text, text, uuid) is
  'Creates a staff account (leader, parent, administrator). Refuses the member role: a scout''s account is created by activation, which writes members.user_id (0265).';

revoke all on function app.admin_create_account(text, text, text, text, text, uuid) from public, anon;
grant execute on function app.admin_create_account(text, text, text, text, text, uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0265', 'member_role_is_not_a_staff_account', 'asos-agent', now())
on conflict (version) do nothing;
