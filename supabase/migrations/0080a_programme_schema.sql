-- 0080_programme_ranks_and_badges.sql — the curriculum, loaded.
--
-- Generated from `rules.json` (the extraction of the four curricula and the four badge guides) and reviewed by hand.
-- Every number below has its file and page in `source_ref`; nothing here is estimated. The rows the extraction could
-- not read cleanly are loaded with `review_state` set, not dropped and not silently repaired.


-- 0080_programme_ranks_and_badges.sql — the curriculum's progression model: four stages by age, four ranks
-- inside each stage, the 233 hobby badges with their conditions and page references, and the individual journey.
--
-- Where this comes from. The owner had the four curricula (أشبال، كشافة، متقدم، جوالة) and the four hobby-badge
-- guides extracted into `rules.json`: 4 stages, 16 ranks, 233 badges with 1,528 requirement lines, 8 journey
-- paragraphs and 12 badge rules, every row carrying the file and page it was read from. This migration is that file,
-- in the database, with the reference kept on every row so a claim can be checked against its page.
--
-- What the source does **not** say, and therefore what this model does not contain:
--
--   * no attendance percentage, no service hours, no test and no leader recommendation as a promotion condition.
--     The owner's decision: **promotion is on the curriculum and nothing else**. Attendance and hours stay
--     indicators on the leader's dashboard, not gates (they live in 0060 and 0062 and are not read here);
--   * no named list of mandatory badges — the curriculum states a **number** per rank and leaves the choice to the
--     scout ("اختيار شارة الهواية برغبة العضو دون تدخل القائد"), so this model stores the number and never a list;
--   * no stage-to-stage condition beyond age. `programme_level` on `scout_stages` is that age ladder, and
--     `app.programme_ladder()` is its one reader.
--
-- Three decisions the owner took while this was built, recorded in DECISIONS.md (ADR-033 … ADR-037):
--
--   1. **The rover band is 17-26, as the curriculum says.** It supersedes the 18-24 band the owner confirmed on
--      2026-12-26 (BLOCKERS B-22). The band lives in `scout_stages` and nowhere else.
--   2. **The 17th birthday moves a scout to the rovers.** المتقدم is written 15-17 and الجوالة 17-26 in the source,
--      so 17 appears in both; the ladder stores المتقدم as 15-16 so the bands still tile with no gap and no overlap.
--   3. **The girls' stages carry the same four levels.** Their own curricula were not in the folder, and the owner's
--      answer was «نفس المراحل»: الزهرات 1, المرشدات 2, المرشدات المتقدمات 3, الجوالات 4 — same ages, same ranks,
--      same badge catalogue, names unchanged. البراعم (4-6) is the one row with no level, because the curriculum has
--      no stage for that age.

-- ---------------------------------------------------------------- the stage ladder

alter table scout_stages
  add column if not exists programme_level smallint,
  add column if not exists unit_name_ar text,
  add column if not exists unit_name_en text,
  add column if not exists small_group_ar text,
  add column if not exists small_group_en text,
  add column if not exists slogan_ar text,
  add column if not exists slogan_en text,
  add column if not exists colour_ar text,
  add column if not exists colour_en text,
  add column if not exists leader_qualification_ar text,
  add column if not exists leader_qualification_en text,
  add column if not exists source_ref text,
  add column if not exists min_badges_per_stage smallint,
  add column if not exists journey_kind text,
  add column if not exists journey_note_ar text,
  add column if not exists journey_ref text;

alter table scout_stages drop constraint if exists scout_stages_programme_level_ck;
alter table scout_stages add constraint scout_stages_programme_level_ck
  check (programme_level is null or programme_level between 1 and 4);

alter table scout_stages drop constraint if exists scout_stages_journey_kind_ck;
alter table scout_stages add constraint scout_stages_journey_kind_ck
  check (journey_kind is null or journey_kind in ('stations', 'progress_card', 'tracks'));

-- The owner's decision (2026-12-27): the girls' stages take the same four levels — الزهرات 1, المرشدات 2, المرشدات
-- المتقدمات 3, الجوالات 4 — with the same ages, the same sixteen ranks and the same 233 badges. The unification is in
-- the structure, the age ladder and the ranks; the stage names stay as they are. So a level is carried by two rows
-- (one per gender) and this index is deliberately not unique: what must agree between them is the age band, and
-- `verify-schema.mjs` fails if they ever disagree.
create index if not exists scout_stages_level_idx on scout_stages (organization_id, programme_level)
  where programme_level is not null;

comment on column scout_stages.programme_level is
  'The curriculum stage this row is: 1 أشبال/الزهرات, 2 كشافة/المرشدات, 3 متقدم/المرشدات المتقدمات, 4 جوالة/الجوالات. '
  'Null means the row has no counterpart in the curriculum (البراعم, 4-6) — no rank, no badge, no journey.';
comment on column scout_stages.min_badges_per_stage is
  'The minimum number of hobby badges across the whole stage, where the source states one (rovers: 9).';
comment on column scout_stages.journey_kind is
  'stations: three stations with a fixed number of steps. progress_card: a card per rank, no step count. '
  'tracks: three tracks, each equivalent to a rank.';

-- ---------------------------------------------------------------- the ranks inside a stage

create table if not exists programme_ranks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  programme_level smallint not null check (programme_level between 1 and 4),
  rank_order smallint not null check (rank_order between 0 and 3),
  code text not null,
  name_ar text not null,
  -- The curriculum is Arabic. A rank's English name would be a translation nobody has approved, so it stays null and
  -- the interface falls back to the name as written.
  name_en text,
  -- Months in this rank before the next one is due. Null means the source states no duration for this rank.
  months_min smallint check (months_min is null or months_min > 0),
  months_max smallint,
  -- Hobby badges required to leave this rank. Null means the source does not state a number — it is not zero, and a
  -- zero here would read as "no badges needed", which is a different claim.
  badges_required smallint check (badges_required is null or badges_required >= 0),
  badges_note_ar text,
  -- Steps of this rank's station in the individual journey. Null where the stage's journey has no step counts.
  steps_count smallint check (steps_count is null or steps_count > 0),
  extra_ar text,
  source_ref text not null,
  created_at timestamptz not null default now(),
  unique (organization_id, programme_level, rank_order),
  unique (organization_id, code),
  constraint programme_ranks_months_ck check (months_max is null or months_min is null or months_max >= months_min)
);

comment on column programme_ranks.badges_required is
  'Hobby badges to leave this rank. NULL is «the source does not state a number» (المتقدم/الثاني), never zero.';
comment on column programme_ranks.steps_count is
  'Steps of the station a scout in this rank completes before moving up: 20 / 19 / 18 in أشبال and المتقدم.';

-- ---------------------------------------------------------------- the rovers' three tracks

create table if not exists programme_tracks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  programme_level smallint not null check (programme_level between 1 and 4),
  code text not null,
  name_ar text not null,
  name_en text,
  sort_order int not null default 0,
  source_ref text not null,
  unique (organization_id, code)
);

comment on table programme_tracks is
  'The rovers'' three tracks (علمي / ابتكاري / إنساني). Each track is equivalent to one rank, and the source sets no '
  'order between them — which is why this table has no rank_order.';

-- ---------------------------------------------------------------- the badge catalogue

alter table badges
  add column if not exists programme_level smallint,
  add column if not exists source_page int,
  add column if not exists source_ref text,
  add column if not exists review_state text not null default 'verified',
  add column if not exists name_source_ar text,
  add column if not exists sort_order int not null default 0;

alter table badges drop constraint if exists badges_review_state_ck;
alter table badges add constraint badges_review_state_ck
  check (review_state in ('verified', 'needs_visual_review', 'incomplete'));

alter table badges drop constraint if exists badges_programme_level_ck;
alter table badges add constraint badges_programme_level_ck
  check (programme_level is null or programme_level between 1 and 4);

create index if not exists badges_programme_idx on badges (programme_level, sort_order);

-- Five of the 233 rows came out of the PDF with their requirements and without their name. A name column that refuses
-- null would have forced this migration to invent one — a placeholder that then reads like a real badge. So the column
-- allows null for those five, and the screen shows the page instead of a name.
alter table badges alter column name_ar drop not null;

comment on column badges.review_state is
  'verified: the row reads cleanly and may be relied on. needs_visual_review: the extraction marked it (11 rows), so '
  'the page has to be looked at before anyone depends on it. incomplete: the extraction lost the name or the '
  'requirements (5 rows). Only verified rows are shown as the curriculum''s answer.';
comment on column badges.name_source_ar is
  'The name exactly as the extraction produced it. `name_ar` is the same string after the mechanical clean-up, so the '
  'raw text is never lost.';

-- ---------------------------------------------------------------- what a member has earned

create table if not exists member_rank_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  programme_level smallint not null check (programme_level between 1 and 4),
  rank_order smallint not null check (rank_order between 0 and 3),
  achieved_on date not null default current_date,
  recorded_by uuid references profiles(id),
  note text,
  created_at timestamptz not null default now(),
  unique (member_id, programme_level, rank_order)
);

create index if not exists member_rank_member_idx on member_rank_history (member_id, programme_level, rank_order desc);

create table if not exists member_journey_steps (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references members(id) on delete cascade,
  rank_id uuid not null references programme_ranks(id) on delete restrict,
  step_no smallint not null check (step_no between 1 and 60),
  done_on date not null default current_date,
  recorded_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (member_id, rank_id, step_no)
);

create index if not exists member_journey_member_idx on member_journey_steps (member_id, rank_id);

-- ---------------------------------------------------------------- the rules the badge system runs on

create table if not exists programme_badge_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null,
  rule_ar text not null,
  source_ref text not null,
  sort_order int not null default 0,
  unique (organization_id, code)
);

comment on table programme_badge_rules is
  'The twelve rules the badge guides state (medal after four badges of one group, certificate within a month, the '
  'leader''s intervention after two months, one badge depending on another). Stored so the screen can show the rule '
  'with its page instead of paraphrasing it.';

-- ---------------------------------------------------------------- access

alter table programme_ranks enable row level security;
alter table programme_tracks enable row level security;
alter table member_rank_history enable row level security;
alter table member_journey_steps enable row level security;
alter table programme_badge_rules enable row level security;

-- The curriculum tables are read by everyone signed in: they are the organisation's published programme, not member
-- data. Everything about a member is read through a function that asks the permission, so no policy here has to know
-- what a leader's scope is.
drop policy if exists programme_ranks_read on programme_ranks;
create policy programme_ranks_read on programme_ranks for select to authenticated using (true);
drop policy if exists programme_tracks_read on programme_tracks;
create policy programme_tracks_read on programme_tracks for select to authenticated using (true);
drop policy if exists programme_badge_rules_read on programme_badge_rules;
create policy programme_badge_rules_read on programme_badge_rules for select to authenticated using (true);

-- A member's rank and steps are member data: no direct read, no direct write. The functions below are the only route,
-- and they ask `progression.view` / `progression.manage` on the member's unit.
drop policy if exists member_rank_admin on member_rank_history;
create policy member_rank_admin on member_rank_history for all to authenticated
  using (app.is_admin()) with check (app.is_admin());
drop policy if exists member_steps_admin on member_journey_steps;
create policy member_steps_admin on member_journey_steps for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

revoke all on programme_ranks from anon;
revoke all on programme_tracks from anon;
revoke all on programme_badge_rules from anon;
revoke all on member_rank_history from anon;
revoke all on member_journey_steps from anon;




-- ---------------------------------------------------------------- the catalogue, in one function
--
-- The catalogue is written by a function rather than by statements at the top of this file, because the organisation
-- record is not a migration: on a fresh database it does not exist yet when migrations run, and on the deployed one it
-- does. A function can be called by whoever knows the organisation is there — this migration at its end, and
-- `supabase/seed.sql` after it creates the organisation — so the 233 badges are written once, in one place, in both
-- orders. (The same reason `programme_stage_defaults` exists.)
