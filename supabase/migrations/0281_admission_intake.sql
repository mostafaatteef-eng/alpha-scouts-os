-- 0281_admission_intake.sql — M03 comes back as the office's intake record, not as a public form.
--
-- 0077 removed the applications feature whole, and its reason still stands: the public form was closed by the owner
-- (B-30, B-31), so a queue fed by families duplicated «عضو جديد» with nothing in between. What that removal also took
-- was the record of a person who is **not yet a member**: the details taken at the counter, the papers they handed
-- over, and the decision with its decider, its day and its reason. A member row cannot hold that, because the member
-- does not exist until the decision is made.
--
-- So this file rebuilds exactly that half and nothing else:
--   * **no public form, no anonymous endpoint, no verification code** — B-30 and B-31 are settled, and 0017's window
--     and OTP tables are not recreated. Intake is a signed-in, permission-checked act by a member of staff;
--   * **the decision is its own append-only record** — who decided, when, why — because a disputed admission needs the
--     trail, and a status column can be overwritten (0016's rule, kept);
--   * **acceptance is the only path from an application to a member**, and it goes through the number allocator that
--     already exists (`app.issue_membership_number`, 0016, behind `app.guard_member_insert`), so no second way to
--     choose a membership number appears;
--   * **documents are HTTPS links**, the pattern B-04 settled and 0122 implements for a member's file. No bucket, no
--     upload path, no second way to store a file. On acceptance the submitted links are copied into the member's own
--     file, so the office keeps one place to look afterwards.
--
-- What this file deliberately does not do: it does not touch the direct «عضو جديد» path, and it does not remove the
-- duplication 0077 named (two ways to end up with a member row). That is the owner's decision, recorded as an open
-- question in the module's report, not something an agent settles by deleting a working screen.
--
-- Arabic is the working language of the counter, so the applicant's Arabic name is what is required; the English name
-- is optional and mirrors `members` (four parts, 0124).

-- ---------------------------------------------------------------- the vocabulary
-- Named for what the office does, not for the screen: received at the counter, being looked at, waiting on a paper,
-- accepted, refused, or withdrawn by the family.

create type app.admission_status as enum ('received', 'under_review', 'info_requested', 'accepted', 'rejected', 'withdrawn');
create type app.admission_decision as enum ('accepted', 'rejected');

-- ---------------------------------------------------------------- the application
-- One row per person who came to the counter. `reference` is what the office quotes on the phone and writes on the
-- folder, so it is unique and issued by the database, never typed.

create sequence app.admission_reference_seq;

create table public.admission_applications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  reference text not null unique,
  first_name_ar text not null,
  father_name_ar text not null,
  grandfather_name_ar text,
  last_name_ar text not null,
  first_name_en text,
  last_name_en text,
  gender app.gender not null,
  birth_date date not null,
  school text,
  requested_stage_id uuid references public.scout_stages(id) on delete restrict,
  requested_unit_id uuid references public.units(id) on delete restrict,
  guardian_name text not null,
  guardian_relation text not null,
  guardian_phone text not null,
  guardian_email text,
  status app.admission_status not null default 'received',
  notes text,
  received_at timestamptz not null default now(),
  decided_at timestamptz,
  is_synthetic boolean not null default false,
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admission_name_ck check (
    length(btrim(first_name_ar)) between 1 and 60
    and length(btrim(father_name_ar)) between 1 and 60
    and length(btrim(last_name_ar)) between 1 and 60
  ),
  constraint admission_birth_ck check (birth_date > date '1990-01-01' and birth_date < current_date),
  constraint admission_phone_ck check (guardian_phone ~ '^\+?[0-9]{8,15}$'),
  constraint admission_decided_ck check ((status in ('accepted', 'rejected')) = (decided_at is not null))
);

create index admission_applications_queue_idx
  on public.admission_applications (organization_id, status, received_at desc);

create index admission_applications_phone_idx
  on public.admission_applications (guardian_phone);

-- A duplicate at the counter is the normal mistake: the same child entered twice by two people. The index does not
-- refuse it — two children can share a name and a birthday — it makes the search that finds it cheap.
create index admission_applications_name_idx
  on public.admission_applications
  using gin (to_tsvector('simple',
    coalesce(first_name_ar, '') || ' ' || coalesce(father_name_ar, '') || ' ' ||
    coalesce(grandfather_name_ar, '') || ' ' || coalesce(last_name_ar, '')));

create trigger admission_applications_touch before update on public.admission_applications
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- the papers handed over
-- The same shape, the same checks and the same refusals as `member_document_links` (0122). A second way to store a
-- document would be a second set of rules about who may read a child's papers, and two answers to that question is
-- one answer too many.

create table public.admission_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.admission_applications(id) on delete cascade,
  kind text not null check (kind in (
    'personal_photo', 'birth_certificate', 'guardian_consent',
    'identity_document', 'certificate', 'other'
  )),
  description text not null check (length(btrim(description)) between 1 and 500),
  external_url text not null check (
    length(external_url) between 9 and 2048
    and external_url ~* '^https://[^/?#[:space:]@]+'
    and external_url !~ '[[:cntrl:]]'
    and external_url !~* '^https://[^/]*@'
  ),
  document_date date not null,
  expires_on date,
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references public.profiles(id),
  constraint admission_document_expiry_ck check (expires_on is null or expires_on >= document_date),
  constraint admission_document_archive_ck check ((archived_at is null) = (archived_by is null))
);

create index admission_documents_application_idx
  on public.admission_documents (application_id, document_date desc, created_at desc)
  where archived_at is null;

create trigger admission_documents_touch before update on public.admission_documents
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- the decision
-- Append-only, one per application, written only by `app.decide_admission`. A rejection needs a reason; so does an
-- acceptance, because the file that answers "why was this child admitted" is the same file that answers "why was that
-- one refused".

create table public.admission_decisions (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references public.admission_applications(id) on delete cascade,
  decision app.admission_decision not null,
  decided_by uuid not null references public.profiles(id),
  decided_at timestamptz not null default now(),
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  member_id uuid references public.members(id) on delete set null,
  membership_number text,
  constraint admission_decision_member_ck check (
    (decision = 'accepted') = (member_id is not null and membership_number is not null)
  )
);

create or replace function app.admission_decisions_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'an admission decision is append-only' using errcode = '42501';
end $$;

create trigger admission_decisions_immutable before update or delete on public.admission_decisions
  for each row execute function app.admission_decisions_append_only();

-- ---------------------------------------------------------------- who may do this
-- `is_admin() or has_permission(...)` everywhere (0059's pattern): a code no role holds must never be the only way in.
-- Both helpers are SECURITY DEFINER so a policy and a function ask the same question and cannot disagree.

create or replace function app.can_view_admissions()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin() or app.has_permission('applications.view', null)
$$;

create or replace function app.can_review_admissions()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin()
      or app.has_permission('applications.review', null)
      or app.has_permission('applications.approve', null)
$$;

revoke all on function app.can_view_admissions() from public, anon;
revoke all on function app.can_review_admissions() from public, anon;
grant execute on function app.can_view_admissions() to authenticated;
grant execute on function app.can_review_admissions() to authenticated;

-- ---------------------------------------------------------------- record an application
-- The counter's form. Everything it accepts is declared here; nothing else is stored.

create or replace function app.record_admission(p_payload jsonb, p_organization uuid default null)
returns table (application_id uuid, reference text)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
  v_ref text;
  v_status app.admission_status;
  v_org uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('applications.create', null)) then
    raise exception 'not permitted to record an application' using errcode = '42501';
  end if;
  v_org := coalesce(p_organization, app.current_organization_id());
  if v_org is null or not exists (select 1 from organizations o where o.id = v_org) then
    raise exception 'unknown organization' using errcode = '23503';
  end if;
  if coalesce(btrim(p_payload ->> 'first_name_ar'), '') = ''
     or coalesce(btrim(p_payload ->> 'father_name_ar'), '') = ''
     or coalesce(btrim(p_payload ->> 'last_name_ar'), '') = '' then
    raise exception 'an application needs the applicant name in Arabic' using errcode = '23502';
  end if;
  if coalesce(btrim(p_payload ->> 'guardian_name'), '') = ''
     or coalesce(btrim(p_payload ->> 'guardian_phone'), '') = ''
     or coalesce(btrim(p_payload ->> 'guardian_relation'), '') = '' then
    raise exception 'an application needs the guardian name, relation and phone' using errcode = '23502';
  end if;
  if coalesce(p_payload ->> 'birth_date', '') = '' or coalesce(p_payload ->> 'gender', '') = '' then
    raise exception 'an application needs the birth date and gender' using errcode = '23502';
  end if;

  -- A status other than `received` at creation is not a decision: it would carry a decided_at that no decision row
  -- backs. The two columns are written together or not at all, so the only accepted input here is the default.
  v_status := coalesce(nullif(p_payload ->> 'status', '')::app.admission_status, 'received');
  if v_status <> 'received' then
    raise exception 'an application is recorded as received; a decision is recorded separately'
      using errcode = '23514';
  end if;

  v_ref := 'APP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('app.admission_reference_seq')::text, 4, '0');

  insert into public.admission_applications (
    organization_id, reference, first_name_ar, father_name_ar, grandfather_name_ar, last_name_ar,
    first_name_en, last_name_en, gender, birth_date, school, requested_stage_id, requested_unit_id,
    guardian_name, guardian_relation, guardian_phone, guardian_email, notes,
    is_synthetic, created_by, updated_by
  ) values (
    v_org, v_ref,
    btrim(p_payload ->> 'first_name_ar'),
    btrim(p_payload ->> 'father_name_ar'),
    nullif(btrim(coalesce(p_payload ->> 'grandfather_name_ar', '')), ''),
    btrim(p_payload ->> 'last_name_ar'),
    nullif(btrim(coalesce(p_payload ->> 'first_name_en', '')), ''),
    nullif(btrim(coalesce(p_payload ->> 'last_name_en', '')), ''),
    (p_payload ->> 'gender')::app.gender,
    (p_payload ->> 'birth_date')::date,
    nullif(btrim(coalesce(p_payload ->> 'school', '')), ''),
    nullif(p_payload ->> 'requested_stage_id', '')::uuid,
    nullif(p_payload ->> 'requested_unit_id', '')::uuid,
    btrim(p_payload ->> 'guardian_name'),
    btrim(p_payload ->> 'guardian_relation'),
    btrim(p_payload ->> 'guardian_phone'),
    nullif(btrim(coalesce(p_payload ->> 'guardian_email', '')), ''),
    nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''),
    coalesce((p_payload ->> 'is_synthetic')::boolean, false),
    app.current_user_id(), app.current_user_id()
  )
  returning id into v_id;

  application_id := v_id;
  reference := v_ref;
  return next;
end $$;

-- ---------------------------------------------------------------- decide, and convert
-- Acceptance writes three things in one transaction: the member, the guardian link, and the decision that records who
-- did it. The papers the family handed over are copied into the member's own file, so the office stops needing the
-- application to answer "what do we hold for this child".

create or replace function app.decide_admission(
  p_application uuid,
  p_decision app.admission_decision,
  p_reason text,
  p_stage uuid default null,
  p_unit uuid default null)
returns table (member_id uuid, membership_number text)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  a public.admission_applications%rowtype;
  v_number text;
  v_member uuid;
  v_guardian uuid;
  v_stage uuid;
  v_unit uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not app.can_review_admissions() then
    raise exception 'not permitted to decide an application' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'a decision needs a reason' using errcode = '23502';
  end if;

  -- The lock serialises two clerks deciding the same application at the same moment.
  select * into a from public.admission_applications where id = p_application for update;
  if not found then
    raise exception 'unknown application' using errcode = '23503';
  end if;
  if a.status in ('accepted', 'rejected', 'withdrawn') then
    raise exception 'this application is already %', a.status using errcode = '23505';
  end if;

  if p_decision = 'rejected' then
    update public.admission_applications
       set status = 'rejected', decided_at = now()
     where id = a.id;
    insert into public.admission_decisions (application_id, decision, decided_by, reason)
    values (a.id, 'rejected', app.current_user_id(), btrim(p_reason));
    member_id := null;
    membership_number := null;
    return next;
    return;
  end if;

  -- Acceptance needs a placement. The stage and unit asked for at the counter are the default; the deciding person may
  -- change either, because the queue and the capacity are facts the counter does not know.
  v_stage := coalesce(p_stage, a.requested_stage_id);
  v_unit := coalesce(p_unit, a.requested_unit_id);
  if v_stage is null then
    raise exception 'an acceptance needs the stage the member joins' using errcode = '23502';
  end if;
  if v_unit is null then
    raise exception 'an acceptance needs the unit the member joins' using errcode = '23502';
  end if;

  v_number := app.issue_membership_number(a.organization_id);

  insert into public.members (
    organization_id, scout_code, first_name_ar, father_name_ar, grandfather_name_ar, last_name_ar,
    first_name_en, last_name_en, gender, birth_date, stage_id, unit_id, status, joined_on, school, is_synthetic
  ) values (
    a.organization_id, v_number, a.first_name_ar, a.father_name_ar, a.grandfather_name_ar, a.last_name_ar,
    a.first_name_en, a.last_name_en, a.gender, a.birth_date, v_stage, v_unit, 'active', current_date, a.school,
    a.is_synthetic
  )
  returning id into v_member;

  -- One guardian row per phone, not one per application: a second child from the same family must not create a second
  -- guardian the parent portal would treat as a stranger.
  select g.id into v_guardian from public.guardians g where g.phone = a.guardian_phone order by g.created_at limit 1;
  if v_guardian is null then
    insert into public.guardians (full_name, phone, email)
    values (a.guardian_name, a.guardian_phone, a.guardian_email)
    returning id into v_guardian;
  end if;
  insert into public.member_guardians (member_id, guardian_id, relation, is_primary)
  values (v_member, v_guardian, a.guardian_relation, true)
  on conflict do nothing;

  insert into public.member_document_links (
    member_id, kind, description, external_url, document_date, expires_on, created_by, updated_by
  )
  select v_member, d.kind, d.description, d.external_url, d.document_date, d.expires_on,
         app.current_user_id(), app.current_user_id()
    from public.admission_documents d
   where d.application_id = a.id and d.archived_at is null;

  update public.admission_applications
     set status = 'accepted', decided_at = now()
   where id = a.id;

  insert into public.admission_decisions (application_id, decision, decided_by, reason, member_id, membership_number)
  values (a.id, 'accepted', app.current_user_id(), btrim(p_reason), v_member, v_number);

  member_id := v_member;
  membership_number := v_number;
  return next;
end $$;

-- ---------------------------------------------------------------- withdraw
-- A family that changes its mind. Not a decision, so it writes no decision row: it closes the application with the
-- reason in `notes`, and the trail says who closed it (the audit trigger).

create or replace function app.withdraw_admission(p_application uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare a public.admission_applications%rowtype;
begin
  if not app.can_review_admissions() then
    raise exception 'not permitted to close an application' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'closing an application needs a reason' using errcode = '23502';
  end if;
  select * into a from public.admission_applications where id = p_application for update;
  if not found then
    raise exception 'unknown application' using errcode = '23503';
  end if;
  if a.status in ('accepted', 'rejected', 'withdrawn') then
    raise exception 'this application is already %', a.status using errcode = '23505';
  end if;
  update public.admission_applications
     set status = 'withdrawn',
         notes = btrim(coalesce(notes || E'\n', '') || btrim(p_reason))
   where id = a.id;
end $$;

-- ---------------------------------------------------------------- the queue the office reads
create or replace function app.admission_queue(p_status app.admission_status default null, p_organization uuid default null)
returns table (
  application_id uuid, reference text, full_name_ar text, gender app.gender, birth_date date,
  stage_ar text, unit_ar text, guardian_name text, guardian_phone text, guardian_relation text,
  status app.admission_status, received_at timestamptz, documents int, documents_expired int,
  decided_at timestamptz, decided_by_name text, decision_reason text, membership_number text,
  member_id uuid, is_synthetic boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_org uuid;
begin
  if not app.can_view_admissions() then
    raise exception 'not permitted to read applications' using errcode = '42501';
  end if;
  v_org := coalesce(p_organization, app.current_organization_id());
  return query
    select a.id, a.reference,
           concat_ws(' ', a.first_name_ar, a.father_name_ar, a.grandfather_name_ar, a.last_name_ar),
           a.gender, a.birth_date, st.name_ar, u.name_ar,
           a.guardian_name, a.guardian_phone, a.guardian_relation,
           a.status, a.received_at,
           (select count(*)::int from admission_documents d
             where d.application_id = a.id and d.archived_at is null),
           (select count(*)::int from admission_documents d
             where d.application_id = a.id and d.archived_at is null
               and d.expires_on is not null and d.expires_on < current_date),
           d.decided_at, p.full_name_ar, d.reason, d.membership_number, d.member_id, a.is_synthetic
      from admission_applications a
      left join scout_stages st on st.id = a.requested_stage_id
      left join units u on u.id = a.requested_unit_id
      left join admission_decisions d on d.application_id = a.id
      left join profiles p on p.id = d.decided_by
     where a.organization_id = v_org
       and (p_status is null or a.status = p_status)
     order by (a.status in ('received', 'under_review', 'info_requested')) desc, a.received_at;
end $$;

-- ---------------------------------------------------------------- the screen's own answer
create or replace function app.admission_capabilities()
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
    'view',    app.can_view_admissions(),
    'create',  (app.is_admin() or app.has_permission('applications.create', null)),
    'decide',  app.can_review_admissions(),
    'archive', (app.is_admin() or app.has_permission('applications.archive', null))
  );
end $$;

revoke all on function app.admission_capabilities() from public;
grant execute on function app.admission_capabilities() to authenticated;

create or replace function public.admission_capabilities()
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.admission_capabilities()
$$;

revoke all on function public.admission_capabilities() from public, anon;
grant execute on function public.admission_capabilities() to authenticated;

-- ---------------------------------------------------------------- the door
-- 0099's shape, which is the shape that survives being widened again: the body the door answers with is **renamed**,
-- never replaced, and the new key is appended where every reader goes through. A file that wrote a fixed body here
-- would delete every key added after it was written — the exact defect the project hit three times on 2026-12-27.

do $$
begin
  if to_regprocedure('app.my_capabilities_door_0281()') is null then
    alter function app.my_capabilities() rename to my_capabilities_door_0281;
  end if;
end $$;

revoke all on function app.my_capabilities_door_0281() from public, anon, authenticated;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.my_capabilities_door_0281()
         || jsonb_build_object(
              'applications', (app.is_admin()
                               or app.has_permission('applications.view', null)
                               or app.has_permission('applications.create', null)))
$$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;

-- ---------------------------------------------------------------- the permission catalogue
-- 0077 deleted the `applications` module from the catalogue with the feature. The codes this file asks for come back;
-- the rest of the module's eleven stay deleted, because a code no screen asks for is a row a role editor offers and
-- nothing honours. `0012`'s action set is unchanged — these are the same codes, re-published.

insert into permissions (code, module, description) values
  ('applications.view',    'applications', 'Membership applications - view'),
  ('applications.create',  'applications', 'Membership applications - record'),
  ('applications.review',  'applications', 'Membership applications - review and decide'),
  ('applications.approve', 'applications', 'Membership applications - approve'),
  ('applications.archive', 'applications', 'Membership applications - close without a decision')
on conflict (code) do nothing;

-- The administrator holds the module through `is_admin()`, and the rows below make the roles screen show it rather
-- than show an empty module. The leader template gets nothing: intake is office work, and «السيستم للقادة مش موظفين»
-- is about the screens a leader runs, not about who takes an application at the counter.
insert into role_permissions (role_code, permission_code)
select 'admin', p.code
  from permissions p
 where p.module = 'applications'
   and p.code in ('applications.view', 'applications.create', 'applications.review', 'applications.approve')
on conflict do nothing;

-- ---------------------------------------------------------------- rls
alter table public.admission_applications enable row level security;
alter table public.admission_documents enable row level security;
alter table public.admission_decisions enable row level security;

grant select on public.admission_applications to authenticated;
grant select, insert, update on public.admission_documents to authenticated;
grant select on public.admission_decisions to authenticated;

create policy admission_applications_read on public.admission_applications
  for select to authenticated using (app.can_view_admissions());
create policy admission_applications_update on public.admission_applications
  for update to authenticated
  using (app.can_review_admissions()) with check (app.can_review_admissions());
-- No insert and no delete policy: an application is recorded by `app.record_admission`, and a record that a family
-- came to the counter is not something the office deletes.

create policy admission_documents_read on public.admission_documents
  for select to authenticated
  using (app.can_view_admissions() and exists (
    select 1 from admission_applications a where a.id = application_id));
create policy admission_documents_insert on public.admission_documents
  for insert to authenticated
  with check (
    app.can_review_admissions()
    and created_by = app.current_user_id()
    and updated_by = app.current_user_id()
    and exists (select 1 from admission_applications a where a.id = application_id));
create policy admission_documents_update on public.admission_documents
  for update to authenticated
  using (app.can_review_admissions()) with check (updated_by = app.current_user_id());
-- No delete policy: a paper is archived, never removed, because the decision may have been taken on it.

create policy admission_decisions_read on public.admission_decisions
  for select to authenticated using (app.can_view_admissions());
-- No insert, update or delete policy: `app.decide_admission` writes the row, and the table refuses the rest even to
-- the owner of the database.

-- ---------------------------------------------------------------- audit
create trigger admission_applications_audit after insert or update on public.admission_applications
  for each row execute function app.audit_row();
create trigger admission_documents_audit after insert or update on public.admission_documents
  for each row execute function app.audit_row();
create trigger admission_decisions_audit after insert on public.admission_decisions
  for each row execute function app.audit_row();

-- ---------------------------------------------------------------- execute grants
revoke all on function app.record_admission(jsonb, uuid) from public, anon;
revoke all on function app.decide_admission(uuid, app.admission_decision, text, uuid, uuid) from public, anon;
revoke all on function app.withdraw_admission(uuid, text) from public, anon;
revoke all on function app.admission_queue(app.admission_status, uuid) from public, anon;

grant execute on function app.record_admission(jsonb, uuid) to authenticated;
grant execute on function app.decide_admission(uuid, app.admission_decision, text, uuid, uuid) to authenticated;
grant execute on function app.withdraw_admission(uuid, text) to authenticated;
grant execute on function app.admission_queue(app.admission_status, uuid) to authenticated;

comment on table public.admission_applications is
  'M03 intake, entered by staff at the counter. No public form and no anonymous path (B-30, B-31).';
comment on table public.admission_documents is
  'External HTTPS links only, by owner decision B-04; the same shape as member_document_links (0122).';
comment on table public.admission_decisions is
  'Append-only. Acceptance is the only path from an application to a member row, and it issues the number through 0016.';
-- Records itself, so the drift gate can see it and the harness proves the row exists.
insert into supabase_migrations.schema_migrations (version, name)
values ('0281', 'admission_intake')
on conflict (version) do nothing;
