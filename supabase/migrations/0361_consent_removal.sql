-- 0361 — the consent side comes out of the product.
--
-- The owner's decision, in his words: «شيلها خالص» on 28 December 2026 for the digital consent system, and then on
-- 1 January 2027 «الاثنين» when asked whether the camp-trip guardian answer goes with it. So both go: the legal
-- consent system (consent_texts, guardian_consents, consent_requests, consent_withdrawals,
-- consent_verification_codes, consent_settings) and the camp per-participant guardian answer (`consents`, 0005, which
-- 0320 and 0353 read and wrote).
--
-- What that means for the product, stated plainly because a future reader has to be able to see that the gap was
-- chosen and not missed: a camp now runs with no guardian answer recorded anywhere. `docs/decisions/2027-01-01-consent-
-- removed.md` records the recommendation that was made (keep the camp answer) and the owner's answer against it.
--
-- Nothing that has data is dropped blind. 0189 measured the tables on production and copied the only two that hold
-- rows into `consent_texts_archive_20261228` and `consent_settings_archive_20261228`; those two archive tables stay and
-- are the record. Every other table here held zero rows: no member, guardian or activity ever recorded a consent
-- through this system.
--
-- Activity registration stays, and keeps every condition it had: activity open, member active, in scope, in unit, not
-- already registered, waitlist when full. It loses only the consent columns it used to carry.

-- ---------------------------------------------------------------- 1. the columns on kept tables
--
-- `activity_registrations` carried two pointers into the consent system: `consent_id` (0005) and `guardian_consent_id`
-- (0092). Both go before the tables they point at, and both are empty on production.

alter table activity_registrations drop column if exists guardian_consent_id;
alter table activity_registrations drop column if exists consent_id;

-- ---------------------------------------------------------------- 2. the registration, without consent
--
-- Same function as 0092, minus the two consent columns in the write and the consent keys in the audit row and the
-- return. The gate it asks (`app.activity_registration_gate`) has been consent-free since 0189, so nothing else moves.

create or replace function app.activity_register(p_activity uuid, p_member uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_gate jsonb;
  v_state text;
  v_id uuid;
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to register a member for an activity' using errcode = '42501';
  end if;

  select * into v_activity from activities a where a.id = p_activity;
  if not found then
    perform app.save_problem('activity_not_found');
  end if;
  if not app.member_in_scope(p_member) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;

  v_gate := app.activity_registration_gate(p_activity, p_member);
  if not (v_gate ->> 'allowed')::boolean then
    perform app.save_problem(v_gate ->> 'code', v_gate);
  end if;

  v_state := case when (v_gate ->> 'full')::boolean then 'waitlisted' else 'registered' end;

  -- A member who was cancelled before can be registered again: the row is the same member in the same activity,
  -- and a second row would make "who is coming" a question with two answers.
  insert into activity_registrations (activity_id, member_id, state, recorded_via, registered_by, cancelled_reason)
  values (p_activity, p_member, v_state::app.registration_state, v_gate ->> 'recorded_via',
          app.current_user_id(), null)
  on conflict (activity_id, member_id) do update
    set state = excluded.state,
        recorded_via = excluded.recorded_via,
        registered_by = excluded.registered_by,
        registered_at = now(),
        cancelled_reason = null
  returning id into v_id;

  perform app.audit_write('activities.registration', 'activity_registrations', v_id, 'create', 'success',
    jsonb_build_object('organization_id', v_activity.organization_id, 'activity_id', p_activity,
                       'member_id', p_member, 'state', v_state,
                       'recorded_via', v_gate ->> 'recorded_via'),
    'internal');

  return jsonb_build_object(
    'registration_id', v_id,
    'state', v_state,
    'recorded_via', v_gate ->> 'recorded_via'
  );
end $$;

revoke all on function app.activity_register(uuid, uuid) from public;
grant execute on function app.activity_register(uuid, uuid) to authenticated;

comment on function app.activity_register(uuid, uuid) is
  'Registers a member for an activity through app.activity_registration_gate. Since 0361 the row carries no consent: the owner removed the consent system on 2027-01-01.';

-- ---------------------------------------------------------------- 3. the roster, without the consent column
--
-- The return type loses one column, so the function is dropped and rebuilt rather than replaced. Everything else is
-- 0344's version unchanged: the scope guard, the unit filter, the ordering, the gate's own answer per member.

drop function if exists public.activity_roster(uuid);
drop function if exists app.activity_roster(uuid);

create function app.activity_roster(p_activity uuid)
returns table (
  member_id uuid, scout_code text, first_name_ar text, last_name_ar text,
  unit_name_ar text, stage_name_ar text,
  registration_state text, registered_at timestamptz, recorded_via text,
  allowed boolean, blocked_code text,
  total_count integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)
          or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to read an activity roster' using errcode = '42501';
  end if;
  -- 0344: the activity's unit must sit inside the caller's own scope; the id is not a key to any unit.
  perform app.require_activity_scope(p_activity, array['activities.view', 'activities.update']);

  select * into v_activity from activities a where a.id = p_activity;
  if not found then
    raise exception 'activity_not_found' using errcode = '22023';
  end if;

  return query
    select m.id, m.scout_code, m.first_name_ar, m.last_name_ar, u.name_ar, s.name_ar,
           r.state::text, r.registered_at, r.recorded_via,
           coalesce((g.j ->> 'allowed')::boolean, false),
           g.j ->> 'code',
           count(*) over ()::int
      from members m
      join units u on u.id = m.unit_id
      join scout_stages s on s.id = m.stage_id
      left join activity_registrations r on r.activity_id = p_activity and r.member_id = m.id
      cross join lateral (select app.activity_registration_gate(p_activity, m.id) as j) g
     where m.organization_id = v_activity.organization_id
       and m.status = 'active'
       and app.member_in_scope(m.id)
       -- The unit's own members first; an activity without a unit is the whole group's.
       and (v_activity.unit_id is null or m.unit_id = v_activity.unit_id)
     order by
       case when r.state in ('registered', 'waitlisted', 'attended') then 0 else 1 end,
       m.last_name_ar, m.first_name_ar;
end $$;

revoke all on function app.activity_roster(uuid) from public;
grant execute on function app.activity_roster(uuid) to authenticated;

create function public.activity_roster(p_activity uuid)
returns table (
  member_id uuid, scout_code text, first_name_ar text, last_name_ar text,
  unit_name_ar text, stage_name_ar text,
  registration_state text, registered_at timestamptz, recorded_via text,
  allowed boolean, blocked_code text,
  total_count integer
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.activity_roster(p_activity) $$;

revoke all on function public.activity_roster(uuid) from public, anon;
grant execute on function public.activity_roster(uuid) to authenticated;

-- ---------------------------------------------------------------- 4. the functions that only served consent
--
-- Named, not pattern-matched: a `like 'consent%'` would one day take a function that only shares the word. Both
-- schemas, every signature, because these functions were re-declared with different arguments across 0090–0353.

-- The immutability triggers point at functions this file drops, and a trigger is an object that depends on its
-- function: Postgres refuses the drop until the trigger is gone. Named here rather than `cascade`, so a dependency
-- nobody expected stops the migration instead of disappearing with it.
drop trigger if exists consent_texts_immutable on consent_texts;
drop trigger if exists guardian_consents_immutable on guardian_consents;

do $$
declare
  v_names text[] := array[
    'consent_apply', 'consent_code_check', 'consent_code_issue', 'consent_history', 'consent_open',
    'consent_record', 'consent_register', 'consent_request_create', 'consent_request_match',
    'consent_request_resolve', 'consent_satisfies', 'consent_settings', 'consent_settings_save',
    'consent_state', 'consent_state_code', 'consent_structure_missing', 'consent_submit',
    'consent_summary', 'consent_text_current', 'consent_text_immutable', 'consent_text_publish',
    'consent_text_seed', 'consent_text_versions', 'consent_withdraw', 'consent_withdraw_public',
    'guardian_consent_immutable', 'bulk_record_consent', 'my_child_consents', 'my_consent_state',
    'guardian_camp_consents', 'guardian_camp_consent_answer', 'camp_consents', 'camp_consent_record'
  ];
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('app', 'public')
       and p.proname = any (v_names)
  loop
    execute format('drop function %s', r.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------- 5. the tables
--
-- Dependency order: the codes point at the requests, the withdrawals and the consents point at the texts and the
-- members, the requests point at the texts. `consents` (0005) is last because two of its own children are gone by then.
-- The two archive tables from 0189 are not in this list and stay.

drop table if exists consent_verification_codes;
drop table if exists consent_withdrawals;
drop table if exists consent_requests;
drop table if exists guardian_consents;
drop table if exists consent_settings;
drop table if exists consent_texts;
drop table if exists consents;

drop type if exists app.consent_kind;

-- ---------------------------------------------------------------- 6. the gate on this migration
--
-- A drop that half-landed would leave a screen calling a function that is gone, or a function reading a table that is
-- gone, and neither shows up as a failed statement. These assertions are the proof that this file did what it says.

do $$
declare
  v_left text;
  v_n int;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v_left
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
     and c.relname in ('consents', 'guardian_consents', 'consent_texts', 'consent_settings',
                       'consent_requests', 'consent_withdrawals', 'consent_verification_codes');
  if v_left is not null then
    raise exception 'consent tables survived the drop: %', v_left using errcode = '55000';
  end if;

  -- the record stays
  if to_regclass('public.consent_texts_archive_20261228') is null
     or to_regclass('public.consent_settings_archive_20261228') is null then
    raise exception 'the 0189 archive tables are gone; the record of the seeded text was dropped' using errcode = '55000';
  end if;

  -- no surviving function may read or write a consent table, and none may call a consent function.
  -- The definitions are read in a CTE with `prokind = 'f'`: `pg_get_functiondef` raises on an aggregate, and a WHERE
  -- clause may be evaluated in any order, so an aggregate from pg_catalog must be filtered out before it is called.
  with defs as (
    select pg_get_functiondef(p.oid) as def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('app', 'public') and p.prokind = 'f'
  )
  select count(*) into v_n from defs
   where def like '%guardian_consents%'
      or def like '%consent_texts%'
      or def like '%consent_requests%'
      or def like '%consent_verification_codes%'
      or def like '%consent_withdrawals%'
      or def like '%consent_settings%'
      or def like '%from consents%'
      or def like '%into consents%'
      or def like '%consent_state_code%';
  if v_n <> 0 then
    raise exception '% function(s) still reach into the consent system', v_n using errcode = '55000';
  end if;

  -- the registration path kept everything except consent
  if pg_get_functiondef('app.activity_register(uuid,uuid)'::regprocedure) like '%consent%' then
    raise exception 'activity_register still mentions consent' using errcode = '55000';
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'activity_registrations'
                and column_name in ('consent_id', 'guardian_consent_id')) then
    raise exception 'a consent column survived on activity_registrations' using errcode = '55000';
  end if;

  -- and the columns the roster still promises are the ones it returns
  select count(*) into v_n from information_schema.columns
   where table_schema = 'public' and table_name = 'activity_registrations';
  if v_n < 6 then
    raise exception 'activity_registrations lost a column it still needs (% columns)', v_n using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0361', 'consent_removal', 'asos-agent')
on conflict (version) do nothing;

commit;
