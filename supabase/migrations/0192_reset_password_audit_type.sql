-- 0192 — the reset's audit row writes a uuid into a uuid column.
--
-- 0191 shipped `p_user_id::text` into `audit_log.entity_id`, which is `uuid` (0008). The reset therefore failed at run time
-- with `column "entity_id" is of type uuid but expression is of type text` — measured on production on the live build,
-- 2026-12-28, on the accounts screen: the screen showed the refusal rather than pretending to have reset anything, which
-- is the one thing that went right. The local harness could not catch it: it exercises the function's rules, and this
-- branch only runs after every rule has passed, which needs a real account to reset.
--
-- The body is otherwise unchanged from 0191. Only the cast is removed.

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

  select s.login_code into v_code from public.staff_accounts s where s.user_id = p_user_id;
  if v_code is null then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;

  v_caller_perms := app.permission_set(v_caller);
  v_target_perms := app.permission_set(p_user_id);
  if not (v_target_perms <@ v_caller_perms) or cardinality(v_target_perms) >= cardinality(v_caller_perms) then
    raise exception 'target_not_below_caller' using errcode = '42501';
  end if;

  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
         updated_at = now()
   where id = p_user_id;
  if not found then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;

  update public.staff_accounts
     set must_change_password = coalesce(p_must_change, true)
   where staff_accounts.user_id = p_user_id;

  update auth.users
     set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                              || jsonb_build_object('must_change_password', coalesce(p_must_change, true))
   where id = p_user_id;

  -- entity_id is uuid (0008). 0191 cast this to text and the reset failed on every call.
  insert into public.audit_log (actor_id, action, entity_type, entity_id, before, after)
  values (v_caller, 'account.password_reset', 'staff_account', p_user_id, null,
          jsonb_build_object('must_change_password', coalesce(p_must_change, true)));

  return query select p_user_id, v_code;
end $$;

revoke all on function app.admin_reset_password(uuid, text, boolean) from public, anon;
grant execute on function app.admin_reset_password(uuid, text, boolean) to authenticated;
