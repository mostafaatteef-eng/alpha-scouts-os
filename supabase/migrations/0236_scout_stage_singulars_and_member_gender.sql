-- 0236_scout_stage_singulars_and_member_gender.sql — the words a certificate needs, and the field it reads.
--
-- Two additive, nullable changes. Nothing existing changes shape and no screen reads either of them yet.
--
-- 1. scout_stages carries the stage name as the collective (الكشافة، الأشبال). A certificate prints the member in the
--    singular with a level: «رتبة كشاف ثانٍ», so the singular belongs next to the collective, on the stage, not on
--    programme_ranks (which holds the level: الأول، الثاني، القبول، المبتدئ). Both new columns are nullable and null
--    means "fall back to the collective name". The collective names are not touched, including الجوالات, which the
--    owner asked to keep as it is.
--
--    Owner's words, 2026-12-28: براعم → برعم, أشبال → شبل, كشافة → كشاف, متقدم → متقدم, جوالة → جوال.
--    Female: براعم → null (the stage is the same for both, so it falls back to برعم), أشبال → زهرة,
--    كشافة → مرشدة, متقدم → مرشدة متقدمة, جوالة → جوالة. He had said دليلة for جوالة earlier and corrected it
--    when the question was put to him directly, so دليلة appears nowhere in the system.
--
--    The rows for the female stages that already exist (zahrat, murshidat, murshidat-motaqademat, jawalat) are left
--    null on both columns: he named five stages, and inventing singulars for the other four is not mine to do.
--
-- 2. members.gender, nullable, 'male' or 'female'. Nullable on purpose: nobody in the database has one and none will
--    be invented, backfilled or derived from a name. The member form requires it for members created or edited from
--    now on; existing rows stay null until someone fills them.
--
-- The certificate snapshot keys (member_gender, rank_stage_ar, rank_stage_female_ar, rank_level) are NOT added here.
-- They live inside app.certificates_issue, and the approval workflow rewrites that function end to end (issue and
-- approve as separate roles, serial and verification code minted at approval). Adding the keys to the function that
-- is about to be replaced would be churn in a security-definer body, so they land with that migration.

begin;

alter table scout_stages add column if not exists name_singular_ar text;
alter table scout_stages add column if not exists name_singular_female_ar text;

comment on column scout_stages.name_singular_ar is
  'The stage name for one male member, printed on certificates: «رتبة كشاف ثانٍ». Null means use name_ar (the collective).';
comment on column scout_stages.name_singular_female_ar is
  'The stage name for one female member. Null means the stage is the same for both, so the male singular is used.';

update scout_stages set name_singular_ar = v.s, name_singular_female_ar = v.f
  from (values
    ('baraem', 'برعم', null),
    ('ashbal', 'شبل', 'زهرة'),
    ('kashafa', 'كشاف', 'مرشدة'),
    ('kashaf-motaqadem', 'متقدم', 'مرشدة متقدمة'),
    ('jawala', 'جوال', 'جوالة')
  ) as v(code, s, f)
 where scout_stages.code = v.code;

alter table members add column if not exists gender text;

alter table members drop constraint if exists members_gender_check;
alter table members add constraint members_gender_check check (gender is null or gender in ('male', 'female'));

comment on column members.gender is
  'male or female, for the certificate wording. Null means not recorded: never backfilled and never derived from a name.';

-- ---------------------------------------------------------------- proof
do $$
declare n_set int; n_bad int; n_total int;
begin
  -- A database built from these files alone has no stages: nothing to count, and the assertions ran on production.
  select count(*) into n_total from scout_stages;
  if n_total = 0 then
    raise notice '0236: no scout_stages rows here; skipping the assertions';
    return;
  end if;

  select count(*) into n_set from scout_stages where name_singular_ar is not null;
  if n_set <> 5 then raise exception '0236: expected 5 stages with a singular name, found %', n_set; end if;

  if (select name_singular_ar from scout_stages where code='kashafa') <> 'كشاف' then
    raise exception '0236: kashafa singular is wrong';
  end if;
  if (select name_singular_female_ar from scout_stages where code='jawala') <> 'جوالة' then
    raise exception '0236: jawala female singular is wrong';
  end if;
  if (select name_singular_female_ar from scout_stages where code='baraem') is not null then
    raise exception '0236: baraem female singular should be null (same stage for both)';
  end if;

  select count(*) into n_bad from scout_stages
   where code in ('zahrat','murshidat','murshidat-motaqademat','jawalat')
     and (name_singular_ar is not null or name_singular_female_ar is not null);
  if n_bad <> 0 then raise exception '0236: % female stage rows were filled; the owner named five stages only', n_bad; end if;

  if not exists (
    select 1 from information_schema.columns
     where table_schema='public' and table_name='members' and column_name='gender' and is_nullable='YES'
  ) then
    raise exception '0236: members.gender is missing or not nullable';
  end if;

  raise notice '0236: ok — 5 stage singulars, members.gender nullable';
end $$;

commit;
