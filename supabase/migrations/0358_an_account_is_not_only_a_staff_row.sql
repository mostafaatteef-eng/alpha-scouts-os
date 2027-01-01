-- 0358 — an account is a person with a login, not only a row in `staff_accounts`.
--
-- The defect this closes, measured on the live build on 2027-01-01: on «الحسابات» both buttons were refused for every
-- row on the screen. «إعادة تعيين كلمة المرور» answered 500 `{"code":"P0002","message":"account_not_found"}` and
-- «إصدار كود استعادة» answered 400 `{"ok":false,"error":"invalid"}`. The second is the Edge Function's mask for any
-- database error that is not a permission refusal (`password-recovery/index.ts` maps everything but 42501 to
-- `invalid`), so both rejections were the same refusal wearing two costumes.
--
-- The cause: both functions decided whether an account exists by looking for a row in `staff_accounts` —
-- `0191_admin_reset_password.sql` reads the login code from it and raises `account_not_found` when it finds nothing,
-- and `0327_password_recovery_codes.sql` raises `account_required` for the same reason. But `staff_accounts` is the
-- table for staff created through the staff-account flow; a person who signs in with a member number, or an account
-- created any other way, has no row there. The screen lists accounts; the functions recognised only one kind of them.
--
-- The rule now: an account exists when the identity exists (`auth.users`), and the login code is something an account
-- may or may not carry. The permission bar, the containment rule, the refusal of a self-reset and the audit row are
-- unchanged — this only stops a missing login code from being read as a missing person.

-- pgcrypto lives in `extensions` on Supabase and in `public` in the embedded engine the database gate runs on. One
-- helper decides once, so the reset path does not depend on where a host happens to install the extension.
create or replace function app.password_hash(p_password text)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app, extensions
as $$
declare
  v_hash text;
begin
  begin
    select extensions.crypt(p_password, extensions.gen_salt('bf')) into v_hash;
  exception when invalid_schema_name or undefined_function then
    select public.crypt(p_password, public.gen_salt('bf')) into v_hash;
  end;
  if v_hash is null then
    raise exception 'password_hashing_unavailable' using errcode = '22023';
  end if;
  return v_hash;
end $$;

revoke all on function app.password_hash(text) from public, anon, authenticated;

create or replace function app.admin_reset_password(
  p_user_id uuid,
  p_password text,
  p_must_change boolean default true
)
returns table (user_id uuid, login_code text)
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_caller uuid := app.current_user_id();
  v_caller_perms text[];
  v_target_perms text[];
  v_code text;
begin
  if not (app.has_permission('roles') or app.is_admin()) then
    raise exception 'not_allowed_to_reset_passwords' using errcode = '42501';
  end if;
  if p_user_id is null then
    raise exception 'account_required' using errcode = '22023';
  end if;
  if length(coalesce(p_password, '')) < 12 then
    raise exception 'password_too_short' using errcode = '22023';
  end if;
  if v_caller is not null and p_user_id = v_caller then
    raise exception 'cannot_reset_own_password_here' using errcode = '42501';
  end if;

  -- The identity is the account. A login code is a thing an account may carry, not the proof that it exists.
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;
  select s.login_code into v_code from public.staff_accounts s where s.user_id = p_user_id;

  v_caller_perms := app.permission_set(v_caller);
  v_target_perms := app.permission_set(p_user_id);
  -- Strict containment: every permission the target holds, the caller must also hold, and the caller must hold more.
  if not (v_target_perms <@ v_caller_perms) or cardinality(v_target_perms) >= cardinality(v_caller_perms) then
    raise exception 'target_not_below_caller' using errcode = '42501';
  end if;

  update auth.users
     set encrypted_password = app.password_hash(p_password),
         updated_at = now()
   where id = p_user_id;

  update public.staff_accounts
     set must_change_password = coalesce(p_must_change, true)
   where staff_accounts.user_id = p_user_id;

  update auth.users
     set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                              || jsonb_build_object('must_change_password', coalesce(p_must_change, true))
   where id = p_user_id;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, before, after)
  values (v_caller, 'account.password_reset', 'staff_account', p_user_id, null,
          jsonb_build_object('must_change_password', coalesce(p_must_change, true)));

  return query select p_user_id, coalesce(v_code, '');
end $$;

create or replace function app.issue_password_recovery_code(
  p_user_id uuid,
  p_code_hash text,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_id uuid;
begin
  if not (app.has_permission('roles') or app.is_admin()) then
    raise exception 'not_allowed_to_issue_recovery_codes' using errcode = '42501';
  end if;
  if length(coalesce(p_code_hash, '')) < 32 then
    raise exception 'a code hash is required' using errcode = '22023';
  end if;
  if p_expires_at is null or p_expires_at <= now() then
    raise exception 'expiry_required' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'account_required' using errcode = '22023';
  end if;

  update private.password_recovery_codes
     set state = 'revoked'
   where user_id = p_user_id and state = 'issued';

  insert into private.password_recovery_codes (user_id, code_hash, issued_by, expires_at)
  values (p_user_id, p_code_hash, app.current_user_id(), p_expires_at)
  returning id into v_id;

  return v_id;
end $$;

revoke all on function app.admin_reset_password(uuid, text, boolean) from public, anon;
grant execute on function app.admin_reset_password(uuid, text, boolean) to authenticated;
revoke all on function app.issue_password_recovery_code(uuid, text, timestamptz) from public, anon;
grant execute on function app.issue_password_recovery_code(uuid, text, timestamptz) to authenticated;

comment on function app.admin_reset_password(uuid, text, boolean) is
  'Resets an account password. The account is the identity in auth.users; a missing login code is not a missing person (0358).';

insert into supabase_migrations.schema_migrations (version, name)
values ('0358', 'an_account_is_not_only_a_staff_row')
on conflict (version) do nothing;
