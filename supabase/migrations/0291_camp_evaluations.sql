-- 0291_camp_evaluations.sql
-- Third of the three camp fields: what the camp taught, written once, by the person who ran it.
--
-- One evaluation per camp, and it is the thing next year's plan reads. Three questions — what happened, what worked,
-- what to change — plus the two numbers a camp is judged on: how many came, and how many incidents there were. It is
-- unique on the activity: a second evaluation would be a second opinion, and the point of this record is that it is the
-- record.
--
-- Authorization asks the doors that already exist: `activities.update` to write, `activities.view` (or admin) to read.
--
-- Idempotent: every statement is `if not exists` / `create or replace` / `drop policy if exists`.

begin;

create table if not exists camp_evaluations (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null unique references activities(id) on delete cascade,
  summary_ar text not null check (btrim(summary_ar) <> ''),
  what_worked_ar text,
  what_to_change_ar text,
  attendance_count int check (attendance_count >= 0),
  incidents_count int check (incidents_count >= 0),
  evaluated_by uuid references profiles(id) on delete set null,
  evaluated_on date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table camp_evaluations is
  'One evaluation per camp: what happened, what worked, what to change, how many came and how many incidents. The record '
  'next year''s plan reads (0291).';

alter table camp_evaluations enable row level security;

drop policy if exists camp_evaluations_read on camp_evaluations;
create policy camp_evaluations_read on camp_evaluations for select to authenticated
  using (app.is_admin() or app.has_permission('activities.view', null));

drop policy if exists camp_evaluations_admin_write on camp_evaluations;
create policy camp_evaluations_admin_write on camp_evaluations for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

revoke all on camp_evaluations from public, anon;
grant select on camp_evaluations to authenticated;
revoke insert, update, delete on camp_evaluations from authenticated;

-- ---------------------------------------------------------------- reading and writing it

create or replace function app.camp_evaluation(p_activity uuid)
returns table (id uuid, summary_ar text, what_worked_ar text, what_to_change_ar text,
               attendance_count int, incidents_count int, evaluated_by uuid, evaluated_by_name text,
               evaluated_on date, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the evaluation of this camp' using errcode = '42501';
  end if;

  return query
    select e.id, e.summary_ar, e.what_worked_ar, e.what_to_change_ar,
           e.attendance_count, e.incidents_count, e.evaluated_by, p.full_name_ar,
           e.evaluated_on, e.updated_at
      from camp_evaluations e
      left join profiles p on p.id = e.evaluated_by
     where e.activity_id = p_activity;
end;
$$;

comment on function app.camp_evaluation(uuid) is
  'The evaluation of one camp, with the person who wrote it named, or no row when it has not been written yet (0291).';

create or replace function app.camp_evaluation_save(p_activity uuid, p_payload jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to write the evaluation of this camp' using errcode = '42501';
  end if;
  if not exists (select 1 from activities a where a.id = p_activity) then
    raise exception 'unknown activity' using errcode = '23503';
  end if;
  if coalesce(btrim(p_payload ->> 'summary_ar'), '') = '' then
    raise exception 'an evaluation needs what happened' using errcode = '23502';
  end if;

  insert into camp_evaluations (
    activity_id, summary_ar, what_worked_ar, what_to_change_ar,
    attendance_count, incidents_count, evaluated_by, evaluated_on
  ) values (
    p_activity,
    btrim(p_payload ->> 'summary_ar'),
    nullif(btrim(coalesce(p_payload ->> 'what_worked_ar', '')), ''),
    nullif(btrim(coalesce(p_payload ->> 'what_to_change_ar', '')), ''),
    nullif(p_payload ->> 'attendance_count', '')::int,
    nullif(p_payload ->> 'incidents_count', '')::int,
    app.current_user_id(),
    coalesce(nullif(p_payload ->> 'evaluated_on', '')::date, current_date)
  )
  on conflict (activity_id) do update set
    summary_ar = excluded.summary_ar,
    what_worked_ar = excluded.what_worked_ar,
    what_to_change_ar = excluded.what_to_change_ar,
    attendance_count = excluded.attendance_count,
    incidents_count = excluded.incidents_count,
    evaluated_by = excluded.evaluated_by,
    evaluated_on = excluded.evaluated_on,
    updated_at = now()
  returning id into v_id;

  perform app.audit_write(
    'camp.evaluated', 'activities', p_activity, 'update', 'success',
    jsonb_build_object('evaluation', v_id), 'internal');

  return v_id;
end;
$$;

comment on function app.camp_evaluation_save(uuid, jsonb) is
  'Writes the one evaluation of a camp, replacing it when it exists, and answers its id (0291).';

revoke all on function app.camp_evaluation(uuid) from public, anon;
revoke all on function app.camp_evaluation_save(uuid, jsonb) from public, anon;
grant execute on function app.camp_evaluation(uuid) to authenticated;
grant execute on function app.camp_evaluation_save(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- what this produced
do $$
declare
  v_unique int;
  v_save text;
  v_cols int;
begin
  select count(*) into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = 'camp_evaluations'
     and column_name in ('summary_ar','what_worked_ar','what_to_change_ar','attendance_count','incidents_count','evaluated_on');
  if v_cols <> 6 then
    raise exception 'camp_evaluations is missing columns: expected 6, found %', v_cols;
  end if;

  -- One evaluation per camp, asserted as the constraint itself rather than as a comment about it.
  select count(*) into v_unique from pg_constraint c
    join pg_class t on t.oid = c.conrelid
   where t.relname = 'camp_evaluations' and c.contype = 'u';
  if v_unique <> 1 then
    raise exception 'camp_evaluations does not hold one evaluation per camp';
  end if;

  select prosrc into v_save from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'camp_evaluation_save';
  if v_save not like '%activities.update%' or v_save not like '%on conflict (activity_id)%' then
    raise exception 'camp_evaluation_save does not ask its door or does not replace the one evaluation';
  end if;

  raise notice 'camp_evaluations: 6 of the record, one per camp, write door asked';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0291', 'camp_evaluations')
on conflict (version) do nothing;

commit;
