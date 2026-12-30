-- 0317_a_guardian_can_sign_in_with_his_phone.sql — the guardian has an account and no door.
--
-- Measured on production on 2026-12-30 while walking the guardian portal:
--   * `activation-activate` creates the guardian's auth user, profile, account, `guardians.user_id` and the `parent`
--     role — the guardian branch of that function was already written and correct;
--   * `/activate` posted only `membership_number`, and the function only takes the guardian branch when
--     `guardian_phone` is present, so a guardian's code was answered as a wrong membership number (the client half is
--     fixed in the same commit, in `src/core/activation/index.ts`);
--   * the sign-in door then resolves the identifier with this function, which knew members by `scout_code` and staff
--     by `login_code` — and nothing else. So even a guardian who had activated had no way to sign in.
--
-- This adds the third branch: a guardian, by the phone he typed. Same strictness as the other two — one lookup, no
-- count, no distinction between "no such guardian" and "not activated yet": both return null, which the caller turns
-- into the same refusal it gives every other wrong identifier.
--
-- `app.normalize_phone` (0168) is where phones are normalised; `guardians.phone` has been written in more than one
-- form (`+20…` by the screen, bare digits by imports), so both sides are normalised. The table is small enough that
-- the comparison costs nothing.
--
-- The members and staff branches are copied unchanged from 0309.

begin;

create or replace function app.resolve_membership_login(p_code text, p_ip inet default null)
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid;
  v_phone text;
begin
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

  if v_user is not null then
    return v_user;
  end if;

  -- A guardian (0317). He has no membership number: his phone is the identifier, and only after he has activated,
  -- which is what `g.user_id is not null` together with an active account says.
  v_phone := app.normalize_phone(p_code);
  if v_phone is not null then
    select g.user_id into v_user
    from guardians g
    join accounts a on a.user_id = g.user_id
    where (g.phone = v_phone or app.normalize_phone(g.phone) = v_phone)
      and g.user_id is not null
      and a.status = 'active'
    limit 1;
  end if;

  return v_user;
end $$;

revoke all on function app.resolve_membership_login(text, inet) from public, anon, authenticated;
grant execute on function app.resolve_membership_login(text, inet) to service_role;

-- What this file produced: the function carries the guardian branch, keeps the members and staff branches, and stays
-- service_role only. This asserts the shape of what was written, nothing about production's rows.
do $do$
declare
  v_src text;
begin
  select prosrc into v_src
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'resolve_membership_login';

  if v_src is null then
    raise exception '0317: app.resolve_membership_login is missing';
  end if;
  if v_src not ilike '%guardians%' or v_src not ilike '%normalize_phone%' then
    raise exception '0317: the guardian branch was not written into the function';
  end if;
  if v_src not ilike '%scout_code%' or v_src not ilike '%staff_accounts%' then
    raise exception '0317: a branch that existed before this file is gone';
  end if;

  if has_function_privilege('authenticated', 'app.resolve_membership_login(text, inet)', 'execute') then
    raise exception '0317: authenticated can execute the login resolver';
  end if;
  if has_function_privilege('anon', 'app.resolve_membership_login(text, inet)', 'execute') then
    raise exception '0317: anon can execute the login resolver';
  end if;
  if not has_function_privilege('service_role', 'app.resolve_membership_login(text, inet)', 'execute') then
    raise exception '0317: service_role lost the resolver';
  end if;
end $do$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0317', 'a_guardian_can_sign_in_with_his_phone', 'asos-agent', now())
on conflict (version) do nothing;

commit;
