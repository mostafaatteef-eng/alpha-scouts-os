-- Renumbered on arrival: delivered as 0195, applied after 0196 for the same reason. Unchanged otherwise.
-- 0195_kashafa_addendum_p103_and_p85.sql — the two كشافة pages read after 0194 was built.
--
-- kashafa-51 «شارة الراصد الجوي», p103 — six requirements, no count stated on the page, so all six are required.
-- kashafa-80 «شارة هاوي إنتاج الأفلام», p85 — this badge already exists in the catalogue as one of the 23 rows 0185
--   added; it is not a missing badge. Its text here is the page read again in this pass, six requirements, no count.
--
-- Same rules as 0194: text as printed, old items kept in raw_items, requirements_review set to 'extraction_reviewed'
-- only because both pages read cleanly. Names unchanged apart from spelling.

begin;

-- kashafa-51 · شارة الراصد الجوي · ص103 · verified
--   الصفحة لا تحدد عدداً: كل البنود الستة مطلوبة.
update badges set
  requirements = $j${"items": ["لكي يتحصل الكشاف على شارة الراصد الجوي عليه أن يجتاز ما يلي:", "1. يعرف كيفية تحديد الرياح.", "2. يقيس درجة الحرارة.", "3. يميز أنواع الطائرات وأنواع الذيول والأجنحة.", "4. يزور مركزا للراصد الجوي ويكتب تقريرا عن الزيارة.", "5. يعمل لوحة عن أنواع السحب وتمييزها من الأرض.", "6. يعمل لوحة عن أنواع الطائرات المختلفة (مدنية / حربية / شراعية)."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 103,
  source_ref = 'دليل شارات هوايات الكشافة.pdf ص103',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed',
  name_ar = 'شارة الراصد الجوي',
  name_source_ar = 'شارة الراصد الجوي'
where code = 'kashafa-51';

-- kashafa-80 · شارة هاوي إنتاج الأفلام · ص85 · verified
--   يُختار 5 من 6 بنود.
update badges set
  requirements = $j${"items": ["لكي يتحصل الكشاف على شارة هاوي إنتاج الأفلام عليه أن يجتاز 5 متطلبات مما يلي:", "1. يشارك في إنتاج فيلم صغير لا يتعدى الـ5 دقائق مستخدما صورا وموسيقى وكلمات.", "2. يشرح المكونات الرئيسية للكاميرا الرقمية و الفيديو.", "3. يشرح أجزاء أحد أفلام الكرتون المشهورة.", "4. يشرح عناصر تصوير الفيديو: (السيناريو - حركة كادر الكاميرا - الإضاءة - العدسات... إلخ).", "5. يكتب سيناريو وحوار فيلم صغير لمدة لا تزيد على 5 دقائق.", "6. يكتب مساراً خاصاً بالفيلم على شكل مشاهد."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 85,
  source_ref = 'دليل شارات هوايات الكشافة.pdf ص85',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed',
  name_ar = 'شارة هاوي إنتاج الأفلام',
  name_source_ar = 'شارة هاوي إنتاج الأفلام'
where code = 'kashafa-80';


do $$
declare n int;
begin
  select count(*) into n from badges where code in ('kashafa-51','kashafa-80')
    and jsonb_array_length(coalesce(requirements->'items','[]'::jsonb)) >= 2
    and review_state = 'verified' and requirements_review = 'extraction_reviewed';
  -- No badges here at all means a database built from these files alone; nothing to assert (see 0196).
  if not exists (select 1 from badges where code in ('kashafa-51','kashafa-80')) then
    raise notice '0197: addendum rows absent here; skipping';
    return;
  end if;
  if n <> 2 then raise exception '0197: expected both addendum rows verified with items, found %', n; end if;
  raise notice '0195: % of 2 addendum rows verified', n;
end $$;

commit;
