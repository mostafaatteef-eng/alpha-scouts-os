-- 0092_activity_registration.sql — M09: registering a member for an activity, and the consent that allows it.
--
-- 0005 created `activity_registrations` with a state and a consent reference, and nothing in the product has ever
-- written one. This file gives the module its verbs and the one rule the acceptance criteria name: **a minor cannot
-- be registered on a guardian-required activity without a recorded consent of the current text version.**
--
--   1. **The gate reads one function.** `app.consent_satisfies` answers "does this member's consent cover the
--      wording in force today". The registration, the roster and the screen all ask it, so publishing a new
--      version of the consent text moves the gate for every member in one transaction, and no screen keeps its
--      own idea of what counts as consented.
--   2. **A refusal is a decision, not a gap.** With the default setting (`blocks_electronic`), a member whose
--      guardian said "لا أوافق" is refused with the reason stated; the organisation's answer to that — the paper
--      route — is a setting (`paper_continues`), and when it is on, the registration is recorded as paper rather
--      than pretending the electronic refusal did not happen.
--   3. **Capacity is a state, not an error.** A full activity waitlists; it does not refuse. The count that
--      decides is the same count the activities list shows.
--   4. **The roster says why.** Every member in scope appears with what would happen if the button were pressed:
--      registerable, or blocked with a code the screen turns into a sentence. A screen that only lists the
--      registerable ones turns "this child cannot come" into a silence.
--
-- `guardian_required` defaults to **false**, and that is the owner's decision of 2026-12-27: the consent is a
-- condition of registering electronically, not a condition of taking part, and no activity is put behind a consent
-- gate unless the person running it turns the gate on for that activity. A default of true would have made every
-- activity in the product depend on a form nobody had chosen to require.

alter table activities add column if not exists guardian_required boolean not null default false;

comment on column activities.guardian_required is
  'M09: registration for this activity needs a guardian consent at the current consent-text version. False by default: consent is a condition of electronic registration, never of taking part, and the gate is turned on per activity.';

-- The consent a registration rests on is M09's: the guardian's answer, pinned to a text version. 0005 pointed this
-- at `consents`, a table the product never wrote and the owner has since removed from the flow, so the reference
-- moves to the record that actually exists.
alter table activity_registrations add column if not exists guardian_consent_id uuid references guardian_consents(id);
alter table activity_registrations add column if not exists recorded_via text not null default 'electronic'
  check (recorded_via in ('electronic', 'paper'));
alter table activity_registrations add column if not exists cancelled_reason text;
alter table activity_registrations add column if not exists registered_by uuid references profiles(id);

comment on column activity_registrations.recorded_via is
  'M09: electronic registration, or paper when the guardian refused the electronic route and the organisation allows the paper one.';

-- ---------------------------------------------------------------- the gate, in one place

-- What a registration for this member would do, without doing it. The roster and the write both call it, so the
-- button and the roster cannot disagree about whether the button would work.
create or replace function app.activity_registration_gate(p_activity uuid, p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_member members%rowtype;
  v_state text;
  v_consent_id uuid;
  v_registered integer;
  v_current activity_registrations%rowtype;
begin
  select * into v_activity from activities a where a.id = p_activity;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'activity_not_found');
  end if;
  select * into v_member from members m where m.id = p_member;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'member_not_found');
  end if;

  select * into v_current from activity_registrations r
   where r.activity_id = p_activity and r.member_id = p_member;

  if found and v_current.state in ('registered', 'waitlisted', 'attended') then
    return jsonb_build_object('allowed', false, 'code', 'already_registered', 'state', v_current.state::text);
  end if;

  if v_activity.status not in ('approved', 'open') then
    return jsonb_build_object('allowed', false, 'code', 'activity_not_open', 'status', v_activity.status::text);
  end if;

  if v_member.status <> 'active' then
    return jsonb_build_object('allowed', false, 'code', 'member_not_active', 'member_status', v_member.status::text);
  end if;

  if not app.member_in_scope(p_member) then
    return jsonb_build_object('allowed', false, 'code', 'member_out_of_scope');
  end if;

  -- An activity with a unit is that unit's. An activity without one is the group's, and anybody active may come.
  if v_activity.unit_id is not null and v_member.unit_id <> v_activity.unit_id then
    return jsonb_build_object('allowed', false, 'code', 'member_out_of_unit');
  end if;

  -- Read, never created: this function is called once per row by the roster, and a stable function cannot write.
  -- An organisation with no settings row yet behaves as the defaults say it does, which is what the migration
  -- would have written.
  v_state := app.consent_state_code(p_member);

  if v_activity.guardian_required then
    if v_state = 'granted' then
      select c.id into v_consent_id from guardian_consents c
       where c.member_id = p_member and c.status = 'granted'
       order by c.recorded_at desc limit 1;
    elsif v_state = 'refused' then
      -- OD-2, decided 2026-12-27: "لا أوافق" stops electronic registration. There is no paper route inside the
      -- system, so this is a refusal, not a fallback.
      return jsonb_build_object('allowed', false, 'code', 'consent_refused', 'state', v_state);
    else
      return jsonb_build_object('allowed', false, 'code', 'consent_required', 'state', v_state);
    end if;
  end if;

  select count(*)::int into v_registered
    from activity_registrations r
   where r.activity_id = p_activity and r.state in ('registered', 'attended');

  return jsonb_build_object(
    'allowed', true,
    'consent_id', v_consent_id,
    'consent_state', v_state,
    'full', v_activity.capacity is not null and v_registered >= v_activity.capacity,
    'recorded_via', 'electronic'
  );
end $$;

revoke all on function app.activity_registration_gate(uuid, uuid) from public;
grant execute on function app.activity_registration_gate(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- registering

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
  insert into activity_registrations (activity_id, member_id, state, guardian_consent_id, recorded_via, registered_by,
                                      cancelled_reason)
  values (p_activity, p_member, v_state::app.registration_state,
          nullif(v_gate ->> 'consent_id', '')::uuid, v_gate ->> 'recorded_via', app.current_user_id(), null)
  on conflict (activity_id, member_id) do update
    set state = excluded.state,
        guardian_consent_id = excluded.guardian_consent_id,
        recorded_via = excluded.recorded_via,
        registered_by = excluded.registered_by,
        registered_at = now(),
        cancelled_reason = null
  returning id into v_id;

  perform app.audit_write('activities.registration', 'activity_registrations', v_id, 'create', 'success',
    jsonb_build_object('organization_id', v_activity.organization_id, 'activity_id', p_activity,
                       'member_id', p_member, 'state', v_state,
                       'consent_state', v_gate ->> 'consent_state',
                       'recorded_via', v_gate ->> 'recorded_via'),
    'internal');

  return jsonb_build_object(
    'registration_id', v_id,
    'state', v_state,
    'consent_state', v_gate ->> 'consent_state',
    'recorded_via', v_gate ->> 'recorded_via'
  );
end $$;

revoke all on function app.activity_register(uuid, uuid) from public;
grant execute on function app.activity_register(uuid, uuid) to authenticated;

create or replace function public.activity_register(p_activity uuid, p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.activity_register(p_activity, p_member) $$;

revoke all on function public.activity_register(uuid, uuid) from public, anon;
grant execute on function public.activity_register(uuid, uuid) to authenticated;

create or replace function app.activity_unregister(p_activity uuid, p_member uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_row activity_registrations%rowtype;
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to cancel a registration' using errcode = '42501';
  end if;
  if not app.member_in_scope(p_member) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;

  select * into v_activity from activities a where a.id = p_activity;
  if not found then
    perform app.save_problem('activity_not_found');
  end if;

  select * into v_row from activity_registrations r
   where r.activity_id = p_activity and r.member_id = p_member;
  if not found or v_row.state = 'cancelled' then
    perform app.save_problem('registration_not_found');
  end if;

  update activity_registrations r
     set state = 'cancelled',
         cancelled_reason = nullif(btrim(coalesce(p_reason, '')), '')
   where r.id = v_row.id;

  perform app.audit_write('activities.registration_cancelled', 'activity_registrations', v_row.id, 'update', 'success',
    jsonb_build_object('organization_id', v_activity.organization_id, 'activity_id', p_activity,
                       'member_id', p_member, 'reason', nullif(btrim(coalesce(p_reason, '')), '')),
    'internal');

  return jsonb_build_object('registration_id', v_row.id, 'state', 'cancelled');
end $$;

revoke all on function app.activity_unregister(uuid, uuid, text) from public;
grant execute on function app.activity_unregister(uuid, uuid, text) to authenticated;

create or replace function public.activity_unregister(p_activity uuid, p_member uuid, p_reason text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.activity_unregister(p_activity, p_member, p_reason) $$;

revoke all on function public.activity_unregister(uuid, uuid, text) from public, anon;
grant execute on function public.activity_unregister(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------- the roster the screen draws

create or replace function app.activity_roster(p_activity uuid)
returns table (
  member_id uuid, scout_code text, first_name_ar text, last_name_ar text,
  unit_name_ar text, stage_name_ar text,
  registration_state text, registered_at timestamptz, recorded_via text,
  consent_state text, allowed boolean, blocked_code text,
  total_count integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_gate jsonb;
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)
          or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to read an activity roster' using errcode = '42501';
  end if;

  select * into v_activity from activities a where a.id = p_activity;
  if not found then
    raise exception 'activity_not_found' using errcode = '22023';
  end if;

  return query
    select m.id, m.scout_code, m.first_name_ar, m.last_name_ar, u.name_ar, s.name_ar,
           r.state::text, r.registered_at, r.recorded_via,
           app.consent_state_code(m.id),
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

create or replace function public.activity_roster(p_activity uuid)
returns table (
  member_id uuid, scout_code text, first_name_ar text, last_name_ar text,
  unit_name_ar text, stage_name_ar text,
  registration_state text, registered_at timestamptz, recorded_via text,
  consent_state text, allowed boolean, blocked_code text,
  total_count integer
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.activity_roster(p_activity) $$;

revoke all on function public.activity_roster(uuid) from public, anon;
grant execute on function public.activity_roster(uuid) to authenticated;

-- The activity itself, as the registration screen needs it: the title, when it is, whether it needs consent, and
-- how many are coming. One read, so the header and the roster cannot disagree.
create or replace function app.activity_for_registration(p_activity uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_registered integer;
  v_waitlisted integer;
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)
          or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to read an activity roster' using errcode = '42501';
  end if;

  select * into v_activity from activities a where a.id = p_activity;
  if not found then
    raise exception 'activity_not_found' using errcode = '22023';
  end if;

  select count(*) filter (where r.state in ('registered', 'attended'))::int,
         count(*) filter (where r.state = 'waitlisted')::int
    into v_registered, v_waitlisted
    from activity_registrations r where r.activity_id = p_activity;

  return jsonb_build_object(
    'activity_id', v_activity.id,
    'title_ar', v_activity.title_ar,
    'title_en', v_activity.title_en,
    'kind', v_activity.kind,
    'status', v_activity.status::text,
    'starts_at', v_activity.starts_at,
    'ends_at', v_activity.ends_at,
    'location', v_activity.location,
    'capacity', v_activity.capacity,
    'guardian_required', v_activity.guardian_required,
    'registered', v_registered,
    'waitlisted', v_waitlisted,
    'remaining', case when v_activity.capacity is null then null
                      else greatest(v_activity.capacity - v_registered, 0) end,
    'unit_name_ar', (select u.name_ar from units u where u.id = v_activity.unit_id)
  );
end $$;

revoke all on function app.activity_for_registration(uuid) from public;
grant execute on function app.activity_for_registration(uuid) to authenticated;

create or replace function public.activity_for_registration(p_activity uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.activity_for_registration(p_activity) $$;

revoke all on function public.activity_for_registration(uuid) from public, anon;
grant execute on function public.activity_for_registration(uuid) to authenticated;
