-- A leader is two rows that only mean anything together: an account with a profile, and the post that gives that
-- profile its authority.
--
-- `admin_create_account` (0168) writes the first. `create_appointment` writes the second. Nothing wrote both, so a
-- screen that adds a leader had to make two calls, and a refusal or a dropped connection between them left an account
-- that can sign in and do nothing — the half-state the permission model is built to avoid. The owner's answer was one
-- screen and one submit (2027-01-02), so the database gets one function.
--
-- This is not a new permission and it does not widen one: it calls the two existing routines, so every check they make
-- still decides — the roles permission, the twelve-character password, a phone already taken, a post with no role, an
-- archived scope, a post that already has a holder, a post carrying more than the appointer holds, appointing yourself.
-- A function body is one transaction, so either both rows exist or neither does.
--
-- A scout is not created here. A member row comes from `members_save` and gets its account from activation, not from
-- this door (0265).

begin;

create or replace function app.create_leader_with_post(
  p_full_name text,
  p_role text,
  p_password text,
  p_phone text,
  p_scope_type text,
  p_scope_id uuid,
  p_position_code text,
  p_post_scope_type text,
  p_post_scope_id uuid,
  p_starts_on date,
  p_ends_on date default null,
  p_reason text default null
)
returns table (user_id uuid, login_code text, login_email text, appointment_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_user uuid;
  v_code text;
  v_email text;
  v_appointment uuid;
begin
  select a.user_id, a.login_code, a.login_email
    into v_user, v_code, v_email
    from app.admin_create_account(p_full_name, p_role, p_password, p_phone, p_scope_type, p_scope_id) a;

  v_appointment := app.create_appointment(
    v_user,
    p_position_code,
    p_post_scope_type::app.scope_type,
    p_post_scope_id,
    p_starts_on,
    p_ends_on,
    p_reason
  );

  perform app.audit_write(
    'account.leader_created_with_post',
    'staff_accounts',
    v_user,
    'create',
    'success',
    jsonb_build_object(
      'position_code', p_position_code,
      'scope_type', p_post_scope_type,
      'scope_id', p_post_scope_id,
      'appointment_id', v_appointment
    ),
    'internal'
  );

  return query select v_user, v_code, v_email, v_appointment;
end $$;

revoke all on function app.create_leader_with_post(text, text, text, text, text, uuid, text, text, uuid, date, date, text) from public;
grant execute on function app.create_leader_with_post(text, text, text, text, text, uuid, text, text, uuid, date, date, text) to authenticated;

create or replace function public.create_leader_with_post(
  p_full_name text,
  p_role text,
  p_password text,
  p_phone text,
  p_scope_type text,
  p_scope_id uuid,
  p_position_code text,
  p_post_scope_type text,
  p_post_scope_id uuid,
  p_starts_on date,
  p_ends_on date default null,
  p_reason text default null
)
returns table (user_id uuid, login_code text, login_email text, appointment_id uuid)
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select * from app.create_leader_with_post(
    p_full_name, p_role, p_password, p_phone, p_scope_type, p_scope_id,
    p_position_code, p_post_scope_type, p_post_scope_id, p_starts_on, p_ends_on, p_reason
  )
$$;

revoke all on function public.create_leader_with_post(text, text, text, text, text, uuid, text, text, uuid, date, date, text) from public;
grant execute on function public.create_leader_with_post(text, text, text, text, text, uuid, text, text, uuid, date, date, text) to authenticated;

comment on function app.create_leader_with_post(text, text, text, text, text, uuid, text, text, uuid, date, date, text) is
  'One submit from the add screen: the account (admin_create_account) and the post (create_appointment) in one transaction.';

do $do$
begin
  if to_regprocedure('app.create_leader_with_post(text,text,text,text,text,uuid,text,text,uuid,date,date,text)') is null then
    raise exception '0409: the leader function was not created';
  end if;
  if to_regprocedure('public.create_leader_with_post(text,text,text,text,text,uuid,text,text,uuid,date,date,text)') is null then
    raise exception '0409: the wrapper the screen calls was not created';
  end if;
  raise notice '0409: one submit writes the account and the post';
end $do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0409', 'a_leader_is_created_with_his_post')
on conflict (version) do nothing;

commit;
