-- 0104_health_schema.sql — M17: the health record gains a blood type, and the incident register exists.
--
-- 0083 turned the four `_enc` columns of `member_health` into ciphertext and made the key fail closed. M17 adds the two
-- things the module needs and the schema does not have:
--
--   1. **Blood type** — the first thing a first aider asks for — as ciphertext like the other four. A plain
--      `blood_type` column sitting beside `allergies_enc` would be the same mistake 0083 was written to end: a column
--      that reads as protected in the code and is readable in the database.
--   2. **The incident register.** `safeguarding_incidents` (0007) is the child-protection case file: a severity, a
--      guardian notification, a case that is assigned and reviewed. A scouting injury is a different record with a
--      different reader and a different life, so it gets its own table instead of a fourth meaning on that one.
--
-- The incident's free text («سقط من السلم، جرح في الركبة») is a medical detail, so it is stored under the same key as
-- the record, and the table itself is closed to every client role: the only way in is a gated function in 0107.
--
-- The incident **type is data, not a convention between two codebases.** `health_incident_kinds` holds the list, so the
-- screen, the report and the database read the same keys; a new kind is a row an administrator adds, never a string
-- one side guessed and the other did not. That is the rule the owner restated on 2026-12-27 after two screens shipped
-- with two different ideas of the same word.
--
-- Idempotent: every statement is guarded, so re-running this file changes nothing.

-- ---------------------------------------------------------------- the fifth field of the record

alter table member_health add column if not exists blood_type_enc bytea;

-- The emergency contact is two facts, not one sentence: a name, and a phone number that must be dialled as digits and
-- read left to right. 0083 stored it as one text field; a phone inside an Arabic sentence has its digit groups reordered
-- on screen (the same bidi defect that drew `O+` as `+O`), and no styling fixes a number that lives inside a sentence.
-- So it is split here, in the module that owns the field, rather than in a second migration after the merge.
--
-- The old `emergency_contact_enc` column is **retired in place**: nothing writes it and nothing reads it. No environment
-- ever held a value in it — no screen has ever written a health record, which is what M17 adds — so there is nothing to
-- migrate, and dropping a column 0083 created would be a destructive change for no gain.
alter table member_health add column if not exists emergency_contact_name_enc bytea;
alter table member_health add column if not exists emergency_contact_phone_enc bytea;

comment on column member_health.emergency_contact_name_enc is
  'M17: the emergency contact''s name, ciphertext under app.enc_key().';
comment on column member_health.emergency_contact_phone_enc is
  'M17: the emergency contact''s phone, ciphertext under app.enc_key(). A field of its own so it can be shown dir="ltr" and dialled as digits.';
comment on column member_health.emergency_contact_enc is
  'Retired by M17: superseded by emergency_contact_name_enc and emergency_contact_phone_enc. Nothing reads or writes it.';

comment on column member_health.blood_type_enc is
  'M17: blood type as ciphertext under app.enc_key(). One of A+, A-, B+, B-, AB+, AB-, O+, O-, validated in app.member_health_write. Null means not recorded — never "unknown" written as text.';

-- ---------------------------------------------------------------- the incident vocabulary, as rows

create table if not exists health_incident_kinds (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{2,31}$'),
  name_ar text not null,
  name_en text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into health_incident_kinds (code, name_ar, name_en, sort_order) values
  ('injury',  'إصابة',           'Injury',            10),
  ('illness', 'مرض طارئ',        'Sudden illness',    20),
  ('allergy', 'تفاعل حساسية',    'Allergic reaction', 30),
  ('other',   'أخرى',            'Other',             90)
on conflict (code) do nothing;

alter table health_incident_kinds enable row level security;

-- Reference data: every signed-in account may read the list, because a screen that offers a type has to name it.
-- Nothing writes it from the application — the list is seeded here and changed by a migration, so no screen can invent
-- a kind that the reports do not know.
drop policy if exists health_incident_kinds_read on health_incident_kinds;
create policy health_incident_kinds_read on health_incident_kinds for select to authenticated using (true);

revoke all on health_incident_kinds from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on health_incident_kinds from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select on health_incident_kinds to authenticated';
  end if;
end $$;

-- ---------------------------------------------------------------- the register

create table if not exists health_incidents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  kind_code text not null references health_incident_kinds(code) on update cascade on delete restrict,
  occurred_on date not null,
  description_enc bytea not null,
  action_taken_enc bytea,
  reported_by uuid references profiles(id),
  reported_at timestamptz not null default now(),
  -- A date in the future is not an incident. Compared in Cairo time, which is the day the unit lives in.
  constraint health_incidents_not_future check (occurred_on <= current_date)
);

comment on table health_incidents is
  'M17: one row per health and safety incident involving a member. The description and the action taken are ciphertext; the kind is a row in health_incident_kinds. Read and written only through app.health_incidents_list / app.health_incident_write.';

create index if not exists health_incidents_org_idx on health_incidents (organization_id, occurred_on desc);
create index if not exists health_incidents_member_idx on health_incidents (member_id, occurred_on desc);

alter table health_incidents enable row level security;

-- No grant to any client role: the ciphertext is useless to a client, and a select grant would let one enumerate who
-- has an incident without the gate in 0107 running. The policy that opens it is written in 0105, after the gate it
-- names exists.
revoke all on health_incidents from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on health_incidents from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on health_incidents from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke all on health_incidents from service_role';
  end if;
end $$;
