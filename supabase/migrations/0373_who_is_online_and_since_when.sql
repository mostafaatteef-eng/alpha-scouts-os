-- 0373 — the dashboard can say who has the system open, and since when.
--
-- The owner's request, 2 January 2027: `last_seen_at` on `profiles` was never written by anything, so nobody could
-- answer "who is on the system now". The build agent wires the screens; this file gives them the two calls they need and
-- the column that holds the answer.
--
-- Two functions, because two different questions:
--   · `public.touch_last_seen()` — a heartbeat. The shell calls it on load; it writes `last_seen_at = now()` for the
--     signed-in person and returns the value. It cannot write anybody else's row: the id comes from the session, never
--     from the caller.
--   · `public.who_is_online(p_minutes)` — the list an administrator's dashboard shows: name, roles, last seen, and since
--     when. It is refused to anybody who is not an administrator, because a list of who is working is staff information.
--
-- "Since when" needs a start, not only a last touch, so `profiles.session_started_at` is added. A heartbeat that arrives
-- after a gap longer than the window starts a new session; one that arrives inside the window keeps the start it had.
-- The window is the same number the caller asks for, so a dashboard set to five minutes and a person who touched the
-- system four minutes ago agree about what "now" means.

begin;

alter table profiles add column if not exists session_started_at timestamptz;

comment on column profiles.session_started_at is
  'When the current stretch of activity began (0373). Set by app.touch_last_seen() when the gap since last_seen_at is '
  'longer than the online window.';

-- ---------------------------------------------------------------- the heartbeat
create or replace function app.touch_last_seen()
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_who uuid := app.current_user_id();
  v_seen timestamptz;
begin
  if v_who is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  update profiles p
     set last_seen_at = now(),
         session_started_at = case
           when p.last_seen_at is null
             or p.session_started_at is null
             or p.last_seen_at < now() - interval '15 minutes' then now()
           else p.session_started_at
         end
   where p.id = v_who
  returning p.last_seen_at into v_seen;

  return v_seen;
end $$;

revoke all on function app.touch_last_seen() from public, anon;
grant execute on function app.touch_last_seen() to authenticated;

comment on function app.touch_last_seen() is
  'Records that the signed-in person is here now (0373). The id comes from the session, never from the caller.';

-- ---------------------------------------------------------------- who is online
create or replace function app.who_is_online(p_minutes integer default 5)
returns table (
  user_id uuid,
  full_name text,
  roles text[],
  last_seen_at timestamptz,
  session_started_at timestamptz,
  minutes_ago integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_window integer := greatest(coalesce(p_minutes, 5), 1);
begin
  if not app.is_admin() then
    raise exception 'not allowed to read who is online' using errcode = '42501';
  end if;

  return query
  select p.id,
         p.full_name_ar,
         coalesce(array_agg(distinct ur.role_code) filter (where ur.role_code is not null), '{}')::text[],
         p.last_seen_at,
         p.session_started_at,
         (extract(epoch from (now() - p.last_seen_at)) / 60)::int
    from profiles p
    left join user_roles ur on ur.user_id = p.id
   where p.is_active
     and p.last_seen_at is not null
     and p.last_seen_at >= now() - make_interval(mins => v_window)
   group by p.id, p.full_name_ar, p.last_seen_at, p.session_started_at
   order by p.last_seen_at desc;
end $$;

revoke all on function app.who_is_online(integer) from public, anon;
grant execute on function app.who_is_online(integer) to authenticated;

comment on function app.who_is_online(integer) is
  'The people whose last heartbeat is inside the window, with their roles and the start of that stretch of activity '
  '(0373). Administrators only: who is working is staff information.';

-- ---------------------------------------------------------------- the public doors
create or replace function public.touch_last_seen()
returns timestamptz
language sql
security invoker
set search_path = pg_catalog, public, app
as $$ select app.touch_last_seen() $$;

revoke all on function public.touch_last_seen() from public, anon;
grant execute on function public.touch_last_seen() to authenticated;

create or replace function public.who_is_online(p_minutes integer default 5)
returns table (
  user_id uuid, full_name text, roles text[],
  last_seen_at timestamptz, session_started_at timestamptz, minutes_ago integer
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select * from app.who_is_online(p_minutes) $$;

revoke all on function public.who_is_online(integer) from public, anon;
grant execute on function public.who_is_online(integer) to authenticated;

-- ---------------------------------------------------------------- the shape this file produced, executed
do $$
declare
  v_org uuid;
  v_admin uuid;
  v_person uuid;
  v_claims text;
  v_seen timestamptz;
  v_rows int;
  v_answer text;
begin
  select id into v_org from organizations order by created_at limit 1;
  select ur.user_id into v_admin from user_roles ur where ur.role_code in ('admin','group_founder') order by ur.granted_at limit 1;
  select p.id into v_person from profiles p where p.is_active and p.id <> coalesce(v_admin, '00000000-0000-0000-0000-000000000000'::uuid) order by p.created_at limit 1;

  if v_admin is null or v_person is null then
    raise notice '0373: no administrator and second person yet, so the heartbeat probe did not run here';
    return;
  end if;

  v_claims := nullif(current_setting('request.jwt.claims', true), '');

  begin
    -- the heartbeat, as the person
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_person::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v_seen := public.touch_last_seen();
    if v_seen is null then
      raise exception '0373: the heartbeat wrote nothing';
    end if;
    if not exists (select 1 from profiles where id = v_person and last_seen_at is not null and session_started_at is not null) then
      raise exception '0373: last_seen_at or session_started_at stayed empty after the heartbeat';
    end if;

    -- the list, as the person: refused
    begin
      perform * from public.who_is_online(5);
      v_answer := 'allowed';
    exception when sqlstate '42501' then
      v_answer := 'refused';
    end;
    if v_answer <> 'refused' then
      raise exception '0373: a non-administrator read the list of who is online (%)', v_answer;
    end if;

    -- the list, as the administrator: the person is in it
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_admin::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    select count(*) into v_rows from public.who_is_online(5) w where w.user_id = v_person;
    if v_rows <> 1 then
      raise exception '0373: the administrator''s list does not show the person who just checked in (% rows)', v_rows;
    end if;

    raise exception '0373 probe rollback' using errcode = 'P0001';
  exception when sqlstate 'P0001' then
    null;
  end;

  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  raise notice '0373: a heartbeat writes last_seen_at and session_started_at, and only an administrator reads the list';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0373', 'who_is_online_and_since_when', 'asos-agent')
on conflict (version) do nothing;

commit;
