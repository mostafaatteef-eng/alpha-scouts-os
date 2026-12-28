-- 0242_certificate_approval_gate.sql — the approver the owner named can actually approve.
--
-- 0241 gated the grant on `members.archive` and this file corrects that, because the permission does not reach the
-- person the owner named. Measured on production, 2026-12-28:
--
--   members.archive        admin
--   progression.approve    admin, gsl
--   progression.manage     admin, dgsl, gsl, programme, unit_leader
--
-- The owner's rule is that قائد المرحلة asks and قائد المجموعة grants. With `members.archive` as the gate, the group's
-- leader could not grant and could not even read the queue: the only approver in the system would have been the owner,
-- which is the workflow implemented for one person instead of for the two the owner described.
--
-- So the gate is `progression.approve`. It is the act's own name — a certificate is the paper half of progression, which
-- is how 0111 already reasons about the module — it is held by exactly the two parties who should hold it (the group's
-- leader and the owner), and it costs nobody else a power. The alternative, granting `gsl` `members.archive`, was
-- rejected: that permission also guards archiving a child's record and editing what identifies them (0238), which the
-- owner said is his alone, and handing it to the group's leader to approve a certificate would have moved a different
-- authority with it.
--
-- Nothing else changes: the asker still cannot decide his own ask, withdrawing is still the asker's, the serial is still
-- minted inside the approval, and the queue's read is widened to the same permission so the approver can see the work.

begin;

create or replace function app.certificate_decide(p_request uuid, p_decision text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_row certificate_requests%rowtype;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_member members%rowtype;
  v_stage scout_stages%rowtype;
  v_rank programme_ranks%rowtype;
  v_badge_name text;
  v_activity_title text;
  v_org_name text;
  v_template certificate_templates%rowtype;
  v_batch uuid;
  v_next int;
  v_serial text;
  v_code text;
  v_snapshot jsonb;
  v_certificate uuid;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into v_row from certificate_requests q where q.id = p_request for update;
  if not found then
    raise exception 'certificate_decide: no such request' using errcode = 'P0002';
  end if;
  if v_row.state <> 'pending' then
    raise exception 'certificate_decide: this request was already decided' using errcode = '22023';
  end if;

  if v_decision = 'withdrawn' then
    if v_row.requested_by <> v_user then
      raise exception 'certificate_decide: only the person who asked may withdraw' using errcode = '42501';
    end if;
  elsif v_decision in ('approved', 'rejected') then
    -- The two acts are in two hands. The check is on the person, not only on the permission, because the owner can
    -- also ask, and the rule he set is that the asker never grants his own ask.
    if v_row.requested_by = v_user then
      raise exception 'certificate_decide: you cannot decide your own request' using errcode = '42501';
    end if;
    -- The gate is `progression.approve`, which the group's leader holds and a stage leader does not (measured
    -- 2026-12-28: admin and gsl only). It is not `members.archive`: that one is the owner's act over a child's record,
    -- and the group's leader does not hold it, so gating the grant on it would have left the owner as the only person
    -- able to approve — the opposite of what the owner asked for.
    if not (app.is_admin() or app.has_permission('progression.approve', null)) then
      raise exception 'certificate_decide: only the group leader grants a certificate' using errcode = '42501';
    end if;
  else
    perform app.save_problem('decision_unknown');
  end if;

  if v_decision = 'approved' then
    select * into v_member from members m where m.id = v_row.member_id;
    if v_member.archived_at is not null then
      raise exception 'certificate_decide: this member is archived' using errcode = '22023';
    end if;
    select * into v_template from certificate_templates t where t.id = v_row.template_id;
    select * into v_stage from scout_stages s where s.id = v_member.stage_id;
    if v_row.rank_id is not null then
      select * into v_rank from programme_ranks r where r.id = v_row.rank_id;
    end if;
    select b.name_ar into v_badge_name from badges b where b.id = v_row.badge_id;
    select a.title_ar into v_activity_title from activities a where a.id = v_row.activity_id;
    select o.name_ar into v_org_name from organizations o where o.id = v_row.organization_id;

    v_next := app.certificate_serial_next(v_row.organization_id, extract(year from v_row.issued_on)::int);
    v_serial := 'ASOS-' || to_char(v_row.issued_on, 'YYYY') || '-' || lpad(v_next::text, 6, '0');
    v_code := app.certificate_code();

    -- The snapshot is the printed facts, frozen, and it now says who the certificate is for: the member's gender, the
    -- stage name as it prints for that member (singular, and the female singular where the stage has one), and the rank
    -- level both as the word and as the number. A rename or a stage move later changes none of it.
    v_snapshot := jsonb_build_object(
      'member_name', v_member.first_name_ar || ' ' || v_member.last_name_ar,
      'scout_code', v_member.scout_code,
      'member_gender', v_member.gender::text,
      'rank_stage_ar', coalesce(v_stage.name_singular_ar, v_stage.name_ar),
      'rank_stage_female_ar', coalesce(v_stage.name_singular_female_ar, v_stage.name_singular_ar, v_stage.name_ar),
      'rank_level', v_rank.name_ar,
      'rank_level_number', v_rank.programme_level,
      'stage_name_ar', v_stage.name_ar,
      'unit_name_ar', (select u.name_ar from units u where u.id = v_member.unit_id),
      'rank_name_ar', v_rank.name_ar,
      'badge_name_ar', v_badge_name,
      'activity_title_ar', v_activity_title,
      'org_name_ar', v_org_name,
      'template_name_ar', v_template.name_ar,
      'subject_ar', v_row.subject_ar,
      'issued_on', to_char(v_row.issued_on, 'YYYY-MM-DD'));

    -- One batch per approval: a batch is one act, same design, same subject, same day.
    insert into certificate_batches (organization_id, template_id, kind, subject_ar, issued_on, issued_by, certificate_count)
    values (v_row.organization_id, v_row.template_id, v_row.kind, v_row.subject_ar, v_row.issued_on, v_user, 1)
    returning id into v_batch;

    insert into certificates (
      organization_id, batch_id, template_id, serial, verification_code, member_id, kind, subject_ar,
      rank_id, badge_id, activity_id, issued_on, issued_by, snapshot)
    values (
      v_row.organization_id, v_batch, v_row.template_id, v_serial, v_code, v_row.member_id, v_row.kind, v_row.subject_ar,
      v_row.rank_id, v_row.badge_id, v_row.activity_id, v_row.issued_on, v_user, v_snapshot)
    returning id into v_certificate;

    perform app.audit_write('certificate.issued', 'certificates', v_certificate, 'create', 'success',
      jsonb_build_object('serial', v_serial, 'kind', v_row.kind::text, 'member_id', v_row.member_id,
                         'request_id', p_request, 'batch_id', v_batch), 'confidential');
  end if;

  update certificate_requests
     set state = v_decision::app.certificate_request_state,
         decided_by = v_user,
         decided_at = now(),
         decision_reason = v_reason,
         certificate_id = v_certificate
   where id = p_request;

  perform app.audit_write(
    case v_decision when 'approved' then 'certificate.request_approved'
                    when 'rejected' then 'certificate.request_rejected'
                    else 'certificate.request_withdrawn' end,
    'certificate_requests', p_request, v_decision, 'success',
    jsonb_build_object('reason', v_reason, 'member_id', v_row.member_id), 'confidential');

  return jsonb_build_object(
    'id', p_request,
    'state', v_decision,
    'certificate_id', v_certificate,
    'serial', v_serial);
end $$;

revoke all on function app.certificate_decide(uuid, text, text) from public;
grant execute on function app.certificate_decide(uuid, text, text) to authenticated;

create or replace function app.certificate_requests_list(p_state text default 'pending')
returns table (
  id uuid, member_id uuid, member_name text, scout_code text, kind app.certificate_kind, subject_ar text,
  issued_on date, state app.certificate_request_state, requested_by uuid, requested_at timestamptz,
  decided_at timestamptz, decision_reason text, certificate_id uuid, serial text
)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select q.id, q.member_id,
         m.first_name_ar || ' ' || m.last_name_ar, m.scout_code,
         q.kind, q.subject_ar, q.issued_on, q.state,
         q.requested_by, q.requested_at, q.decided_at, q.decision_reason,
         q.certificate_id, c.serial
    from certificate_requests q
    join members m on m.id = q.member_id
    left join certificates c on c.id = q.certificate_id
   where q.organization_id = app.current_organization_id()
     and (nullif(btrim(coalesce(p_state, '')), '') is null or q.state::text = p_state)
     and (app.is_admin()
          or app.has_permission('progression.approve', null)
          or q.requested_by = app.current_user_id()
          or app.member_in_scope(q.member_id))
   order by q.requested_at desc
   limit 200
$$;

revoke all on function app.certificate_requests_list(text) from public;
grant execute on function app.certificate_requests_list(text) to authenticated;

commit;
