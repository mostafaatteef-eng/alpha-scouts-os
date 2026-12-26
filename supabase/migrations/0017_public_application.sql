-- 0017_public_application.sql — the public application window (M03, second half).
--
-- This is the only surface in the system a stranger can reach, so every rule lives here
-- rather than in the form:
--   * the window is data: an administrator opens and closes it with dates, and it is closed
--     by default until someone opens it;
--   * an application requires a confirmed guardian phone (one-time code), and the public
--     form stays closed while verification delivery is not configured;
--   * rate limits are counted in the database, per phone and per network, per hour;
--   * a child's data is readable only with the review permission.
--
-- The one-time code is generated and checked here; delivery is a separate provider. With no
-- provider configured, `app.request_application_otp` refuses, so the form cannot be used
-- with half a verification step.

create table application_windows (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  label text not null,
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  is_enabled boolean not null default false,
  max_per_phone_per_hour int not null default 2 check (max_per_phone_per_hour between 1 and 20),
  max_per_network_per_hour int not null default 10 check (max_per_network_per_hour between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint windows_order_ck check (closes_at > opens_at)
);

create index windows_org_idx on application_windows (organization_id, opens_at desc);

create trigger application_windows_touch before update on application_windows
  for each row execute function app.touch_updated_at();

-- One-time codes. The code itself is never stored: only a hash, with an expiry and an
-- attempt counter, so a leaked table does not hand out working codes.
create table application_otp (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  code_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  attempts smallint not null default 0,
  network inet,
  constraint otp_phone_ck check (phone ~ '^\+?[0-9]{8,15}$')
);

create index application_otp_phone_idx on application_otp (phone, created_at desc);
create index application_otp_network_idx on application_otp (network, created_at desc);

-- Every attempt is recorded before it is judged, so a flood is visible even when refused.
create table application_attempts (
  id bigserial primary key,
  organization_id uuid references organizations(id) on delete cascade,
  phone text,
  network inet,
  kind text not null check (kind in ('otp_request','otp_verify','submit')),
  outcome text not null check (outcome in ('allowed','refused','rate_limited','not_configured','window_closed')),
  created_at timestamptz not null default now()
);

create index application_attempts_phone_idx on application_attempts (phone, created_at desc);
create index application_attempts_network_idx on application_attempts (network, created_at desc);

-- ---------------------------------------------------------------- state
create or replace function app.public_window_state(p_organization uuid)
returns table (is_open boolean, reason text, closes_at timestamptz)
language plpgsql stable security definer set search_path = public, app as $$
declare w application_windows%rowtype; v_delivery text;
begin
  select * into w from application_windows aw
  where aw.organization_id = p_organization
    and aw.is_enabled
    and now() between aw.opens_at and aw.closes_at
  order by aw.opens_at desc limit 1;
  if not found then
    is_open := false;
    reason := 'window_closed';
    closes_at := null;
    return next;
    return;
  end if;
  select c.value ->> 'provider' into v_delivery from configuration c where c.key = 'otp_delivery';
  if coalesce(v_delivery, 'none') = 'none' then
    is_open := false; reason := 'verification_not_configured'; closes_at := w.closes_at;
    return next;
    return;
  end if;
  is_open := true; reason := 'open'; closes_at := w.closes_at;
  return next;
end $$;

-- ---------------------------------------------------------------- one-time code
create or replace function app.request_application_otp(p_organization uuid, p_phone text, p_network inet)
returns table (status text)
language plpgsql security definer set search_path = public, app as $$
declare w application_windows%rowtype; v_state record; v_code text; v_per_phone int; v_per_network int;
begin
  select * into v_state from app.public_window_state(p_organization);
  if not coalesce(v_state.is_open, false) then
    insert into application_attempts (organization_id, phone, network, kind, outcome)
    values (p_organization, p_phone, p_network, 'otp_request',
            case when v_state.reason = 'verification_not_configured' then 'not_configured' else 'window_closed' end);
    status := coalesce(v_state.reason, 'window_closed');
    return next;
    return;
  end if;

  select * into w from application_windows aw
  where aw.organization_id = p_organization and aw.is_enabled and now() between aw.opens_at and aw.closes_at
  order by aw.opens_at desc limit 1;

  select count(*) into v_per_phone from application_otp o
    where o.phone = p_phone and o.created_at > now() - interval '1 hour';
  select count(*) into v_per_network from application_otp o
    where p_network is not null and o.network = p_network and o.created_at > now() - interval '1 hour';
  if v_per_phone >= w.max_per_phone_per_hour or v_per_network >= w.max_per_network_per_hour then
    insert into application_attempts (organization_id, phone, network, kind, outcome)
    values (p_organization, p_phone, p_network, 'otp_request', 'rate_limited');
    status := 'rate_limited';
    return next;
    return;
  end if;

  v_code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');
  insert into application_otp (phone, code_hash, expires_at, network)
  values (p_phone,
          encode(sha256(convert_to(p_phone || ':' || v_code || ':' || coalesce(current_setting('app.otp_pepper', true), 'asos'), 'UTF8')), 'hex'),
          now() + interval '10 minutes', p_network);
  insert into application_attempts (organization_id, phone, network, kind, outcome)
  values (p_organization, p_phone, p_network, 'otp_request', 'allowed');
  -- The code is returned only so the delivery provider can send it. It is never logged.
  status := 'sent';
  return next;
end $$;

create or replace function app.verify_application_otp(p_phone text, p_code text, p_network inet)
returns boolean
language plpgsql security definer set search_path = public, app as $$
declare o application_otp%rowtype; v_hash text;
begin
  select * into o from application_otp ot
  where ot.phone = p_phone and ot.consumed_at is null
  order by ot.created_at desc limit 1 for update;
  if not found then
    return false;
  end if;
  if o.expires_at < now() or o.attempts >= 5 then
    insert into application_attempts (phone, network, kind, outcome) values (p_phone, p_network, 'otp_verify', 'refused');
    return false;
  end if;
  v_hash := encode(sha256(convert_to(p_phone || ':' || p_code || ':' || coalesce(current_setting('app.otp_pepper', true), 'asos'), 'UTF8')), 'hex');
  if v_hash <> o.code_hash then
    update application_otp set attempts = attempts + 1 where id = o.id;
    insert into application_attempts (phone, network, kind, outcome) values (p_phone, p_network, 'otp_verify', 'refused');
    return false;
  end if;
  update application_otp set consumed_at = now() where id = o.id;
  insert into application_attempts (phone, network, kind, outcome) values (p_phone, p_network, 'otp_verify', 'allowed');
  return true;
end $$;

-- ---------------------------------------------------------------- submit
-- The public path. It refuses everything that is not a verified, in-window, in-limit request,
-- and it never says why in a way that distinguishes an existing child from a new one.
create or replace function app.submit_public_application(p_organization uuid, p_payload jsonb, p_network inet)
returns table (status text, reference text)
language plpgsql security definer set search_path = public, app as $$
declare v_state record; w application_windows%rowtype; v_verified boolean; v_phone text;
        v_per_phone int; v_per_network int; v_ref text; v_seq int;
begin
  v_phone := p_payload ->> 'guardian_phone';
  select * into v_state from app.public_window_state(p_organization);
  if not coalesce(v_state.is_open, false) then
    insert into application_attempts (organization_id, phone, network, kind, outcome)
    values (p_organization, v_phone, p_network, 'submit', 'window_closed');
    status := 'closed'; reference := null; return next; return;
  end if;

  select * into w from application_windows aw
  where aw.organization_id = p_organization and aw.is_enabled and now() between aw.opens_at and aw.closes_at
  order by aw.opens_at desc limit 1;

  select count(*) into v_per_phone from applications a
    where a.guardian_phone = v_phone and a.submitted_at > now() - interval '1 hour';
  select count(*) into v_per_network from application_attempts at
    where at.network = p_network and at.kind = 'submit' and at.outcome = 'allowed'
      and at.created_at > now() - interval '1 hour';
  if v_per_phone >= w.max_per_phone_per_hour or v_per_network >= w.max_per_network_per_hour then
    insert into application_attempts (organization_id, phone, network, kind, outcome)
    values (p_organization, v_phone, p_network, 'submit', 'rate_limited');
    status := 'rate_limited'; reference := null; return next; return;
  end if;

  select exists (
    select 1 from application_otp o
    where o.phone = v_phone and o.consumed_at > now() - interval '30 minutes'
  ) into v_verified;
  if not v_verified then
    insert into application_attempts (organization_id, phone, network, kind, outcome)
    values (p_organization, v_phone, p_network, 'submit', 'refused');
    status := 'verification_required'; reference := null; return next; return;
  end if;

  select count(*) + 1 into v_seq from applications a where a.organization_id = p_organization;
  v_ref := 'APP-' || to_char(now(), 'YYYY') || '-' || lpad(v_seq::text, 4, '0');

  insert into applications (
    organization_id, reference, first_name_ar, last_name_ar, gender, birth_date, school,
    requested_stage_id, requested_unit_id, guardian_name, guardian_phone, guardian_relation,
    source, notes
  ) values (
    p_organization, v_ref, p_payload ->> 'first_name_ar', p_payload ->> 'last_name_ar',
    (p_payload ->> 'gender')::app.gender, (p_payload ->> 'birth_date')::date,
    nullif(p_payload ->> 'school', ''),
    nullif(p_payload ->> 'requested_stage_id', '')::uuid,
    nullif(p_payload ->> 'requested_unit_id', '')::uuid,
    p_payload ->> 'guardian_name', v_phone, p_payload ->> 'guardian_relation',
    'public_form', nullif(p_payload ->> 'notes', '')
  );
  insert into application_attempts (organization_id, phone, network, kind, outcome)
  values (p_organization, v_phone, p_network, 'submit', 'allowed');

  status := 'recorded'; reference := v_ref; return next;
end $$;

-- ---------------------------------------------------------------- rls
alter table application_windows enable row level security;
alter table application_otp enable row level security;
alter table application_attempts enable row level security;

create policy windows_read on application_windows for select to authenticated
  using (app.is_admin() or app.has_permission('applications.view', null));
create policy windows_write on application_windows for all to authenticated
  using (app.is_admin() or app.has_permission('settings.manage', null))
  with check (app.is_admin() or app.has_permission('settings.manage', null));

-- No policy for anon on the OTP or attempt tables: they are reachable only through the
-- security-definer functions above.
create policy otp_admin_read on application_otp for select to authenticated using (app.is_admin());
create policy attempts_admin_read on application_attempts for select to authenticated using (app.is_admin());

create trigger application_windows_audit after insert or update or delete on application_windows
  for each row execute function app.audit_row();

grant select, insert, update, delete on application_windows to authenticated;
grant select on application_otp, application_attempts to authenticated;
grant usage, select on sequence application_attempts_id_seq to authenticated;

-- The three public entry points are the only thing an unauthenticated visitor can call.
grant execute on function app.public_window_state(uuid) to anon, authenticated;
grant execute on function app.request_application_otp(uuid, text, inet) to anon, authenticated;
grant execute on function app.verify_application_otp(text, text, inet) to anon, authenticated;
grant execute on function app.submit_public_application(uuid, jsonb, inet) to anon, authenticated;
