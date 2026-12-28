-- 0244_jawala_badge_texts_reextracted.sql — the جوالة stage, re-extracted page by page by eye.
--
-- What this is: the second pass over «دليل شارات هوايات الجوالة.pdf» (28 pp, the guide of شارات الجوالة والدليلات).
-- It replaces the requirements of every جوالة badge with the text as it reads on the page and sets review_state
-- honestly per page.
--
-- Scope: every badge card in the guide, pp8-27 — 20 cards, one per catalogue row (jawala-01..20). pp1-7 are front
-- matter and pp28 is the back cover; there are no group dividers and no uncatalogued cards in this guide, so unlike
-- كشافة and متقدم the mapping is one to one with no offset.
--
-- How each row was read: the page image itself, one page at a time, not the text extractor.
--
-- Numbering: this guide prints some item numbers twice — ص8 «الإعلامي» has two items numbered 2 (eight items in
-- all), and ص10 «الملاح البري» has two numbered 8 (fourteen items in all). Both are carried exactly as printed and
-- named in the row note; nothing was renumbered and no missing item was invented. Four rows change name spelling to
-- match the page (the earlier extractor's merged lam-alif and ى/ي ending): jawala-01 «الإعالمي»→«الإعلامي»,
-- jawala-03 «المالح البري»→«الملاح البري», jawala-16 «المظالت»→«المظلات», jawala-18 «الموسيقي»→«الموسيقى».
--
-- review_state: 20 verified / 0 flagged. Five of these rows were needs_visual_review in production (jawala-03,
-- -05, -12, -13, -17); their pages read cleanly in this pass and each now carries the page's text, so they are set
-- verified with requirements_review='extraction_reviewed'. That marks the extraction as read off the page, not as
-- the owner's word-approval: he still reviews the batch.
--
-- Wording carried as printed and named for the owner (not silently corrected): «مباد» and «مريي» in jawala-05
-- item 9 (ص12), «وارتباطهاو» in jawala-12 item 5 (ص19), «بالمواضفات» in jawala-10 item 2 (ص17).
--
-- Old text is not lost: raw_items keeps the previous extracted items (or an earlier raw_items if one existed).
--
-- Approval record: the owner's standing instruction — re-extract with a by-eye pass on every page, keep a list of
-- pages that cannot be read with certainty, do not guess — confirmed 2026-12-28 3:26 PM via main. Numbering above
-- 0242/0243, which the merge queue renumbers as usual.

begin;

-- ---------------------------------------------------------------- the twenty card pages

-- jawala-01 · شارة الإعلامي · ص8 · verified
--   ثمانية بنود، لكن الصفحة ترقم بندين بالرقم 2 ثم تكمل 3..7؛ نقل الترقيم كما هو. البند 3 ينتهي بنقطتين في الأصل.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة الإعلامي عليه أن يجتاز ما يلي:", "1. يجيد فن التحرير الصحفي .", "2. يقدم (4) مقالات حول أنشطة العشيرة إلى احدى الوسائل السمعية البصرية أو الالكترونية أو الكشفية.", "2. يراسل (2) من النشرات أو المجلات الشبابية أو القنوات.", "3. يوضح الاستخدام الأمثل للنظم المعلوماتية في الإخراج الصحفي :", "4. يعد فيلما من إخراجه حول أنشطة العشيرة.", "5. يجري حوارا صحفيا مع (3) شخصيات (كشفية، وطنية، ....) ويوثقه .", "6. يدير حملة تسويقية للأنشطة الكشفية للعشيرة .", "7. ينظم ندوة حول أحد المواضيع التي تهم الشباب."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 8,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص8',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed',
  name_ar = $n$شارة الإعلامي$n$
where code = 'jawala-01';

-- jawala-02 · شارة الإغاثي · ص9 · verified
--   سبعة بنود، ترقيم سليم.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة الإغاثي عليه أن يجتاز ما يلي:", "1. يحدد المخاطر المحتملة في حالة حدوث أزمات وكوارث.", "2. يدون المعلومات والسيناريوهات الأساسية بمكان حدوث الأزمات والكوارث.", "3. يعدد الإجراءات الأولية في حالة حدوث كوارث.", "4. يدرب مجموعة من الكشافين على كيفية التعامل مع الأزمات والكوارث.", "5. يجمع سجلا رقمياً للأزمات والكوارث في بلاده.", "6. يشارك في الأعمال التطوعية لإغاثة المواطنين في حالة حدوث أزمات وكوارث.", "7. يحصل على تدريب في الأزمات والكوارث والايواء من الجهات المتخصصة."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 9,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص9',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-02';

-- jawala-03 · شارة الملاح البري · ص10 · verified
--   أربعة عشر بنداً؛ الصفحة ترقم بندين بالرقم 8 ثم تكمل 9..13، نقل الترقيم كما هو. اسم الصفحة «شارة الملاح البري»، وفي قاعدة البيانات «شارة المالح البري» (خطأ تفكيك) — صحح هنا. الصف كان needs_visual_review في الإنتاج.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة الملاح البري عليه أن يجتاز ما يلي:", "1. يفرق بين الخمس مجموعات النجمية المتواجدة فى سماء المنطقة العربية.", "2. يحدد إتجاه الشمال بإستخدام ٥ طرق نهارا و خمس طرق ليلة.", "3. يفرق بين أنواع الشمال المختلفة.", "4. يشرح الفرق بين أنواع البوصلة وإستخداماتها.", "5. ينفذ نموذج لبوصلة صماء بإستخدام أدوات الطبيعة.", "6. يحدد الوقت بإستخدام المزولة (الساعة) الشمسية.", "7. يتقن قراءة واستعمال الخرائط الطبوغرافية.", "8. يشارك في تنفيذ رحلة خلوية باستعمال تقنيات الملاحة البرية.", "8. يرسم خريطة لأرض عشيرته بإستخدام البوصلة.", "9. يحدد قياس إرتفاع مبنى بأربع طرق مختلفة .", "10. يحدد قياس عرض نهر بإستخدام ثلاث طرق مختلفة.", "11. يحدد عمق بشر بإستخدام طريقتين مختلفتين.", "12. يحدد سرعة تيار مجرى مائي بإستخدام طريقة واحدة على الأقل.", "13. يحدد إتساع حفرة بإستخدام طريقة واحدة على الأقل."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 10,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص10',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed',
  name_ar = $n$شارة الملاح البري$n$
where code = 'jawala-03';

-- jawala-04 · شارة البحار · ص11 · verified
--   أحد عشر بنداً، ترقيم سليم.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة البحار عليه أن يجتاز ما يلي:", "1. يذكر الإجراءات والاحتياطات الواجب اتخاذها لسلامة المرافقين.", "2. يجيد السباحة والإنقاذ.", "3. يقوم بـ (3) رحلات بحرية أو نهرية لمسافة 40 كلم.", "4. يجيد استخدام الوسائل الحديثة في تحديد الاتجاهات.", "5. يعرف المواد اللازمة من قانون منع التصادم.", "6. يجيد إرسال إشارات الطوارئ بالصوت، الضوء والأعلام.", "7. يلم بالقوانين الصحيحة لاستعمال القوارب (التجديف...).", "8. يدير قاربا متوسطا بكفاءة.", "9. يعرف سحب وإنزال القارب من وإلى الماء.", "10. يجيد تحديد العمق .", "11. يوضح الطرق الصالحة للملاحة البحرية والنهرية."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 11,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص11',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-04';

-- jawala-05 · شارة حارس البيئة · ص12 · verified
--   تسعة بنود. البند 9 مطبوع «مباد» (الأرجح «مبادئ») و«مريي» (الأرجح «مربي»)، نقل كما هو. الصف كان needs_visual_review في الإنتاج.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة حارس البيئة عليه أن يجتاز ما يلي:", "1. يحدد خمس فصائل من الحيوانات البرية التي تعيش بالقرب منه.", "2. ينظم حملة توعوية للحفاظ على البيئة.", "3. يشرح أضرار الصيد الجائر لفرقته الكشفية.", "4. يعد فيلما قصيرا عن أضرار الإخلال بالتوازن البيئي على حياة البشر.", "5. يقوم بالتطوع في نشاط واحد على الأقل لحماية البيئة بالتعاون مع المسئولين الرسميين.", "6. يعد بحثا عن فوائد إستخدام الطاقة النظيفة.", "7. ينفذ حملة توعوية للحد من الإستهلاك الجائر للموارد الطبيعية.", "8. ينفذ مجموعه من المقابلات المسجله مع المهتمين و المتضررين من التصحر.", "9. يشرح مباد الرفق بالحيوان لمجموعه من مريي الحيوانات الأليفه و ضرورة الإهتمام بالحيوانات الموجودة بالأسر."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 12,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص12',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-05';

-- jawala-06 · شارة تنمية المجتمع · ص13 · verified
--   ستة بنود، ترقيم سليم. البند 3 مطبوع «عملية بيضاء» كما هو.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة تنمية المجتمع عليه أن يجتاز ما يلي:", "1. يعد مشروعاً للتوعية بأخطار أمراض العصر (الإيدز، السمنة..) وطرق الوقاية منها.", "2. يشارك في عمل تطوعي مع إحدى المنظمات والجمعيات العامة في مجال الخدمة العامة.", "3. يعد عملية بيضاء لتدريب الاشبال والكشافين على عملية التعامل مع الاشتعال الذاتي والحرائق والإجراءات الواجب اتخاذها .", "4. يعد وينفذ برنامجا تنشيطياً لذوي الاحتياجات الخاصة.", "5. يشارك في (2) من حملات التوعية (المرورية، التثقيف الصحي، مكافحة الإدمان بأنواعه....) .", "6. يجمع مجموعة من الوثائق (صور وفيديو) حول مجالات التدخل التطوعي والتوعوي."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 13,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص13',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-06';

-- jawala-07 · شارة الرحالة · ص14 · verified
--   سبعة بنود، ترقيم سليم.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة الرحالة عليه أن يجتاز ما يلي:", "1. ينفذ رحلة خلوية لمسافة تزيد على (24 كلم) مشياً على الأقدام .", "2. يشارك في (2) مخيمات كشفية لمدة 3 أيام وفق أسس حياة الخلاء.", "3. يجيد استخدام النيران وأسس التخييم.", "4. يجيد الطهي على النيران لـ 6 أفراد من عشيرته.", "5. يتقن التخاطب بـ (3) إشارات الصوت - الأعلام - الضوء.", "6. يبتكر عملاً تطوعيا يفيد به المواطنين في الخلاء أو الطبيعة.", "7. يدون رحلاته في سجل رقمي مدعوم بالصور."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 14,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص14',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-07';

-- jawala-08 · شارة الطيار الشراعي · ص15 · verified
--   سبعة بنود، ترقيم سليم.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة الطيار الشراعي عليه أن يجتاز ما يلي:", "1. يحصل على شهادة الطيران الشراعي بإحدى الفئات أ،ب،ج،د.", "2. يجيد الإنقاذ السريع.", "3. يجيد تقدير الارتفاعات والسرعة بالعين المجردة.", "4. يذكر القواعد الأساسية للطيران الشراعي.", "5. يجيد إرسال إشارات الإغاثة الصوتية والمرئية.", "6. يعد برنامجا لكيفية الطيران الشراعي.", "7. يقوم بـ (3) طلعات بالطائرة الشراعية."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 15,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص15',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-08';

-- jawala-09 · شارة العمل التطوعي · ص16 · verified
--   ثمانية بنود، ترقيم سليم؛ البند 6 له ثلاثة مواضيع غير مرقمة نقلت كنقاط فرعية.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة العمل التطوعي عليه أن يجتاز ما يلي:", "1. يضع خطة لتدريب متطوعين على العمل التطوعي.", "2. يحدد الشروط والإجراءات الواجب اتباعها في الانخراط في العمل التطوعي.", "3. يذكر العائد الاقتصادي والاجتماعي من العمل التطوعي على بلاده.", "4. يوضح معوقات العمل التطوعي.", "5. يعد معرضا للصور حول كيفية التطوع وأشكاله.", "6. يدير ندوة شبابية حول أحد المواضيع التالية: • العمل التطوعي دليل على الرقي والتقدم. • العمل التطوعي خدمة للتنمية. • سلوك المتطوع.", "7. ينفذ (2) من الحملات التطوعية.", "8. يضع برنامجاً زمنياً لتدخلات العشيرة في الأعمال التطوعية."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 16,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص16',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-09';

-- jawala-10 · شارة البحاثة · ص17 · verified
--   ستة بنود، ترقيم سليم. البند 2 مطبوع «بالمواضفات» (الأرجح «بالمواصفات») نقل كما هو.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة البحاثة عليه أن يجتاز ما يلي:", "1. يعدد صفات الباحث الجيد.", "2. يعد بحثاً متكاملاً بالمواضفات البحثية حول أحد المواضيع التالية (التحديات العالمية - تمكين الشباب - تعزيز الانتماء للوطن) أو أحد المواضيع المقترحة من قائد العشيرة.", "3. يعد فيلماً قصيراً مدته لا تتجاوز 3 دق حول المنطقة التي يقطنها.", "4. يذكر المقاييس والمعايير العالمية في البحث.", "5. يعد معرضاً لأنشطة الفرق الكشفية (أشبال، فتيان، متقدم...).", "6. يشارك في (3) ندوات بحثية في مجالات متعددة."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 17,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص17',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-10';

-- jawala-11 · شارة الغواص · ص18 · verified
--   سبعة بنود، ترقيم سليم؛ البند 5 له ثلاثة تدريبات غير مرقمة نقلت كنقاط فرعية.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة الغواص عليه أن يجتاز ما يلي:", "1. يجيد السباحة.", "2. يتحصل على نجمة من أحد المراكز المعتمدة في الغوص.", "3. يذكر الدرِجات المعتمدة عالمياً في الغوص.", "4. يعد دليلا للغواص المبتدئ.", "5. ينفذ (3) غطسات مع تدريب أحدهم على: • استعمال المنظم الاحتياطي من زميل والتنفس معه. • نزع نظارة الغوص ثم ارتداؤها وإخراج الماء تحتها. • تمثيل الصعود الاضطراري في حالة انتهاء الهواء", "6. يوضح كيفية معادلة الضغط اثناء السباحة.", "7. يذكر كيفية ضبط الأوزان للغوص."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 18,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص18',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-11';

-- jawala-12 · شارة المبرمج · ص19 · verified
--   ستة بنود مرقمة بشرطة قبل الرقم («-1») كما في الصفحة، نقلت بأرقام فقط. البندان 1 و4 بلا نقطة ختامية في الأصل. البند 5 مطبوع «وارتباطهاو» نقل كما هو. الصف كان needs_visual_review في الإنتاج.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة المبرمج عليه أن يجتاز ما يلي:", "1. إتقان لغتين برمجة على الأقل", "2. كتابة تقرير عن لغة برمجه غير لغة التي يتقنها لا يقل عن ١٠٠٠ كلمة", "3. عرض مشروع واحد او برنامج قام بكتابة عن طريق إحدى اللغتين التي يتقنهما", "4. قادر على التعامل مع الحاسب الالي", "5. كتابة تقرير عن مهنة البرمجة وارتباطهاو اهميتها في السوق.", "6. يقوم بعمل ورشتين عن اللغتين البرمجيتين التي يتقنهما لأفراد عشيرته."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 19,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص19',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-12';

-- jawala-13 · شارة المترجم · ص20 · verified
--   خمسة بنود، ترقيم 1 ثم 2..5 بشرطة. البند 2 يفتح قوساً قبل IELTS ولا يغلقه، نقل كما هو. الصف كان needs_visual_review في الإنتاج.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة المترجم عليه أن يجتاز ما يلي:", "1. ان يتقن لغة من اللغات المعتمدة في المنظمة العالمية للحركة الكشفية بالاضافة الى لغة الام.", "2. ان يحصل على واحدة على الأقل من شهادات اختبار كفاءة اللغة في اللغة المختارة, IELTS, TAFEL, DELFT SIELE, CILS...)", "3. ان يحصل على تدريب متخصص في الترجمة للغة المختارة من مركز او مؤسسة معتمدة في الدولة أو شهادة من القنصلية المختصة المتواجدة في الدولة.", "4. ان يكون لديه ٧٠٪ كحد أدنى في اختبار كفاءة اللغة في مهارات الاستماع والقراءة والتحدث والكتابة.", "5. ان يترجم بحثين كشفين ويتم تقييمهما من قبل مترجم/ة مختص/ة بحيث تكون نسبة التقييم اعلى من ٧٠٪."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 20,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص20',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-13';

-- jawala-14 · شارة المصمم · ص21 · verified
--   سبعة بنود، ترقيم سليم.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة المصمم عليه أن يجتاز ما يلي:", "1. يجيد (2) من برامج التصميم.", "2. يعد لوحة متكاملة للعشيرة من تصميمه.", "3. يصمم شعاراً لأحد أنشطة العشيرة.", "4. يوضح شروط التصميم الجيد.", "5. يذكر مجالات تصميم الجرافيك.", "6. يعد وينفذ دورة تدريبية لتدريب مجموعة من الكشافين حول أحد برامج التصميم.", "7. يذكر مصادر تعلم الجرافيك."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 21,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص21',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-14';

-- jawala-15 · شارة هاوي المشروعات الصغيرة · ص22 · verified
--   سبعة بنود، ترقيم سليم. البند 6 يبدأ بفعل «يعد» في الأصل.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة هاوي المشروعات الصغيرة عليه أن يجتاز ما يلي:", "1. يوضح مراحل المشروع.", "2. يعد دراسة جدوى متكاملة لأحد المشاريع التربوية التي ستتخذها العشيرة.", "3. يذكر كيفية تدفق الأفكار لتنفيذ مشروع اقتصادي أو تربوي.", "4. يعد وينفذ استبياناً حول المشاريع الاقتصادية الناجحة في بلده.", "5. يعد سجلاً رقمياً متكاملاً للمشاريع التي يمكن أن تنفذها العشيرة طيلة السنة.", "6. يعد مصفوفة لمشروع تربوي (الأفكار، المراحل، التنفيذ، التقييم) يمكن أن ينفذ مع الشباب.", "7. يدير مشروعا صغيرا على مستوى العشيرة."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 22,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص22',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-15';

-- jawala-16 · شارة هاوي القفز بالمظلات · ص23 · verified
--   ستة بنود، ترقيم سليم. اسم الصفحة «هاوي القفز بالمظلات»، وفي قاعدة البيانات «هاوي القفز بالمظالت» (خطأ تفكيك) — صحح هنا.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة هاوي القفز بالمظلات عليه أن يجتاز ما يلي:", "1. يذكر الإجراءات الخاصة بالقفز بالمظلات (الصحية، البدنية).", "2. يجيد تحديد أماكن القفز بالمظلات.", "3. يجيد تمييز وسائل الخداع البصري في الجو.", "4. يعرف كيفية تحديد سرعة الرياح.", "5. يجتاز التدريبات اللازمة بالمظلات في أحد المراكز المعتمدة.", "6. يقفز مرتين بالمظلات مع وجود مدرب مرافق."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 23,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص23',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed',
  name_ar = $n$شارة هاوي القفز بالمظلات$n$
where code = 'jawala-16';

-- jawala-17 · شارة المواطنة · ص24 · verified
--   سبعة بنود، ترقيم سليم. الصف كان needs_visual_review في الإنتاج.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة المواطنة عليه أن يجتاز ما يلي:", "1. يجسد مفهوم المواطنة من خلال عدد (2) من أنشطة عملية كشفية.", "2. ينتج فيلماً قصيراً لا يتجاوز 10 دق يحدد حقوق وواجبات المواطن في بلده.", "3. يدرب مجموعة من الكشافين على كيفية تجسيد قيم المواطنة.", "4. يدير ندوة شبابية حول مفهوم الانتماء.", "5. يقوم بمراسلة أحد الجوالين الأجانب ويحرص على التعريف بوطنه من خلال الصور.", "6. يشارك في خدمة مستديمة في أحد مشاريع تنمية المجتمع.", "7. يشارك بفاعلية في الاحتفالات الوطنية."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 24,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص24',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-17';

-- jawala-18 · شارة الموسيقى · ص25 · verified
--   ستة بنود، ترقيم سليم. البند 1 ينتهي بنقطتين في الأصل. اسم الصفحة «شارة الموسيقى»، وفي قاعدة البيانات «شارة الموسيقي» (ى/ي) — صحح هنا.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة الموسيقى عليه أن يجتاز ما يلي:", "1. يجيد قراءة النوتات الموسيقية..", "2. يجيد العزف على إحدى الآلات الموسيقية.", "3. يؤلف عدد (2) من الألحان لأناشيد كشفية جديدة.", "4. يشارك في عدد (2) من احتفالات العشيرة ويقدم فقرة موسيقية من اختياره.", "5. يشارك مجموعة موسيقية في إحياء حفل كشفي أو شبابي.", "6. يشارك بمعزوفة موسيقية في احتفال لمجموعة من الكشافين (أشبال، فتيان، ......)."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 25,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص25',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed',
  name_ar = $n$شارة الموسيقى$n$
where code = 'jawala-18';

-- jawala-19 · شارة المدرب · ص26 · verified
--   أربعة بنود، والبندان 3 و4 لكل منهما مهارات غير مرقمة نقلت كنقاط فرعية. لا عدد في الرأس.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة المدرب عليه أن يجتاز ما يلي:", "1. يضع خطة لتدريب متطوعين على العمل التطوعي.", "2. يحدد المراحل الأساسية لتدريب الفتية.", "3. يدرب مجموعة صغيرة (سداسي، طليعة) بالتنسيق مع قائد العشيرة والفرقة حول إحدى المهارات التالية: • تحديد الاتجاه. • تقدير المسافات والارتفاعات. • عمل (8) من العقد. • النيران.", "4. يدرب (3) من الفتية والشباب بالتنسيق مع قائد العشيرة والفرقة حول إحدى المهارات التالية: • كيفية إعداد حفل السمر. • تزيين ركن السداسي أو الطليعة. • إدارة ندوة حوار."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 26,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص26',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-19';

-- jawala-20 · شارة المسعف · ص27 · verified
--   تسعة بنود، ترقيم سليم. البند 5 يفتح قوساً قبل «اثنتين» ولا يغلقه، نقل كما هو.
update badges set
  requirements = $j${"items": ["لكي يتحصل الجوال على شارة المسعف عليه أن يجتاز ما يلي:", "1. يبين كيفية التعامل مع حالات الإغماء المفاجئ.", "2. يشرح فوائد التبرع بالدم ويشارك في حملة لإقناع الآخرين بالتبرع بالدم.", "3. يحدد محتويات حقيبة الإسعاف وكيفية الحفاظ عليها.", "4. يحدد عناوين المراكز الطبية والمستشفيات بالمنطقة المحيطة به وأرقام تليفوناتها.", "5. يبين عمليا أربع طرق لحمل المصاب (اثنتين عندما يكون وحيدا واثنتين عندما يكون معه كشاف آخر.", "6. يجيد إسعاف لدغ العقرب، يؤدي الطريقة الصحيحة للتنفس الصناعي.", "7. يذكر أعراض التسمم وأهم مسبباته بوجه عام ويوضح طريقة تصرفه عند الشك في حالة وجود تسمم.", "8. يذكر طريقة بسيطة لعلاج الصدمة.", "9. يذكر بعض أسماء الأدوية المستخدمة في الحالات الشائعة مثل الإسهال والصداع والمغص."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 27,
  source_ref = 'دليل شارات هوايات الجوالة.pdf ص27',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'jawala-20';

-- ---------------------------------------------------------------- proof
do $$
declare n_total int; n_ok int; n_noitems int; n_noref int; n_noname int;
begin
  -- A database built from these files alone has no badges, so there is nothing to prove there; the
  -- assertions ran against the rows when this file was applied to production (2026-12-28), as 0196 does.
  if (select count(*) from badges where code like 'jawala-%') = 0 then
    raise notice '0244: no jawala rows here; skipping the assertions';
    return;
  end if;

  select count(*) into n_total from badges where code like 'jawala-%';
  select count(*) into n_ok    from badges where code like 'jawala-%' and requirements_review = 'extraction_reviewed';
  select count(*) into n_noitems from badges where code like 'jawala-%'
        and jsonb_array_length(coalesce(requirements->'items','[]'::jsonb)) < 2;
  select count(*) into n_noref from badges where code like 'jawala-%' and source_ref is null;
  select count(*) into n_noname from badges where code like 'jawala-%' and coalesce(name_ar,'') = '';
  raise notice 'jawala rows: % | extraction_reviewed: % | <2 items: % | no source_ref: % | no name: %',
        n_total, n_ok, n_noitems, n_noref, n_noname;
  if n_total <> 20 then raise exception '0244: expected 20 جوالة rows, found %', n_total; end if;
  if n_ok <> 20 then raise exception '0244: expected 20 rows marked extraction_reviewed, found %', n_ok; end if;
  if n_noitems <> 0 then raise exception '0244: % جوالة rows still have fewer than 2 items', n_noitems; end if;
  if n_noref <> 0 then raise exception '0244: % جوالة rows have no source_ref', n_noref; end if;
  if n_noname <> 0 then raise exception '0244: % جوالة rows still have no name', n_noname; end if;
  raise notice '0244: ok — 20 verified';
end $$;

commit;
