-- 0081_programme_portal.sql — the scout's own progression, and the area in `my_capabilities`.
--
-- The member portal already shows four badges derived from attendance, approved service hours and activity
-- registrations (`app.my_badges`, 0065). Those stay exactly as they are: they are the product's own indicators, the
-- owner asked for them to stay, and nothing here changes a line of them.
--
-- What this migration adds is the **official** record beside them: the rank the curriculum puts the scout in, what the
-- next rank still asks for, and the hobby badges of the scout's own stage. It is a second section, not a replacement,
-- and the two never share a number: one is derived from attendance and hours, the other is the curriculum's.
--
-- Like the rest of the portal, no function here takes a member id. The only person these can answer about is the
-- caller, so a screen cannot ask about somebody else even by mistake.

create or replace function app.my_programme()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_member uuid;
  v_org uuid;
  v_state jsonb;
  v_level smallint;
  v_badges jsonb;
  v_tracks jsonb;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select m.id, m.organization_id into v_member, v_org
    from members m where m.user_id = v_user order by m.created_at limit 1;
  if v_member is null then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  v_state := app.programme_state(v_member);
  v_level := (v_state ->> 'level')::smallint;

  -- The stage's badges, each with whether this scout has it. The requirement lines are not sent: the member's page
  -- shows what is earned and what is open, and a leader reads the conditions on the leader's screen. Badges still
  -- under review are not offered to a scout as something to earn, so they are not sent either.
  v_badges := coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id, 'code', b.code, 'name_ar', b.name_ar, 'page', b.source_page,
             'earned', exists (select 1 from member_badges mb
                                where mb.member_id = v_member and mb.badge_id = b.id and mb.status = 'approved'),
             'awarded_on', (select to_char((mb.awarded_at at time zone 'Africa/Cairo')::date, 'YYYY-MM-DD')
                              from member_badges mb
                             where mb.member_id = v_member and mb.badge_id = b.id and mb.status = 'approved'
                             limit 1))
           order by b.sort_order, b.code)
      from badges b
     where b.programme_level = v_level
       and b.organization_id = v_org
       and b.review_state = 'verified'), '[]'::jsonb);

  -- The rovers' three tracks. Empty for every other stage: the source gives them to the rovers only.
  v_tracks := coalesce((
    select jsonb_agg(jsonb_build_object('code', t.code, 'name_ar', t.name_ar) order by t.sort_order)
      from programme_tracks t
     where t.organization_id = v_org and t.programme_level = v_level), '[]'::jsonb);

  return v_state || jsonb_build_object(
    'badges', v_badges,
    -- The count the stage itself states, where it states one (rovers: 9 across the whole stage).
    'stage_badges_min', (v_state -> 'ladder' ->> 'min_badges_per_stage')::smallint,
    'tracks', v_tracks);
end $$;

revoke all on function app.my_programme() from public;
grant execute on function app.my_programme() to authenticated;

create or replace function public.my_programme()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.my_programme()
$$;

revoke all on function public.my_programme() from public, anon;
grant execute on function public.my_programme() to authenticated;

-- ---------------------------------------------------------------- the area, in the one answer the shell reads
--
-- `progression` is the area, not the permission code: the navigation, the area tabs and the screen's own gate all read
-- this one answer, so a menu entry and the screen behind it cannot disagree. Two codes open the area — reading the
-- programme and managing it — and both are named here, because a leader who may only look must still find the screen.
--
-- This **extends** the answer rather than replacing it. `my_capabilities` is a function several migrations have
-- rewritten, and 0077 takes a key out of it (the enrolment queue leaves the product). A full replacement written
-- today would put that key back — the same failure the project already wrote a rule about: a bundle carrying a copy of
-- a shared thing silently reverts whatever changed after the copy was taken. So the existing body is kept, under its
-- own name, and this migration adds one key to whatever it returns.

-- The rename is guarded so a second run is a no-op instead of an error, the same shape 0085 uses for the door.
do $$
begin
  if to_regprocedure('app.my_capabilities_areas()') is null then
    alter function app.my_capabilities() rename to my_capabilities_areas;
  end if;
end $$;
revoke all on function app.my_capabilities_areas() from public, anon, authenticated;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.my_capabilities_areas() || jsonb_build_object(
    'progression', (app.is_admin() or app.has_permission('progression.view', null)
                                  or app.has_permission('progression.manage', null)))
$$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;
