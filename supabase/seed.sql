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
-- The fifteen position codes, defined by the owner on 2026-12-26: a title is not a permission, and an
-- appointment to a position grants nothing on its own.
insert into position_definitions (organization_id, code, sort_order, title_ar, title_en, level, is_defined, definition_source)
select o.id, v.code, v.sort_order, v.title_ar, v.title_en, v.level::app.position_level, true, 'owner 2026-12-26'
from organizations o
cross join (values
  ('GSL', 10, 'قائد المجموعة الكشفية', 'Group Scout Leader', 'organization'),
  ('DGSL', 20, 'نائب قائد المجموعة', 'Deputy Group Scout Leader', 'organization'),
  ('SFH', 30, 'مفوض الحماية والسلامة', 'Safe from Harm Coordinator', 'organization'),
  ('YR', 40, 'ممثل الشباب', 'Youth Representative', 'organization'),
  ('ASC', 50, 'مفوض تنمية القيادات', 'Adults in Scouting Coordinator', 'organization'),
  ('PQC', 60, 'مفوض البرامج والجودة الكشفية', 'Programme & Quality Coordinator', 'organization'),
  ('OAC', 70, 'مفوض الأنشطة الخارجية والشراكات', 'Outdoor Activities & Partnerships Coordinator', 'organization'),
  ('CSC', 80, 'مفوض الجوالة وخدمة المجتمع', 'Rover & Community Service Coordinator', 'organization'),
  ('MAC', 90, 'مفوض العضوية والشؤون الإدارية', 'Membership & Administration Coordinator', 'organization'),
  ('FIN', 100, 'أمين صندوق المجموعة', 'Group Treasurer', 'organization'),
  ('USC', 110, 'مفوض دعم وتنمية الفرق', 'Unit Support Coordinator', 'organization'),
  ('LOC', 120, 'مفوض اللوجستيات والعهد', 'Logistics & Equipment Coordinator', 'organization'),
  ('FLC', 130, 'مفوض العلاقات الأسرية', 'Family Liaison Coordinator', 'organization'),
  ('COM', 140, 'مفوض الإعلام والاتصال', 'Media & Communications Coordinator', 'organization'),
  ('UL', 150, 'قائد الفريق الكشفي', 'Unit Leader', 'unit')
) as v(code, sort_order, title_ar, title_en, level)
where o.code = 'alpha-scouts'
on conflict (organization_id, code) do nothing;

-- ACT is the activity responsible: a contextual code, assignable to one activity, never appointable
-- as a standing position.
insert into position_definitions (organization_id, code, sort_order, title_ar, title_en, level, is_defined, is_contextual, definition_source)
select o.id, 'ACT', 160, 'مسؤول النشاط', 'Activity Responsible', 'unit'::app.position_level, true, true, 'owner 2026-12-26'
from organizations o
where o.code = 'alpha-scouts'
on conflict (organization_id, code) do nothing;

-- ---------------------------------------------------------------- season
insert into scout_seasons (organization_id, code, name_ar, name_en, starts_on, ends_on, is_current)
select o.id, '2026-2027', 'الموسم الكشفي ٢٠٢٦-٢٠٢٧', 'Scout season 2026-2027',
       date '2026-09-01', date '2027-08-31', true
from organizations o
where o.code = 'alpha-scouts'
on conflict (organization_id, code) do nothing;

-- ---------------------------------------------------------------- Phase 01 reference configuration
-- Departments (owner, 2026-12-26).
insert into departments (organization_id, code, name_ar, name_en, sort_order)
select o.id, v.code, v.name_ar, v.name_en, v.sort_order
from organizations o
cross join (values
  ('programme', 'البرامج والأنشطة الكشفية', 'Scout Programme & Activities', 10),
  ('admin',     'الإدارة والعمليات',        'Administration & Operations',  20),
  ('adults',    'تنمية القيادات والفرق',    'Adults & Unit Development',    30),
  ('relations', 'العلاقات والاتصال',        'Relations & Communications',   40)
) as v(code, name_ar, name_en, sort_order)
where o.code = 'alpha-scouts'
on conflict (organization_id, code) do nothing;

-- The nine scopes the specification names.
insert into access_scopes (organization_id, code, name_ar, name_en, target_table, sort_order)
select o.id, v.code, v.name_ar, v.name_en, v.target_table, v.sort_order
from organizations o
cross join (values
  ('organization', 'المجموعة',              'Organization',      null,              10),
  ('department',   'قسم',                   'Department',        'departments',     20),
  ('section',      'قطاع',                  'Scout Section',     'organizational_sections', 30),
  ('unit',         'فرقة',                  'Unit',              'units',           40),
  ('subunit',      'فرقة فرعية',            'Subunit',           'subunits',        50),
  ('member',       'عضو',                   'Individual Member', 'members',         60),
  ('activity',     'نشاط مخصص',             'Assigned Activity', 'activities',      70),
  ('record',       'سجل محدد',              'Specific Record',   null,              80),
  ('family',       'أسرة مرتبطة',           'Linked Family',     'guardians',       90)
) as v(code, name_ar, name_en, target_table, sort_order)
where o.code = 'alpha-scouts'
on conflict (organization_id, code) do nothing;

-- Retention: the owner's decision is indefinite for the core records; the periods are rows so a
-- lawyer's answer changes a value, not a migration.
insert into retention_policies (organization_id, classification, months, is_indefinite, applies_to, notes)
select o.id, v.classification, v.months, v.is_indefinite, v.applies_to, v.notes
from organizations o
cross join (values
  ('public',            null::int, true,  'Announcements and published material', 'kept as published'),
  ('internal',          null::int, true,  'Operational records',                  'owner decision 2026-12-26: permanent'),
  ('confidential',      null::int, true,  'Membership, activities, certificates, finance', 'owner decision 2026-12-26: permanent'),
  ('restricted',        null::int, true,  'Medical, financial and identity records', 'owner decision 2026-12-26: permanent'),
  ('highly_restricted', null::int, true,  'Safeguarding reports',                 'owner decision 2026-12-26: permanent')
) as v(classification, months, is_indefinite, applies_to, notes)
where o.code = 'alpha-scouts'
on conflict (organization_id, classification) do nothing;

-- Retention for rejected and withdrawn applications. The owner's answer (2026-12-26) was "keep them
-- too", so the default is indefinite. The setting stays, and so does the mechanism: when legal review
-- produces a number, it is an UPDATE on this row, not a migration. No purge job runs by default.
insert into configuration (key, value)
values ('rejected_application_retention_months', '{"mode": "indefinite", "months": null}'::jsonb)
on conflict (key) do nothing;
