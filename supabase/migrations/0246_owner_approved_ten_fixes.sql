-- 0246_owner_approved_ten_fixes.sql — the ten corrections the owner approved with «صحح».
--
-- Runs AFTER 0244 (the جوالة batch): three of these rows carry the text 0244 sets.
--
-- Seven rows change here. Three of his ten needed no change, and each is accounted for rather than skipped silently:
--   #3 هاوي الثقافة الرقمية ص87 (kashafa-44) — the stray Latin G was already gone from the stored text: 0194 wrote
--      «لأحد برامج الحاسوب» from the page. Nothing to change.
--   #4 صانع نماذج بحرية ص91 (kashafa-45) — «قديمين» was a low-resolution artifact; the stored text already reads
--      «قدمين». The other word on that row («وسكنية»→«وسكينة») is 0245, which ships separately.
--   #10 المبرمج جوالة ص19 numbering — 0244 already writes plain numbers 1-6, so nothing is left to convert.
--
-- Nothing here changes review_state or requirements_review: no row becomes verified that was not verified before.
-- The five flagged rows among these (kashafa-18, -33, -62 and jawala-12, -13, -20 as 0244 left them) keep whatever
-- state they carry. Old text stays in raw_items.
--
-- Not touched, per his ruling that they stay as printed: حارس البيئة جوالة ص12, المخيم أشبال ص51, متقدم-74 ص91,
-- جوالة قبول ص14, and the duplicate numbering on جوالة ص8 and ص10.
--
-- Owner's word: «صحح», all ten approved, relayed by main 2026-12-28 5:01 PM.

begin;

-- Proof without a temp table: the pre-state of every badge row is captured in a jsonb variable, the updates run in
-- the same block, and every assertion compares the live table against that captured state.
do $do$
declare
  v_before jsonb;
  v_states jsonb;
  n_changed int;
  n_outside int;
  n_missing int;
  n_states  int;
  n_codes   int;
  v_expected text[] := array['kashafa-18','kashafa-33','kashafa-62','jawala-10','jawala-12','jawala-13','jawala-20'];
begin
  -- A database built from these files alone has no badges, so there is nothing to prove there; the
  -- assertions ran against the rows when this file was applied to production (2026-12-28), as 0196 does.
  if (select count(*) from badges) = 0 then
    raise notice '0246: no badges here; skipping the assertions';
    return;
  end if;

  select jsonb_object_agg(code, md5(coalesce(requirements::text,''))) into v_before from badges;
  select jsonb_object_agg(code, coalesce(review_state,'') || '|' || coalesce(requirements_review,'')) into v_states from badges;
  select count(*) into n_codes from badges where code = any(v_expected);
  if n_codes <> 7 then raise exception '0246: expected 7 target rows, found %', n_codes; end if;

  -- الكشافة ص44 · 1 بند تغيّر
  --   «مع طبيعته» → «مع طليعته» (البند 3).
  --   قبل: 3. يناقش (2) من الكتب مع طبيعته.
  --   بعد: 3. يناقش (2) من الكتب مع طليعته.
  update badges set
    requirements = $j${"items": ["لكي يتحصل الكشاف على شارة المطالع عليه أن يجتاز ما يلي:", "1. يمتلك مكتبة صغيرة تحتوي على (25) كتاباً على الأقل، (50) كتابا إلكترونيا مناسبة لسنه ويعد لها سجلاً بأسمائها.", "2. يقرأ (12) كتاباً على الأقل ويقوم بتلخيص (6) منها.", "3. يناقش (2) من الكتب مع طليعته.", "4. يزور مكتبة عامة ويعرف أشهر الكتب وأشهر المكتبات ويعد تقريراً عنها وأسلوب العمل بها.", "5. يلقي محاضرة لأفراد فرقته عن أحد الموضوعات المختلفة لاحد الكتب الكشفية التي طالعها.", "6. يقوم بزيارة إحدى دور النشر ببلده."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
    source_page = 44,
    source_ref = 'دليل شارات هوايات الكشافة.pdf ص44'
  where code = 'kashafa-18';
  -- الكشافة ص69 · 1 بند تغيّر
  --   «أنواع التزييف» → «أنواع النزيف» (البند 2).
  --   قبل: 2. يشرح أنواع التزييف وكيفية إيقافه وأماكن الضغط بالجسم.
  --   بعد: 2. يشرح أنواع النزيف وكيفية إيقافه وأماكن الضغط بالجسم.
  update badges set
    requirements = $j${"items": ["لكي يتحصل الكشاف على شارة المسعف عليه أن يجتاز المتطلبات التالية:", "1. يذكر أنواع الجروح والحروق و طرق إسعافهم، وأنواع الضمادات.", "2. يشرح أنواع النزيف وكيفية إيقافه وأماكن الضغط بالجسم.", "3. يجيد استخدام الرباط المثلث في عمل رباط اليد والقدم والركبة والكوع... الخ.", "4. يشارك في إعداد نقّالة لحمل مصاب مستخدما ما يجده في بيئته.", "5. يحدد مراكز الإسعاف والصيدليات والمستشفيات والشرطة في منطقة سكنه وأرقام تليفوناتها وعناوينها.", "6. يذكر أنواع الكسور البسيطة.", "7. يعرف فصائل الدم وأماكن بنوك الدم و التبرع به.", "8. يبين كيفية التعامل مع حالات الإغماء المفاجئ.", "9. يشرح فوائد التبرع بالدم ويشارك في حملة لإقناع الآخرين بالتبرع بالدم.", "10. يحدد محتويات حقيبة الإسعاف وكيفية الحفاظ عليها."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
    source_page = 69,
    source_ref = 'دليل شارات هوايات الكشافة.pdf ص69'
  where code = 'kashafa-33';
  -- الكشافة ص125 · 1 بند تغيّر
  --   «الأم» → «الأوم» (البند 3، وحدة المقاومة).
  --   قبل: 3. يعرف المصطلحات الآتية (الفولت- الأمبير- الأم- الوات).
  --   بعد: 3. يعرف المصطلحات الآتية (الفولت- الأمبير- الأوم- الوات).
  update badges set
    requirements = $j${"items": ["لكي يتحصل الكشاف على شارة الكهربائي عليه أن يجتاز 7 متطلبات مما يلي:", "1. يشرح الموصلات الكهربية من حيث أنواعها وكيفية استخدامها.", "2. يوضح أجزاء البطاريات السائلة وطريقة ملئها والعناية بها.", "3. يعرف المصطلحات الآتية (الفولت- الأمبير- الأوم- الوات).", "4. يقوم بتوصيل مصباح عادي بمفتاح ورسم خريطة للتوصيل على التوازي واخرى على التوالي.", "5. يذكر بعض الأمثلة للأحمال المنزلية (المكيف- المكواة الكهربية- مجفف الشعر).", "6. يتعرف على تطوير مصادر توليد الكهرباء.", "7. يذكر أهم مصطلحات مولدات الكهرباء.", "8. يعمل لوحة لأنواع الأسلاك."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
    source_page = 125,
    source_ref = 'دليل شارات هوايات الكشافة.pdf ص125'
  where code = 'kashafa-62';
  -- الجوالة ص17 · 1 بند تغيّر
  --   «بالمواضفات» → «بالمواصفات» (البند 2).
  --   قبل: 2. يعد بحثاً متكاملاً بالمواضفات البحثية حول أحد المواضيع التالية (التحديات العالمية - تمكين الشباب - تعزيز الانتماء للوطن) أو أحد المواضيع المقترحة من قائد العشيرة.
  --   بعد: 2. يعد بحثاً متكاملاً بالمواصفات البحثية حول أحد المواضيع التالية (التحديات العالمية - تمكين الشباب - تعزيز الانتماء للوطن) أو أحد المواضيع المقترحة من قائد العشيرة.
  update badges set
    requirements = $j${"items": ["لكي يتحصل الجوال على شارة البحاثة عليه أن يجتاز ما يلي:", "1. يعدد صفات الباحث الجيد.", "2. يعد بحثاً متكاملاً بالمواصفات البحثية حول أحد المواضيع التالية (التحديات العالمية - تمكين الشباب - تعزيز الانتماء للوطن) أو أحد المواضيع المقترحة من قائد العشيرة.", "3. يعد فيلماً قصيراً مدته لا تتجاوز 3 دق حول المنطقة التي يقطنها.", "4. يذكر المقاييس والمعايير العالمية في البحث.", "5. يعد معرضاً لأنشطة الفرق الكشفية (أشبال، فتيان، متقدم...).", "6. يشارك في (3) ندوات بحثية في مجالات متعددة."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
    source_page = 17,
    source_ref = 'دليل شارات هوايات الجوالة.pdf ص17'
  where code = 'jawala-10';
  -- الجوالة ص19 · 1 بند تغيّر
  --   «وارتباطهاو» → «وارتباطها و» (البند 5).
  --   قبل: 5. كتابة تقرير عن مهنة البرمجة وارتباطهاو اهميتها في السوق.
  --   بعد: 5. كتابة تقرير عن مهنة البرمجة وارتباطها و اهميتها في السوق.
  update badges set
    requirements = $j${"items": ["لكي يتحصل الجوال على شارة المبرمج عليه أن يجتاز ما يلي:", "1. إتقان لغتين برمجة على الأقل", "2. كتابة تقرير عن لغة برمجه غير لغة التي يتقنها لا يقل عن ١٠٠٠ كلمة", "3. عرض مشروع واحد او برنامج قام بكتابة عن طريق إحدى اللغتين التي يتقنهما", "4. قادر على التعامل مع الحاسب الالي", "5. كتابة تقرير عن مهنة البرمجة وارتباطها و اهميتها في السوق.", "6. يقوم بعمل ورشتين عن اللغتين البرمجيتين التي يتقنهما لأفراد عشيرته."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
    source_page = 19,
    source_ref = 'دليل شارات هوايات الجوالة.pdf ص19'
  where code = 'jawala-12';
  -- الجوالة ص20 · 1 بند تغيّر
  --   أُصلح القوسان في البند 2: الصفحة تطبع قوساً غالقاً بعد CILS وقوساً فاتحاً شارداً بعدها، فصار النص «(IELTS, TAFEL, DELFT, SIELE, CILS...)»؛ الكلمات لم تتغير. و«SIELE» كانت مكتوبة صحيحة في الصفحة أصلاً.
  --   قبل: 2. ان يحصل على واحدة على الأقل من شهادات اختبار كفاءة اللغة في اللغة المختارة, IELTS, TAFEL, DELFT SIELE, CILS...)
  --   بعد: 2. ان يحصل على واحدة على الأقل من شهادات اختبار كفاءة اللغة في اللغة المختارة (IELTS, TAFEL, DELFT, SIELE, CILS...)
  update badges set
    requirements = $j${"items": ["لكي يتحصل الجوال على شارة المترجم عليه أن يجتاز ما يلي:", "1. ان يتقن لغة من اللغات المعتمدة في المنظمة العالمية للحركة الكشفية بالاضافة الى لغة الام.", "2. ان يحصل على واحدة على الأقل من شهادات اختبار كفاءة اللغة في اللغة المختارة (IELTS, TAFEL, DELFT, SIELE, CILS...)", "3. ان يحصل على تدريب متخصص في الترجمة للغة المختارة من مركز او مؤسسة معتمدة في الدولة أو شهادة من القنصلية المختصة المتواجدة في الدولة.", "4. ان يكون لديه ٧٠٪ كحد أدنى في اختبار كفاءة اللغة في مهارات الاستماع والقراءة والتحدث والكتابة.", "5. ان يترجم بحثين كشفين ويتم تقييمهما من قبل مترجم/ة مختص/ة بحيث تكون نسبة التقييم اعلى من ٧٠٪."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
    source_page = 20,
    source_ref = 'دليل شارات هوايات الجوالة.pdf ص20'
  where code = 'jawala-13';
  -- الجوالة ص27 · 1 بند تغيّر
  --   أُغلق القوس المفتوح قبل «اثنتين» في نهاية البند 5 (البند 5).
  --   قبل: 5. يبين عمليا أربع طرق لحمل المصاب (اثنتين عندما يكون وحيدا واثنتين عندما يكون معه كشاف آخر.
  --   بعد: 5. يبين عمليا أربع طرق لحمل المصاب (اثنتين عندما يكون وحيدا واثنتين عندما يكون معه كشاف آخر).
  update badges set
    requirements = $j${"items": ["لكي يتحصل الجوال على شارة المسعف عليه أن يجتاز ما يلي:", "1. يبين كيفية التعامل مع حالات الإغماء المفاجئ.", "2. يشرح فوائد التبرع بالدم ويشارك في حملة لإقناع الآخرين بالتبرع بالدم.", "3. يحدد محتويات حقيبة الإسعاف وكيفية الحفاظ عليها.", "4. يحدد عناوين المراكز الطبية والمستشفيات بالمنطقة المحيطة به وأرقام تليفوناتها.", "5. يبين عمليا أربع طرق لحمل المصاب (اثنتين عندما يكون وحيدا واثنتين عندما يكون معه كشاف آخر).", "6. يجيد إسعاف لدغ العقرب، يؤدي الطريقة الصحيحة للتنفس الصناعي.", "7. يذكر أعراض التسمم وأهم مسبباته بوجه عام ويوضح طريقة تصرفه عند الشك في حالة وجود تسمم.", "8. يذكر طريقة بسيطة لعلاج الصدمة.", "9. يذكر بعض أسماء الأدوية المستخدمة في الحالات الشائعة مثل الإسهال والصداع والمغص."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
    source_page = 27,
    source_ref = 'دليل شارات هوايات الجوالة.pdf ص27'
  where code = 'jawala-20';

  select count(*) into n_changed from badges b
   where v_before->>b.code is distinct from md5(coalesce(b.requirements::text,''));
  select count(*) into n_outside from badges b
   where b.code <> all(v_expected)
     and v_before->>b.code is distinct from md5(coalesce(b.requirements::text,''));
  select count(*) into n_missing from badges b
   where b.code = any(v_expected)
     and v_before->>b.code = md5(coalesce(b.requirements::text,''));
  select count(*) into n_states from badges b
   where v_states->>b.code is distinct from coalesce(b.review_state,'') || '|' || coalesce(b.requirements_review,'');

  raise notice '0246: changed % | outside % | in list unchanged % | states moved %', n_changed, n_outside, n_missing, n_states;
  if n_changed <> 7 then raise exception '0246: expected 7 changed rows, found %', n_changed; end if;
  if n_outside <> 0 then raise exception '0246: % rows outside the approved list changed', n_outside; end if;
  if n_missing <> 0 then raise exception '0246: % approved rows did not change', n_missing; end if;
  if n_states  <> 0 then raise exception '0246: % review states moved — none should', n_states; end if;
  raise notice '0246: ok — 7 rows corrected, no state touched';
end $do$;

commit;
