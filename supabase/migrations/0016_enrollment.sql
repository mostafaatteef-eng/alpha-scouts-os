-- 0016_enrollment.sql — enrolment applications and the approval record (M03).
--
-- Two rules shape this file:
--   1. A member is created only by a server-side function. The membership number comes
--      from the sequence, and any path that lets a client choose the number defeats the
--      numbering entirely. `app.guard_member_insert()` refuses a member row unless the
--      number was issued in the same transaction by the allocator.
--   2. An approval is its own record: who decided, when, why. It is not a status column
--      on the application, because a disputed admission needs the decision trail, and a
--      status column can be overwritten.
--
-- There is no public self-registration path in this migration. Opening one is a security
-- decision for the owner (BLOCKERS.md B-28), not an implementation detail.

create type app.application_status as enum ('submitted','under_review','approved','rejected','withdrawn');
create type app.application_decision as enum ('approved','rejected');
create type app.application_source as enum ('counter','import','public_form');

create table applications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  reference text not null unique,
  first_name_ar text not null,
  last_name_ar text not null,
  first_name_en text,
  last_name_en text,
  gender app.gender not null,
  birth_date date not null,
  school text,
  requested_stage_id uuid references scout_stages(id) on delete restrict,
  requested_unit_id uuid references units(id) on delete restrict,
  guardian_name text not null,
  guardian_phone text not null,
  guardian_relation text not null,
  guardian_email text,
  status app.application_status not null default 'submitted',
  source app.application_source not null default 'counter',
  submitted_at timestamptz not null default now(),
  decided_at timestamptz,
  is_synthetic boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint applications_birth_ck check (birth_date > date '1990-01-01' and birth_date < current_date),
  constraint applications_phone_ck check (guardian_phone ~ '^\+?[0-9]{8,15}$'),
  constraint applications_decided_ck check ((status in ('approved','rejected')) = (decided_at is not null))
);

create index applications_status_idx on applications (organization_id, status, submitted_at desc);
create index applications_stage_idx on applications (requested_stage_id);

-- Append-only decision trail. One final decision per application.
create table application_decisions (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references applications(id) on delete cascade,
  decision app.application_decision not null,
  decided_by uuid references profiles(id),
  decided_at timestamptz not null default now(),
  reason text not null,
  member_id uuid references members(id) on delete set null,
  membership_number text,
  unique (application_id)
);

create or replace function app.decisions_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'application decisions are append-only' using errcode = '42501';
end $$;

create trigger application_decisions_immutable before update or delete on application_decisions
  for each row execute function app.decisions_append_only();

create trigger applications_touch before update on applications
  for each row execute function app.touch_updated_at();

-- A member row must carry a number the allocator issued in this transaction.
create or replace function app.guard_member_insert() returns trigger
language plpgsql as $$
declare v_issued text;
begin
  -- The guard is about the client role. A migration, a test fixture or a backend job runs
  -- as the owner and is not the path this protects; the allocator is the only client path.
  if current_user <> 'authenticated' then
    return new;
  end if;
  v_issued := current_setting('app.issued_membership_number', true);
  if v_issued is null or v_issued = '' or v_issued <> new.scout_code then
    raise exception 'a member is created through app.approve_application or app.import_member, not by direct insert'
      using errcode = '42501';
  end if;
  return new;
end $$;

create trigger members_number_issued before insert on members
  for each row execute function app.guard_member_insert();

-- Internal: allocate and mark the transaction so the guard above accepts exactly this number.
create or replace function app.issue_membership_number(p_organization uuid)
returns text
language plpgsql security definer set search_path = public, app as $$
declare v_number text;
begin
  v_number := app.next_membership_number(p_organization);
  perform set_config('app.issued_membership_number', v_number, true);
  return v_number;
end $$;

revoke all on function app.issue_membership_number(uuid) from public;
grant execute on function app.issue_membership_number(uuid) to authenticated;

-- ---------------------------------------------------------------- submit
create or replace function app.submit_application(p_organization uuid, p_payload jsonb)
returns table (application_id uuid, reference text)
language plpgsql security definer set search_path = public, app as $$
declare v_id uuid; v_ref text; v_seq int;
begin
  if not (app.is_admin() or app.has_permission('applications.create', null)) then
    raise exception 'not permitted to record an application' using errcode = '42501';
  end if;
  if coalesce(p_payload ->> 'first_name_ar', '') = '' or coalesce(p_payload ->> 'last_name_ar', '') = '' then
    raise exception 'an application needs the applicant name in Arabic' using errcode = '23502';
  end if;
  if coalesce(p_payload ->> 'guardian_phone', '') = '' then
    raise exception 'an application needs a guardian phone' using errcode = '23502';
  end if;
  select count(*) + 1 into v_seq from applications a where a.organization_id = p_organization;
  v_ref := 'APP-' || to_char(now(), 'YYYY') || '-' || lpad(v_seq::text, 4, '0');

  insert into applications (
    organization_id, reference, first_name_ar, last_name_ar, first_name_en, last_name_en,
    gender, birth_date, school, requested_stage_id, requested_unit_id,
    guardian_name, guardian_phone, guardian_relation, guardian_email, source, notes
  ) values (
    p_organization, v_ref,
    p_payload ->> 'first_name_ar', p_payload ->> 'last_name_ar',
    nullif(p_payload ->> 'first_name_en', ''), nullif(p_payload ->> 'last_name_en', ''),
    (p_payload ->> 'gender')::app.gender, (p_payload ->> 'birth_date')::date,
    nullif(p_payload ->> 'school', ''),
    nullif(p_payload ->> 'requested_stage_id', '')::uuid,
    nullif(p_payload ->> 'requested_unit_id', '')::uuid,
    p_payload ->> 'guardian_name', p_payload ->> 'guardian_phone', p_payload ->> 'guardian_relation',
    nullif(p_payload ->> 'guardian_email', ''),
    coalesce(nullif(p_payload ->> 'source', '')::app.application_source, 'counter'),
    nullif(p_payload ->> 'notes', '')
  ) returning id into v_id;

  application_id := v_id; reference := v_ref; return next;
end $$;

-- ---------------------------------------------------------------- decide
create or replace function app.decide_application(
  p_application uuid,
  p_decision app.application_decision,
  p_reason text
)
returns table (member_id uuid, membership_number text)
language plpgsql security definer set search_path = public, app as $$
declare a applications%rowtype; v_number text; v_member uuid; v_guardian uuid; v_stage uuid;
begin
  if not (app.is_admin() or app.has_permission('applications.approve', null)) then
    raise exception 'not permitted to decide an application' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'a decision needs a reason' using errcode = '23502';
  end if;

  -- The lock serialises two approvers on the same application.
  select * into a from applications where id = p_application for update;
  if not found then
    raise exception 'unknown application' using errcode = '23503';
  end if;
  if a.status in ('approved', 'rejected', 'withdrawn') then
    raise exception 'this application is already %', a.status using errcode = '23505';
  end if;

  if p_decision = 'rejected' then
    update applications set status = 'rejected', decided_at = now() where id = a.id;
    insert into application_decisions (application_id, decision, decided_by, reason)
    values (a.id, 'rejected', app.current_user_id(), btrim(p_reason));
    member_id := null; membership_number := null; return next;
    return;
  end if;

  v_stage := a.requested_stage_id;
  if v_stage is null then
    raise exception 'an approval needs the stage the member joins' using errcode = '23502';
  end if;
  if a.requested_unit_id is null then
    raise exception 'an approval needs the unit the member joins' using errcode = '23502';
  end if;

  v_number := app.issue_membership_number(a.organization_id);

  insert into members (organization_id, scout_code, first_name_ar, last_name_ar, first_name_en, last_name_en,
                       gender, birth_date, stage_id, unit_id, status, joined_on, school, is_synthetic)
  values (a.organization_id, v_number, a.first_name_ar, a.last_name_ar, a.first_name_en, a.last_name_en,
          a.gender, a.birth_date, v_stage, a.requested_unit_id, 'active', current_date, a.school, a.is_synthetic)
  returning id into v_member;

  insert into guardians (full_name, phone, email)
  values (a.guardian_name, a.guardian_phone, a.guardian_email)
  returning id into v_guardian;
  insert into member_guardians (member_id, guardian_id, relation, is_primary)
  values (v_member, v_guardian, a.guardian_relation, true);

  update applications set status = 'approved', decided_at = now() where id = a.id;
  insert into application_decisions (application_id, decision, decided_by, reason, member_id, membership_number)
  values (a.id, 'approved', app.current_user_id(), btrim(p_reason), v_member, v_number);

  member_id := v_member; membership_number := v_number; return next;
end $$;

-- Import of a member that already has an external number (legacy records). The number is
-- recorded as given, with the source marked, so an imported card can be traced.
create or replace function app.import_member(p_organization uuid, p_payload jsonb, p_external_number text)
returns uuid
language plpgsql security definer set search_path = public, app as $$
declare v_member uuid;
begin
  if not (app.is_admin() or app.has_permission('members.create', null)) then
    raise exception 'not permitted to import a member' using errcode = '42501';
  end if;
  perform set_config('app.issued_membership_number', p_external_number, true);
  insert into members (organization_id, scout_code, first_name_ar, last_name_ar, gender, birth_date,
                       stage_id, unit_id, status, joined_on, is_synthetic)
  values (p_organization, p_external_number, p_payload ->> 'first_name_ar', p_payload ->> 'last_name_ar',
          (p_payload ->> 'gender')::app.gender, (p_payload ->> 'birth_date')::date,
          (p_payload ->> 'stage_id')::uuid, (p_payload ->> 'unit_id')::uuid,
          coalesce(nullif(p_payload ->> 'status', '')::app.member_status, 'active'),
          nullif(p_payload ->> 'joined_on', '')::date, coalesce((p_payload ->> 'synthetic')::boolean, true))
  returning id into v_member;
  return v_member;
end $$;

-- ---------------------------------------------------------------- read model
create or replace function app.pending_applications(p_organization uuid, p_status app.application_status default 'submitted')
returns table (
  application_id uuid, reference text, full_name_ar text, gender app.gender, birth_date date,
  requested_stage_ar text, requested_unit_ar text, guardian_name text, guardian_phone text,
  status app.application_status, submitted_at timestamptz, is_synthetic boolean,
  decision text, decided_at timestamptz, decided_by_name text, decision_reason text
)
language sql stable as $$
  select a.id, a.reference, (a.first_name_ar || ' ' || a.last_name_ar), a.gender, a.birth_date,
         st.name_ar, u.name_ar, a.guardian_name, a.guardian_phone, a.status, a.submitted_at, a.is_synthetic,
         d.decision::text, d.decided_at, p.full_name_ar, d.reason
  from applications a
  left join scout_stages st on st.id = a.requested_stage_id
  left join units u on u.id = a.requested_unit_id
  left join application_decisions d on d.application_id = a.id
  left join profiles p on p.id = d.decided_by
  where a.organization_id = p_organization
    and (p_status is null or a.status = p_status)
  order by a.submitted_at
$$;

-- ---------------------------------------------------------------- rls
alter table applications enable row level security;
alter table application_decisions enable row level security;

create policy applications_read on applications for select to authenticated
  using (app.is_admin() or app.has_permission('applications.view', null));
create policy applications_write on applications for update to authenticated
  using (app.is_admin() or app.has_permission('applications.review', null))
  with check (app.is_admin() or app.has_permission('applications.review', null));
-- No insert policy: an application is created by app.submit_application only.

create policy decisions_read on application_decisions for select to authenticated
  using (app.is_admin() or app.has_permission('applications.view', null));
-- No insert/update/delete policy: the decision row is written by app.decide_application,
-- and the table refuses updates and deletes even for the owner of the database.

create trigger applications_audit after insert or update on applications
  for each row execute function app.audit_row();
create trigger application_decisions_audit after insert on application_decisions
  for each row execute function app.audit_row();

grant select, update on applications to authenticated;
grant select on application_decisions to authenticated;
grant execute on function app.submit_application(uuid, jsonb) to authenticated;
grant execute on function app.decide_application(uuid, app.application_decision, text) to authenticated;
grant execute on function app.import_member(uuid, jsonb, text) to authenticated;
grant execute on function app.pending_applications(uuid, app.application_status) to authenticated;
