-- 0353 — the guardian answers the camp consent himself.
--
-- Why: the camp screen has a guardian-consent section per participant, and until now only the administration could
-- write it (`app.camp_consent_record`, 0344, `recorded_channel = 'staff'`). 0319 gave `consents` the vocabulary for a
-- guardian's own answer — `status`, `recorded_by`, `recorded_channel = 'guardian_portal'` — but no door on the guardian
-- side ever used it: `public.my_child_consents()` (0180) reads `guardian_consents`, the table behind the legal consent
-- system the owner withdrew on 28 December (0189), which holds zero rows on production. So the parent portal could say
-- what a child's consent state was and could not let a parent change it.
--
-- What this adds, and only this:
--   * `app.guardian_camp_consents()` — the caller's own children, the camps they are registered on that have not
--     finished, and the answer on file. No argument: there is no member id for this layer to get wrong.
--   * `app.guardian_camp_consent_answer(member, activity, answer)` — writes one `consents` row with
--     `recorded_channel = 'guardian_portal'` and `recorded_by` = the caller, after proving the caller is that child's
--     guardian through `member_guardians` → `guardians.user_id`. An id that is not his child and an id that does not
--     exist get the same refusal.
--   * thin `public` wrappers, because PostgREST exposes `public` only.
--
-- What it deliberately does not do: it does not resurrect the withdrawn consent system. No `consent_texts`, no
-- `guardian_consents`, no registration gate. This is one answer about one camp trip, written to the table the camp
-- screen already reads. The tables 0189 withdrew are left exactly as they are.

begin;

-- ---------------------------------------------------------------- the guardian's read
create or replace function app.guardian_camp_consents()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_rows jsonb;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row order by row ->> 'starts_at', row ->> 'child_name'), '[]'::jsonb)
    into v_rows
    from (
      select jsonb_build_object(
               'member_id', m.id,
               'child_name', btrim(m.first_name_ar || ' ' || m.last_name_ar),
               'scout_code', m.scout_code,
               'activity_id', a.id,
               'activity_title', a.title_ar,
               'starts_at', a.starts_at,
               'ends_at', a.ends_at,
               'location', a.location,
               'cost_minor', a.cost_minor,
               'registration_state', r.state::text,
               'answer', c.status,
               'answered_at', c.granted_at,
               'answered_by_staff', (c.recorded_channel = 'staff')
             ) as row
        from member_guardians mg
        join guardians g on g.id = mg.guardian_id and g.user_id = v_user
        join members m on m.id = mg.member_id
        join activity_registrations r on r.member_id = m.id and r.state <> 'cancelled'
        join activities a on a.id = r.activity_id and a.kind = 'camp'
        left join consents c on c.member_id = m.id and c.activity_id = a.id and c.kind = 'camp'
       -- A camp that has finished is history: a parent cannot answer for a trip that already happened, and showing
       -- it would only invite an answer that changes nothing.
       where a.status in ('approved', 'open')
         and (a.ends_at is null or a.ends_at >= now())
    ) rows;

  return v_rows;
end $$;

comment on function app.guardian_camp_consents() is
  'The signed-in guardian''s own children and the camps they are registered on that have not finished, with the consent answer on file (0353). No argument on purpose: no member id to pass and none to get wrong.';

-- ---------------------------------------------------------------- the guardian's answer
create or replace function app.guardian_camp_consent_answer(p_member uuid, p_activity uuid, p_answer text)
returns text
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_guardian uuid;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_answer is null or p_answer not in ('granted', 'refused') then
    raise exception 'the answer must be granted or refused' using errcode = '22023';
  end if;

  -- The door: this child is linked to the caller's own guardian row. A member id that belongs to another family and
  -- a member id that does not exist fail the same way, so the refusal says nothing about who exists.
  select g.id into v_guardian
    from member_guardians mg
    join guardians g on g.id = mg.guardian_id
   where mg.member_id = p_member and g.user_id = v_user
   order by mg.is_primary desc
   limit 1;
  if v_guardian is null then
    raise exception 'this child is not linked to your account' using errcode = '42501';
  end if;

  -- An answer about a trip the child is not on would be a row nobody can act on.
  if not exists (select 1 from activity_registrations r
                  where r.activity_id = p_activity and r.member_id = p_member and r.state <> 'cancelled') then
    raise exception 'this child is not registered on this camp' using errcode = '23503';
  end if;

  insert into consents (member_id, kind, activity_id, text_version, granted_by_guardian_id, status,
                        recorded_by, recorded_channel, granted_at)
  values (p_member, 'camp', p_activity, 'v1', v_guardian, p_answer, v_user, 'guardian_portal', now())
  on conflict (member_id, kind, activity_id, text_version) do update
    set status = excluded.status,
        granted_by_guardian_id = excluded.granted_by_guardian_id,
        recorded_by = excluded.recorded_by,
        recorded_channel = excluded.recorded_channel,
        granted_at = excluded.granted_at;

  return p_answer;
end $$;

comment on function app.guardian_camp_consent_answer(uuid, uuid, text) is
  'Records the guardian''s own answer for one child on one camp, as recorded_channel = guardian_portal (0353). The caller must be that child''s guardian; the answer is granted or refused and nothing else.';

-- ---------------------------------------------------------------- the public side
create or replace function public.guardian_camp_consents()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select app.guardian_camp_consents() $$;

revoke all on function public.guardian_camp_consents() from public, anon;
grant execute on function public.guardian_camp_consents() to authenticated;

create or replace function public.guardian_camp_consent_answer(p_member uuid, p_activity uuid, p_answer text)
returns text
language sql
volatile
security invoker
set search_path = pg_catalog, public, app
as $$ select app.guardian_camp_consent_answer(p_member, p_activity, p_answer) $$;

revoke all on function public.guardian_camp_consent_answer(uuid, uuid, text) from public, anon;
grant execute on function public.guardian_camp_consent_answer(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------- the shape this file produced
do $$
declare
  v_def text;
begin
  -- Both sides exist, and the app-side ones are the ones that hold the privilege: a security invoker copy would let
  -- the caller's own grants decide, and `consents` grants write to every authenticated user (0009).
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'app' and p.proname = 'guardian_camp_consents' and p.prosecdef) then
    raise exception '0353: app.guardian_camp_consents is missing or is not security definer';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'app' and p.proname = 'guardian_camp_consent_answer' and p.prosecdef) then
    raise exception '0353: app.guardian_camp_consent_answer is missing or is not security definer';
  end if;

  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'guardian_camp_consents') then
    raise exception '0353: the public read wrapper is missing';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'guardian_camp_consent_answer') then
    raise exception '0353: the public answer wrapper is missing';
  end if;

  -- The answer wrapper is executable by a signed-in person and by nobody else.
  if has_function_privilege('anon', 'public.guardian_camp_consents()', 'execute')
     or has_function_privilege('anon', 'public.guardian_camp_consent_answer(uuid, uuid, text)', 'execute') then
    raise exception '0353: anon can execute a guardian function';
  end if;
  if not has_function_privilege('authenticated', 'public.guardian_camp_consent_answer(uuid, uuid, text)', 'execute') then
    raise exception '0353: authenticated cannot execute the answer wrapper';
  end if;

  -- The row this function writes leans on two guarantees 0319 made. If either is gone, the write has no meaning:
  -- a grant without a guardian, or a refusal with nobody behind it.
  if not exists (select 1 from pg_constraint
                  where conname = 'consents_granted_needs_guardian_ck' and conrelid = 'public.consents'::regclass) then
    raise exception '0353: consents_granted_needs_guardian_ck is gone, so a grant could name no guardian';
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'consents_refused_needs_recorder_ck' and conrelid = 'public.consents'::regclass) then
    raise exception '0353: consents_refused_needs_recorder_ck is gone, so a refusal could be anonymous';
  end if;

  -- And the conflict target this function upserts on has to be the unique constraint 0005 created.
  select pg_get_constraintdef(c.oid) into v_def
    from pg_constraint c
   where c.conrelid = 'public.consents'::regclass and c.contype = 'u'
     and pg_get_constraintdef(c.oid) like '%(member_id, kind, activity_id, text_version)%';
  if v_def is null then
    raise exception '0353: the unique key on (member_id, kind, activity_id, text_version) is gone, so the answer cannot be replaced';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0353', 'the_guardian_answers_the_camp_consent')
on conflict (version) do nothing;

commit;
