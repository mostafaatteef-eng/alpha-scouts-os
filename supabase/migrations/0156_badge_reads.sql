-- 0156_badge_reads.sql — what the badge screen reads: one member's ledger, the unit's approval queue, the twelve
-- rules, and the capabilities the screen draws from.
--
-- One read per question, and the numbers come from the functions that already own them:
--
--   * the rank's badge count is `app.programme_state` (0080f) — the same answer the progression screen shows, so a
--     badge screen and a rank screen cannot disagree about how many badges a scout holds;
--   * the certificate's due day is the rule the guides state — «خلال مدة لا تتجاوز شهرًا» — counted from the day the
--     badge was **approved**, which is the day it became a badge. It is a derived indicator, not a stored promise:
--     nothing in this schema says a certificate was handed out, and the screen says «مستحقة» rather than «تم التسليم»;
--   * `days_waiting` on a pending claim is `cairo_today - granted_on`, in Cairo's days, so a claim made late at night
--     does not age by one at midnight UTC.

-- ---------------------------------------------------------------- one member's badge record

create or replace function app.member_badge_ledger(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_level smallint;
  v_state jsonb;
  v_unit text;
  v_stage text;
  v_badges jsonb;
  v_events jsonb;
  v_counts jsonb;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.view', v_m.unit_id)) then
    raise exception 'not allowed to read this member''s badges' using errcode = '42501';
  end if;

  v_level := app.member_programme_level(p_member);
  v_state := app.programme_state(p_member);
  select u.name_ar into v_unit from units u where u.id = v_m.unit_id;
  select s.name_ar into v_stage from scout_stages s where s.id = v_m.stage_id;

  -- Every badge of the member's level, with the member's own state on it. The whole catalogue, not the earned rows:
  -- the question a leader asks is «what is left», and a list of what is earned cannot answer it.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id,
           'code', b.code,
           'name_ar', b.name_ar,
           'page', b.source_page,
           'source_ref', b.source_ref,
           'review_state', b.review_state,
           'items', coalesce(b.requirements -> 'items', '[]'::jsonb),
           'item_count', jsonb_array_length(coalesce(b.requirements -> 'items', '[]'::jsonb)),
           'state', coalesce(mb.status::text, 'none'),
           'granted_on', (mb.awarded_at at time zone 'Africa/Cairo')::date,
           'granted_by', (select p.full_name_ar from profiles p where p.id = mb.awarded_by),
           'approved_on', (mb.approved_at at time zone 'Africa/Cairo')::date,
           'approved_by', (select p.full_name_ar from profiles p where p.id = mb.approved_by),
           'revoked_on', (mb.revoked_at at time zone 'Africa/Cairo')::date,
           'revoke_reason', mb.revoke_reason,
           'rejected_on', (mb.rejected_at at time zone 'Africa/Cairo')::date,
           'reject_reason', mb.reject_reason,
           'evidence', mb.evidence,
           -- The certificate rule: one month from the day the badge became a badge.
           'certificate_due_on', case when mb.status = 'approved' and mb.approved_at is not null
                                      then ((mb.approved_at at time zone 'Africa/Cairo')::date + interval '1 month')::date
                                 end,
           'certificate_overdue', case when mb.status = 'approved' and mb.approved_at is not null
                                       then app.cairo_today() > ((mb.approved_at at time zone 'Africa/Cairo')::date
                                                                 + interval '1 month')::date
                                  end)
         order by b.sort_order, b.code), '[]'::jsonb)
    into v_badges
    from badges b
    left join member_badges mb on mb.badge_id = b.id and mb.member_id = p_member
   where b.organization_id = v_m.organization_id
     and b.programme_level = v_level;

  select coalesce(jsonb_agg(jsonb_build_object(
           'badge_id', e.badge_id,
           'badge_code', b.code,
           'badge_name', b.name_ar,
           'action', e.action,
           'actor', (select p.full_name_ar from profiles p where p.id = e.actor_id),
           'acted_at', e.acted_at,
           'reason', e.reason)
         order by e.acted_at desc), '[]'::jsonb)
    into v_events
    from member_badge_events e
    join badges b on b.id = e.badge_id
   where e.member_id = p_member;

  select jsonb_build_object(
           'approved', count(*) filter (where mb.status = 'approved'),
           'pending', count(*) filter (where mb.status = 'pending'),
           'rejected', count(*) filter (where mb.status = 'rejected'),
           'revoked', count(*) filter (where mb.status = 'revoked'),
           'available', count(*) filter (where mb.status is null))
    into v_counts
    from badges b
    left join member_badges mb on mb.badge_id = b.id and mb.member_id = p_member
   where b.organization_id = v_m.organization_id
     and b.programme_level = v_level;

  return jsonb_build_object(
    'member', jsonb_build_object(
      'id', v_m.id,
      'scout_code', v_m.scout_code,
      'first_name_ar', v_m.first_name_ar,
      'last_name_ar', v_m.last_name_ar,
      'first_name_en', v_m.first_name_en,
      'last_name_en', v_m.last_name_en,
      'unit_id', v_m.unit_id,
      'unit_name_ar', v_unit,
      'stage_name_ar', v_stage,
      'status', v_m.status::text),
    'level', v_level,
    'counts', v_counts,
    -- The rank's own requirement, from the one function that computes it.
    'rank', jsonb_build_object(
      'name_ar', v_state -> 'rank' ->> 'name_ar',
      'next_name_ar', v_state -> 'next' ->> 'name_ar',
      'badges_have', (v_state -> 'next' -> 'badges' ->> 'have')::int,
      'badges_need', (v_state -> 'next' -> 'badges' ->> 'need')::int,
      'badges_note_ar', v_state -> 'next' -> 'badges' ->> 'note_ar',
      'badges_in_rank', v_state -> 'badges_total'),
    'badges', v_badges,
    'events', v_events);
end $$;

revoke all on function app.member_badge_ledger(uuid) from public, anon;
grant execute on function app.member_badge_ledger(uuid) to authenticated;

-- ---------------------------------------------------------------- the unit's approval queue

create or replace function app.badge_queue(p_unit uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit units%rowtype;
  v_rows jsonb;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_unit from units u where u.id = p_unit;
  if not found then
    perform app.save_problem('unit_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.view', p_unit)) then
    raise exception 'not allowed to read this unit''s badge queue' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'member_id', mb.member_id,
           'member_name', m.first_name_ar || ' ' || m.last_name_ar,
           'scout_code', m.scout_code,
           'badge_id', mb.badge_id,
           'badge_code', b.code,
           'badge_name', b.name_ar,
           'page', b.source_page,
           'granted_on', (mb.awarded_at at time zone 'Africa/Cairo')::date,
           'granted_by', (select p.full_name_ar from profiles p where p.id = mb.awarded_by),
           'evidence', mb.evidence,
           'days_waiting', greatest(app.cairo_today() - (mb.awarded_at at time zone 'Africa/Cairo')::date, 0))
         order by mb.awarded_at, m.first_name_ar, b.sort_order), '[]'::jsonb)
    into v_rows
    from member_badges mb
    join members m on m.id = mb.member_id
    join badges b on b.id = mb.badge_id
   where m.unit_id = p_unit
     and mb.status = 'pending';

  return jsonb_build_object(
    'unit', jsonb_build_object('id', v_unit.id, 'name_ar', v_unit.name_ar),
    'count', jsonb_array_length(v_rows),
    'rows', v_rows);
end $$;

revoke all on function app.badge_queue(uuid) from public, anon;
grant execute on function app.badge_queue(uuid) to authenticated;

-- ---------------------------------------------------------------- the twelve rules

create or replace function app.badge_rules()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('progression.view', null)) then
    raise exception 'not allowed to read the badge rules' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'code', r.code, 'rule_ar', r.rule_ar, 'source_ref', r.source_ref, 'sort_order', r.sort_order)
           order by r.sort_order, r.code)
      from programme_badge_rules r), '[]'::jsonb);
end $$;

revoke all on function app.badge_rules() from public, anon;
grant execute on function app.badge_rules() to authenticated;

-- ---------------------------------------------------------------- what the screen may draw
--
-- The same shape as `app.library_capabilities()` (0114): the module answers with the expressions its own write
-- functions ask (0155), so a button and the function behind it cannot disagree, and no screen interprets a permission
-- code for itself.
--
-- **No key is added to `app.my_capabilities()`.** The area is the `progression` key that 0081/0086 already answer, so
-- the shell's one answer is untouched and the door's key list does not change.

create or replace function app.badge_capabilities()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'view',    (app.is_admin() or app.has_permission('progression.view', null)),
    -- Recording a badge is `progression.create`, which the leader template already carries: the act a unit leader
    -- does while running their unit, and the one the module was missing.
    'grant',   (app.is_admin() or app.has_permission('progression.create', null)
                                  or app.has_permission('progression.manage', null)),
    -- The second look. `progression.approve` has no holder by template; the administrator passes through is_admin().
    'approve', (app.is_admin() or app.has_permission('progression.approve', null)
                                  or app.has_permission('progression.manage', null)),
    'revoke',  (app.is_admin() or app.has_permission('progression.manage', null)),
    'admin',   app.is_admin());
end $$;

revoke all on function app.badge_capabilities() from public, anon;
grant execute on function app.badge_capabilities() to authenticated;

-- ---------------------------------------------------------------- the public wrappers

create or replace function public.member_badge_ledger(p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.member_badge_ledger(p_member)
$$;

create or replace function public.badge_queue(p_unit uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.badge_queue(p_unit)
$$;

create or replace function public.badge_rules()
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.badge_rules()
$$;

create or replace function public.badge_capabilities()
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.badge_capabilities()
$$;

revoke all on function public.member_badge_ledger(uuid) from public, anon;
revoke all on function public.badge_queue(uuid) from public, anon;
revoke all on function public.badge_rules() from public, anon;
revoke all on function public.badge_capabilities() from public, anon;

grant execute on function public.member_badge_ledger(uuid) to authenticated;
grant execute on function public.badge_queue(uuid) to authenticated;
grant execute on function public.badge_rules() to authenticated;
grant execute on function public.badge_capabilities() to authenticated;
