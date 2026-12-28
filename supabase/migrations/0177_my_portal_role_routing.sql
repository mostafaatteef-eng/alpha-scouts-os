-- 0177_my_portal_role_routing.sql
--
-- The login gate worked but sent everyone to the administrative shell. Measured on production (build 1798432501447):
-- an account the accounts screen had just created with the role «عضو» signed in and landed on `#/admin`, and
-- `app.my_portal()` answered `'admin'` for it.
--
-- 0163 removed the "default to admin" hole by deriving the portal from the authority the account holds, and it
-- counted *any* row in `user_roles` as administrative authority. That was right for a leader and wrong for a scout:
-- a `member` role is not authority over anyone, and neither is a guardian's. The product has four portals
-- (`/admin`, `/leader`, `/member`, `/parent`), and the answer has to name the one the account actually belongs in.
--
-- The rule now, in this order:
--   * an administrative role (anything that is not leader, member or parent), a leadership appointment, a live
--     delegation or a live permission override  -> 'admin'
--   * a `leader` role                                                                  -> 'leader'
--   * a `parent` role, or a guardian row linking the account to children                -> 'parent'
--   * a member row, or a `member` role                                                 -> 'member'
--   * nothing at all                                                                   -> null
--
-- A `member` role without a member row is a contradiction this function does not paper over: it answers 'member', and
-- the member portal then refuses its reads honestly (measured: «مش مسموح لك تشوف الترقي»). Members are not staff;
-- the accounts screen is for the people who run the organisation. That belongs in the form, not in a routing guess.

create or replace function app.my_portal() returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_roles text[];
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(array_agg(ur.role_code), '{}')
    into v_roles
    from user_roles ur
   where ur.user_id = v_user;

  -- Anything that governs: a role outside the three personal portals, an appointment, a delegation, an override.
  if exists (select 1 from unnest(v_roles) r where r not in ('leader', 'member', 'parent'))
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
     ) then
    return 'admin';
  end if;

  if 'leader' = any(v_roles) then
    return 'leader';
  end if;

  if 'parent' = any(v_roles) or exists (select 1 from guardians g where g.user_id = v_user) then
    return 'parent';
  end if;

  if 'member' = any(v_roles) or exists (select 1 from members m where m.user_id = v_user) then
    return 'member';
  end if;

  return null;
end $$;

revoke all on function app.my_portal() from public;
grant execute on function app.my_portal() to authenticated;

comment on function app.my_portal() is
  'The portal this account belongs in, from the role and links it holds: admin, leader, member, parent, or null (0177).';
