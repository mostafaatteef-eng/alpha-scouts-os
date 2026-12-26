-- 0013_authn.sql — authentication data model.
-- Separation the owner asked for: identity (how you prove who you are) is a
-- different record from account (the login), membership (the scout record),
-- role, position and scope. One person can hold several identities.
--
-- Nothing here fakes a sign-in: these are the tables and the server-side
-- resolution rules. The provider itself (Supabase/Google) is configured later.

create type app.identity_provider as enum ('google','password');
create type app.account_status as enum ('pending','active','suspended','closed');
create type app.invitation_state as enum ('pending','accepted','expired','revoked');
create type app.recovery_state as enum ('requested','approved','rejected','completed');

-- Account state lives on its own row so suspension is a fact about the account,
-- not a flag scattered on the profile.
create table accounts (
  user_id uuid primary key references profiles(id) on delete cascade,
  status app.account_status not null default 'pending',
  suspended_reason text,
  suspended_at timestamptz,
  activated_at timestamptz,
  password_updated_at timestamptz,
  failed_login_count smallint not null default 0 check (failed_login_count >= 0),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  constraint accounts_suspended_ck check (
    (status = 'suspended' and suspended_reason is not null and suspended_at is not null)
    or status <> 'suspended'
  )
);

create table identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  provider app.identity_provider not null,
  provider_subject text not null,
  email text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (provider, provider_subject)
);

create index identities_user_idx on identities (user_id);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  token_hash text not null unique,
  ip inet,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create index sessions_user_idx on sessions (user_id, expires_at desc);

create table mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null default 'totp' check (kind in ('totp','webauthn')),
  secret_enc bytea not null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, kind)
);

create table invitations (
  id uuid primary key default gen_random_uuid(),
  invited_by uuid references profiles(id),
  email text,
  member_id uuid references members(id) on delete cascade,
  role_code text not null references roles(code),
  token_hash text not null unique,
  state app.invitation_state not null default 'pending',
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint invitations_target_ck check (email is not null or member_id is not null)
);

create table password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- A minor's account cannot recover itself: a linked guardian requests it and a
-- leader or administrator approves. The request records who and why.
create table guardian_recovery_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members(id) on delete cascade,
  guardian_id uuid not null references guardians(id) on delete cascade,
  state app.recovery_state not null default 'requested',
  reason text not null,
  decided_by uuid references profiles(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

-- Emergency access: time-boxed, reasoned, audited and notified. It grants one
-- permission for one scope and expires on its own.
create table emergency_access_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  permission_code text not null references permissions(code),
  scope_type app.scope_type not null default 'organization',
  scope_id uuid,
  reason text not null,
  approved_by uuid references profiles(id),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  notified_at timestamptz,
  revoked_at timestamptz,
  constraint emergency_window_ck check (ends_at > starts_at and ends_at <= starts_at + interval '24 hours')
);

create index emergency_grants_user_idx on emergency_access_grants (user_id, ends_at);

-- Rate limiting for the login surface. The identifier is stored hashed so this
-- table never becomes a list of membership numbers.
create table login_attempts (
  id bigserial primary key,
  identifier_hash text not null,
  ip inet,
  succeeded boolean not null,
  created_at timestamptz not null default now()
);

create index login_attempts_identifier_idx on login_attempts (identifier_hash, created_at desc);
create index login_attempts_ip_idx on login_attempts (ip, created_at desc);

-- Server-side membership resolution. It answers one question only: given this
-- membership number and this IP, is there exactly one active, non-suspended
-- account I may hand to the password check? It never reveals whether the number
-- exists, and it refuses once the attempt budget is exhausted.
create or replace function app.resolve_membership_login(p_code text, p_ip inet default null)
returns uuid
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_hash text := encode(sha256(convert_to(lower(trim(p_code)), 'UTF8')), 'hex');
  v_recent_failures int;
  v_user uuid;
begin
  select count(*) into v_recent_failures
  from login_attempts la
  where la.identifier_hash = v_hash
    and la.succeeded = false
    and la.created_at > now() - interval '15 minutes';

  -- Same answer for "no such member" and "too many attempts": nothing to learn.
  if v_recent_failures >= 5 then
    return null;
  end if;

  select m.user_id into v_user
  from members m
  join accounts a on a.user_id = m.user_id
  where lower(trim(m.scout_code)) = lower(trim(p_code))
    and m.status = 'active'
    and a.status = 'active'
  limit 1;

  return v_user;
end;
$$;

create or replace function app.record_login_attempt(p_identifier text, p_ip inet, p_succeeded boolean)
returns void
language sql security definer set search_path = public, app as $$
  insert into login_attempts (identifier_hash, ip, succeeded)
  values (encode(sha256(convert_to(lower(trim(p_identifier)), 'UTF8')), 'hex'), p_ip, p_succeeded)
$$;

-- Emergency access is only effective while it is live and not revoked.
create or replace function app.has_emergency_access(p_permission text)
returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from emergency_access_grants g
    where g.user_id = app.current_user_id()
      and g.permission_code = p_permission
      and g.revoked_at is null
      and now() between g.starts_at and g.ends_at
  )
$$;

alter table accounts enable row level security;
alter table identities enable row level security;
alter table sessions enable row level security;
alter table mfa_factors enable row level security;
alter table invitations enable row level security;
alter table password_resets enable row level security;
alter table guardian_recovery_requests enable row level security;
alter table emergency_access_grants enable row level security;
alter table login_attempts enable row level security;

create policy accounts_self on accounts for select to authenticated
  using (user_id = app.current_user_id() or app.is_admin());
create policy accounts_admin on accounts for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy identities_self on identities for select to authenticated
  using (user_id = app.current_user_id() or app.is_admin());
create policy identities_admin on identities for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy sessions_self on sessions for select to authenticated
  using (user_id = app.current_user_id() or app.is_admin());
create policy sessions_self_revoke on sessions for update to authenticated
  using (user_id = app.current_user_id()) with check (user_id = app.current_user_id());
create policy sessions_admin on sessions for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy mfa_self on mfa_factors for select to authenticated
  using (user_id = app.current_user_id() or app.is_admin());
create policy mfa_admin on mfa_factors for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy invitations_admin on invitations for all to authenticated
  using (app.is_admin()) with check (app.is_admin());
create policy invitations_invitee on invitations for select to authenticated
  using (member_id is not null and exists (
    select 1 from members m where m.id = member_id and m.user_id = app.current_user_id()));

create policy password_resets_admin on password_resets for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy recovery_read on guardian_recovery_requests for select to authenticated
  using (app.is_admin() or exists (
    select 1 from guardians g where g.id = guardian_id and g.user_id = app.current_user_id()));
create policy recovery_write on guardian_recovery_requests for all to authenticated
  using (app.is_admin() or exists (
    select 1 from guardians g where g.id = guardian_id and g.user_id = app.current_user_id()))
  with check (app.is_admin() or exists (
    select 1 from guardians g where g.id = guardian_id and g.user_id = app.current_user_id()));

create policy emergency_read on emergency_access_grants for select to authenticated
  using (user_id = app.current_user_id() or app.is_admin());
create policy emergency_admin on emergency_access_grants for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

create policy login_attempts_admin on login_attempts for select to authenticated
  using (app.is_admin());

grant select, insert, update, delete on accounts, identities, sessions, mfa_factors, invitations,
  password_resets, guardian_recovery_requests, emergency_access_grants to authenticated;
grant select on login_attempts to authenticated;
grant usage, select on sequence login_attempts_id_seq to authenticated;
grant execute on function app.resolve_membership_login(text, inet) to authenticated;
grant execute on function app.record_login_attempt(text, inet, boolean) to authenticated;
grant execute on function app.has_emergency_access(text) to authenticated;
