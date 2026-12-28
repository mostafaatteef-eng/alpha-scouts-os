-- Numbered 0223: 0198-0199 are reserved for the badge/rank data batch, and this file had not been applied yet.
-- 0198 — what a leader records waits for the owner.
--
-- The owner's ruling (voice note, 2026-12-28, message 287532742): «بس محتاج ان انا اعتمد بعديه». A leader may record a
-- badge or a step for a member of their own unit, but it does not count toward that member's progress or rank, and the
-- member does not see it as earned, until he approves it. Only he approves. He records, he counts immediately.
--
-- How each side is held without touching the counting functions:
--
--   * Badges already carry `status app.award_status`, default 'pending', and every count in `programme_state` and
--     `award_rank` already filters `mb.status = 'approved'`. So a leader's award is written as 'pending' and is invisible
--     to progress by construction, and the owner's award is written 'approved' as before.
--   * Steps had no state at all, so they get a request table rather than a column: a leader's step lands in
--     `member_journey_step_requests`, and approval copies it into `member_journey_steps`. Nothing counts a step that is
--     still a request, because the counting functions read `member_journey_steps` and nothing else. This is why the
--     counting functions are untouched here.
--
-- Nothing already awarded changes: existing badges keep their status, and no row moves.

begin;

-- ---------------------------------------------------------------- steps: the request
create table if not exists member_journey_step_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members(id) on delete cascade,
  rank_id uuid not null references programme_ranks(id) on delete restrict,
  step_no smallint not null check (step_no between 1 and 60),
  requested_by uuid references profiles(id),
  requested_at timestamptz not null default now(),
  status app.award_status not null default 'pending',
  decided_by uuid references profiles(id),
  decided_at timestamptz,
  reject_reason text,
  unique (member_id, rank_id, step_no)
);

comment on table member_journey_step_requests is
  'A step a leader recorded and the owner has not approved. It counts for nothing until approval copies it into member_journey_steps.';

alter table member_journey_step_requests enable row level security;

drop policy if exists step_requests_read on member_journey_step_requests;
create policy step_requests_read on member_journey_step_requests for select to authenticated
  using (app.is_admin()
         or requested_by = app.current_user_id()
         or exists (select 1 from members m where m.id = member_id
                    and app.has_permission('progression.manage', m.unit_id)));

-- ---------------------------------------------------------------- the badge write path
create or replace function app.award_programme_badge(p_member uuid, p_badge uuid, p_evidence text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_b badges%rowtype;
  v_level smallint;
  v_id uuid;
  v_status app.award_status;
begin
  select * into v_m from members where id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to award a badge in this unit' using errcode = '42501';
  end if;

  select * into v_b from badges where id = p_badge;
  if not found or v_b.programme_level is null then
    perform app.save_problem('badge_not_found');
  end if;
  if v_b.review_state <> 'verified' then
    perform app.save_problem('badge_under_review', jsonb_build_object('review_state', v_b.review_state));
  end if;

  v_level := app.member_programme_level(p_member);
  if v_level is null or v_b.programme_level <> v_level then
    perform app.save_problem('badge_not_for_stage', jsonb_build_object('badge_level', v_b.programme_level::text,
                                                                      'member_level', coalesce(v_level::text, '')));
  end if;

  if exists (select 1 from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge
               and mb.status <> 'revoked') then
    perform app.save_problem('badge_already_awarded');
  end if;

  -- The owner's own award counts at once; anyone else's waits for him.
  v_status := case when app.is_admin() then 'approved'::app.award_status else 'pending'::app.award_status end;

  insert into member_badges (member_id, badge_id, status, evidence, awarded_by, awarded_at)
  values (p_member, p_badge, v_status, nullif(btrim(coalesce(p_evidence, '')), ''), app.current_user_id(),
          case when v_status = 'approved' then now() else null end)
  on conflict (member_id, badge_id) do update
     set status = excluded.status, evidence = excluded.evidence, awarded_by = excluded.awarded_by,
         awarded_at = excluded.awarded_at, revoked_at = null, revoke_reason = null
  returning id into v_id;

  perform app.audit_write('progression.badge_awarded', 'member_badges', v_id, 'create', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge, 'level', v_b.programme_level,
                       'status', v_status::text), 'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.award_programme_badge(uuid, uuid, text) from public;
grant execute on function app.award_programme_badge(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------- the step write path
create or replace function app.record_journey_step(p_member uuid, p_rank uuid, p_step smallint)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_r programme_ranks%rowtype;
  v_id uuid;
begin
  select * into v_m from members where id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to record a step in this unit' using errcode = '42501';
  end if;

  select * into v_r from programme_ranks where id = p_rank;
  if not found then
    perform app.save_problem('rank_not_found');
  end if;
  if v_r.programme_level <> coalesce(app.member_programme_level(p_member), -1) then
    perform app.save_problem('rank_not_for_stage', jsonb_build_object('rank_level', v_r.programme_level::text));
  end if;
  if v_r.steps_count is null then
    perform app.save_problem('rank_has_no_steps');
  end if;
  if p_step is null or p_step < 1 or p_step > v_r.steps_count then
    perform app.save_problem('step_out_of_range', jsonb_build_object('max', v_r.steps_count::text));
  end if;

  if app.is_admin() then
    insert into member_journey_steps (member_id, rank_id, step_no, done_on, recorded_by)
    values (p_member, p_rank, p_step, app.cairo_today(), app.current_user_id())
    on conflict (member_id, rank_id, step_no) do nothing
    returning id into v_id;
    if v_id is null then
      perform app.save_problem('step_already_recorded', jsonb_build_object('step', p_step::text));
    end if;
    perform app.audit_write('progression.step_recorded', 'member_journey_steps', v_id, 'create', 'success',
      jsonb_build_object('member_id', p_member, 'rank_id', p_rank, 'step_no', p_step, 'status', 'approved'), 'internal');
  else
    insert into member_journey_step_requests (member_id, rank_id, step_no, requested_by, status)
    values (p_member, p_rank, p_step, app.current_user_id(), 'pending')
    on conflict (member_id, rank_id, step_no) do update
      set requested_by = excluded.requested_by, requested_at = now(), status = 'pending',
          decided_by = null, decided_at = null, reject_reason = null
      where member_journey_step_requests.status <> 'approved'
    returning id into v_id;
    if v_id is null then
      perform app.save_problem('step_already_recorded', jsonb_build_object('step', p_step::text));
    end if;
    perform app.audit_write('progression.step_requested', 'member_journey_step_requests', v_id, 'create', 'success',
      jsonb_build_object('member_id', p_member, 'rank_id', p_rank, 'step_no', p_step), 'internal');
  end if;

  return app.programme_state(p_member);
end $$;

revoke all on function app.record_journey_step(uuid, uuid, smallint) from public;
grant execute on function app.record_journey_step(uuid, uuid, smallint) to authenticated;


-- ---------------------------------------------------------------- his queue, and his decision
create or replace function app.progression_approval_queue()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select case when not app.is_admin() then '[]'::jsonb else jsonb_build_object(
    'badges', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', mb.id, 'member_id', mb.member_id, 'member', m.first_name_ar || ' ' || m.last_name_ar,
               'badge', b.name_ar, 'requested_by', mb.awarded_by, 'requested_at', mb.awarded_at,
               'unit', m.unit_id) order by mb.awarded_at nulls last, mb.id)
        from member_badges mb
        join members m on m.id = mb.member_id
        join badges b on b.id = mb.badge_id
       where mb.status = 'pending'), '[]'::jsonb),
    'steps', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'member_id', r.member_id, 'member', m.first_name_ar || ' ' || m.last_name_ar,
               'rank', pr.name_ar, 'step_no', r.step_no, 'requested_by', r.requested_by,
               'requested_at', r.requested_at, 'unit', m.unit_id) order by r.requested_at)
        from member_journey_step_requests r
        join members m on m.id = r.member_id
        join programme_ranks pr on pr.id = r.rank_id
       where r.status = 'pending'), '[]'::jsonb)
  ) end
$$;

comment on function app.progression_approval_queue() is
  'Everything a leader recorded and the owner has not decided. Empty for anyone who is not the owner.';

revoke all on function app.progression_approval_queue() from public, anon;
grant execute on function app.progression_approval_queue() to authenticated;

create or replace function app.decide_progression_entries(
  p_badges uuid[] default '{}',
  p_steps uuid[] default '{}',
  p_approve boolean default true,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_badges int := 0;
  v_steps int := 0;
  v_id uuid;
  r record;
begin
  -- Only the owner decides. No leader role, unit_leader and gsl included, may approve what they or their peers recorded.
  if not app.is_admin() then
    raise exception 'only the owner approves progression entries' using errcode = '42501';
  end if;
  if not p_approve and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'a_rejection_needs_a_reason' using errcode = '22023';
  end if;

  if p_badges is not null then
    update member_badges mb
       set status = case when p_approve then 'approved'::app.award_status else 'revoked'::app.award_status end,
           awarded_at = case when p_approve then now() else mb.awarded_at end,
           revoked_at = case when p_approve then null else now() end,
           revoke_reason = case when p_approve then null else p_reason end
     where mb.id = any(p_badges) and mb.status = 'pending';
    get diagnostics v_badges = row_count;
  end if;

  if p_steps is not null then
    for r in select * from member_journey_step_requests where id = any(p_steps) and status = 'pending' loop
      if p_approve then
        insert into member_journey_steps (member_id, rank_id, step_no, done_on, recorded_by)
        values (r.member_id, r.rank_id, r.step_no, app.cairo_today(), r.requested_by)
        on conflict (member_id, rank_id, step_no) do nothing
        returning id into v_id;
        update member_journey_step_requests
           set status = 'approved', decided_by = app.current_user_id(), decided_at = now()
         where id = r.id;
      else
        update member_journey_step_requests
           set status = 'revoked', decided_by = app.current_user_id(), decided_at = now(), reject_reason = p_reason
         where id = r.id;
      end if;
      v_steps := v_steps + 1;
    end loop;
  end if;

  perform app.audit_write('progression.entries_decided', 'member_badges', null, case when p_approve then 'approve' else 'reject' end,
    'success', jsonb_build_object('badges', v_badges, 'steps', v_steps, 'reason', p_reason), 'internal');

  return jsonb_build_object('badges', v_badges, 'steps', v_steps, 'approved', p_approve);
end $$;

comment on function app.decide_progression_entries(uuid[], uuid[], boolean, text) is
  'The owner approves or rejects what a leader recorded. Approval copies a step request into the member''s record; rejection keeps the request with its reason.';

revoke all on function app.decide_progression_entries(uuid[], uuid[], boolean, text) from public, anon;
grant execute on function app.decide_progression_entries(uuid[], uuid[], boolean, text) to authenticated;

-- PostgREST exposes public only, so the client reaches them through wrappers.
create or replace function public.progression_approval_queue()
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.progression_approval_queue()
$$;

create or replace function public.decide_progression_entries(p_badges uuid[] default '{}', p_steps uuid[] default '{}',
                                                             p_approve boolean default true, p_reason text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.decide_progression_entries(p_badges, p_steps, p_approve, p_reason)
$$;

revoke all on function public.progression_approval_queue() from public, anon;
revoke all on function public.decide_progression_entries(uuid[], uuid[], boolean, text) from public, anon;
grant execute on function public.progression_approval_queue() to authenticated;
grant execute on function public.decide_progression_entries(uuid[], uuid[], boolean, text) to authenticated;

commit;
