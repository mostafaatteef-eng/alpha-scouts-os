-- 0091_guardian_consents.sql — M09: the guardian's consent, recorded, versioned, and withdrawable.
--
-- 0090 gave the wording a version. This file gives the parent's answer a record. Five rules, each enforced in
-- the database rather than in a screen:
--
--   1. **A consent pins the version it was given against.** `text_id` and `text_version` are written from the
--      published version at the moment of recording and are never updated afterwards. A later wording change is
--      a new version and a new consent; it never rewrites what a parent agreed to.
--   2. **A recorded answer is immutable.** A trigger refuses every change except the one the domain has: a
--      granted consent moving to `withdrawn`, with its date. A refusal is a record too — "لا أوافق" is an
--      answer the organisation has to be able to show it received, not an empty form.
--   3. **Withdrawal is a path, not a sentence.** A withdrawal row carries the date, who asked, the channel and
--      what processing stopped; the consent's status moves to `withdrawn` in the same transaction, and the
--      member's future registrations are cancelled and counted. The record itself is never deleted: that is
--      the one thing that survives a withdrawal, because it is the proof that the request was honoured.
--   4. **The guardian reaches the form through a link, not an account.** Guardians are phone numbers in this
--      product (M04), not users, so the form is opened by a single-use token bound to one member, delivered by
--      the administration and re-checked against the member's membership code. The token is stored hashed; the
--      raw value exists once, in the response that created it.
--   5. **The three open decisions are data, one column each.** Whether the birth date is required, what a
--      refusal blocks, and whether the guardian's phone is verified before the consent is recorded are three
--      settings, read in one place (`app.consent_settings`) and changed in one place. The owner's answer to
--      each changes one column and one branch, and nothing else in the product moves.
--
-- What this module does **not** do: it does not collect the national ID (the owner removed it), it does not
-- send an SMS (no provider is connected), and it does not author any legal wording (0090 stores the owner's).

-- ---------------------------------------------------------------- the three open decisions

create table if not exists consent_settings (
  organization_id uuid primary key references organizations(id) on delete cascade,
  -- OD-1, decided 2026-12-27: the date of birth is a required field in section 1. The column stays so the
  -- organisation can record the decision, and it is true by default because that is the answer given.
  birth_date_required boolean not null default true,
  -- OD-2. Section 2 says the consent is "required to complete electronic registration", so the default reading
  -- is that "لا أوافق" blocks electronic registration. `paper_continues` keeps the paper route open instead.
  -- OD-2, decided 2026-12-27: "لا أوافق" stops electronic registration. There is no paper route inside the
  -- system, so this column holds one value and the branch that read it is gone.
  refusal_effect text not null default 'blocks_electronic'
    check (refusal_effect = 'blocks_electronic'),
  -- OD-3, decided 2026-12-27: there is no verification of the guardian. The consent is a declaration, and this
  -- column holds one value so nothing in the record can ever claim a check that did not happen.
  guardian_verification text not null default 'declaration'
    check (guardian_verification = 'declaration'),
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id)
);

alter table consent_settings enable row level security;
revoke all on consent_settings from anon, authenticated;
grant select on consent_settings to authenticated;

drop policy if exists consent_settings_read on consent_settings;
create policy consent_settings_read on consent_settings for select to authenticated
  using (app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null));

-- One row per organisation, created on first read of the settings rather than by the migration: a migration runs
-- before any organisation exists on a fresh database.
create or replace function app.consent_settings(p_organization uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid := coalesce(p_organization, app.current_organization_id());
  v_row consent_settings%rowtype;
begin
  if not (app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to read the consent settings' using errcode = '42501';
  end if;
  if v_org is null then
    perform app.save_problem('organization_missing');
  end if;

  insert into consent_settings (organization_id) values (v_org) on conflict (organization_id) do nothing;
  select * into v_row from consent_settings s where s.organization_id = v_org;

  return jsonb_build_object(
    'birth_date_required', v_row.birth_date_required,
    'refusal_effect', v_row.refusal_effect,
    'guardian_verification', v_row.guardian_verification,
    'updated_at', v_row.updated_at
  );
end $$;

revoke all on function app.consent_settings(uuid) from public;
grant execute on function app.consent_settings(uuid) to authenticated;

create or replace function app.consent_settings_save(
  p_birth_date_required boolean,
  p_refusal_effect text,
  p_guardian_verification text,
  p_organization uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid := coalesce(p_organization, app.current_organization_id());
  v_before consent_settings%rowtype;
  v_after consent_settings%rowtype;
begin
  if not (app.is_admin() or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to change the consent settings' using errcode = '42501';
  end if;
  if v_org is null then
    perform app.save_problem('organization_missing');
  end if;
  if coalesce(p_refusal_effect, '') not in ('blocks_electronic', 'paper_continues') then
    perform app.save_problem('refusal_effect_invalid');
  end if;
  if coalesce(p_guardian_verification, '') not in ('declaration', 'otp') then
    perform app.save_problem('verification_invalid');
  end if;

  insert into consent_settings (organization_id) values (v_org) on conflict (organization_id) do nothing;
  select * into v_before from consent_settings s where s.organization_id = v_org;

  update consent_settings s
     set birth_date_required = coalesce(p_birth_date_required, s.birth_date_required),
         refusal_effect = p_refusal_effect,
         guardian_verification = p_guardian_verification,
         updated_at = now(),
         updated_by = app.current_user_id()
   where s.organization_id = v_org
  returning * into v_after;

  -- A setting that changes what the organisation does with a child's data is audited with its before and after,
  -- because the answer to "who decided this, and when" cannot be reconstructed later from the current value.
  if v_before.birth_date_required <> v_after.birth_date_required
     or v_before.refusal_effect <> v_after.refusal_effect
     or v_before.guardian_verification <> v_after.guardian_verification then
    perform app.audit_write('consent.settings_changed', 'consent_settings', v_org, 'update', 'success',
      jsonb_build_object(
        'before', jsonb_build_object('birth_date_required', v_before.birth_date_required,
                                     'refusal_effect', v_before.refusal_effect,
                                     'guardian_verification', v_before.guardian_verification),
        'after', jsonb_build_object('birth_date_required', v_after.birth_date_required,
                                    'refusal_effect', v_after.refusal_effect,
                                    'guardian_verification', v_after.guardian_verification)
      ), 'internal');
  end if;

  return app.consent_settings(v_org);
end $$;

revoke all on function app.consent_settings_save(boolean, text, text, uuid) from public;
grant execute on function app.consent_settings_save(boolean, text, text, uuid) to authenticated;

create or replace function public.consent_settings(p_organization uuid default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.consent_settings(p_organization) $$;

create or replace function public.consent_settings_save(
  p_birth_date_required boolean, p_refusal_effect text, p_guardian_verification text,
  p_organization uuid default null
)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.consent_settings_save(p_birth_date_required, p_refusal_effect, p_guardian_verification, p_organization) $$;

revoke all on function public.consent_settings(uuid) from public, anon;
revoke all on function public.consent_settings_save(boolean, text, text, uuid) from public, anon;
grant execute on function public.consent_settings(uuid) to authenticated;
grant execute on function public.consent_settings_save(boolean, text, text, uuid) to authenticated;

-- ---------------------------------------------------------------- the consent record

create table if not exists guardian_consents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  guardian_id uuid not null references guardians(id),
  -- The version this answer was given against. Written once, never updated (trigger below).
  text_id uuid not null references consent_texts(id),
  text_version integer not null check (text_version > 0),
  -- The digest of the exact wording shown. A version number identifies a row; the digest proves the bytes, and it
  -- is what a dispute is settled with.
  text_hash text not null check (length(text_hash) = 64),
  -- granted = section 2 answered "أوافق"; refused = answered "لا أوافق"; withdrawn = was granted, then withdrawn.
  status text not null default 'granted' check (status in ('granted', 'refused', 'withdrawn')),
  data_processing boolean not null,
  health_scope text not null check (health_scope in ('essential', 'none')),
  media_scope text not null check (media_scope in ('public', 'internal', 'none')),
  -- Section 1 exactly as the guardian declared it. A value that disagrees with the register is kept as declared
  -- and flagged, never silently corrected: the parent's declaration is evidence, not a draft of the register.
  declared jsonb not null default '{}'::jsonb,
  declared_birth_date date,
  channel text not null check (channel in ('link', 'paper', 'staff')),
  -- No verification is claimed, because none happened (OD-3). The declaration is the record.
  verification text not null default 'declaration' check (verification = 'declaration'),
  -- Where the answer came from, when it came through the link: a useful trace if an answer is ever disputed.
  ip inet,
  user_agent text,
  recorded_by uuid references profiles(id),
  recorded_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  unique (member_id, text_version),
  -- The answer and the section-2 choice cannot disagree: a refusal is not a grant with a false flag, and a grant
  -- is not a refusal that forgot to say so.
  constraint guardian_consents_decision_ck check (
    (status = 'refused' and data_processing = false)
    or (status in ('granted', 'withdrawn') and data_processing = true)
  ),
  constraint guardian_consents_withdrawn_shape_ck check (
    (status = 'withdrawn' and withdrawn_at is not null)
    or (status <> 'withdrawn' and withdrawn_at is null)
  ),
  constraint guardian_consents_hash_ck check (length(text_hash) = 64)
);

comment on table guardian_consents is
  'One guardian answer per member per consent-text version. Immutable once recorded: only a granted consent may move to withdrawn, and nothing else in the row changes.';

create index if not exists guardian_consents_member_idx on guardian_consents (member_id, recorded_at desc);
create index if not exists guardian_consents_text_idx on guardian_consents (text_id);

create or replace function app.guardian_consent_immutable()
returns trigger
language plpgsql
as $$
begin
  if new.member_id <> old.member_id
     or new.guardian_id <> old.guardian_id
     or new.text_id <> old.text_id
     or new.text_version <> old.text_version
     or new.data_processing <> old.data_processing
     or new.health_scope <> old.health_scope
     or new.media_scope <> old.media_scope
     or new.declared <> old.declared
     or new.channel <> old.channel
     or new.verification <> old.verification
     or new.recorded_at <> old.recorded_at then
    raise exception 'a recorded consent is never edited' using errcode = '42501';
  end if;

  if old.status = 'withdrawn' then
    raise exception 'a withdrawn consent is final; a new consent is a new record' using errcode = '42501';
  end if;

  if new.status <> 'withdrawn' then
    raise exception 'the only change a recorded consent allows is withdrawal' using errcode = '42501';
  end if;

  return new;
end $$;

drop trigger if exists guardian_consents_immutable on guardian_consents;
create trigger guardian_consents_immutable before update on guardian_consents
  for each row execute function app.guardian_consent_immutable();

alter table guardian_consents enable row level security;
revoke all on guardian_consents from anon, authenticated;
grant select on guardian_consents to authenticated;

-- A guardian's consent is read where the member is read: the same scope predicate the registry uses (0068).
drop policy if exists guardian_consents_read on guardian_consents;
create policy guardian_consents_read on guardian_consents for select to authenticated
  using ((app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null))
         and app.member_in_scope(member_id));

-- ---------------------------------------------------------------- the withdrawal

create table if not exists consent_withdrawals (
  id uuid primary key default gen_random_uuid(),
  consent_id uuid not null references guardian_consents(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  requested_at timestamptz not null default now(),
  requested_by text not null,
  channel text not null check (channel in ('link', 'phone', 'in_person', 'written', 'staff')),
  reason text,
  recorded_by uuid references profiles(id),
  -- What stopped, and when. The record of the withdrawal outlives the processing it stopped, which is the point.
  processing_stopped_at timestamptz not null default now(),
  stopped jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint consent_withdrawals_requested_by_ck check (btrim(requested_by) <> '')
);

create index if not exists consent_withdrawals_member_idx on consent_withdrawals (member_id, requested_at desc);

alter table consent_withdrawals enable row level security;
revoke all on consent_withdrawals from anon, authenticated;
grant select on consent_withdrawals to authenticated;

drop policy if exists consent_withdrawals_read on consent_withdrawals;
create policy consent_withdrawals_read on consent_withdrawals for select to authenticated
  using ((app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null))
         and app.member_in_scope(member_id));

-- ---------------------------------------------------------------- the link a guardian opens

create table if not exists consent_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  guardian_id uuid not null references guardians(id),
  -- sha256 of the raw token. The raw value is returned once, to the person who issued it, and is not stored.
  token_hash text not null unique,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  opened_at timestamptz,
  used_at timestamptz,
  revoked_at timestamptz,
  -- A wrong membership code is counted, so a link that leaks is not a guessing machine.
  failed_attempts smallint not null default 0,
  constraint consent_requests_expiry_ck check (expires_at > created_at)
);

create index if not exists consent_requests_member_idx on consent_requests (member_id, created_at desc);

alter table consent_requests enable row level security;
revoke all on consent_requests from anon, authenticated;
-- Column privileges, because row level security cannot hide a column: staff read the request's state, and the
-- token digest is not in the list.
grant select (id, organization_id, member_id, guardian_id, created_by, created_at, expires_at,
              opened_at, used_at, revoked_at, failed_attempts) on consent_requests to authenticated;

drop policy if exists consent_requests_read on consent_requests;
create policy consent_requests_read on consent_requests for select to authenticated
  using ((app.is_admin() or app.has_permission('consent.update', null)) and app.member_in_scope(member_id));

create table if not exists consent_verification_codes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references consent_requests(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  guardian_id uuid not null references guardians(id),
  -- sha256(request_id || code): the digest is bound to one request, so a six-digit space cannot be enumerated
  -- across the table in one pass.
  code_hash text not null,
  issued_by uuid references profiles(id),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts smallint not null default 0,
  verified_at timestamptz,
  consumed_at timestamptz,
  constraint consent_codes_expiry_ck check (expires_at > issued_at)
);

create index if not exists consent_codes_request_idx on consent_verification_codes (request_id, issued_at desc);

alter table consent_verification_codes enable row level security;
revoke all on consent_verification_codes from anon, authenticated;
grant select (id, request_id, member_id, guardian_id, issued_by, issued_at, expires_at, attempts,
              verified_at, consumed_at) on consent_verification_codes to authenticated;

drop policy if exists consent_codes_read on consent_verification_codes;
create policy consent_codes_read on consent_verification_codes for select to authenticated
  using ((app.is_admin() or app.has_permission('consent.update', null)) and app.member_in_scope(member_id));

-- ---------------------------------------------------------------- what state a member is in

-- The one place the product decides what a member's consent state is. A screen that computed this itself would
-- be a second answer to "may this child be registered", and the two would disagree the first time a version was
-- published.
create or replace function app.consent_state_code(p_member uuid)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_current integer;
  v_row guardian_consents%rowtype;
begin
  -- The wording in force is the one belonging to the member's organisation: one organisation exists today, and
  -- this is the line that keeps a second one from inheriting the first one's consent text.
  select t.version into v_current
    from consent_texts t
    join members m on m.organization_id = t.organization_id
   where m.id = p_member and t.status = 'published';

  select * into v_row
    from guardian_consents c
   where c.member_id = p_member
   order by c.recorded_at desc
   limit 1;

  if not found then
    return 'none';
  end if;

  if v_row.status = 'withdrawn' then
    return 'withdrawn';
  end if;
  if v_row.status = 'refused' then
    return 'refused';
  end if;
  -- Granted, but against a wording that has since been replaced: the answer is real, the version is not current.
  if v_current is not null and v_row.text_version < v_current then
    return 'outdated';
  end if;
  return 'granted';
end $$;

revoke all on function app.consent_state_code(uuid) from public;
grant execute on function app.consent_state_code(uuid) to authenticated;

-- "This member's consent satisfies the current text." The registration gate and the screens ask this one
-- question, so a change to what counts as current is a change in one function.
create or replace function app.consent_satisfies(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.consent_state_code(p_member) = 'granted'
$$;

revoke all on function app.consent_satisfies(uuid) from public;
grant execute on function app.consent_satisfies(uuid) to authenticated;

create or replace function app.consent_state(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_state text;
  v_current integer;
  v_row guardian_consents%rowtype;
  v_withdrawal consent_withdrawals%rowtype;
begin
  if not (app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to read a consent' using errcode = '42501';
  end if;

  v_state := app.consent_state_code(p_member);
  select t.version into v_current
    from consent_texts t
    join members m on m.organization_id = t.organization_id
   where m.id = p_member and t.status = 'published';

  select * into v_row from guardian_consents c where c.member_id = p_member order by c.recorded_at desc limit 1;
  select * into v_withdrawal from consent_withdrawals w where w.member_id = p_member order by w.requested_at desc limit 1;

  return jsonb_build_object(
    'state', v_state,
    'current_version', v_current,
    'consent_id', v_row.id,
    'text_version', v_row.text_version,
    'status', v_row.status,
    'data_processing', v_row.data_processing,
    'health_scope', v_row.health_scope,
    'media_scope', v_row.media_scope,
    'channel', v_row.channel,
    'verification', v_row.verification,
    'recorded_at', v_row.recorded_at,
    'withdrawn_at', v_row.withdrawn_at,
    'withdrawal', case when v_withdrawal.id is null then null else jsonb_build_object(
      'requested_at', v_withdrawal.requested_at,
      'requested_by', v_withdrawal.requested_by,
      'channel', v_withdrawal.channel,
      'reason', v_withdrawal.reason,
      'processing_stopped_at', v_withdrawal.processing_stopped_at,
      'stopped', v_withdrawal.stopped
    ) end
  );
end $$;

revoke all on function app.consent_state(uuid) from public;
grant execute on function app.consent_state(uuid) to authenticated;

-- ---------------------------------------------------------------- recording one

-- The shared body of every recording path: the link the guardian opens, the paper form the administration types
-- in, and the staff correction. One implementation means the three cannot disagree about what a valid answer is.
create or replace function app.consent_apply(
  p_member uuid,
  p_guardian uuid,
  p_payload jsonb,
  p_channel text,
  p_ip inet,
  p_user_agent text,
  p_recorded_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid;
  v_member members%rowtype;
  v_settings consent_settings%rowtype;
  v_text consent_texts%rowtype;
  v_name text := btrim(coalesce(p_payload ->> 'full_name', ''));
  v_guardian_name text := btrim(coalesce(p_payload ->> 'guardian_name', ''));
  v_relation text := app.guardian_relation_code(p_payload ->> 'relation');
  v_phone text := btrim(coalesce(p_payload ->> 'phone', ''));
  v_email text := nullif(btrim(coalesce(p_payload ->> 'email', '')), '');
  v_birth date;
  v_birth_given text := nullif(btrim(coalesce(p_payload ->> 'birth_date', '')), '');
  v_phone_confirm text := btrim(coalesce(p_payload ->> 'phone_confirm', ''));
  v_data boolean;
  v_health text := coalesce(nullif(btrim(coalesce(p_payload ->> 'health_scope', '')), ''), 'none');
  v_media text := coalesce(nullif(btrim(coalesce(p_payload ->> 'media_scope', '')), ''), 'none');
  v_declaration boolean := coalesce((p_payload ->> 'declaration')::boolean, false);
  v_status text;
  v_declared jsonb;
  v_id uuid;
begin
  select * into v_member from members m where m.id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;

  -- The consent belongs to the organisation that holds the member, so the wording it pins is that organisation's.
  v_org := v_member.organization_id;

  insert into consent_settings (organization_id) values (v_org) on conflict (organization_id) do nothing;
  select * into v_settings from consent_settings s where s.organization_id = v_org;

  select * into v_text from consent_texts t where t.organization_id = v_org and t.status = 'published';
  if not found then
    perform app.save_problem('consent_text_missing');
  end if;

  if exists (select 1 from guardian_consents c where c.member_id = p_member and c.text_version = v_text.version) then
    perform app.save_problem('consent_exists', jsonb_build_object('version', v_text.version));
  end if;

  -- Section 1. The four-part name is the one field the text marks required and no other source can supply.
  if length(v_name) < 5 then
    perform app.save_problem('name_required');
  end if;
  if array_length(regexp_split_to_array(v_name, '\s+'), 1) < 3 then
    perform app.save_problem('name_incomplete');
  end if;
  if length(v_guardian_name) < 3 then
    perform app.save_problem('guardian_name_required');
  end if;
  if v_relation is null then
    perform app.save_problem('relation_invalid', jsonb_build_object('relation', coalesce(p_payload ->> 'relation', '')));
  end if;

  v_phone := regexp_replace(v_phone, '[\s\-()]', '', 'g');
  v_phone := translate(v_phone, '٠١٢٣٤٥٦٧٨٩', '0123456789');
  if v_phone ~ '^0\d{9,10}$' then
    v_phone := '+20' || substr(v_phone, 2);
  end if;
  if v_phone !~ '^\+?[0-9]{8,15}$' then
    perform app.save_problem('phone_invalid');
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    perform app.save_problem('email_invalid');
  end if;

  -- OD-1, decided: the date of birth is required in section 1. A guardian who does not know it stops here and
  -- asks the administration, which is the answer the owner gave.
  if v_birth_given is null then
    perform app.save_problem('birth_date_required');
  end if;
  if v_birth_given is not null then
    begin
      v_birth := v_birth_given::date;
    exception when others then
      perform app.save_problem('birth_date_invalid');
    end;
    if v_birth >= current_date then
      perform app.save_problem('birth_date_invalid');
    end if;
  end if;

  -- Section 2 decides the record. An unanswered section 2 is not a refusal: a refusal is a choice the guardian
  -- made and the organisation can show, and a missing answer is a form that was not completed.
  if p_payload ->> 'data_processing' is null then
    perform app.save_problem('data_decision_required');
  end if;
  v_data := (p_payload ->> 'data_processing')::boolean;

  -- A refusal carries no processing: health and media choices are recorded as
  -- 'none' because there is nothing left that may be processed, and the record shows the refusal itself.
  if v_data then
    v_status := 'granted';
  else
    v_status := 'refused';
    v_health := 'none';
    v_media := 'none';
  end if;

  if v_health not in ('essential', 'none') then
    perform app.save_problem('health_scope_invalid');
  end if;
  if v_media not in ('public', 'internal', 'none') then
    perform app.save_problem('media_scope_invalid');
  end if;

  -- The phone is typed twice and the two must match. This is an input check, not an identity check: it catches a
  -- mistyped number, and it claims nothing about who is holding the phone.
  if v_phone_confirm = '' then
    perform app.save_problem('phone_confirm_required');
  end if;
  v_phone_confirm := regexp_replace(v_phone_confirm, '[^0-9]', '', 'g');
  v_phone_confirm := translate(v_phone_confirm, '٠١٢٣٤٥٦٧٨٩', '0123456789');
  if v_phone_confirm ~ '^0[0-9]{9,10}$' then
    v_phone_confirm := '+20' || substr(v_phone_confirm, 2);
  end if;
  if v_phone_confirm <> v_phone then
    perform app.save_problem('phone_mismatch');
  end if;

  -- Section 5 is the signature. Without it there is no consent to record.
  if not v_declaration then
    perform app.save_problem('declaration_required');
  end if;

  v_declared := jsonb_build_object(
    'full_name', v_name,
    'scout_code', v_member.scout_code,
    'stage_name_ar', (select s.name_ar from scout_stages s where s.id = v_member.stage_id),
    'guardian_name', v_guardian_name,
    'relation', v_relation,
    'phone', v_phone,
    'email', v_email,
    'birth_date', v_birth_given,
    -- Where the guardian's declaration and the register disagree, both are kept and the difference is marked.
    -- Silently overwriting either would destroy the evidence the form exists to create.
    'differs', jsonb_build_object(
      'birth_date', v_birth_given is not null and v_birth <> v_member.birth_date,
      'name', v_name <> btrim(v_member.first_name_ar || ' ' || v_member.last_name_ar)
    )
  );

  insert into guardian_consents (
    organization_id, member_id, guardian_id, text_id, text_version, text_hash, status,
    data_processing, health_scope, media_scope, declared, declared_birth_date,
    channel, ip, user_agent, recorded_by
  ) values (
    v_org, p_member, p_guardian, v_text.id, v_text.version,
    encode(sha256(convert_to(v_text.body_text, 'UTF8')), 'hex'), v_status,
    v_data, v_health, v_media, v_declared, v_birth,
    p_channel, p_ip, nullif(btrim(coalesce(p_user_agent, '')), ''), p_recorded_by
  )
  returning id into v_id;

  perform app.audit_write('consent.recorded', 'guardian_consents', v_id, 'create', 'success',
    jsonb_build_object('organization_id', v_org, 'member_id', p_member, 'guardian_id', p_guardian,
                       'version', v_text.version, 'status', v_status, 'channel', p_channel,
                       'health', v_health, 'media', v_media),
    'confidential');

  return jsonb_build_object(
    'consent_id', v_id,
    'status', v_status,
    'text_version', v_text.version,
    'text_hash', encode(sha256(convert_to(v_text.body_text, 'UTF8')), 'hex'),
    'recorded_at', (select c.recorded_at from guardian_consents c where c.id = v_id)
  );
end $$;

revoke all on function app.consent_apply(uuid, uuid, jsonb, text, inet, text, uuid) from public;

-- ---------------------------------------------------------------- the staff paths

create or replace function app.consent_record(
  p_member uuid,
  p_guardian uuid,
  p_payload jsonb,
  p_channel text default 'paper'
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('consent.update', null) or app.has_permission('consent.create', null)) then
    raise exception 'not allowed to record a consent' using errcode = '42501';
  end if;
  if not app.member_in_scope(p_member) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;
  if p_channel not in ('paper', 'staff') then
    perform app.save_problem('channel_invalid');
  end if;
  if not exists (select 1 from member_guardians mg where mg.member_id = p_member and mg.guardian_id = p_guardian) then
    perform app.save_problem('guardian_not_linked');
  end if;

  -- A form signed on paper is a declaration by the guardian: the person typing it in is the organisation, not the
  -- verifier, so this path records `declaration` and never claims a code was checked.
  return app.consent_apply(p_member, p_guardian, p_payload, p_channel, null::inet, null::text, app.current_user_id());
end $$;

revoke all on function app.consent_record(uuid, uuid, jsonb, text) from public;
grant execute on function app.consent_record(uuid, uuid, jsonb, text) to authenticated;

create or replace function public.consent_record(p_member uuid, p_guardian uuid, p_payload jsonb, p_channel text default 'paper')
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.consent_record(p_member, p_guardian, p_payload, p_channel) $$;

revoke all on function public.consent_record(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.consent_record(uuid, uuid, jsonb, text) to authenticated;

create or replace function app.consent_withdraw(
  p_member uuid,
  p_reason text,
  p_channel text default 'in_person',
  p_requested_by text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_consent guardian_consents%rowtype;
  v_guardian guardians%rowtype;
  v_cancelled integer := 0;
  v_id uuid;
  v_stopped jsonb;
begin
  if not (app.is_admin() or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to withdraw a consent' using errcode = '42501';
  end if;
  if not app.member_in_scope(p_member) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;
  if p_channel not in ('link', 'phone', 'in_person', 'written', 'staff') then
    perform app.save_problem('channel_invalid');
  end if;

  select * into v_consent
    from guardian_consents c
   where c.member_id = p_member and c.status = 'granted'
   order by c.recorded_at desc
   limit 1;
  if not found then
    perform app.save_problem('consent_not_withdrawable');
  end if;

  select * into v_guardian from guardians g where g.id = v_consent.guardian_id;

  -- Processing stops where it can: registrations for activities that have not happened yet are cancelled, and
  -- the count is kept with the withdrawal so the organisation can show what it did, not only what it promised.
  with cancelled as (
    update activity_registrations r
       set state = 'cancelled'
      from activities a
     where a.id = r.activity_id
       and r.member_id = p_member
       and a.starts_at > now()
       and r.state in ('registered', 'waitlisted')
    returning r.id
  )
  select count(*)::int into v_cancelled from cancelled;

  v_stopped := jsonb_build_object('future_registrations_cancelled', v_cancelled);

  update guardian_consents c
     set status = 'withdrawn', withdrawn_at = now()
   where c.id = v_consent.id;

  insert into consent_withdrawals (consent_id, member_id, requested_at, requested_by, channel, reason,
                                   recorded_by, processing_stopped_at, stopped)
  values (v_consent.id, p_member, now(),
          coalesce(nullif(btrim(coalesce(p_requested_by, '')), ''), v_guardian.full_name),
          p_channel, nullif(btrim(coalesce(p_reason, '')), ''), app.current_user_id(), now(), v_stopped)
  returning id into v_id;

  perform app.audit_write('consent.withdrawn', 'guardian_consents', v_consent.id, 'update', 'success',
    jsonb_build_object('organization_id', v_consent.organization_id, 'member_id', p_member,
                       'withdrawal_id', v_id, 'channel', p_channel, 'stopped', v_stopped),
    'confidential');

  return jsonb_build_object('withdrawal_id', v_id, 'withdrawn_at', now(), 'stopped', v_stopped);
end $$;

revoke all on function app.consent_withdraw(uuid, text, text, text) from public;
grant execute on function app.consent_withdraw(uuid, text, text, text) to authenticated;

create or replace function public.consent_withdraw(p_member uuid, p_reason text, p_channel text default 'in_person', p_requested_by text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.consent_withdraw(p_member, p_reason, p_channel, p_requested_by) $$;

revoke all on function public.consent_withdraw(uuid, text, text, text) from public, anon;
grant execute on function public.consent_withdraw(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------- the register the screen reads

create or replace function app.consent_register(
  p_organization uuid,
  p_query text default null,
  p_state text default null
)
returns table (
  member_id uuid, scout_code text, first_name_ar text, last_name_ar text,
  unit_name_ar text, stage_name_ar text, guardian_id uuid, guardian_name text, guardian_phone text,
  state text, text_version integer, recorded_at timestamptz, withdrawn_at timestamptz,
  link_open boolean, total_count integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_current integer;
begin
  if not (app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to read the consent register' using errcode = '42501';
  end if;

  select t.version into v_current
    from consent_texts t
   where t.organization_id = p_organization and t.status = 'published';

  return query
    with rows as (
      select m.id as member_id, m.scout_code, m.first_name_ar, m.last_name_ar,
             u.name_ar as unit_name_ar, s.name_ar as stage_name_ar,
             g.id as guardian_id, g.full_name as guardian_name, g.phone as guardian_phone,
             app.consent_state_code(m.id) as state,
             c.text_version, c.recorded_at, c.withdrawn_at,
             exists (
               select 1 from consent_requests r
                where r.member_id = m.id
                  and r.used_at is null
                  and r.revoked_at is null
                  and r.expires_at > now()
             ) as link_open
        from members m
        join units u on u.id = m.unit_id
        join scout_stages s on s.id = m.stage_id
        left join member_guardians mg on mg.member_id = m.id and mg.is_primary
        left join guardians g on g.id = mg.guardian_id
        left join lateral (
          select gc.text_version, gc.recorded_at, gc.withdrawn_at
            from guardian_consents gc
           where gc.member_id = m.id
           order by gc.recorded_at desc
           limit 1
        ) c on true
       where m.organization_id = p_organization
         and m.status in ('active', 'applicant', 'suspended')
         and app.member_in_scope(m.id)
         and (
           nullif(btrim(coalesce(p_query, '')), '') is null
           or m.scout_code ilike '%' || btrim(p_query) || '%'
           or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || btrim(p_query) || '%'
           or coalesce(g.full_name, '') ilike '%' || btrim(p_query) || '%'
         )
    )
    select r.member_id, r.scout_code, r.first_name_ar, r.last_name_ar, r.unit_name_ar, r.stage_name_ar,
           r.guardian_id, r.guardian_name, r.guardian_phone,
           r.state, r.text_version, r.recorded_at, r.withdrawn_at, r.link_open,
           count(*) over ()::int
      from rows r
     where p_state is null or r.state = p_state
     order by
       -- The work list first: nobody with no answer, then the answers that no longer satisfy the current wording.
       case r.state when 'none' then 0 when 'outdated' then 1 when 'refused' then 2 when 'withdrawn' then 3 else 4 end,
       r.last_name_ar, r.first_name_ar;
end $$;

revoke all on function app.consent_register(uuid, text, text) from public;
grant execute on function app.consent_register(uuid, text, text) to authenticated;

create or replace function public.consent_register(p_organization uuid, p_query text default null, p_state text default null)
returns table (
  member_id uuid, scout_code text, first_name_ar text, last_name_ar text,
  unit_name_ar text, stage_name_ar text, guardian_id uuid, guardian_name text, guardian_phone text,
  state text, text_version integer, recorded_at timestamptz, withdrawn_at timestamptz,
  link_open boolean, total_count integer
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.consent_register(p_organization, p_query, p_state) $$;

revoke all on function public.consent_register(uuid, text, text) from public, anon;
grant execute on function public.consent_register(uuid, text, text) to authenticated;

create or replace function app.consent_summary(p_organization uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to read the consent register' using errcode = '42501';
  end if;

  return (
    select jsonb_build_object(
      'members', count(*),
      'granted', count(*) filter (where r.state = 'granted'),
      'outdated', count(*) filter (where r.state = 'outdated'),
      'refused', count(*) filter (where r.state = 'refused'),
      'withdrawn', count(*) filter (where r.state = 'withdrawn'),
      'none', count(*) filter (where r.state = 'none'),
      'current_version', (select t.version from consent_texts t
                           where t.organization_id = p_organization and t.status = 'published')
    )
    from app.consent_register(p_organization, null, null) r
  );
end $$;

revoke all on function app.consent_summary(uuid) from public;
grant execute on function app.consent_summary(uuid) to authenticated;

create or replace function public.consent_summary(p_organization uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.consent_summary(p_organization) $$;

revoke all on function public.consent_summary(uuid) from public, anon;
grant execute on function public.consent_summary(uuid) to authenticated;

-- The history of one member, for the panel the register opens.
create or replace function app.consent_history(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('consent.view', null) or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to read a consent' using errcode = '42501';
  end if;
  if not app.member_in_scope(p_member) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'state', app.consent_state(p_member),
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'text_version', c.text_version, 'status', c.status,
        'data_processing', c.data_processing, 'health_scope', c.health_scope, 'media_scope', c.media_scope,
        'channel', c.channel, 'verification', c.verification, 'recorded_at', c.recorded_at,
        'withdrawn_at', c.withdrawn_at, 'declared', c.declared
      ) order by c.recorded_at desc)
      from guardian_consents c where c.member_id = p_member
    ), '[]'::jsonb),
    'withdrawals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id, 'requested_at', w.requested_at, 'requested_by', w.requested_by,
        'channel', w.channel, 'reason', w.reason, 'stopped', w.stopped
      ) order by w.requested_at desc)
      from consent_withdrawals w where w.member_id = p_member
    ), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'created_at', r.created_at, 'expires_at', r.expires_at,
        'opened_at', r.opened_at, 'used_at', r.used_at, 'revoked_at', r.revoked_at
      ) order by r.created_at desc)
      from consent_requests r where r.member_id = p_member
    ), '[]'::jsonb)
  );
end $$;

revoke all on function app.consent_history(uuid) from public;
grant execute on function app.consent_history(uuid) to authenticated;

create or replace function public.consent_history(p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.consent_history(p_member) $$;

revoke all on function public.consent_history(uuid) from public, anon;
grant execute on function public.consent_history(uuid) to authenticated;

-- ---------------------------------------------------------------- issuing the link

create or replace function app.consent_request_create(p_member uuid, p_days integer default 14)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member members%rowtype;
  v_guardian guardians%rowtype;
  v_raw text;
  v_days integer := greatest(1, least(coalesce(p_days, 14), 60));
  v_id uuid;
  v_expires timestamptz;
begin
  if not (app.is_admin() or app.has_permission('consent.update', null) or app.has_permission('consent.create', null)) then
    raise exception 'not allowed to issue a consent link' using errcode = '42501';
  end if;

  select * into v_member from members m where m.id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not app.member_in_scope(v_member.id) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;

  select g.* into v_guardian
    from guardians g
    join member_guardians mg on mg.guardian_id = g.id
   where mg.member_id = p_member
   order by mg.is_primary desc, g.id
   limit 1;
  if not found then
    perform app.save_problem('member_has_no_guardian');
  end if;

  -- One live link per member: issuing another revokes the previous one, so two links cannot both be "the" link.
  update consent_requests r set revoked_at = now()
   where r.member_id = p_member and r.used_at is null and r.revoked_at is null;

  -- 32 random bytes, hex, from two version-4 uuids: no extension is installed for this, and a uuid v4 carries
  -- 122 random bits each. The raw value goes to the caller once; only its digest is stored.
  v_raw := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => v_days);

  insert into consent_requests (organization_id, member_id, guardian_id, token_hash, created_by, expires_at)
  values (v_member.organization_id, p_member, v_guardian.id,
          encode(sha256(convert_to(v_raw, 'UTF8')), 'hex'), app.current_user_id(), v_expires)
  returning id into v_id;

  perform app.audit_write('consent.link_issued', 'consent_requests', v_id, 'create', 'success',
    jsonb_build_object('organization_id', v_member.organization_id, 'member_id', p_member,
                       'guardian_id', v_guardian.id, 'expires_at', v_expires), 'confidential');

  return jsonb_build_object(
    'request_id', v_id,
    'token', v_raw,
    'path', '/consent/' || v_raw,
    'expires_at', v_expires,
    'guardian_name', v_guardian.full_name,
    'guardian_phone', v_guardian.phone
  );
end $$;

revoke all on function app.consent_request_create(uuid, integer) from public;
grant execute on function app.consent_request_create(uuid, integer) to authenticated;

create or replace function public.consent_request_create(p_member uuid, p_days integer default 14)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.consent_request_create(p_member, p_days) $$;

revoke all on function public.consent_request_create(uuid, integer) from public, anon;
grant execute on function public.consent_request_create(uuid, integer) to authenticated;

-- ---------------------------------------------------------------- the code, when the switch says so

create or replace function app.consent_code_issue(p_member uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_request consent_requests%rowtype;
  v_code text;
  v_id uuid;
  v_expires timestamptz := now() + interval '15 minutes';
begin
  if not (app.is_admin() or app.has_permission('consent.update', null)) then
    raise exception 'not allowed to issue a verification code' using errcode = '42501';
  end if;
  if not app.member_in_scope(p_member) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;

  select * into v_request
    from consent_requests r
   where r.member_id = p_member and r.used_at is null and r.revoked_at is null and r.expires_at > now()
   order by r.created_at desc
   limit 1;
  if not found then
    perform app.save_problem('consent_link_required');
  end if;

  -- Six digits, no leading-zero ambiguity for the person reading it aloud.
  v_code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');

  insert into consent_verification_codes (request_id, member_id, guardian_id, code_hash, issued_by, expires_at)
  values (v_request.id, p_member, v_request.guardian_id,
          encode(sha256(convert_to(v_request.id::text || v_code, 'UTF8')), 'hex'), app.current_user_id(), v_expires)
  returning id into v_id;

  perform app.audit_write('consent.code_issued', 'consent_verification_codes', v_id, 'create', 'success',
    jsonb_build_object('organization_id', v_request.organization_id, 'member_id', p_member,
                       'request_id', v_request.id, 'expires_at', v_expires), 'confidential');

  -- The code is returned to the caller who issues it, to be read to the guardian on the phone. It is not stored in
  -- clear anywhere, and it is the only time it can be read.
  return jsonb_build_object('code', v_code, 'expires_at', v_expires, 'request_id', v_request.id);
end $$;

revoke all on function app.consent_code_issue(uuid) from public;
grant execute on function app.consent_code_issue(uuid) to authenticated;

create or replace function public.consent_code_issue(p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.consent_code_issue(p_member) $$;

revoke all on function public.consent_code_issue(uuid) from public, anon;
grant execute on function public.consent_code_issue(uuid) to authenticated;

-- ---------------------------------------------------------------- the public side of the link

-- One resolution path for the token, used by open, verify and submit. Every refusal is the same sentence: a
-- stranger holding a link learns nothing about whether the token exists, expired or belongs to another member.
create or replace function app.consent_request_resolve(p_token text)
returns consent_requests
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_row consent_requests%rowtype;
begin
  if p_token is null or length(btrim(p_token)) < 32 then
    raise exception 'consent_link_invalid' using errcode = '22023';
  end if;

  select * into v_row from consent_requests r
   where r.token_hash = encode(sha256(convert_to(btrim(p_token), 'UTF8')), 'hex');
  if not found then
    raise exception 'consent_link_invalid' using errcode = '22023';
  end if;
  if v_row.revoked_at is not null or v_row.expires_at <= now() then
    raise exception 'consent_link_invalid' using errcode = '22023';
  end if;

  return v_row;
end $$;

revoke all on function app.consent_request_resolve(text) from public;

create or replace function app.consent_request_match(p_token text, p_scout_code text)
returns consent_requests
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row consent_requests%rowtype;
  v_code text := btrim(coalesce(p_scout_code, ''));
begin
  v_row := app.consent_request_resolve(p_token);

  if v_row.failed_attempts >= 10 then
    raise exception 'consent_link_locked' using errcode = '22023';
  end if;

  if v_code = '' or not exists (
    select 1 from members m
     where m.id = v_row.member_id
       and (lower(m.scout_code) = lower(v_code)
            or regexp_replace(lower(m.scout_code), '[^a-z0-9]', '', 'g') = regexp_replace(lower(v_code), '[^a-z0-9]', '', 'g'))
  ) then
    update consent_requests r set failed_attempts = r.failed_attempts + 1 where r.id = v_row.id;
    raise exception 'consent_link_invalid' using errcode = '22023';
  end if;

  update consent_requests r set opened_at = coalesce(r.opened_at, now()) where r.id = v_row.id;
  return v_row;
end $$;

revoke all on function app.consent_request_match(text, text) from public;

-- What the form shows once the membership code checks out. No id of the member, no phone, nothing the guardian
-- does not already hold: the name and the stage are shown so the parent can confirm this is their child.
create or replace function public.consent_open(p_token text, p_scout_code text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_request consent_requests%rowtype;
  v_member members%rowtype;
  v_guardian guardians%rowtype;
  v_text consent_texts%rowtype;
  v_settings consent_settings%rowtype;
  v_consent guardian_consents%rowtype;
begin
  v_request := app.consent_request_match(p_token, p_scout_code);

  select * into v_member from members m where m.id = v_request.member_id;
  select * into v_guardian from guardians g where g.id = v_request.guardian_id;
  select * into v_text from consent_texts t
   where t.organization_id = v_request.organization_id and t.status = 'published';
  insert into consent_settings (organization_id) values (v_request.organization_id)
    on conflict (organization_id) do nothing;
  select * into v_settings from consent_settings s where s.organization_id = v_request.organization_id;

  select * into v_consent from guardian_consents c
   where c.member_id = v_member.id and c.text_version = v_text.version;

  return jsonb_build_object(
    'used', v_request.used_at is not null,
    'expires_at', v_request.expires_at,
    'member', jsonb_build_object(
      'display_name', v_member.first_name_ar || ' ' || v_member.last_name_ar,
      'scout_code', v_member.scout_code,
      'stage_name_ar', (select s.name_ar from scout_stages s where s.id = v_member.stage_id),
      'unit_name_ar', (select u.name_ar from units u where u.id = v_member.unit_id),
      'birth_date', v_member.birth_date
    ),
    'guardian', jsonb_build_object('name', v_guardian.full_name, 'phone', v_guardian.phone, 'email', v_guardian.email),
    'text', jsonb_build_object(
      'version', v_text.version,
      'body_text', v_text.body_text,
      'structure', v_text.structure,
      'published_at', v_text.published_at
    ),
    'settings', jsonb_build_object(
      'birth_date_required', v_settings.birth_date_required,
      'refusal_effect', v_settings.refusal_effect,
      'guardian_verification', v_settings.guardian_verification
    ),
    'recorded', case when v_consent.id is null then null else jsonb_build_object(
      'status', v_consent.status,
      'text_version', v_consent.text_version,
      'recorded_at', v_consent.recorded_at,
      'health_scope', v_consent.health_scope,
      'media_scope', v_consent.media_scope
    ) end
  );
end $$;

revoke all on function public.consent_open(text, text) from public;
grant execute on function public.consent_open(text, text) to anon, authenticated;

create or replace function public.consent_code_check(p_token text, p_scout_code text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_request consent_requests%rowtype;
  v_row consent_verification_codes%rowtype;
  v_code text := btrim(coalesce(p_code, ''));
begin
  v_request := app.consent_request_match(p_token, p_scout_code);

  select * into v_row
    from consent_verification_codes c
   where c.request_id = v_request.id
   order by c.issued_at desc
   limit 1;
  if not found then
    raise exception 'consent_code_missing' using errcode = '22023';
  end if;
  if v_row.verified_at is not null then
    return jsonb_build_object('verified', true, 'verified_at', v_row.verified_at);
  end if;
  if v_row.expires_at <= now() then
    raise exception 'consent_code_expired' using errcode = '22023';
  end if;
  if v_row.attempts >= 5 then
    raise exception 'consent_code_locked' using errcode = '22023';
  end if;

  if v_code = '' or encode(sha256(convert_to(v_row.request_id::text || v_code, 'UTF8')), 'hex') <> v_row.code_hash then
    update consent_verification_codes c set attempts = c.attempts + 1 where c.id = v_row.id;
    raise exception 'consent_code_invalid' using errcode = '22023';
  end if;

  update consent_verification_codes c set verified_at = now(), attempts = c.attempts + 1 where c.id = v_row.id;

  return jsonb_build_object('verified', true, 'verified_at', now());
end $$;

revoke all on function public.consent_code_check(text, text, text) from public;
grant execute on function public.consent_code_check(text, text, text) to anon, authenticated;

create or replace function public.consent_submit(p_token text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_request consent_requests%rowtype;
  v_result jsonb;
  v_agent text;
begin
  v_request := app.consent_request_match(p_token, p_payload ->> 'scout_code');

  if v_request.used_at is not null then
    raise exception 'consent_already_recorded' using errcode = '22023';
  end if;

  -- No verification is required and none is claimed (OD-3): the guardian's declaration is the record, made
  -- traceable by its timestamp, the wording it was given against, and the request it arrived on.
  begin
    v_agent := current_setting('request.headers', true)::jsonb ->> 'user-agent';
  exception when others then
    v_agent := null;
  end;

  v_result := app.consent_apply(v_request.member_id, v_request.guardian_id, p_payload, 'link',
                                inet_client_addr(), v_agent, null);

  update consent_requests r set used_at = now() where r.id = v_request.id;

  return v_result || jsonb_build_object('used_at', now());
end $$;

revoke all on function public.consent_submit(text, jsonb) from public;
grant execute on function public.consent_submit(text, jsonb) to anon, authenticated;

-- A guardian who changes their mind uses the same link: the withdrawal is recorded against the consent it ends,
-- and the record of the request outlives the processing it stopped.
create or replace function public.consent_withdraw_public(p_token text, p_scout_code text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_request consent_requests%rowtype;
  v_guardian guardians%rowtype;
  v_consent guardian_consents%rowtype;
  v_cancelled integer := 0;
  v_id uuid;
  v_stopped jsonb;
begin
  v_request := app.consent_request_match(p_token, p_scout_code);

  select * into v_guardian from guardians g where g.id = v_request.guardian_id;

  select * into v_consent from guardian_consents c
   where c.member_id = v_request.member_id and c.status = 'granted'
   order by c.recorded_at desc
   limit 1;
  if not found then
    raise exception 'consent_not_withdrawable' using errcode = '22023';
  end if;

  with cancelled as (
    update activity_registrations r
       set state = 'cancelled'
      from activities a
     where a.id = r.activity_id
       and r.member_id = v_request.member_id
       and a.starts_at > now()
       and r.state in ('registered', 'waitlisted')
    returning r.id
  )
  select count(*)::int into v_cancelled from cancelled;

  v_stopped := jsonb_build_object('future_registrations_cancelled', v_cancelled);

  update guardian_consents c set status = 'withdrawn', withdrawn_at = now() where c.id = v_consent.id;

  insert into consent_withdrawals (consent_id, member_id, requested_at, requested_by, channel, reason,
                                   processing_stopped_at, stopped)
  values (v_consent.id, v_request.member_id, now(), v_guardian.full_name, 'link',
          nullif(btrim(coalesce(p_reason, '')), ''), now(), v_stopped)
  returning id into v_id;

  perform app.audit_write('consent.withdrawn', 'guardian_consents', v_consent.id, 'update', 'success',
    jsonb_build_object('organization_id', v_consent.organization_id, 'member_id', v_request.member_id,
                       'withdrawal_id', v_id, 'channel', 'link', 'stopped', v_stopped),
    'confidential');

  return jsonb_build_object('withdrawal_id', v_id, 'withdrawn_at', now(), 'stopped', v_stopped);
end $$;

revoke all on function public.consent_withdraw_public(text, text, text) from public;
grant execute on function public.consent_withdraw_public(text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------- the member's own state

-- A member reads their own consent state (their own row only), which is what the member portal shows beside their
-- activities: a registration is refused for a reason, and the person it concerns is told the reason.
create or replace function app.my_consent_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_member uuid;
begin
  select m.id into v_member from members m where m.user_id = app.current_user_id() limit 1;
  if v_member is null then
    return jsonb_build_object('state', 'none');
  end if;

  return jsonb_build_object(
    'state', app.consent_state_code(v_member),
    'current_version', (select t.version from consent_texts t
                         where t.organization_id = (select m.organization_id from members m where m.id = v_member)
                           and t.status = 'published'),
    'media_scope', (select c.media_scope from guardian_consents c where c.member_id = v_member
                     order by c.recorded_at desc limit 1),
    'recorded_at', (select c.recorded_at from guardian_consents c where c.member_id = v_member
                     order by c.recorded_at desc limit 1)
  );
end $$;

revoke all on function app.my_consent_state() from public;
grant execute on function app.my_consent_state() to authenticated;

create or replace function public.my_consent_state()
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.my_consent_state() $$;

revoke all on function public.my_consent_state() from public, anon;
grant execute on function public.my_consent_state() to authenticated;
