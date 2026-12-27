-- supabase/seed/dev-synthetic.sql — DEVELOPMENT ONLY.
--
-- Example sections, units and groups so the organisational screen has something to
-- render before the owner imports the real structure. Every row is flagged
-- is_synthetic = true and the interface labels it. This file is never loaded by
-- `supabase db reset`, by a migration, or by any production step: run it by hand
-- with `node db/scripts/seed.mjs --with-synthetic` or `psql -f`.

insert into organizational_sections (organization_id, code, name_ar, name_en, sort_order, is_synthetic)
select o.id, v.code, v.name_ar, v.name_en, v.sort_order, true
from organizations o
cross join (values
  ('demo-a', 'قطاع تجريبي أ', 'Demo sector A', 10),
  ('demo-b', 'قطاع تجريبي ب', 'Demo sector B', 20)
) as v(code, name_ar, name_en, sort_order)
where o.code = 'alpha-scouts'
on conflict (organization_id, code) do nothing;

with org as (select id from organizations where code = 'alpha-scouts'),
sec as (
  select s.id, s.code from organizational_sections s, org
  where s.organization_id = org.id and s.code in ('demo-a','demo-b')
),
stg as (
  select st.id, st.code from scout_stages st, org where st.organization_id = org.id
)
insert into units (section_id, stage_id, code, name_ar, name_en, capacity, gender, is_synthetic)
select sec.id, stg.id, v.code, v.name_ar, v.name_en, v.capacity, null::app.stage_gender, true
from (values
  ('demo-a', 'baraem',   'A-BR-1', 'براعم أ ١',  'Cubs A1',   24),
  ('demo-a', 'ashbal',   'A-AS-1', 'أشبال أ ١',  'Scouts A1', 32),
  ('demo-a', 'kashafa',  'A-KA-1', 'كشافة أ ١',  'Scouts A2', 40),
  ('demo-b', 'ashbal',   'B-AS-1', 'أشبال ب ١',  'Scouts B1', 32),
  ('demo-b', 'zahrat',   'B-ZH-1', 'زهرات ب ١',  'Guides B1', 24),
  ('demo-b', 'murshidat','B-MU-1', 'مرشدات ب ١', 'Guides B2', 32)
) as v(section_code, stage_code, code, name_ar, name_en, capacity)
join sec on sec.code = v.section_code
join stg on stg.code = v.stage_code
on conflict (section_id, code) do nothing;

insert into subunits (unit_id, subunit_type_id, code, name_ar, name_en, is_synthetic)
select u.id, t.id, u.code || '-P1', 'طليعة ١', 'Patrol 1', true
from units u
join organizational_sections s on s.id = u.section_id
join subunit_types t on t.organization_id = s.organization_id and t.code = 'patrol'
where u.is_synthetic
on conflict (unit_id, code) do nothing;
