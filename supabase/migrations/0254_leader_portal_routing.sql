-- 0254_leader_portal_routing.sql — a leader signs in to the leader portal, and keeps every screen the job needs.
--
-- The owner's decision of 2026-12-28: «القائد يدخل بوابة القائد، مش بوابة الإدارة». 0177 sent every governing account
-- to 'admin', and its first branch was "a role outside leader, member or parent". The three roles a group's leadership
-- actually holds — `gsl`, `dgsl`, `unit_leader` (0039) — are outside that list, so a unit leader landed in the
-- administrative menu, and a group leader never saw the leader portal at all. Measured on production 2026-12-28: no
-- account holds gsl, dgsl or unit_leader; the four `leader` holders are all test accounts.
--
-- Two facts about how a role reaches a person, which 0177 read only half of:
--   * `user_roles` — the account was given the role directly (the accounts screen, the seed, a test);
--   * `position_definitions.role_code` through a live `leadership_positions` row — the appointment is the grant (0039
--     pointed every post at the role it acts in). A real group leader or unit leader is made by an appointment, not by
--     a row in `user_roles`, so a rule that reads only `user_roles` routes the real people by accident.
--
-- What this migration does:
--   1. `app.account_roles(user)` — the roles an account holds, from both sources, live rows only.
--   2. `app.my_portal()` — the leader portal for the roles that lead (leader, gsl, dgsl, unit_leader); the
--      administrative portal for anything that administers the organisation. An administrative role wins over a
--      leadership one: an account that governs keeps the administrative portal.
--   3. `app.portal_access()` — the home portal and the areas the account may enter, in one answer. A group leader's
--      home is the leader portal, and the organisation's own screens (structure, membership, finance) are still their
--      work; a unit leader's are not. Routing alone would have closed every governance screen the group leader holds,
--      which is a function removed by a routing change — the one thing the brief forbids.
-- The deprecated `leader` role is left exactly as it was, and that is a measured decision rather than an omission:
-- copying `unit_leader`'s grants into it widened it past three deliberate refusals — the harness refuses a `leader` who
-- issues certificates, approves a badge, or reads another unit's calendar, and all three turned green the moment the
-- grants were copied (`db/scripts/verify-schema.mjs`, 2026-12-28). The role carries no post and no real person holds
-- it; retiring it is a separate decision, with its four test accounts moved to `unit_leader`.
--
-- Idempotent: `create or replace` throughout, grants with `on conflict do nothing`.

-- ---------------------------------------------------------------- 1. the roles an account holds

create or replace function app.account_roles(p_user uuid)
returns text[]
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select coalesce(array_agg(distinct r), '{}')
    from (
      select ur.role_code as r
        from user_roles ur
       where ur.user_id = p_user
         and (ur.expires_on is null or ur.expires_on >= current_date)
      union
      -- The post an appointment points at. A live appointment is one that has started, has not ended by date, and was
      -- not revoked (0042 added `ended_at` for the revocation).
      select pd.role_code
        from leadership_positions lp
        join position_definitions pd on pd.id = lp.position_definition_id
       where lp.user_id = p_user
         and lp.ended_at is null
         and lp.starts_on <= current_date
         and (lp.ends_on is null or lp.ends_on >= current_date)
         and pd.role_code is not null
    ) t
$$;

revoke all on function app.account_roles(uuid) from public;

comment on function app.account_roles(uuid) is
  'Every role an account holds: from user_roles and from the post a live appointment points at (0254).';

-- ---------------------------------------------------------------- 2. the portal the account belongs in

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

  v_roles := app.account_roles(v_user);

  -- Anything that administers the organisation keeps the administrative portal: a role outside the four leadership
  -- roles and the three personal ones, a live delegation, or a live allow override.
  if exists (select 1 from unnest(v_roles) r where r not in ('leader', 'gsl', 'dgsl', 'unit_leader', 'member', 'parent'))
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

  -- The people who lead: a unit's leader, a deputy, or the group's own leader.
  if v_roles && array['leader', 'gsl', 'dgsl', 'unit_leader'] then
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
  'The portal this account belongs in: admin, leader, member, parent, or null. A leadership role or post is the leader '
  'portal; an administrative one keeps the administrative portal (0177, 0254).';

-- ---------------------------------------------------------------- 3. the home portal and the areas it may enter

create or replace function app.portal_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_roles text[];
  v_home text;
  v_governs boolean;
  v_leads boolean;
  v_areas text[];
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  v_roles := app.account_roles(v_user);

  -- The organisation's authority: an administrative role, or the group leader's own post. A unit leader governs a
  -- unit, not the organisation, so the administrative area is not theirs.
  v_governs := exists (select 1 from unnest(v_roles) r where r not in ('leader', 'gsl', 'dgsl', 'unit_leader', 'member', 'parent'))
            or 'gsl' = any(v_roles)
            or 'dgsl' = any(v_roles)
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
            );

  v_leads := v_roles && array['leader', 'gsl', 'dgsl', 'unit_leader'];

  v_home := app.my_portal();

  v_areas := array[]::text[];
  if v_home is not null then
    v_areas := v_areas || v_home;
  end if;
  if v_governs then
    v_areas := v_areas || array['admin'];
  end if;
  -- An administrator may look at a leader's screens; the leader area's own doors still refuse what the account does
  -- not hold, and hiding the area from an administrator is a function removed for no reason.
  if v_leads or v_governs then
    v_areas := v_areas || array['leader'];
  end if;
  if 'member' = any(v_roles) or exists (select 1 from members m where m.user_id = v_user) then
    v_areas := v_areas || array['member'];
  end if;
  if 'parent' = any(v_roles) or exists (select 1 from guardians g where g.user_id = v_user) then
    v_areas := v_areas || array['parent'];
  end if;

  return jsonb_build_object(
    'home', v_home,
    'areas', to_jsonb((select array_agg(distinct a) from unnest(v_areas) a))
  );
end $$;

revoke all on function app.portal_access() from public;
grant execute on function app.portal_access() to authenticated;

create or replace function public.portal_access()
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.portal_access()
$$;

revoke all on function public.portal_access() from public, anon;
grant execute on function public.portal_access() to authenticated;

comment on function app.portal_access() is
  'The home portal and every area the account may enter, from the roles and posts it holds (0254).';
