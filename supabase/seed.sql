-- supabase/seed.sql — reference configuration, not example data.
--
-- This file is what `supabase db reset` loads locally. It contains only what the
-- owner has confirmed: the organization record, the nine scout stages (البراعم as
-- one shared stage, four male and four female stages), the three group types, and
-- the fifteen position codes with NO definition attached.
--
-- It contains no members, no units and no children's data. Development examples
-- live in supabase/seed/dev-synthetic.sql and are never loaded automatically.
--
-- Applying this file to the hosted project is a deliberate owner action, not part
-- of a migration: the remote project was migrated structure-only on purpose.

insert into organizations (code, name_ar, name_en, timezone, currency, default_locale)
values ('alpha-scouts', 'مجموعات ألفا الكشفية والإرشادية', 'Alpha Scouts', 'Africa/Cairo', 'EGP', 'ar')
on conflict (code) do nothing;

-- ---------------------------------------------------------------- nine stages
-- Age bands confirmed by the owner on 2026-12-26 (BLOCKERS.md B-22): rovers and
-- rover guides run 18 to 24, not to 21. The bands must tile without a gap or an
-- overlap inside each gender; verify-schema.mjs fails if a later edit breaks that.
insert into scout_stages (organization_id, gender, code, name_ar, name_en, min_age, max_age, sort_order)
select o.id, v.gender::app.stage_gender, v.code, v.name_ar, v.name_en, v.min_age, v.max_age, v.sort_order
from organizations o
cross join (values
  ('mixed',  'baraem',              'البراعم',              'Cubs (shared stage)',    4,  6, 10),
  ('male',   'ashbal',              'الأشبال',              'Scouts (male, junior)',  7, 10, 20),
  ('male',   'kashafa',             'الكشافة',              'Scouts (male)',         11, 14, 30),
  ('male',   'kashaf-motaqadem',    'الكشاف المتقدم',       'Senior Scouts (male)',  15, 17, 40),
  ('male',   'jawala',              'الجوالة',              'Rovers (male)',         18, 24, 50),
  ('female', 'zahrat',              'الزهرات',              'Guides (female, junior)', 7, 10, 60),
  ('female', 'murshidat',           'المرشدات',             'Guides (female)',       11, 14, 70),
  ('female', 'murshidat-motaqademat','المرشدات المتقدمات',  'Senior Guides (female)', 15, 17, 80),
  ('female', 'jawalat',             'الجوالات',             'Rovers (female)',       18, 24, 90)
) as v(gender, code, name_ar, name_en, min_age, max_age, sort_order)
where o.code = 'alpha-scouts'
on conflict (organization_id, gender, code) do nothing;

-- ---------------------------------------------------------------- group types
-- Sizes are defaults, editable by the owner without a migration.
insert into subunit_types (organization_id, code, name_ar, name_en, min_size, max_size, sort_order)
select o.id, v.code, v.name_ar, v.name_en, v.min_size, v.max_size, v.sort_order
from organizations o
cross join (values
  ('patrol', 'الطلائع',   'Patrol', 4, 8, 10),
  ('six',    'السداسيات', 'Six',    4, 6, 20),
  ('raht',   'الرهوط',    'Raht',   4, 8, 30)
) as v(code, name_ar, name_en, min_size, max_size, sort_order)
where o.code = 'alpha-scouts'
on conflict (organization_id, code) do nothing;

-- ---------------------------------------------------------------- positions
-- The fifteen codes below exist in the owner's documents with no published
-- definition. They are recorded as identifiers only: no title, no level, no
-- reporting line. The database refuses to attach any of those until is_defined
-- is set with a definition_source (see 0014_organization_module.sql).
insert into position_definitions (organization_id, code, sort_order)
select o.id, v.code, v.sort_order
from organizations o
cross join (values
  ('GSL', 10), ('DGSL', 20), ('SFH', 30), ('YR', 40), ('ASC', 50),
  ('PQC', 60), ('OAC', 70), ('CSC', 80), ('MAC', 90), ('FIN', 100),
  ('USC', 110), ('LOC', 120), ('FLC', 130), ('COM', 140), ('UL', 150)
) as v(code, sort_order)
where o.code = 'alpha-scouts'
on conflict (organization_id, code) do nothing;

-- ---------------------------------------------------------------- season
insert into scout_seasons (organization_id, code, name_ar, name_en, starts_on, ends_on, is_current)
select o.id, '2026-2027', 'الموسم الكشفي ٢٠٢٦-٢٠٢٧', 'Scout season 2026-2027',
       date '2026-09-01', date '2027-08-31', true
from organizations o
where o.code = 'alpha-scouts'
on conflict (organization_id, code) do nothing;
