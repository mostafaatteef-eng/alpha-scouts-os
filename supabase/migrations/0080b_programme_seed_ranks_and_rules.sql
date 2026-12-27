-- programme_seed_ranks_and_rules.sql — the sixteen ranks, the rovers' three tracks and the twelve badge rules
--
-- Part of the mechanical split of `0080_programme_ranks_and_badges.sql`: its catalogue was one plpgsql
-- function of 449 KB and the deployment tool refuses a script above 262 KB. The body is data, so each batch
-- is its own function here and `app.programme_seed_catalogue()` calls them in order. No row, column, order or
-- `on conflict` clause was changed.

create or replace function app.programme_seed_ranks_and_rules()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid;
begin
  select o.id into v_org from organizations o where o.code = 'alpha-scouts';
  if v_org is null then
    return;
  end if;

-- ---------------------------------------------------------------- the sixteen ranks
insert into programme_ranks (organization_id, programme_level, rank_order, code, name_ar, months_min, months_max,
                             badges_required, badges_note_ar, steps_count, extra_ar, source_ref)
select v_org, v.level, v.ord, v.code, v.name_ar, v.months_min, v.months_max, v.badges_required, v.badges_note,
       v.steps, v.extra, v.ref
from (values
  (1::smallint, 0::smallint, 'ashbal-acceptance', 'القبول', 1::smallint, 3::smallint, 0::smallint, 'لا يوجد (المنهج: لا شارات في القبول)', null, '5 متطلبات قبول + 7 متطلبات في بطاقة التقدم', 'منهج اشبال.pdf ص49؛ بطاقة تقدم الأشبال ص2'),
  (1::smallint, 1::smallint, 'ashbal-beginner', 'المبتدئ (أولى المراتب)', 6::smallint, 9::smallint, 4::smallint, null, 20::smallint, 'متطلبات بطاقة التقدم + متطلبات من 8 مجالات', 'بطاقة تقدم الأشبال ص2؛ دليل تربوى اشبال.pdf ص22'),
  (1::smallint, 2::smallint, 'ashbal-second', 'الثاني', 9::smallint, 12::smallint, 2::smallint, null, 19::smallint, '8 متطلبات من 4 مجالات مختلفة', 'بطاقة تقدم الأشبال ص2'),
  (1::smallint, 3::smallint, 'ashbal-first', 'الأول', 9::smallint, 12::smallint, 3::smallint, null, 18::smallint, '10 متطلبات من 8 مجالات مختلفة', 'بطاقة تقدم الأشبال ص2'),
  (2::smallint, 0::smallint, 'kashafa-acceptance', 'القبول', 1::smallint, 3::smallint, 0::smallint, 'لا يوجد (المنهج: لا شارات في القبول)', null, '5 متطلبات قبول', 'منهج كشافة.pdf ص56؛ الدليل التربوى كشافة.pdf ص20'),
  (2::smallint, 1::smallint, 'kashafa-beginner', 'المبتدئ', 6::smallint, 9::smallint, 3::smallint, null, null, 'متطلبات من 9 مجالات (قيم دينية، علوم وتكنولوجيا، مجتمع، صحة، بيئة، مهارات، وطن، عالم، رياضة، تقاليد وفنون كشفية)', 'الدليل التربوى كشافة.pdf ص18'),
  (2::smallint, 2::smallint, 'kashafa-second', 'الثاني', 9::smallint, 12::smallint, 4::smallint, null, null, 'متطلبات بطاقة التقدم (حملات تطوعية، مخيمات، مهارات...)', 'الدليل التربوى كشافة.pdf ص21'),
  (2::smallint, 3::smallint, 'kashafa-first', 'الأول', 9::smallint, 12::smallint, 5::smallint, null, null, 'متطلبات بطاقة التقدم (رحلات خلوية، خيمة فردية، تلاوة جزءين...)', 'الدليل التربوى كشافة.pdf ص22'),
  (3::smallint, 0::smallint, 'motaqadem-acceptance', 'القبول', 1::smallint, 3::smallint, 0::smallint, 'لا يوجد (المنهج: لا شارات في القبول)', null, '5 متطلبات قبول + 3 أنشطة متتالية في الفرقة', 'منهج المتقدم.pdf ص56؛ الدليل التربوى متقدم.pdf ص26'),
  (3::smallint, 1::smallint, 'motaqadem-beginner', 'المبتدئ (المحطة الأولى)', 6::smallint, 9::smallint, 3::smallint, null, 20::smallint, '20 خطوة (خطوات المرتبة الأولى)', 'الدليل التربوى متقدم.pdf ص26؛ دليل شارات (ذات المنهج)'),
  (3::smallint, 2::smallint, 'motaqadem-second', 'الثاني (المحطة الثانية)', 9::smallint, 12::smallint, null, 'غير مذكور صراحةً في الصفحات المقروءة', 19::smallint, '19 خطوة', 'الدليل التربوى متقدم.pdf ص26'),
  (3::smallint, 3::smallint, 'motaqadem-first', 'الأول (المحطة الثالثة)', 9::smallint, 12::smallint, 5::smallint, null, 18::smallint, '18 خطوة', 'الدليل التربوى متقدم.pdf ص27'),
  (4::smallint, 0::smallint, 'jawala-acceptance', 'القبول', 1::smallint, 3::smallint, 0::smallint, 'لا يوجد (المنهج: لا شارات في القبول)', null, 'لم يرتدِ المنديل بعد', 'منهج الجوالة.pdf ص52'),
  (4::smallint, 1::smallint, 'jawala-beginner', 'المبتدئ', 6::smallint, 9::smallint, 2::smallint, null, null, 'متطلبات بطاقة التقدم + متطلبات من مجالات', 'منهج الجوالة.pdf ص52، ص66'),
  (4::smallint, 2::smallint, 'jawala-second', 'الثاني', 9::smallint, 12::smallint, 3::smallint, null, null, 'متطلبات بطاقة التقدم + مسار من المسارات الثلاثة', 'منهج الجوالة.pdf ص52، ص67-68'),
  (4::smallint, 3::smallint, 'jawala-first', 'الأول', 9::smallint, 12::smallint, 4::smallint, null, null, 'متطلبات بطاقة التقدم + مسار', 'منهج الجوالة.pdf ص52، ص67-68')

) as v(level, ord, code, name_ar, months_min, months_max, badges_required, badges_note, steps, extra, ref)
on conflict (organization_id, programme_level, rank_order) do nothing;

comment on column programme_ranks.badges_required is
  'Hobby badges required to EARN this rank (the count printed on its card). The rovers'' 2+3+4 = 9 is the source''s own '
  'arithmetic for «9 شارات كدا أدنى خلال المرحلة», which is why the number is read this way and not as badges to leave.';


-- ---------------------------------------------------------------- the rovers' three tracks

insert into programme_tracks (organization_id, programme_level, code, name_ar, sort_order, source_ref)
select v_org, 4::smallint, v.code, v.name_ar, v.ord, v.ref
from (values
  ('jawala-scientific', 'المسار العلمي', 10, 'منهج الجوالة.pdf ص68؛ الدليل التربوى جوالة.pdf ص16'),
  ('jawala-innovative', 'المسار الابتكاري', 20, 'منهج الجوالة.pdf ص68؛ الدليل التربوى جوالة.pdf ص16'),
  ('jawala-humanitarian', 'المسار الإنساني', 30, 'منهج الجوالة.pdf ص68؛ الدليل التربوى جوالة.pdf ص16')

) as v(code, name_ar, ord, ref)
on conflict (organization_id, code) do nothing;


-- ---------------------------------------------------------------- the twelve badge rules

insert into programme_badge_rules (organization_id, code, rule_ar, source_ref, sort_order)
select v_org, v.code, v.rule_ar, v.ref, v.ord
from (values
  ('requirements', 'لكل شارة متطلبات اجتياز خاصة بها', 'دليل شارات هوايات الجوالة.pdf ص5؛ المتقدم ص5؛ الكشافة ص6', 10),
  ('any_order', 'يمكن الانطلاق بأي متطلب دون التقيد بالتسلسل الرقمي', 'دليل شارات هوايات الجوالة.pdf ص5', 20),
  ('member_choice', 'اختيار شارة الهواية برغبة العضو دون تدخل القائد', 'دليل شارات هوايات الجوالة.pdf ص5', 30),
  ('how_passed', 'الاجتياز عبر التمارين أو الممارسة أو القراءة أو البحث أو العمل المشترك', 'دليل شارات هوايات الجوالة.pdf ص5', 40),
  ('leader_record', 'قائد الوحدة يُعدّ سجل التقدم الشخصي لكل عضو (بيانات + صورة بالزي + أسماء الشارات)', 'دليل شارات هوايات الجوالة.pdf ص5', 50),
  ('certificate_month', 'تسليم الشهادة والشارة في مناسبة رسمية خلال مدة لا تتجاوز شهرًا من الحصول على الشارة', 'دليل شارات هوايات الجوالة.pdf ص5؛ الكشافة ص7', 60),
  ('leader_intervention', 'إن تجاوز العضو شهرين (الجوالة) / شهرين ونصف (الكشافة) دون الحصول على الشارة → على القائد التدخل: تحفيز العضو، تبسيط بعض المتطلبات، إشراك ولي الأمر', 'دليل شارات هوايات الجوالة.pdf ص5؛ دليل شارات هوايات الكشافة.pdf ص7', 70),
  ('badge_depends', 'بعض الشارات مرتبطة بشارة أخرى (مثال: شارة الغواص تتطلب الحصول على شارة السباح أولًا)', 'دليل شارات هوايات الكشافة.pdf ص7', 80),
  ('medal_four', 'الأوسمة: يحصل الكشاف على الوسام بعد اجتيازه 4 شارات هواية من نفس المجموعة', 'دليل شارات هوايات الكشافة.pdf ص7-8', 90),
  ('different_from_previous', 'يراعى عند اجتياز متطلبات كل مرتبة أن تكون مختلفة عن متطلبات المرتبة السابقة، وكذلك شارات الهوايات', 'منهج الجوالة.pdf ص66؛ بطاقة تقدم الأشبال ص2', 100),
  ('better_world', 'شرط من شروط التقدم من رتبة لرتبة: المعرفة الكاملة بإطار «عالم أفضل» وجميع برامجه + الحصول على إحدى متطلبات شارات إطار عالم أفضل على الأقل', 'منهج الجوالة.pdf ص66', 110),
  ('rovers_minimum', 'الجوالة: 9 شارات هواية كحد أدنى خلال المرحلة (يمكن الزيادة بحسب القدرات)', 'منهج الجوالة.pdf ص66', 120)

) as v(code, rule_ar, ref, ord)
on conflict (organization_id, code) do nothing;

end $$;

revoke all on function app.programme_seed_ranks_and_rules() from public, anon, authenticated;
grant execute on function app.programme_seed_ranks_and_rules() to authenticated;
