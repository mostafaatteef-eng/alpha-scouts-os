-- 0155_badge_award_workflow.sql — M06: the three acts the curriculum's badge system needs and did not have.
--
-- What existed before this file: the 233 badges, the twelve rules, the catalogue read and a single
-- `award_programme_badge` that wrote `status = 'approved'` in one step, reachable only by the administrator
-- (`progression.manage`, which no role holds — `app.is_admin()` was the only way in). The screen drew the
-- catalogue and the counts; no leader could record that a scout had earned a badge, and nothing could take one back.
--
-- What this file adds, and why each act is its own function:
--
--   * **منح — `app.grant_badge`** records that the unit leader saw the scout meet the badge's requirements. The row
--     lands `pending`: the claim exists, with its evidence, and it does **not** count toward a rank
--     (`app.programme_state` counts `approved` only, 0080f — unchanged here).
--   * **اعتماد — `app.approve_badge`** is the deliberate second look that makes the badge official. It is what the
--     certificate rule counts from (one month, `programme_badge_rules.certificate_month`), and it is the step that
--     keeps a badge on a child's record from being one person's single click.
--   * **سحب — `app.revoke_badge`** takes an approved badge back, with the reason kept. The row is never deleted: the
--     claim existed, and the record says so. A badge granted in error and not yet approved is **withdrawn**
--     (`app.withdraw_badge`) by the person who granted it, and that claim leaves the table — the event log keeps it.
--
-- Permission codes: **no new key is added.** The acts read codes the catalogue already has and roles already hold
-- or the administrator already bypasses:
--
--   view    `progression.view`      (admin, leader)
--   grant   `progression.create`    (admin, leader)  ← the defect this file fixes: a leader could not record a badge
--   approve `progression.approve`   (nobody by template; `is_admin()` is the way in) — **the owner's decision of
--                                        2026-12-27: the leader records, the administrator approves.** `progression.manage`
--                                        stays in the guard as the wider code. See DECISIONS ADR-062.
--   revoke  `progression.manage`    (nobody by template; `is_admin()` always passes)
--
-- Every guard is `app.is_admin() or app.has_permission(...)`, the pattern 0059 set, so a code nobody holds closes the
-- action to nobody but the administrator instead of closing the screen to everyone.
--
-- One more thing this file does, because the workflow would otherwise be bypassable: `member_badges` had a row level
-- security policy that let anyone who can reach a member's unit write the row directly (0009). A direct insert could
-- set `status = 'approved'` and skip both the evidence and the approval. The write policy is narrowed to the
-- administrator, the same choice 0080a made for `member_rank_history`; the functions below are `security definer`, so
-- they are the only route a leader has — and every route through them is audited.

-- ---------------------------------------------------------------- what a row now remembers

alter table member_badges
  add column if not exists approved_by uuid references profiles(id),
  add column if not exists approved_at timestamptz,
  add column if not exists rejected_at timestamptz,
  add column if not exists reject_reason text;

comment on column member_badges.awarded_by is
  'The hand that recorded the claim (منح). Kept from 0005 and now written by app.grant_badge.';
comment on column member_badges.awarded_at is
  'When the claim was recorded. The rank counts a badge from this day, as 0080f already reads it.';
comment on column member_badges.approved_by is
  'The hand that approved the claim (اعتماد). Null on a row that is still pending.';
comment on column member_badges.approved_at is
  'When the claim was approved. The certificate rule counts one month from this day, not from the grant.';

-- A reason is part of a refusal and part of a withdrawal, and a refusal without one is not a record: the next reader
-- cannot tell a mistake from a disagreement.
alter table member_badges drop constraint if exists member_badges_revoke_reason_ck;
alter table member_badges add constraint member_badges_revoke_reason_ck
  check (status <> 'revoked' or nullif(btrim(coalesce(revoke_reason, '')), '') is not null);

alter table member_badges drop constraint if exists member_badges_reject_reason_ck;
alter table member_badges add constraint member_badges_reject_reason_ck
  check (status <> 'rejected' or nullif(btrim(coalesce(reject_reason, '')), '') is not null);

-- An approved row must say when it was approved: the certificate rule counts from that day, and a badge approved
-- with no day cannot say whether its certificate is late. The hand that approved it is recorded too, but it is not
-- made mandatory here: the rows that existed before this file were written by the one-step award, which stored no
-- approver, and a backfill that invented one would be a name nobody can check. 0157 fills both for those rows where
-- the hand is known, and the screen says nothing where it is not.
alter table member_badges drop constraint if exists member_badges_approved_ck;
alter table member_badges add constraint member_badges_approved_ck
  check (status <> 'approved' or approved_at is not null) not valid;

-- ---------------------------------------------------------------- the trail

create table if not exists member_badge_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  badge_id uuid not null references badges(id) on delete cascade,
  action text not null check (action in ('granted', 'approved', 'rejected', 'revoked', 'withdrawn')),
  actor_id uuid references profiles(id),
  acted_at timestamptz not null default now(),
  reason text,
  evidence text
);

comment on table member_badge_events is
  'Every move a badge made, and who made it. Append-only: the row it describes can be withdrawn, but the fact that it '
  'was granted on a day by a person stays. `withdrawn` is the only action whose member_badges row no longer exists.';

create index if not exists member_badge_events_member_idx on member_badge_events (member_id, acted_at desc);
create index if not exists member_badge_events_badge_idx on member_badge_events (badge_id, acted_at desc);

create or replace function app.member_badge_events_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'member_badge_events is append-only' using errcode = '42501';
end $$;

drop trigger if exists member_badge_events_no_update on member_badge_events;
create trigger member_badge_events_no_update before update or delete on member_badge_events
  for each row execute function app.member_badge_events_append_only();

alter table member_badge_events enable row level security;
-- Member data: no direct read and no direct write. The functions below are the route, and they ask the permission.
drop policy if exists member_badge_events_admin on member_badge_events;
create policy member_badge_events_admin on member_badge_events for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

revoke all on member_badge_events from anon;
revoke all on member_badge_events from authenticated;

-- The badge row itself: written by the functions only. Reading stays as 0009 had it (a leader reads their unit's
-- scouts), writing is the administrator's direct route or nobody's.
drop policy if exists member_badges_write on member_badges;
create policy member_badges_write on member_badges for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

-- ---------------------------------------------------------------- one member, one answer

-- Every write below starts here: the member, the unit the permission is asked on, the organisation, and the level the
-- curriculum puts them in. One function so the five acts cannot disagree about which unit they are asking about.
create or replace function app.badge_member_row(p_member uuid)
returns members
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_m members%rowtype;
begin
  select * into v_m from members m where m.id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  return v_m;
end $$;

revoke all on function app.badge_member_row(uuid) from public, anon, authenticated;

-- The evidence is what the leader saw, and it is optional in the source but not in practice: a badge with no evidence
-- is a name and nothing behind it. It stays optional here because the curriculum does not require a written note, and
-- a required field would make a leader type a full stop to get past it.
create or replace function app.grant_badge(p_member uuid, p_badges uuid[], p_evidence text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_level smallint;
  v_badge uuid;
  v_b badges%rowtype;
  v_id uuid;
  v_seen int := 0;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.create', v_m.unit_id)
                              or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to record a badge in this unit' using errcode = '42501';
  end if;

  if p_badges is null or array_length(p_badges, 1) is null then
    perform app.save_problem('badge_not_found');
  end if;

  v_level := app.member_programme_level(p_member);
  if v_level is null then
    perform app.save_problem('member_has_no_programme');
  end if;

  foreach v_badge in array p_badges loop
    v_seen := v_seen + 1;

    select * into v_b from badges b where b.id = v_badge and b.organization_id = v_m.organization_id;
    if not found then
      perform app.save_problem('badge_not_found');
    end if;
    -- The eleven rows the extraction flagged and the five it could not read are not awardable: the catalogue says so,
    -- and 0080f already refuses them on the one-step path. The same rule here, so the two paths agree.
    if v_b.review_state <> 'verified' then
      perform app.save_problem('badge_under_review', jsonb_build_object('review_state', v_b.review_state));
    end if;
    if v_b.programme_level is null or v_b.programme_level <> v_level then
      perform app.save_problem('badge_not_for_stage', jsonb_build_object('badge_level', v_b.programme_level::text,
                                                                        'member_level', v_level::text));
    end if;

    -- A badge the scout already holds is not granted twice. A pending claim is not granted twice either: the first
    -- one is still waiting for its answer, and a second would give the approver two rows to say the same thing about.
    if exists (select 1 from member_badges mb where mb.member_id = p_member and mb.badge_id = v_badge
                 and mb.status = 'approved') then
      perform app.save_problem('badge_already_awarded', jsonb_build_object('badge_id', v_badge::text));
    end if;
    if exists (select 1 from member_badges mb where mb.member_id = p_member and mb.badge_id = v_badge
                 and mb.status = 'pending') then
      perform app.save_problem('badge_already_pending', jsonb_build_object('badge_id', v_badge::text));
    end if;

    insert into member_badges (member_id, badge_id, status, evidence, awarded_by, awarded_at)
    values (p_member, v_badge, 'pending', nullif(btrim(coalesce(p_evidence, '')), ''), app.current_user_id(), now())
    on conflict (member_id, badge_id) do update
       set status = 'pending', evidence = excluded.evidence, awarded_by = excluded.awarded_by,
           awarded_at = excluded.awarded_at,
           approved_by = null, approved_at = null,
           rejected_at = null, reject_reason = null,
           revoked_at = null, revoke_reason = null
    returning id into v_id;

    insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, reason, evidence)
    values (v_m.organization_id, p_member, v_badge, 'granted', app.current_user_id(), null,
            nullif(btrim(coalesce(p_evidence, '')), ''));

    perform app.audit_write('progression.badge_granted', 'member_badges', v_id, 'create', 'success',
      jsonb_build_object('member_id', p_member, 'badge_id', v_badge, 'level', v_b.programme_level), 'internal');
  end loop;

  if v_seen = 0 then
    perform app.save_problem('badge_not_found');
  end if;

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.grant_badge(uuid, uuid[], text) from public, anon;
grant execute on function app.grant_badge(uuid, uuid[], text) to authenticated;

/**
 * The second look: pending claims become badges the record counts.
 *
 * `progression.approve` has no holder by template — it is reserved space for a role the owner has not designed — so the
 * guard is the 0059 pattern: the administrator always passes, and the day the owner gives the code to a post, that post
 * passes too. Who approves today is written down in DECISIONS ADR-062.
 */
create or replace function app.approve_badge(p_member uuid, p_badges uuid[])
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_badge uuid;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.approve', v_m.unit_id)
                              or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to approve a badge in this unit' using errcode = '42501';
  end if;

  if p_badges is null or array_length(p_badges, 1) is null then
    perform app.save_problem('badge_not_pending');
  end if;

  foreach v_badge in array p_badges loop
    select * into v_row from member_badges mb
     where mb.member_id = p_member and mb.badge_id = v_badge;
    if not found or v_row.status <> 'pending' then
      perform app.save_problem('badge_not_pending', jsonb_build_object('badge_id', v_badge::text));
    end if;

    update member_badges mb
       set status = 'approved', approved_by = app.current_user_id(), approved_at = now()
     where mb.id = v_row.id;

    insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id)
    values (v_m.organization_id, p_member, v_badge, 'approved', app.current_user_id());

    perform app.audit_write('progression.badge_approved', 'member_badges', v_row.id, 'update', 'success',
      jsonb_build_object('member_id', p_member, 'badge_id', v_badge), 'internal');
  end loop;

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.approve_badge(uuid, uuid[]) from public, anon;
grant execute on function app.approve_badge(uuid, uuid[]) to authenticated;

/**
 * A claim the approver does not accept. The reason is required: «rejected» with no sentence is a scout who cannot tell
 * what to do next, and a leader who cannot tell whether to record it again.
 */
create or replace function app.reject_badge(p_member uuid, p_badge uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.approve', v_m.unit_id)
                              or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to reject a badge in this unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    perform app.save_problem('reject_reason_required');
  end if;

  select * into v_row from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge;
  if not found or v_row.status <> 'pending' then
    perform app.save_problem('badge_not_pending');
  end if;

  update member_badges mb
     set status = 'rejected', rejected_at = now(), reject_reason = btrim(p_reason)
   where mb.id = v_row.id;

  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, reason)
  values (v_m.organization_id, p_member, p_badge, 'rejected', app.current_user_id(), btrim(p_reason));

  perform app.audit_write('progression.badge_rejected', 'member_badges', v_row.id, 'update', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge), 'internal');

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.reject_badge(uuid, uuid, text) from public, anon;
grant execute on function app.reject_badge(uuid, uuid, text) to authenticated;

/**
 * Taking an approved badge back (سحب). `progression.manage` or the administrator: a badge on a child's record is not
 * removed by the same click that added it, and the reason is required for the same reason a rejection's is.
 */
create or replace function app.revoke_badge(p_member uuid, p_badge uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to revoke a badge in this unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    perform app.save_problem('revoke_reason_required');
  end if;

  select * into v_row from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge;
  if not found or v_row.status <> 'approved' then
    perform app.save_problem('badge_not_approved');
  end if;

  update member_badges mb
     set status = 'revoked', revoked_at = now(), revoke_reason = btrim(p_reason)
   where mb.id = v_row.id;

  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, reason)
  values (v_m.organization_id, p_member, p_badge, 'revoked', app.current_user_id(), btrim(p_reason));

  perform app.audit_write('progression.badge_revoked', 'member_badges', v_row.id, 'update', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge), 'internal');

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.revoke_badge(uuid, uuid, text) from public, anon;
grant execute on function app.revoke_badge(uuid, uuid, text) to authenticated;

/**
 * The leader takes back their own claim, before anybody has approved it.
 *
 * The row leaves `member_badges` — a claim nobody accepted is not part of the scout's record — and the event log keeps
 * that it was made and withdrawn. Only the hand that recorded it, or the administrator, may withdraw it: an approver
 * who disagrees uses `reject_badge`, which leaves the refusal visible on the record instead of erasing it.
 */
create or replace function app.withdraw_badge(p_member uuid, p_badge uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_row member_badges%rowtype;
begin
  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.create', v_m.unit_id)
                              or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to withdraw a badge claim in this unit' using errcode = '42501';
  end if;

  select * into v_row from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge;
  if not found or v_row.status <> 'pending' then
    perform app.save_problem('badge_not_pending');
  end if;
  if not app.is_admin() and v_row.awarded_by is distinct from app.current_user_id() then
    perform app.save_problem('badge_not_yours_to_withdraw');
  end if;

  delete from member_badges mb where mb.id = v_row.id;

  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, evidence)
  values (v_m.organization_id, p_member, p_badge, 'withdrawn', app.current_user_id(), v_row.evidence);

  perform app.audit_write('progression.badge_withdrawn', 'member_badges', v_row.id, 'delete', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge), 'internal');

  return app.member_badge_ledger(p_member);
end $$;

revoke all on function app.withdraw_badge(uuid, uuid) from public, anon;
grant execute on function app.withdraw_badge(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- the public wrappers
-- Invoker wrappers, like every other module's (0032): the browser calls `public.*`, and the permission is asked inside.

create or replace function public.grant_badge(p_member uuid, p_badges uuid[], p_evidence text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.grant_badge(p_member, p_badges, p_evidence)
$$;

create or replace function public.approve_badge(p_member uuid, p_badges uuid[])
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.approve_badge(p_member, p_badges)
$$;

create or replace function public.reject_badge(p_member uuid, p_badge uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.reject_badge(p_member, p_badge, p_reason)
$$;

create or replace function public.revoke_badge(p_member uuid, p_badge uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.revoke_badge(p_member, p_badge, p_reason)
$$;

create or replace function public.withdraw_badge(p_member uuid, p_badge uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.withdraw_badge(p_member, p_badge)
$$;

revoke all on function public.grant_badge(uuid, uuid[], text) from public, anon;
revoke all on function public.approve_badge(uuid, uuid[]) from public, anon;
revoke all on function public.reject_badge(uuid, uuid, text) from public, anon;
revoke all on function public.revoke_badge(uuid, uuid, text) from public, anon;
revoke all on function public.withdraw_badge(uuid, uuid) from public, anon;

grant execute on function public.grant_badge(uuid, uuid[], text) to authenticated;
grant execute on function public.approve_badge(uuid, uuid[]) to authenticated;
grant execute on function public.reject_badge(uuid, uuid, text) to authenticated;
grant execute on function public.revoke_badge(uuid, uuid, text) to authenticated;
grant execute on function public.withdraw_badge(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- the one-step award, kept, and made to fit
--
-- `app.award_programme_badge` (0080f) is the administrator's single-step award, and the progression screen calls it.
-- It wrote `status = 'approved'` and no approver, which the constraint above now refuses — rightly: an approved row
-- with no day cannot say when its certificate fell due. So the function is corrected in place (`create or replace`, the
-- way 0058 corrected 0055's message) and nothing about who may call it, or what it refuses, changes:
--
--   * same guard: `progression.manage` on the member's unit, or the administrator;
--   * same refusals: `badge_under_review`, `badge_not_for_stage`, `badge_already_awarded`;
--   * same end state: an approved badge that the rank counts.
--
-- What it adds is the record: the day of the approval, the hand that made it, and the two events the workflow writes
-- for every badge. One state machine, two doors: the leader's two-step flow (`grant_badge` + `approve_badge`) and the
-- administrator's one-step award, which is both steps in one call by the person who is allowed to take them.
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
               and mb.status = 'approved') then
    perform app.save_problem('badge_already_awarded');
  end if;

  insert into member_badges (member_id, badge_id, status, evidence, awarded_by, awarded_at, approved_by, approved_at)
  values (p_member, p_badge, 'approved', nullif(btrim(coalesce(p_evidence, '')), ''), app.current_user_id(), now(),
          app.current_user_id(), now())
  on conflict (member_id, badge_id) do update
     set status = 'approved', evidence = excluded.evidence, awarded_by = excluded.awarded_by,
         awarded_at = excluded.awarded_at, approved_by = excluded.approved_by, approved_at = excluded.approved_at,
         rejected_at = null, reject_reason = null, revoked_at = null, revoke_reason = null
  returning id into v_id;

  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id, evidence)
  values (v_m.organization_id, p_member, p_badge, 'granted', app.current_user_id(),
          nullif(btrim(coalesce(p_evidence, '')), ''));
  insert into member_badge_events (organization_id, member_id, badge_id, action, actor_id)
  values (v_m.organization_id, p_member, p_badge, 'approved', app.current_user_id());

  perform app.audit_write('progression.badge_awarded', 'member_badges', v_id, 'create', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge, 'level', v_b.programme_level), 'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.award_programme_badge(uuid, uuid, text) from public;
grant execute on function app.award_programme_badge(uuid, uuid, text) to authenticated;
