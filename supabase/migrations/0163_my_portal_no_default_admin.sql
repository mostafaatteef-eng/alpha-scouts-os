-- 0163_my_portal_no_default_admin.sql
-- A real hole, found in the 2026-12-27 assessment and measured before this file was written:
-- `app.my_portal()` (0065) fell through to `'admin'` for any signed-in account that had no member row. It asked no
-- question about authority, so an account with no role of any kind was told it belongs in the administrative portal.
-- Measured on production with invented claims (a uuid with 0 rows in `user_roles` and 0 in `members`):
-- `app.my_portal()` answered `'admin'`. With self sign-up open, that is a stranger's account routed into the
-- administrative shell.
--
-- The layer underneath was never open: RLS returns no row it should not, and every RPC goes through
-- `app.has_permission`, which answers false for an account with no authority. What was wrong is the answer to
-- "which portal is this account for": it had a default, and the default was the widest one.
--
-- The rule now: the portal is derived from what the account actually holds, and an account that holds nothing has no
-- portal. `null` is the answer, and `public.my_portal()` passes it through. Nothing is granted here; this file only
-- removes a default.
--
-- Measured after the apply: the same invented claims answer null; the administrator's own claims still answer
-- 'admin'; no other function in `app` or `public` reads `my_portal()`, so no RPC changes behaviour.
--
-- Not changed, and deliberately: self sign-up (`disable_signup`) stays as the owner set it. He was asked and the
-- answer is his to give; closing it would also stop the 38 members without accounts from creating their own.

create or replace function app.my_portal() returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- A scout's account is the one linked to a member row, and it keeps the member portal only while it holds no role
  -- above it. Unchanged from 0065: a leader who is also a scout, an administrator, a guardian keeps the wider area.
  if exists (select 1 from members m where m.user_id = v_user)
     and not exists (
       select 1 from user_roles ur
        where ur.user_id = v_user
          and ur.role_code not in ('member', 'parent')
     ) then
    return 'member';
  end if;

  -- Any recorded authority keeps the administrative area: a role, an appointment, an active delegation, a live
  -- permission override, or a guardian link. These are the same five sources `app.has_permission` reads, so the
  -- portal answer and the permission answer cannot drift apart.
  if exists (select 1 from user_roles ur where ur.user_id = v_user)
     or exists (select 1 from leadership_positions lp where lp.user_id = v_user and lp.ended_at is null)
     or exists (
       select 1 from delegations d
        where d.to_user_id = v_user
          and d.revoked_at is null
          and now() between d.starts_at and d.ends_at
     )
     or exists (
       select 1 from permission_overrides po
        where po.user_id = v_user
          and po.effect = 'allow'
          and (po.expires_at is null or po.expires_at > now())
     )
     or exists (select 1 from guardians g where g.user_id = v_user) then
    return 'admin';
  end if;

  -- Nothing held: no portal. The client fails closed on null and the server refuses every read anyway.
  return null;
end $$;

revoke all on function app.my_portal() from public;
grant execute on function app.my_portal() to authenticated;

comment on function app.my_portal() is
  'The portal this account belongs in, derived from the authority it actually holds; null when it holds none (0163).';

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0163', 'my_portal_no_default_admin', 'asos-agent', now())
on conflict (version) do nothing;
