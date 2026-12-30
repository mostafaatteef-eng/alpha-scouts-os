-- 0316_the_programme_level_helper_leaves_the_client_surface.sql — a helper that answers about any member id stops
-- being callable by a client.
--
-- (Audit patch numbered this 0315; 0315 was already the index migration and is applied, and an applied migration is
-- immutable, so this lands as 0316.)
--
-- `app.member_programme_level(p_member)` computes a member's programme level from the member's birth date and stage.
-- It has no guard of its own: it reads `members where id = p_member` and returns the level, or null when the member
-- does not exist. With no guard, a caller that can reach it can ask about any member id — which answers two things it
-- should not: whether that member exists, and that member's age band.
--
-- Measured against production on 2026-12-30 before writing this:
--   * no public wrapper exists — PostgREST exposes `public` only, and there is no `public.member_programme_level`, so
--     a browser cannot reach it today;
--   * all seven callers are SECURITY DEFINER (award_programme_badge, my_badge_requirements, member_badge_ledger,
--     programme_state, record_journey_step, grant_badge, promote_member_stage), so they execute with the owner's
--     privileges and do not depend on this grant;
--   * the only grant is to `authenticated`.
--
-- So the grant is the whole exposure, and removing it closes the hole without changing any behaviour. A guard inside
-- the function was the other option and is the worse one: it would run for the seven internal callers too, and a
-- helper whose answer depends on who is asking is a different function from the one those callers need.
--
-- No replacement grant: the callers are the owner's own functions, and nothing in the product calls this from a
-- client.

begin;

revoke all on function app.member_programme_level(uuid) from public;
revoke all on function app.member_programme_level(uuid) from anon, authenticated;

comment on function app.member_programme_level(uuid) is
  'Internal helper: a member''s programme level from birth date and stage. Not reachable by a client (0316).';

-- What this file produced: the helper is unreachable from every client role, and nothing that a client can reach was
-- depending on that grant. This asserts the privilege and call-graph shape this file sets, nothing about production's
-- rows.
--
-- Note measured before writing this: `app.programme_state` is already internal-only (authenticated cannot execute it);
-- the member screen reaches it through `public.my_badge_requirements()` -> `app.my_badge_requirements()`, which is
-- SECURITY DEFINER. So the screen's path is the wrappers, and those keep their grants.
do $do$
declare
  v_bad text;
begin
  if has_function_privilege('authenticated', 'app.member_programme_level(uuid)', 'execute') then
    raise exception '0316: authenticated can still execute app.member_programme_level';
  end if;
  if has_function_privilege('anon', 'app.member_programme_level(uuid)', 'execute') then
    raise exception '0316: anon can still execute app.member_programme_level';
  end if;

  -- Every remaining caller must run as its owner, or the revoke would have broken it.
  select string_agg(n.nspname || '.' || p.proname, ', ') into v_bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where p.prosrc ilike '%member_programme_level%'
     and p.proname <> 'member_programme_level'
     and not p.prosecdef;
  if v_bad is not null then
    raise exception '0316: these callers are not SECURITY DEFINER and would lose the helper: %', v_bad;
  end if;

  -- Nothing a client can reach may call it directly.
  select string_agg(p.proname, ', ') into v_bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosrc ilike '%member_programme_level%';
  if v_bad is not null then
    raise exception '0316: a client-reachable function still calls the helper: %', v_bad;
  end if;

  -- The member screen's own path keeps its grants.
  if not has_function_privilege('authenticated', 'app.my_badge_requirements()', 'execute') then
    raise exception '0316: app.my_badge_requirements lost its authenticated grant';
  end if;
  if not has_function_privilege('authenticated', 'public.my_badge_requirements()', 'execute') then
    raise exception '0316: public.my_badge_requirements lost its authenticated grant';
  end if;
  if not has_function_privilege('authenticated', 'public.member_badge_ledger(uuid)', 'execute') then
    raise exception '0316: public.member_badge_ledger lost its authenticated grant';
  end if;
end $do$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0316', 'the_programme_level_helper_leaves_the_client_surface', 'asos-agent', now())
on conflict (version) do nothing;

commit;
