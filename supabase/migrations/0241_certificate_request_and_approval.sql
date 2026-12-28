-- 0241_certificate_request_and_approval.sql — a certificate is asked for by the stage's leader and granted by the
-- group's, and the serial is minted at the moment it is granted.
--
-- The owner's rules, as relayed on 2026-12-28:
--
--   * قائد المرحلة asks for a certificate for a scout in his own stage, and for nobody else's;
--   * قائد المجموعة grants it, as a separate act by a separate person — the asker may never grant his own ask;
--   * the serial and the verification code are minted at approval, not at the ask. Until then the thing has no number,
--     which is what makes «لم تُصدر بعد» a true answer on the public check page rather than a polite one;
--   * nothing is deleted: a refused ask keeps its row and its reason.
--
-- Why a request table and not a `draft` state on `certificates`: `certificates.serial` is `not null unique` and
-- `verification_code` is `not null`, because a row in that table is a certificate that exists. Adding a draft state
-- would mean making both columns nullable and teaching every read to ignore half the table. A request is a different
-- fact from a certificate — it is an ask, with an asker, a decider and a reason — so it gets its own table and the
-- certificate table keeps its promise that a row there has a number.
--
-- The gate on the decision is `members.archive`: the same owner-only permission that guards archiving a member and
-- editing what identifies them (0238). The group's leader and the owner both hold it; a stage leader does not, which is
-- what keeps the two acts in different hands.

begin;

-- ---------------------------------------------------------------- the ask

do $$ begin
  create type app.certificate_request_state as enum ('pending', 'approved', 'rejected', 'withdrawn');
exception when duplicate_object then null; end $$;

create table if not exists public.certificate_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  template_id uuid not null references certificate_templates(id) on delete restrict,
  member_id uuid not null references members(id) on delete restrict,
  kind app.certificate_kind not null,
  subject_ar text not null check (btrim(subject_ar) <> ''),
  issued_on date not null,
  rank_id uuid references programme_ranks(id) on delete set null,
  badge_id uuid references badges(id) on delete set null,
  activity_id uuid references activities(id) on delete set null,
  state app.certificate_request_state not null default 'pending',
  requested_by uuid not null references profiles(id),
  requested_at timestamptz not null default now(),
  decided_by uuid references profiles(id),
  decided_at timestamptz,
  decision_reason text,
  certificate_id uuid references certificates(id) on delete set null,
  constraint certificate_requests_decision_ck check (
    state = 'pending'
    or (decided_at is not null
        and (state = 'withdrawn' or decided_by is not null)
        and (state <> 'approved' or certificate_id is not null))
  ),
  constraint certificate_requests_subject_ck check (
    (kind = 'rank' and rank_id is not null)
    or (kind = 'badge' and badge_id is not null)
    or (kind = 'activity' and activity_id is not null)
    or (kind in ('service', 'participation', 'appreciation')
        and rank_id is null and badge_id is null and activity_id is null)
  )
);

comment on table public.certificate_requests is
  'An ask for a certificate: who asked, for which scout, for what, and what was decided. A row here is not a '
  'certificate; the certificate it becomes is named by certificate_id once it is approved, and until then no serial '
  'exists anywhere, so the public check answers «لم تُصدر بعد» truthfully.';

create index if not exists certificate_requests_open_idx
  on public.certificate_requests (organization_id, state) where state = 'pending';
create index if not exists certificate_requests_member_idx
  on public.certificate_requests (member_id, requested_at desc);

alter table public.certificate_requests enable row level security;

drop policy if exists certificate_requests_read on public.certificate_requests;
create policy certificate_requests_read on public.certificate_requests
  for select to authenticated
  using (
    app.is_admin()
    or app.has_permission('members.archive', null)
    or requested_by = app.current_user_id()
    or exists (select 1 from members m where m.id = certificate_requests.member_id and app.member_in_scope(m.id))
  );

-- ---------------------------------------------------------------- the feminine ordinal a certificate prints

/**
 * The level word as a certificate prints it for a female member: «الثاني» → «الثانية», «المبتدئ» → «المبتدئة».
 *
 * The male forms are construct forms («رتبة كشاف ثانٍ») and are the print layer's business; this function exists
 * because the female form is a single, regular change to the same word, and doing it in one place keeps two screens
 * from spelling it two ways. An unknown word is returned unchanged rather than guessed at.
 */
create or replace function app.arabic_ordinal_female(p_level text)
returns text
language sql
immutable
as $$
  select case btrim(coalesce(p_level, ''))
    when 'الأول' then 'الأولى'
    when 'الثاني' then 'الثانية'
    when 'الثالث' then 'الثالثة'
    when 'الرابع' then 'الرابعة'
    when 'المبتدئ' then 'المبتدئة'
    when 'القبول' then 'القبول'
    else coalesce(p_level, '')
  end
$$;

comment on function app.arabic_ordinal_female(text) is
  'The level word as it prints for a female member: الثاني → الثانية. An unrecognised word comes back unchanged.';

revoke all on function app.arabic_ordinal_female(text) from public;
grant execute on function app.arabic_ordinal_female(text) to authenticated;

-- ---------------------------------------------------------------- asking

/**
 * Asks for one certificate for one scout. The asker is the stage's leader: `progression.manage` at the member's unit,
 * which is the same gate `certificates_issue` has always used per member, so the leader who could hand out a
 * certificate before can ask for it now and cannot ask outside his own stage.
 */
create or replace function app.certificate_request(
  p_template uuid,
  p_kind app.certificate_kind,
  p_subject_ar text,
  p_issued_on date,
  p_member uuid,
  p_rank uuid default null,
  p_badge uuid default null,
  p_activity uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid := app.current_organization_id();
  v_template certificate_templates%rowtype;
  v_member members%rowtype;
  v_subject text := btrim(coalesce(p_subject_ar, ''));
  v_day date := coalesce(p_issued_on, app.cairo_today());
  v_request uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into v_template from certificate_templates t where t.id = p_template and t.organization_id = v_org;
  if not found then
    perform app.save_problem('template_not_found');
  end if;
  if not v_template.is_active then
    perform app.save_problem('template_inactive', jsonb_build_object('name', v_template.name_ar));
  end if;

  if v_subject = '' then
    perform app.save_problem('subject_required');
  end if;

  select * into v_member from members m where m.id = p_member and m.organization_id = v_org;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.manage', v_member.unit_id)) then
    perform app.save_problem('member_out_of_scope',
      jsonb_build_object('name', v_member.first_name_ar || ' ' || v_member.last_name_ar));
  end if;
  if v_member.archived_at is not null then
    raise exception 'certificate_request: this member is archived' using errcode = '22023';
  end if;

  if p_kind = 'rank' then
    if p_rank is null then perform app.save_problem('rank_required'); end if;
    if not exists (select 1 from programme_ranks r where r.id = p_rank and r.organization_id = v_org) then
      perform app.save_problem('rank_not_found');
    end if;
  elsif p_kind = 'badge' then
    if p_badge is null then perform app.save_problem('badge_required'); end if;
    if not exists (select 1 from badges b where b.id = p_badge and b.organization_id = v_org) then
      perform app.save_problem('badge_not_found');
    end if;
  elsif p_kind = 'activity' then
    if p_activity is null then perform app.save_problem('activity_required'); end if;
    if not exists (select 1 from activities a where a.id = p_activity and a.organization_id = v_org) then
      perform app.save_problem('activity_not_found');
    end if;
  elsif p_rank is not null or p_badge is not null or p_activity is not null then
    perform app.save_problem('subject_record_not_allowed', jsonb_build_object('kind', p_kind::text));
  end if;

  if exists (
    select 1 from certificate_requests q
     where q.member_id = p_member and q.kind = p_kind and q.subject_ar = v_subject
       and q.issued_on = v_day and q.state = 'pending'
  ) then
    raise exception 'certificate_request: the same certificate is already waiting for a decision' using errcode = '22023';
  end if;

  insert into certificate_requests (
    organization_id, template_id, member_id, kind, subject_ar, issued_on,
    rank_id, badge_id, activity_id, requested_by
  ) values (
    v_org, p_template, p_member, p_kind, v_subject, v_day,
    p_rank, p_badge, p_activity, app.current_user_id()
  )
  returning id into v_request;

  perform app.audit_write('certificate.requested', 'certificate_requests', v_request, 'create', 'success',
    jsonb_build_object('member_id', p_member, 'kind', p_kind::text, 'subject', v_subject,
                       'scout_code', v_member.scout_code), 'confidential');

  return v_request;
end $$;

revoke all on function app.certificate_request(uuid, app.certificate_kind, text, date, uuid, uuid, uuid, uuid) from public;
grant execute on function app.certificate_request(uuid, app.certificate_kind, text, date, uuid, uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- deciding, and minting the number

/**
 * Grants, refuses or withdraws an ask. Approving mints the serial and the verification code and writes the certificate
 * in the same transaction: either the number exists and the certificate does, or neither does.
 *
 * The decision needs `members.archive` (owner only, 0238) and the asker can never decide his own ask, whatever
 * permission he holds. A scout may withdraw his own ask, which mints nothing.
 */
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
    if not (app.is_admin() or app.has_permission('members.archive', null)) then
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

-- ---------------------------------------------------------------- reading the queue

/** The asks this account may see: its own, its stage's, or all of them for the owner. */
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
          or app.has_permission('members.archive', null)
          or q.requested_by = app.current_user_id()
          or app.member_in_scope(q.member_id))
   order by q.requested_at desc
   limit 200
$$;

revoke all on function app.certificate_requests_list(text) from public;
grant execute on function app.certificate_requests_list(text) to authenticated;

-- ---------------------------------------------------------------- the browser's doors

create or replace function public.certificate_request(
  p_template uuid, p_kind app.certificate_kind, p_subject_ar text, p_issued_on date, p_member uuid,
  p_rank uuid default null, p_badge uuid default null, p_activity uuid default null)
returns uuid language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.certificate_request(p_template, p_kind, p_subject_ar, p_issued_on, p_member, p_rank, p_badge, p_activity) $$;

create or replace function public.certificate_decide(p_request uuid, p_decision text, p_reason text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.certificate_decide(p_request, p_decision, p_reason) $$;

create or replace function public.certificate_requests_list(p_state text default 'pending')
returns table (
  id uuid, member_id uuid, member_name text, scout_code text, kind app.certificate_kind, subject_ar text,
  issued_on date, state app.certificate_request_state, requested_by uuid, requested_at timestamptz,
  decided_at timestamptz, decision_reason text, certificate_id uuid, serial text
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.certificate_requests_list(p_state) $$;

revoke all on function public.certificate_request(uuid, app.certificate_kind, text, date, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.certificate_request(uuid, app.certificate_kind, text, date, uuid, uuid, uuid, uuid) to authenticated;
revoke all on function public.certificate_decide(uuid, text, text) from public, anon;
grant execute on function public.certificate_decide(uuid, text, text) to authenticated;
revoke all on function public.certificate_requests_list(text) from public, anon;
grant execute on function public.certificate_requests_list(text) to authenticated;

-- ---------------------------------------------------------------- the direct path becomes the owner's override

-- `certificates_issue` mints a serial on the spot for anyone holding progression.manage at the member's unit, which
-- includes a stage leader — the very act the workflow above exists to separate from the ask. It stays, because the
-- owner may need to issue a paper by hand, and it becomes what it now is: the owner's own door. A stage leader asks
-- instead, and the ask is granted by someone else.
--
-- The door is shut at the grant rather than inside the body: execute is taken away from `authenticated` on the
-- implementation, and the browser's wrapper becomes security definer with the owner's permission checked in it, so the
-- only way in is through a function that asks `members.archive` first.
revoke all on function app.certificates_issue(uuid, app.certificate_kind, text, date, uuid[], uuid, uuid, uuid) from authenticated;

create or replace function public.certificates_issue(
  p_template uuid,
  p_kind app.certificate_kind,
  p_subject_ar text,
  p_issued_on date,
  p_members uuid[],
  p_rank uuid default null,
  p_badge uuid default null,
  p_activity uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('members.archive', null)) then
    raise exception 'certificates_issue: issuing directly is the owner''s override; a stage leader asks through certificate_request'
      using errcode = '42501';
  end if;
  return app.certificates_issue(p_template, p_kind, p_subject_ar, p_issued_on, p_members, p_rank, p_badge, p_activity);
end $$;

revoke all on function public.certificates_issue(uuid, app.certificate_kind, text, date, uuid[], uuid, uuid, uuid) from public, anon;
grant execute on function public.certificates_issue(uuid, app.certificate_kind, text, date, uuid[], uuid, uuid, uuid) to authenticated;

commit;
