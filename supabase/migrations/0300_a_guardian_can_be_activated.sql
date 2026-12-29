-- 0300_a_guardian_can_be_activated.sql — the guardian's side of activation, mirroring the member's.
--
-- 029 answered the owner's question with a gap: a scout under the account age limit is held by a guardian
-- account, and there was no way for a guardian to get one. `issue_activation_code` takes a member, and
-- `activation_codes.member_id` is not nullable, so a guardian could not be issued a code at all.
--
-- This is the mirror, and it is deliberately a separate table rather than a nullable column: a code belongs
-- to exactly one row, and a table whose foreign key may point at either of two things is a table where a
-- query can forget one of them. The rules are copied from 0029 on purpose — same validity window, same
-- single live code, same audit events — because a guardian's code is the same kind of secret as a scout's.
--
-- Delivery: the guardian row has a phone and often no email, so the default is `guardian_message`. Nothing
-- in this migration sends anything; it records how the code is meant to reach him.

create table public.guardian_activation_codes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  guardian_id uuid not null references public.guardians(id) on delete cascade,
  code_hash text not null unique,
  state text not null default 'issued' check (state in ('issued', 'used', 'revoked', 'expired')),
  delivery_method text not null default 'guardian_message'
    check (delivery_method in ('guardian_message', 'printed_slip', 'leader_screen')),
  issued_by uuid,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.guardian_activation_codes is
  'Activation codes issued against a guardian row. Read and written only through app.issue_guardian_code and app.consume_guardian_code; the table has RLS on and no policies, so no client reads it directly.';

create index guardian_activation_codes_guardian_idx
  on public.guardian_activation_codes (guardian_id, state);

alter table public.guardian_activation_codes enable row level security;
revoke all on public.guardian_activation_codes from public, anon, authenticated;

create or replace function app.issue_guardian_code(
  p_guardian uuid,
  p_code_hash text,
  p_delivery text default 'guardian_message',
  p_valid_days int default 7
)
returns table (code_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid;
  v_children int;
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

  -- A guardian with no children has nothing to open, and no organisation to belong to: the organisation
  -- comes from the member rows he is linked to.
  select count(distinct m.organization_id), min(m.organization_id::text)::uuid
    into v_children, v_org
  from public.member_guardians mg
  join public.members m on m.id = mg.member_id
  where mg.guardian_id = p_guardian;

  if not exists (select 1 from public.guardians g where g.id = p_guardian) then
    raise exception 'unknown guardian' using errcode = '22023';
  end if;
  if v_children = 0 or v_org is null then
    raise exception 'this guardian has no member linked to him, so there is nothing to open' using errcode = '22023';
  end if;

  update public.guardian_activation_codes c
     set state = 'revoked', revoked_at = now()
   where c.guardian_id = p_guardian and c.state = 'issued';

  insert into public.guardian_activation_codes
    (organization_id, guardian_id, code_hash, delivery_method, issued_by, expires_at)
  values
    (v_org, p_guardian, p_code_hash, p_delivery, app.current_user_id(), now() + make_interval(days => p_valid_days))
  returning id, guardian_activation_codes.expires_at into code_id, expires_at;

  perform app.audit_write('identity.guardian_activation_code_issued', 'guardian_activation_codes', code_id,
    'issue', 'success',
    jsonb_build_object('guardian_id', p_guardian, 'delivery_method', p_delivery, 'valid_days', p_valid_days),
    'confidential');

  return next;
end $$;

create or replace function app.consume_guardian_code(p_code_hash text)
returns table (guardian_id uuid, organization_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row public.guardian_activation_codes%rowtype;
begin
  select * into v_row from public.guardian_activation_codes c where c.code_hash = p_code_hash for update;
  if not found then
    raise exception 'invalid code' using errcode = '22023';
  end if;
  if v_row.state <> 'issued' or v_row.expires_at <= now() then
    -- one message for used, expired and revoked: the caller learns nothing about the state
    raise exception 'invalid code' using errcode = '22023';
  end if;

  update public.guardian_activation_codes c
     set state = 'used', used_at = now()
   where c.id = v_row.id;

  perform app.audit_write('identity.guardian_activation_code_used', 'guardian_activation_codes', v_row.id,
    'consume', 'success', jsonb_build_object('guardian_id', v_row.guardian_id), 'confidential');

  guardian_id := v_row.guardian_id;
  organization_id := v_row.organization_id;
  return next;
end $$;

revoke all on function app.issue_guardian_code(uuid, text, text, int) from public;
revoke all on function app.consume_guardian_code(text) from public;

-- The edge function runs as the service role and calls these directly; a signed-in administrator issues
-- through the public wrapper, which is the only door a client has.
create or replace function public.issue_guardian_code(
  p_guardian uuid, p_code_hash text, p_delivery text default 'guardian_message', p_valid_days int default 7
)
returns table (code_id uuid, expires_at timestamptz)
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select * from app.issue_guardian_code(p_guardian, p_code_hash, p_delivery, p_valid_days)
$$;

grant execute on function app.issue_guardian_code(uuid, text, text, int) to authenticated, service_role;
grant execute on function app.consume_guardian_code(text) to service_role;
grant execute on function public.issue_guardian_code(uuid, text, text, int) to authenticated;

-- The shape this migration produced: a table with RLS on and no policies, two functions, and the wrapper.
do $do$
begin
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'guardian_activation_codes' and c.relrowsecurity
  ) then
    raise exception '0300: guardian_activation_codes is missing or has RLS off';
  end if;

  if exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'guardian_activation_codes'
  ) then
    raise exception '0300: guardian_activation_codes has a policy; the functions are the only door';
  end if;

  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname = 'issue_guardian_code' and p.prosecdef
  ) or not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname = 'consume_guardian_code' and p.prosecdef
  ) then
    raise exception '0300: the guardian activation functions are missing or are not security definer';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'guardian_activation_codes'
      and column_name = 'delivery_method' and column_default like '%guardian_message%'
  ) then
    raise exception '0300: the guardian code does not default to the channel a guardian actually has';
  end if;
end
$do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0300', 'a_guardian_can_be_activated')
on conflict (version) do nothing;

commit;
