-- 0029_activation_codes.sql — the activation codes, without the hashing.
--
-- The owner's decision (2026-12-26): the code is hashed in an edge function, never in the database,
-- so the raw code never reaches the connection, the query log or a backup. That splits the work in
-- two, and this file is the half that lives in the database:
--
--   * the state machine: issued → used, issued → expired, issued → revoked, and nothing else
--   * one code in `issued` state per member, at most
--   * an expiry that is checked on use, not trusted from the caller
--   * a used code can never be used again, even inside its window
--   * no account for a member whose stage starts below ten: the floor comes from
--     `scout_stages.min_age`, not from a number in the code
--   * `delivery_method` is a column, so a different delivery is a value, not a migration
--
-- The hash arrives as a parameter. Nothing here knows how it was produced, and nothing here can
-- recover the code from it.

create table if not exists activation_codes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  code_hash text not null,
  state text not null default 'issued' check (state in ('issued', 'used', 'expired', 'revoked')),
  delivery_method text not null default 'printed_slip' check (delivery_method in ('printed_slip', 'guardian_message', 'leader_screen')),
  issued_by uuid references profiles(id),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint activation_state_shape_ck check (
    (state = 'used' and used_at is not null) or
    (state = 'revoked' and revoked_at is not null) or
    (state in ('issued', 'expired'))
  ),
  constraint activation_expiry_after_issue_ck check (expires_at > issued_at)
);

-- One live code per member: issuing a new one revokes the previous one in the same transaction.
create unique index if not exists activation_one_issued_per_member
  on activation_codes (member_id) where state = 'issued';

create index if not exists activation_member_idx on activation_codes (member_id, issued_at desc);

alter table activation_codes enable row level security;

-- The code table is not readable by members at all: a member sees their own activation outcome, never
-- the table. Administrators read it to audit issuance.
drop policy if exists activation_codes_admin_read on activation_codes;
create policy activation_codes_admin_read on activation_codes for select to authenticated
  using (app.is_admin() or app.has_permission('users.view', null));

-- ---------------------------------------------------------------- the age floor
-- Ten is the line the owner drew, and it is read from the stage, so a change to a stage's band moves
-- the line with it. A member of البراعم or الأشبال has no account: the guardian holds one.
create or replace function app.account_allowed_for_stage(p_stage uuid)
returns boolean
language sql stable security definer set search_path = pg_catalog, public, app as $$
  select coalesce((select s.min_age >= 10 from scout_stages s where s.id = p_stage), false)
$$;

create or replace function app.account_allowed_for_member(p_member uuid)
returns boolean
language sql stable security definer set search_path = pg_catalog, public, app as $$
  select coalesce((
    select s.min_age >= 10
    from members m join scout_stages s on s.id = m.stage_id
    where m.id = p_member
  ), false)
$$;

-- ---------------------------------------------------------------- issuing
-- Called by the edge function, which has already hashed the code it generated in memory. Returns the
-- id and the expiry only: the hash is not echoed back, and the raw code never enters this function.
create or replace function app.issue_activation_code(
  p_member uuid,
  p_code_hash text,
  p_delivery text default 'printed_slip',
  p_valid_days int default 7
)
returns table (code_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_org uuid; v_stage uuid;
begin
  if not (app.is_admin() or app.has_permission('users.create', null)) then
    raise exception 'not permitted to issue an activation code' using errcode = '42501';
  end if;
  if length(coalesce(p_code_hash, '')) < 32 then
    raise exception 'a code hash is required' using errcode = '22023';
  end if;
  if p_valid_days is null or p_valid_days < 1 or p_valid_days > 30 then
    raise exception 'the validity has to be between 1 and 30 days' using errcode = '22023';
  end if;

  select m.organization_id, m.stage_id into v_org, v_stage from members m where m.id = p_member;
  if not found then
    raise exception 'unknown member' using errcode = '22023';
  end if;
  if not app.account_allowed_for_stage(v_stage) then
    raise exception 'this member is too young for an account; the guardian holds it' using errcode = '22023';
  end if;

  -- issuing again revokes the previous live code in the same statement
  update activation_codes c
     set state = 'revoked', revoked_at = now()
   where c.member_id = p_member and c.state = 'issued';

  insert into activation_codes (organization_id, member_id, code_hash, delivery_method, issued_by, expires_at)
  values (v_org, p_member, p_code_hash, p_delivery, app.current_user_id(), now() + make_interval(days => p_valid_days))
  returning id, activation_codes.expires_at into code_id, expires_at;

  perform app.audit_write('identity.activation_code_issued', 'activation_codes', code_id, 'issue', 'success',
    jsonb_build_object('member_id', p_member, 'delivery_method', p_delivery, 'valid_days', p_valid_days),
    'confidential');
  return next;
end $$;

-- The public wrapper is SECURITY INVOKER, so the caller needs execute on the function underneath it.
-- The function itself is the authority: it checks `users.create` on its first line.
revoke all on function app.issue_activation_code(uuid, text, text, int) from public;
revoke all on function app.issue_activation_code(uuid, text, text, int) from anon;
grant execute on function app.issue_activation_code(uuid, text, text, int) to authenticated;

create or replace function public.issue_activation_code(p_member uuid, p_code_hash text, p_delivery text default 'printed_slip', p_valid_days int default 7)
returns table (code_id uuid, expires_at timestamptz)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.issue_activation_code(p_member, p_code_hash, p_delivery, p_valid_days)
$$;

revoke all on function public.issue_activation_code(uuid, text, text, int) from public;
revoke all on function public.issue_activation_code(uuid, text, text, int) from anon, service_role;
grant execute on function public.issue_activation_code(uuid, text, text, int) to authenticated;

-- ---------------------------------------------------------------- consuming
-- The edge function has hashed the code the person typed and calls this with the hash. One code, one
-- use: a second call with the same hash is refused, and an expired or revoked code is refused without
-- saying which of the three it was.
create or replace function app.consume_activation_code(p_code_hash text)
returns table (member_id uuid, organization_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_row activation_codes%rowtype;
begin
  select * into v_row from activation_codes c where c.code_hash = p_code_hash for update;
  if not found then
    raise exception 'invalid code' using errcode = '22023';
  end if;
  if v_row.state <> 'issued' or v_row.expires_at <= now() then
    -- one message for used, expired and revoked: the caller learns nothing about the state
    raise exception 'invalid code' using errcode = '22023';
  end if;

  update activation_codes c
     set state = 'used', used_at = now()
   where c.id = v_row.id;

  perform app.audit_write('identity.activation_code_used', 'activation_codes', v_row.id, 'consume', 'success',
    jsonb_build_object('member_id', v_row.member_id), 'confidential');

  member_id := v_row.member_id;
  organization_id := v_row.organization_id;
  return next;
end $$;

revoke all on function app.consume_activation_code(text) from public;
revoke all on function app.consume_activation_code(text) from anon, authenticated;
grant execute on function app.consume_activation_code(text) to service_role;

-- Public wrapper for the edge function, which holds the service role. Not for anon: activation runs
-- through the function, and the function decides.
create or replace function public.consume_activation_code(p_code_hash text)
returns table (member_id uuid, organization_id uuid)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.consume_activation_code(p_code_hash)
$$;

revoke all on function public.consume_activation_code(text) from public;
revoke all on function public.consume_activation_code(text) from anon, authenticated;
grant execute on function public.consume_activation_code(text) to service_role;

-- ---------------------------------------------------------------- expiring
-- Marking expired codes is a sweep, not a trigger: the check on use already refuses them, so this only
-- keeps the table's own state honest for the administration screen.
create or replace function app.expire_activation_codes()
returns int
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_count int;
begin
  with changed as (
    update activation_codes c
       set state = 'expired'
     where c.state = 'issued' and c.expires_at <= now()
     returning 1
  ) select count(*) into v_count from changed;
  return v_count;
end $$;

revoke all on function app.expire_activation_codes() from public;
revoke all on function app.expire_activation_codes() from anon, authenticated;
