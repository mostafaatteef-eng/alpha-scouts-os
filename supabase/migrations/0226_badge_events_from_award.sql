-- 0226 — a badge row carries its trail, including the rows a leader recorded.
--
-- The gate's check `badges: every badge row has at least one event` failed: `app.award_programme_badge` wrote the row and
-- the audit entry but never the badge's own event, so a row it created had no trail. Nothing had noticed because every
-- check after 0185 was skipped.
--
-- Built on 0225's bodies, so the approved_at/approved_by fix is kept. The award appends `granted` for both paths and
-- `approved` as well when the owner is the one awarding; the decision appends `approved` or `rejected`.

begin;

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
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)
        or app.has_permission('progression.update', v_m.unit_id)) then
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

  -- `member_badges_approved_ck` (0155) requires approved_at whenever status is 'approved': the owner's own award carries
  -- it, a leader's pending row carries neither.
  insert into member_badges (member_id, badge_id, status, evidence, awarded_by, awarded_at, approved_by, approved_at)
  values (p_member, p_badge, v_status, nullif(btrim(coalesce(p_evidence, '')), ''), app.current_user_id(),
          case when v_status = 'approved' then now() else null end,
          case when v_status = 'approved' then app.current_user_id() else null end,
          case when v_status = 'approved' then now() else null end)
  on conflict (member_id, badge_id) do update
     set status = excluded.status, evidence = excluded.evidence, awarded_by = excluded.awarded_by,
         awarded_at = excluded.awarded_at, approved_by = excluded.approved_by, approved_at = excluded.approved_at,
         revoked_at = null, revoke_reason = null
  returning id into v_id;

  -- The trail: every badge row carries at least one event (0155). A leader's entry is `granted` and waits; the owner's
  -- own is `granted` and `approved` in the same breath, because he is the approver.
  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, evidence)
  values (v_m.organization_id, p_member, p_badge, 'granted', app.current_user_id(),
          nullif(btrim(coalesce(p_evidence, '')), ''));
  if v_status = 'approved' then
    insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id)
    values (v_m.organization_id, p_member, p_badge, 'approved', app.current_user_id());
  end if;

  perform app.audit_write('progression.badge_awarded', 'member_badges', v_id, 'create', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge, 'level', v_b.programme_level,
                       'status', v_status::text), 'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.award_programme_badge(uuid, uuid, text) from public;
grant execute on function app.award_programme_badge(uuid, uuid, text) to authenticated;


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
           approved_at = case when p_approve then now() else mb.approved_at end,
           approved_by = case when p_approve then app.current_user_id() else mb.approved_by end,
           awarded_at = case when p_approve then coalesce(mb.awarded_at, now()) else mb.awarded_at end,
           revoked_at = case when p_approve then null else now() end,
           revoke_reason = case when p_approve then null else p_reason end
     where mb.id = any(p_badges) and mb.status = 'pending';
    get diagnostics v_badges = row_count;
    -- The trail records the decision on every badge it touched, not only the count.
    insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, reason)
    select m.organization_id, mb.member_id, mb.badge_id,
           case when p_approve then 'approved' else 'rejected' end, app.current_user_id(), p_reason
      from member_badges mb join members m on m.id = mb.member_id
     where mb.id = any(p_badges)
       and mb.status = case when p_approve then 'approved'::app.award_status else 'revoked'::app.award_status end;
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

commit;
