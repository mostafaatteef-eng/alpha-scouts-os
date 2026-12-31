-- 0330_every_staff_role_has_an_account_row.sql — a role that lets somebody in must come with the row that identifies them.
--
-- The gap this closes was found on production: the owner's own account held `config_admin` and had no `staff_accounts`
-- row, so the sign-in path (`resolve_code_login`) had nothing to resolve — the account existed in `auth.users` and could
-- not be reached by the login code the product hands out. It was repaired by hand at the time; this file makes the rule
-- hold by itself.
--
-- What counts as a staff role: every role except `member` and `parent`. A member's account is a scout's own account and
-- a parent's account is a guardian's; both are created by their own activation path and are not staff accounts.
--
-- What the trigger does NOT do: it never creates an account row for a role that was granted before this file ran. A
-- missing row on an old grant is a decision somebody made (an account removed, a role left behind), and quietly
-- resurrecting an account for it would undo that decision. The check in `verify-schema` reports those instead, so the
-- next one is seen rather than papered over.
--
-- The row it creates carries a generated login code and `must_change_password`: an account that appears because a role
-- was granted has no password yet, and the first thing its holder does is choose one.

create or replace function app.ensure_staff_account()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_name text;
  v_code text;
  v_try int := 0;
begin
  if new.role_code in ('member', 'parent') then
    return new;
  end if;
  if exists (select 1 from staff_accounts s where s.user_id = new.user_id) then
    return new;
  end if;

  select coalesce(nullif(btrim(p.full_name_ar), ''), nullif(btrim(p.full_name_en), ''))
    into v_name
    from profiles p
   where p.id = new.user_id;

  loop
    v_code := app.generate_login_code('L');
    exit when not exists (select 1 from staff_accounts s where s.login_code = v_code);
    v_try := v_try + 1;
    if v_try > 8 then
      raise exception 'code_generation_failed' using errcode = '55000';
    end if;
  end loop;

  insert into staff_accounts (user_id, full_name, phone, login_code, must_change_password, created_by)
  values (new.user_id, coalesce(v_name, 'حساب'), null, v_code, true, app.current_user_id());

  return new;
end $$;

drop trigger if exists user_roles_ensure_staff_account on user_roles;
create trigger user_roles_ensure_staff_account
  after insert or update of role_code on user_roles
  for each row execute function app.ensure_staff_account();

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0330', 'every_staff_role_has_an_account_row', 'asos-agent')
on conflict (version) do nothing;
