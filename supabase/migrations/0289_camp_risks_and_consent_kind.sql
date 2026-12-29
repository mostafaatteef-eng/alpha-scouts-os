-- 0289_camp_risks_and_consent_kind.sql
-- The owner's camp ask, first of three: a camp needs a risk register, and a guardian's consent to a camp has to read as
-- its own fact on the scout's file rather than as «مشاركة» that looks like a Tuesday meeting.
--
-- What a risk row is: a hazard, how likely it is, how bad it would be, what is done about it, and who owns that. It is a
-- register because it is reviewed item by item on the day — a single paragraph on the activity records nothing anyone
-- can tick off, which is why this is a table and not a column.
--
-- Consent: `app.consent_kind` gains `camp`. The owner's reason, and it is the one a guardian would give: if a parent
-- ever says «I never agreed to the camp», the file has to show a camp consent with its date and the activity. The row
-- itself already exists in `consents` and stores the fact only — who granted it, when, against which text version, and
-- the activity it covers. Nothing here stores a document or a signature image.
--
-- Authorization asks the doors that already exist: `activities.update` to write, `activities.view` (or admin) to read.
-- No new permission code, because the shell's answer is compared with CAPABILITY_KEYS exactly.
--
-- Idempotent: every statement is `if not exists` / `create or replace` / `drop policy if exists`.

begin;

-- ---------------------------------------------------------------- the consent kind
-- A camp consent is a distinct kind, not a participation consent on a camp activity.
alter type app.consent_kind add value if not exists 'camp';

-- ---------------------------------------------------------------- the register

create table if not exists camp_risks (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activities(id) on delete cascade,
  sort_order int not null default 0,
  hazard_ar text not null check (btrim(hazard_ar) <> ''),
  -- 1 is unlikely and harmless, 5 is near-certain and severe. Two numbers, because «high risk» without them is an
  -- opinion the next person cannot check.
  likelihood smallint not null check (likelihood between 1 and 5),
  severity smallint not null check (severity between 1 and 5),
  mitigation_ar text not null check (btrim(mitigation_ar) <> ''),
  owner_profile_id uuid references profiles(id) on delete set null,
  reviewed_on date,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists camp_risks_activity_idx on camp_risks (activity_id, sort_order);

comment on table camp_risks is
  'The risk register of one camp: hazard, likelihood, severity, mitigation, owner and the date it was reviewed. Reviewed '
  'item by item on the day, which is why it is a table (0289).';
comment on column camp_risks.likelihood is '1 unlikely … 5 near-certain.';
comment on column camp_risks.severity is '1 harmless … 5 severe.';

alter table camp_risks enable row level security;

drop policy if exists camp_risks_read on camp_risks;
create policy camp_risks_read on camp_risks for select to authenticated
  using (app.is_admin() or app.has_permission('activities.view', null));

-- Every write goes through `app.camp_risk_save`, which asks the door once and replaces the register in one transaction.
drop policy if exists camp_risks_admin_write on camp_risks;
create policy camp_risks_admin_write on camp_risks for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

revoke all on camp_risks from public, anon;
grant select on camp_risks to authenticated;
revoke insert, update, delete on camp_risks from authenticated;

-- ---------------------------------------------------------------- reading and writing it

create or replace function app.camp_risks(p_activity uuid)
returns table (id uuid, sort_order int, hazard_ar text, likelihood smallint, severity smallint,
               mitigation_ar text, owner_profile_id uuid, owner_name text, reviewed_on date)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the risks of this camp' using errcode = '42501';
  end if;

  return query
    select r.id, r.sort_order, r.hazard_ar, r.likelihood, r.severity, r.mitigation_ar,
           r.owner_profile_id, p.full_name_ar, r.reviewed_on
      from camp_risks r
      left join profiles p on p.id = r.owner_profile_id
     where r.activity_id = p_activity
     order by r.sort_order, r.created_at;
end;
$$;

comment on function app.camp_risks(uuid) is
  'The risk register of one camp, in the order the screen shows it, with the owner named (0289).';

create or replace function app.camp_risk_save(p_activity uuid, p_rows jsonb)
returns int
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row jsonb;
  v_position int := 0;
  v_written int := 0;
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to write the risks of this camp' using errcode = '42501';
  end if;
  if not exists (select 1 from activities a where a.id = p_activity) then
    raise exception 'unknown activity' using errcode = '23503';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'the register must be an array of rows' using errcode = '22023';
  end if;

  -- One register per camp, replaced in one transaction: a merge would keep a hazard the leader deleted on the day.
  delete from camp_risks where activity_id = p_activity;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_position := v_position + 1;
    if coalesce(btrim(v_row ->> 'hazard_ar'), '') = '' then
      raise exception 'a risk needs the hazard it names' using errcode = '23502';
    end if;
    if coalesce(btrim(v_row ->> 'mitigation_ar'), '') = '' then
      raise exception 'a risk needs what is done about it' using errcode = '23502';
    end if;

    insert into camp_risks (
      activity_id, sort_order, hazard_ar, likelihood, severity, mitigation_ar,
      owner_profile_id, reviewed_on, created_by
    ) values (
      p_activity, v_position,
      btrim(v_row ->> 'hazard_ar'),
      (v_row ->> 'likelihood')::smallint,
      (v_row ->> 'severity')::smallint,
      btrim(v_row ->> 'mitigation_ar'),
      nullif(v_row ->> 'owner_profile_id', '')::uuid,
      nullif(v_row ->> 'reviewed_on', '')::date,
      app.current_user_id()
    );
    v_written := v_written + 1;
  end loop;

  perform app.audit_write(
    'camp.risks_saved', 'activities', p_activity, 'update', 'success',
    jsonb_build_object('rows', v_written), 'internal');

  return v_written;
end;
$$;

comment on function app.camp_risk_save(uuid, jsonb) is
  'Replaces the risk register of one camp in a single transaction and answers how many rows it wrote (0289).';

revoke all on function app.camp_risks(uuid) from public, anon;
revoke all on function app.camp_risk_save(uuid, jsonb) from public, anon;
grant execute on function app.camp_risks(uuid) to authenticated;
grant execute on function app.camp_risk_save(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- what this produced
do $$
declare
  v_cols int;
  v_kind int;
  v_read text;
  v_write text;
begin
  select count(*) into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = 'camp_risks'
     and column_name in ('hazard_ar','likelihood','severity','mitigation_ar','owner_profile_id','reviewed_on');
  if v_cols <> 6 then
    raise exception 'camp_risks is missing columns: expected 6 of the register, found %', v_cols;
  end if;

  select count(*) into v_kind from pg_enum e join pg_type t on t.oid = e.enumtypid
   join pg_namespace n on n.oid = t.typnamespace
   where n.nspname = 'app' and t.typname = 'consent_kind' and e.enumlabel = 'camp';
  if v_kind <> 1 then
    raise exception 'app.consent_kind does not carry camp';
  end if;

  select prosrc into v_read from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'camp_risks';
  select prosrc into v_write from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'camp_risk_save';
  if v_read not like '%activities.view%' or v_write not like '%activities.update%' then
    raise exception 'the risk functions do not ask their doors';
  end if;

  raise notice 'camp_risks: 6 columns, consent kind camp, both doors asked';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0289', 'camp_risks_and_consent_kind')
on conflict (version) do nothing;

commit;
