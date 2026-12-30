-- 0319_consents_record_the_answer.sql — a refusal is a fact, and it needs a row.
--
-- Why: the camp screen has a guardian-consent section per participant (the owner's ask), and the guardian portal has no
-- consents screen to answer from — so the administration records the answer the guardian gave. `consents` could only
-- record a grant: `granted_by_guardian_id` was NOT NULL and there was no status, so "refused" had nowhere to live and
-- the absence of a row meant both "not asked yet" and "said no". Those are different facts about a child's trip.
--
-- What this adds, and the guarantee it keeps:
--   * `status` ('granted' | 'refused'), defaulting to 'granted' so every row already in the table keeps its meaning.
--   * `recorded_by` — the person who took the answer — and `recorded_channel` ('guardian_portal' | 'staff'), so a screen
--     can say «الولي وافق» differently from «الإدارة سجلت إن الولي وافق». Left NULL on existing rows: a value that was
--     never recorded is not invented here.
--   * `granted_by_guardian_id` becomes nullable so a refusal can exist, and a check keeps the old guarantee: a grant
--     without a guardian is impossible.
--   * a refusal must say who recorded it (or have come through the portal), so "refused" is never an anonymous claim.
--
-- Authorization is unchanged: the table's policies and the RPCs that write it are the doors, and this file adds none.

begin;

alter table consents add column if not exists status text not null default 'granted';
alter table consents add column if not exists recorded_by uuid references profiles(id) on delete set null;
alter table consents add column if not exists recorded_channel text;
alter table consents alter column granted_by_guardian_id drop not null;

alter table consents drop constraint if exists consents_status_ck;
alter table consents add constraint consents_status_ck check (status in ('granted', 'refused'));

alter table consents drop constraint if exists consents_recorded_channel_ck;
alter table consents add constraint consents_recorded_channel_ck
  check (recorded_channel is null or recorded_channel in ('guardian_portal', 'staff'));

-- The guarantee the NOT NULL used to carry, kept as a check.
alter table consents drop constraint if exists consents_granted_needs_guardian_ck;
alter table consents add constraint consents_granted_needs_guardian_ck
  check (status <> 'granted' or granted_by_guardian_id is not null);

-- A refusal is a person's answer: somebody recorded it, or it came through the portal. Never anonymous.
alter table consents drop constraint if exists consents_refused_needs_recorder_ck;
alter table consents add constraint consents_refused_needs_recorder_ck
  -- `coalesce`, not a bare comparison: with a NULL channel the bare form evaluates to NULL, and a check constraint
  -- passes on NULL. An anonymous refusal has to fail, so the third arm is spelled as a value.
  check (status <> 'refused' or recorded_by is not null or coalesce(recorded_channel, '') = 'guardian_portal');

comment on column consents.status is
  'granted = the guardian agreed; refused = the guardian said no. The absence of a row is "not answered yet" (0319).';
comment on column consents.recorded_channel is
  'guardian_portal = the guardian answered himself; staff = the administration recorded the answer he gave (0319).';
comment on column consents.recorded_by is
  'Who took the answer, when staff recorded it (0319).';

-- The value this migration produced, asserted on the catalog: the columns, their nullability, and the constraints.
do $$
declare
  v_def text;
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'consents'
                    and column_name = 'status' and is_nullable = 'NO' and column_default like '''granted''%') then
    raise exception '0319: consents.status is missing, nullable, or without its granted default';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'consents'
                    and column_name = 'recorded_by') then
    raise exception '0319: consents.recorded_by is missing';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'consents'
                    and column_name = 'recorded_channel') then
    raise exception '0319: consents.recorded_channel is missing';
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'consents'
                and column_name = 'granted_by_guardian_id' and is_nullable = 'NO') then
    raise exception '0319: granted_by_guardian_id is still NOT NULL, so a refusal cannot be recorded';
  end if;

  select pg_get_constraintdef(c.oid) into v_def from pg_constraint c
   where c.conrelid = 'public.consents'::regclass and c.conname = 'consents_granted_needs_guardian_ck';
  if v_def is null or v_def not like '%granted_by_guardian_id IS NOT NULL%' then
    raise exception '0319: the grant-without-a-guardian check is missing (%).', coalesce(v_def, 'none');
  end if;

  select pg_get_constraintdef(c.oid) into v_def from pg_constraint c
   where c.conrelid = 'public.consents'::regclass and c.conname = 'consents_refused_needs_recorder_ck';
  if v_def is null or v_def not ilike '%coalesce%' then
    raise exception '0319: the refusal-must-have-a-recorder check is missing or lets NULL through (%).',
      coalesce(v_def, 'none');
  end if;

  select pg_get_constraintdef(c.oid) into v_def from pg_constraint c
   where c.conrelid = 'public.consents'::regclass and c.conname = 'consents_status_ck';
  if v_def is null or v_def not like '%granted%' or v_def not like '%refused%' then
    raise exception '0319: the status check does not name both answers (%).', coalesce(v_def, 'none');
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0319', 'consents_record_the_answer', 'asos-agent', now())
on conflict (version) do nothing;

commit;
