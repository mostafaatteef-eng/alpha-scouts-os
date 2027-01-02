-- 0387 — a member has an account from the moment he is created, and it starts «بانتظار التفعيل».
--
-- The owner's decision (2027-01-01, carried out 2027-01-02): every person on the register has an account at the moment
-- the record is made, the account starts pending, and the person activates it once with a code from `#/activate`. Until
-- now the account appeared only when the code was consumed, so a register of 38 people read as a register with no
-- accounts at all.
--
-- The plan, approved before the migration was written:
--   1. `member_accounts`: one row per member, `user_id` empty until activation, `state` pending by default. The primary
--      key is the member id, so a second row for the same member is refused by the database, not by a screen.
--   2. An `after insert` trigger on `members` writes the pending row. It is the same transaction by definition, and it
--      covers every creation path — the form, the admission conversion, the file import, the bulk entry — without
--      editing any of them.
--   3. `activation-activate` flips the row to active with the identity it just created; the rest of that function is
--      untouched.
--   4. One backfill statement for the members already on the register, with the row counts in the notice.
--   5. `people_directory` gains `account_state`, and `accounts_overview` becomes the accounts screen's only source:
--      the staff accounts and the member accounts in one list, one row per account.
--   6. The registry filter counts a pending account as an account, and gains its own option «بانتظار التفعيل».
--
-- Why a table of its own and not a column on `members`: a member record and a login account have different lifecycles
-- (0178 says the same thing about the two tables it reads), and this state belongs to the account.

begin;

create table if not exists public.member_accounts (
  member_id uuid primary key references public.members(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid unique references public.profiles(id) on delete set null,
  state app.account_status not null default 'pending',
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  -- An active account is one that has an identity and the moment it got one. A pending account has neither, and the
  -- constraint is what stops a row from claiming to be both.
  constraint member_accounts_active_ck check (
    (state = 'active' and user_id is not null and activated_at is not null)
    or state <> 'active'
  )
);

create index if not exists member_accounts_state_idx on public.member_accounts (organization_id, state);

comment on table public.member_accounts is
  'One account per member, from the moment the record is created (0387). It starts pending with no identity; activation '
  'fills user_id and moves it to active. The primary key is the member id, so a member cannot have two.';

alter table public.member_accounts enable row level security;

drop policy if exists member_accounts_read on public.member_accounts;
create policy member_accounts_read on public.member_accounts for select to authenticated
  using (app.can_access_member(member_id) or user_id = app.current_user_id());

-- No insert/update/delete policy: the row is written by the trigger below and by the activation function, both of which
-- run as the database rather than as the caller.

-- ---------------------------------------------------------------- the row is written with the member
create or replace function app.member_account_created()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  insert into public.member_accounts (member_id, organization_id, state)
  values (new.id, new.organization_id, 'pending')
  on conflict (member_id) do nothing;
  return new;
end $$;

drop trigger if exists members_create_account on public.members;
create trigger members_create_account
  after insert on public.members
  for each row execute function app.member_account_created();

comment on function app.member_account_created() is
  'Writes the pending account row for a new member, in the same transaction as the record (0387).';

-- ---------------------------------------------------------------- the members already on the register
insert into public.member_accounts (member_id, organization_id, state, user_id, activated_at)
select m.id, m.organization_id,
       case when m.user_id is null then 'pending' else 'active' end::app.account_status,
       m.user_id,
       case when m.user_id is null then null else coalesce(m.updated_at, now()) end
  from public.members m
on conflict (member_id) do nothing;

do $$
declare
  v_members int;
  v_pending int;
  v_active int;
begin
  select count(*) into v_members from public.members;
  select count(*) into v_pending from public.member_accounts where state = 'pending';
  select count(*) into v_active from public.member_accounts where state = 'active';
  raise notice '0387: % members, % accounts pending, % active — every member has exactly one account row', v_members, v_pending, v_active;
end $$;

-- ---------------------------------------------------------------- the two reads
-- `has_account` now means "has an account row", pending included: the owner's decision is that everybody has one. The
-- state travels beside it so a screen can say which.
-- The return type gains a column, and Postgres cannot replace a function's output list: it is dropped and made again,
-- with the same signature and the same grants.
drop function if exists public.people_directory(int, int);

create or replace function public.people_directory(p_limit int default 500, p_offset int default 0)
returns table (
  member_id uuid,
  user_id uuid,
  full_name text,
  scout_code text,
  login_code text,
  role_code text,
  has_record boolean,
  has_account boolean,
  account_state text
)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  with m as (
    select mm.id, mm.user_id, btrim(mm.first_name_ar || ' ' || mm.last_name_ar) as nm, mm.scout_code
      from members mm
     order by mm.created_at desc
     limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  ),
  a as (
    select s.user_id, s.full_name, s.login_code
      from staff_accounts s
     where s.disabled_at is null
  )
  select m.id as member_id,
         coalesce(m.user_id, a.user_id) as user_id,
         coalesce(m.nm, a.full_name) as full_name,
         m.scout_code,
         a.login_code,
         ur.role_code,
         (m.id is not null) as has_record,
         -- An account is the row, not the identity: a pending account is an account.
         (a.user_id is not null or ma.member_id is not null) as has_account,
         ma.state::text as account_state
    from m
    full join a on a.user_id = m.user_id
    left join user_roles ur on ur.user_id = coalesce(m.user_id, a.user_id)
    left join public.member_accounts ma on ma.member_id = m.id
   order by coalesce(m.nm, a.full_name)
$$;

revoke all on function public.people_directory(int, int) from public, anon;
grant execute on function public.people_directory(int, int) to authenticated;

-- The accounts screen's only source: the staff accounts and the member accounts in one list. `security_invoker` so the
-- caller's own RLS decides the rows, exactly as the two tables would.
create or replace view public.accounts_overview
with (security_invoker = true) as
select
  s.user_id,
  null::uuid as member_id,
  s.full_name,
  s.phone,
  s.login_code,
  null::text as scout_code,
  (case when s.disabled_at is null then 'active' else 'suspended' end)::app.account_status as state,
  s.created_at,
  null::timestamptz as activated_at,
  'staff'::text as source
from public.staff_accounts s
union all
select
  ma.user_id,
  ma.member_id,
  btrim(m.first_name_ar || ' ' || m.last_name_ar) as full_name,
  null::text as phone,
  m.scout_code as login_code,
  m.scout_code,
  ma.state,
  ma.created_at,
  ma.activated_at,
  'member'::text as source
from public.member_accounts ma
join public.members m on m.id = ma.member_id;

comment on view public.accounts_overview is
  'Every account, staff or member, with its state: pending until the person activates it with a code (0387).';

grant select on public.accounts_overview to authenticated;

-- ---------------------------------------------------------------- the shape this file produced, executed not read
-- 0351 and 0356 both applied while the function they produced could not run, because their assertions read the source.
-- These call it. The probe member in step 4 is rolled back by its own exception, so production keeps the rows it had.
do $$
declare
  v_pk text;
  v_probe_member uuid;
  v_probe_org uuid;
  v_probe_stage uuid;
  v_probe_unit uuid;
  v_claims text;
  v_who uuid;
  v_n int;
begin
  -- 1. the table, its key, and the one rule that keeps a row honest
  if to_regclass('public.member_accounts') is null then
    raise exception '0387: member_accounts was not created';
  end if;
  select string_agg(a.attname, ',' order by k.ord) into v_pk
    from pg_constraint c
    join unnest(c.conkey) with ordinality k(attnum, ord) on true
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
   where c.conrelid = 'public.member_accounts'::regclass and c.contype = 'p';
  if v_pk is distinct from 'member_id' then
    raise exception '0387: the account key is % — one account per member needs member_id', coalesce(v_pk, 'missing');
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.member_accounts'::regclass and conname = 'member_accounts_active_ck') then
    raise exception '0387: an active account could claim to have no identity — the check is missing';
  end if;
  if not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                  where t.typname = 'account_status' and e.enumlabel = 'pending') then
    raise exception '0387: app.account_status has no pending value';
  end if;

  -- 2. the trigger that writes the row in the record's own transaction
  if not exists (select 1 from pg_trigger tg
                  where tg.tgrelid = 'public.members'::regclass
                    and tg.tgname = 'members_create_account'
                    and not tg.tgisinternal
                    -- tgtype: 1 row, 2 before, 4 insert, 16 update; an AFTER trigger carries neither before nor instead.
                    and (tg.tgtype & 4) = 4 and (tg.tgtype & 2) = 0 and (tg.tgtype & 64) = 0) then
    raise exception '0387: members_create_account is not an after-insert trigger on public.members';
  end if;

  -- 3. both reads run, as an administrator reads them
  select ur.user_id into v_who from user_roles ur where ur.role_code = 'admin' order by ur.granted_at limit 1;
  if v_who is not null then
    v_claims := nullif(current_setting('request.jwt.claims', true), '');
    perform set_config('request.jwt.claims', json_build_object('sub', v_who::text)::text, true);
    begin
      perform * from public.people_directory(1, 0);
      select count(*) into v_n from public.accounts_overview;
    exception
      when others then
        perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
        raise exception '0387: a read this file produced does not run: %', sqlerrm;
    end;
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  end if;

  -- 4. the trigger body runs, and what it writes is a pending account
  select m.organization_id, m.stage_id, m.unit_id into v_probe_org, v_probe_stage, v_probe_unit
    from public.members m limit 1;
  if v_probe_org is not null then
    begin
      insert into public.members (organization_id, scout_code, first_name_ar, last_name_ar, gender, birth_date,
                                  stage_id, unit_id)
      values (v_probe_org, 'ZZ-0387-PROBE', 'فحص', 'هجرة', 'male', date '2015-01-01', v_probe_stage, v_probe_unit)
      returning id into v_probe_member;

      if not exists (select 1 from public.member_accounts where member_id = v_probe_member and state = 'pending') then
        raise exception '0387: a new member has no pending account row';
      end if;
      raise exception '0387-probe-rollback';
    exception
      when others then
        if sqlerrm <> '0387-probe-rollback' then raise; end if;
    end;
    if exists (select 1 from public.members where scout_code = 'ZZ-0387-PROBE') then
      raise exception '0387: the probe member stayed on the register';
    end if;
    if exists (select 1 from public.member_accounts where member_id = v_probe_member) then
      raise exception '0387: the probe account stayed behind';
    end if;
  end if;

  raise notice '0387: one account per member, written with the record, and both reads run';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0387', 'a_member_has_an_account_from_the_moment_he_is_created', 'asos-agent')
on conflict (version) do nothing;

commit;
