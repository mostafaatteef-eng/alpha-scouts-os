-- 0185_cubs_stage_and_missing_badges.sql — Cubs as level 0, the bands as their sources state them, and the
-- 39 badge pages the catalogue never read. (Part 1 of the file: the ladder. Part 2 adds the badge rows.)
--
-- Why the ladder changes at all. البراعم is a stage younger than every other stage, and the owner's decision
-- (2026-12-28) is that it takes programme_level 0 so it is numbered before the stages it precedes, not parked as NULL
-- beside a ladder it belongs to. منهج البراعم (جمعية المرشدات المصرية) ص3 states the band as «الفئه العمريه للبرعم:
-- من 7_4 سنوات» — 4 to 7 — so that is what is stored here, and the page is recorded on the row.
--
-- The 4-7 band overlaps أشبال's 7-11 at age 7, and المتقدم's 15-17 overlaps الجوالة's 17-26 at 17. Rather than
-- truncating a band to make the integers tile (which is what stored المتقدم as 15-16), every band is now stored as
-- its source writes it and `app.member_programme_level()` resolves an overlap by taking the higher stage:
-- `order by s.programme_level desc limit 1`. That is the rule the owner already accepted for the 17th birthday —
-- the older stage wins at a shared birthday — applied to every shared birthday in the ladder.
--
-- The two assertions at the end are the proof that this moved nothing it was not meant to move:
--   1. no gap: every age from 4 to 26 resolves to exactly one level and the resolved level never goes backwards;
--   2. equivalence: for every age, the level resolved under the new bands and ordering equals the level the old
--      bands resolved to, except at 4, 5 and 6 — the three ages that had no level before this migration and are
--      Cubs now. Inside an overlap the higher stage must win.
-- If either assertion fails, the transaction aborts and nothing is applied.

begin;

-- ---------------------------------------------------------------- 1. every place that assumed 1..4

alter table scout_stages drop constraint if exists scout_stages_programme_level_ck;
alter table scout_stages add constraint scout_stages_programme_level_ck
  check (programme_level is null or programme_level between 0 and 4);

alter table programme_ranks drop constraint if exists programme_ranks_programme_level_check;
alter table programme_ranks drop constraint if exists programme_ranks_programme_level_ck;
alter table programme_ranks add constraint programme_ranks_programme_level_ck
  check (programme_level between 0 and 4);

alter table programme_tracks drop constraint if exists programme_tracks_programme_level_check;
alter table programme_tracks drop constraint if exists programme_tracks_programme_level_ck;
alter table programme_tracks add constraint programme_tracks_programme_level_ck
  check (programme_level between 0 and 4);

alter table badges drop constraint if exists badges_programme_level_ck;
alter table badges add constraint badges_programme_level_ck
  check (programme_level is null or programme_level between 0 and 4);

alter table member_rank_history drop constraint if exists member_rank_history_programme_level_check;
alter table member_rank_history drop constraint if exists member_rank_history_programme_level_ck;
alter table member_rank_history add constraint member_rank_history_programme_level_ck
  check (programme_level between 0 and 4);

comment on column scout_stages.programme_level is
  'The curriculum stage this row is: 0 البراعم, 1 أشبال/الزهرات, 2 كشافة/المرشدات, 3 متقدم/المرشدات المتقدمات, '
  '4 جوالة/الجوالات. Bands are stored as their sources write them and overlap at a shared birthday; '
  'app.member_programme_level() resolves an overlap to the higher stage.';

-- ---------------------------------------------------------------- 2. the bands, as their sources state them

-- البراعم: level 0, and the band the curriculum states (4-7), with the page it came from. The row existed with no
-- level and a 4-6 band; both are corrected here, and the source is recorded on the row so the change can be checked.
update scout_stages s
   set programme_level = 0,
       min_age = 4,
       max_age = 7,
       source_ref = 'منهج البراعم - جمعية المرشدات المصرية.pdf ص3'
 where s.organization_id = (select id from organizations where code = 'alpha-scouts')
   and s.code = 'baraem';

-- The other four bands, restored to the numbers the curricula state (0080f programme_stage_defaults records them as
-- «7-11 / 11-15 / 15-17 / 17-26 as written in the curricula»). Only المتقدم changes: it was stored as 15-16 to make
-- the integers tile, and the ordering rule now resolves its overlap with الجوالة at 17.
update scout_stages s
   set min_age = v.min_age, max_age = v.max_age
  from (values ('ashbal', 7, 11), ('kashafa', 11, 15), ('kashaf-motaqadem', 15, 17), ('jawala', 17, 26),
               ('zahrat', 7, 11), ('murshidat', 11, 15), ('murshidat-motaqademat', 15, 17), ('jawalat', 17, 26))
       as v(code, min_age, max_age)
 where s.organization_id = (select id from organizations where code = 'alpha-scouts')
   and s.code = v.code;

-- ---------------------------------------------------------------- 3. the one line that resolves an overlap

create or replace function app.member_programme_level(p_member uuid)
returns smallint
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_age int;
  v_level smallint;
begin
  select * into v_m from members where id = p_member;
  if not found then
    return null;
  end if;
  v_age := extract(year from age(app.cairo_today(), v_m.birth_date))::int;

  -- A band may overlap the next one at a shared birthday (7, 11, 15, 17), because the sources write both sides of
  -- that birthday. The higher stage wins: the 7th birthday moves a برعم to الأشبال, the 17th moves a متقدم to
  -- الجوالة. This is the rule the owner accepted for 17, applied to every shared birthday.
  select s.programme_level into v_level
    from scout_stages s
   where s.organization_id = v_m.organization_id
     and s.programme_level is not null
     and v_age between s.min_age and s.max_age
   order by s.programme_level desc
   limit 1;

  return v_level;
end $$;

revoke all on function app.member_programme_level(uuid) from public;
grant execute on function app.member_programme_level(uuid) to authenticated;

-- ---------------------------------------------------------------- 4. the proof

do $$
declare
  v_org uuid;
  v_age int;
  v_new smallint;
  v_old smallint;
  v_prev smallint := null;
  v_changed int[] := '{}';
begin
  select id into v_org from organizations where code = 'alpha-scouts';
  -- These assertions check the ladder against a database that has one. A database built from these files alone has no
  -- organisation and no stages, so there is nothing to assert about — and raising here aborted the local gate at this
  -- file, so every check after it never ran. 0080 sets the precedent: seed what the data needs, leave an empty database
  -- alone. On production the organisation exists and every assertion below ran when this was applied.
  if v_org is null then
    raise notice '0185: no alpha-scouts organisation here; skipping the ladder assertions';
    return;
  end if;

  -- the ordering line really is the new one
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'app' and p.proname = 'member_programme_level'
       and p.prosrc ~* 'order by s\.programme_level desc')
  then
    raise exception '0185: app.member_programme_level does not resolve overlaps to the higher stage';
  end if;

  -- assertion 1: no gap, and the level never goes backwards
  for v_age in 4..26 loop
    select s.programme_level into v_new
      from scout_stages s
     where s.organization_id = v_org and s.programme_level is not null
       and v_age between s.min_age and s.max_age
     order by s.programme_level desc limit 1;

    if v_new is null then
      raise exception '0185: no stage for age % — the ladder has a gap', v_age;
    end if;
    if v_prev is not null and v_new < v_prev then
      raise exception '0185: level falls from % to % at age %', v_prev, v_new, v_age;
    end if;
    v_prev := v_new;
  end loop;

  -- assertion 2: same outcome as before, except the ages that had no stage at all
  for v_age in 4..26 loop
    v_old := case when v_age between 7 and 10 then 1
                  when v_age between 11 and 14 then 2
                  when v_age between 15 and 16 then 3
                  when v_age between 17 and 26 then 4
                  else null end;

    select s.programme_level into v_new
      from scout_stages s
     where s.organization_id = v_org and s.programme_level is not null
       and v_age between s.min_age and s.max_age
     order by s.programme_level desc limit 1;

    if v_age between 4 and 6 then
      if v_new is distinct from 0 then
        raise exception '0185: age % should now be Cubs (0), got %', v_age, v_new;
      end if;
      v_changed := v_changed || v_age;
    elsif v_new is distinct from v_old then
      raise exception '0185: age % changed from % to % — this migration was not meant to move it', v_age, v_old, v_new;
    end if;
  end loop;

  -- the 0 -> 1 step: Cubs ends at 7 and أشبال starts at 7, so the 7th birthday is the advancement
  if not exists (select 1 from scout_stages s where s.organization_id = v_org and s.code = 'baraem'
                  and s.programme_level = 0 and s.min_age = 4 and s.max_age = 7) then
    raise exception '0185: the Cubs row is not level 0 with the band 4-7';
  end if;
  if not exists (select 1 from scout_stages s where s.organization_id = v_org and s.code = 'ashbal'
                  and s.programme_level = 1 and s.min_age = 7) then
    raise exception '0185: أشبال does not start at 7, so 0 -> 1 is not the 7th birthday';
  end if;

  raise notice '0185: ladder ok — ages changed by this migration: %', v_changed;
end $$;




do $$
declare v_org uuid;
begin
  select id into v_org from organizations where code = 'alpha-scouts';
  -- A database without this organisation has nothing for the badge rows to belong to. 0185 ran on production, where the
  -- organisation exists and every row was inserted; on a fresh database built only from these files it does not exist,
  -- and raising there stopped the whole local gate at this file — every check after it never ran. 0080 sets the same
  -- precedent: seed what the data needs, and leave a database without it alone.
  if v_org is null then
    raise notice '0185: no alpha-scouts organisation here; skipping the 54 badge rows';
    return;
  end if;

  insert into badges (organization_id, code, name_ar, name_en, requirements, programme_level, source_page,
                      source_ref, review_state, name_source_ar, sort_order)
  select v_org, v.code, v.name_ar, null, v.req, v.level, v.page, v.ref, v.state, v.name_ar, v.ord
  from (values
    ('baraem-01', 'شارة الرسام', $j${"items": ["لكي يتحصل البرعم على شارة الرسام أن يجتاز ما يلي:", "1. يعدد الألوان الأساسية و الألوان الفرعية.", "2. يتقن كيفية عمل تدرج (4 درجات) للألوان الأساسية.", "3. يرسم 5 رسومات مختلفة.", "4. يشارك زملائه في رسم لوحة فنية.", "5. يحافظ على الأدوات الخاصة بالرسم."]}$j$::jsonb, 0::smallint, 7::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص7', 'verified', 'baraem-01', 1::smallint),
    ('baraem-02', 'شارة قارئ القرآن', $j${"items": ["لكي يتحصل البرعم على شارة قارئ القرآن أن يجتاز ما يلي:", "1. يتلو غيباً 10 من قصار السور من القرآن الكريم تلاوة صحيحة.", "2. يقرأ آيات من القرآن الكريم في افتتاح إحدى المناسبات التي يشارك بها أو في طابور الصباح أو الإذاعة بالمدرسة أو رياض الأطفال.", "3. يتعرف القرآن الكريم (عدد سوره، على من نزل؟، مكية...).", "4. يتلو غيبا خمس آيات من القرآن الكريم على قيم."]}$j$::jsonb, 0::smallint, 7::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص7', 'verified', 'baraem-02', 2::smallint),
    ('baraem-03', 'شارة النافع', $j${"items": ["لكي يتحصل البرعم على شارة النافع أن يجتاز ما يلي:", "1. تهوية الأسرة و الفراش الخاص به وترتيبه.", "2. تهوية الحجرة التي يقيم بها وتنظيفها.", "3. يساعد في تنظيف الأثاث مثل (المقابض/خزائن الملابس/...الخ).", "4. يساعد في غسل وتنظيف أواني الطهو والأكل والمحافظة عليها.", "5. يقوم بغسل منديل اليد، فوطة الوجه والمائدة).", "6. تطبق هذه الشارة بمشاركة أولياء الأمور."]}$j$::jsonb, 0::smallint, 8::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص8', 'needs_visual_review', 'baraem-03', 3::smallint),
    ('baraem-04', 'شارة الممثل', $j${"items": ["لكي يتحصل البرعم على شارة الممثل أن يجتاز ما يلي:", "1. يؤدي أحد الأدوار البارزة في تمثيليتين لحفل الفرقة.", "2. يشارك في تمثيل مسرحية مع أعضاء الرباعي أو الفرقة وإعداد الملابس والاكسسوارات اللازمة لها.", "3. يقلد أحد الممثلين.", "4. يذكر أسماء بعض الممثلين وأسماء أعمالهم."]}$j$::jsonb, 0::smallint, 8::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص8', 'verified', 'baraem-04', 4::smallint),
    ('baraem-05', 'شارة الرياضي', $j${"items": ["لكي يتحصل البرعم على شارة الرياضي أن يجتاز ما يلي:", "1. يعرف نبذة مختصرة عن اللعبة التي يحبها أو يمارسها.", "2. يجري مسافة (100) متراً في (25) ثانية.", "3. يعرف مواصفات الزي الرياضي وكيفية ارتدائه.", "4. يجيد بعض التمارين الإحمائية.", "5. يشارك في إحدى الألعاب أو المسابقات الرياضية."]}$j$::jsonb, 0::smallint, 9::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص9', 'verified', 'baraem-05', 5::smallint),
    ('baraem-06', 'شارة الموسيقى', $j${"items": ["لكي يتحصل البرعم على شارة الموسيقى أن يجتاز ما يلي:", "1. يؤدي (5) أناشيد أو أغنية مع اللحن والنغمات الصحيحة.", "2. يدرب أعضاء الرباعي على بعض الأناشيد.", "3. يصف ويشرح إحدى الآلات ويستطيع أن يعزف عليها.", "4. يستطيع غناء نشيد بمصاحبة الموسيقي.", "5. يستطيع إنشاد النشيد الوطني."]}$j$::jsonb, 0::smallint, 9::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص9', 'verified', 'baraem-06', 6::smallint),
    ('baraem-07', 'شارة صديق الشجرة', $j${"items": ["لكي يتحصل البرعم على شارة صديق الشجرة أن يجتاز ما يلي:", "1. يشارك في مشروع زرع الأشجار أو النباتات في بيته.", "2. يحدد أنواع الأشجار الموجودة في البيئة المحيطة به.", "3. يذكر فوائد الشجرة على الإنسان.", "4. يجمع (10) عينات من أوراق الشجر ويعرضها على زملائه."]}$j$::jsonb, 0::smallint, 10::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص10', 'verified', 'baraem-07', 7::smallint),
    ('baraem-08', 'شارة التغذية الصحية', $j${"items": ["لكي يتحصل البرعم على شارة التغذية الصحية أن يجتاز ما يلي:", "1. يشرح (5) أنواع من الخضروات والفاكهة: موسم زراعتها، كيفية تنظيفها.", "2. يعد ويقدم نوعا من السلطة.", "3. يعد بعض الأطباق البسيطة من البيض.", "4. يشرح كيفية المحافظة على الطعام.", "5. يذكر بعض المأكولات غير الصحية التي يتناولها أقراته."]}$j$::jsonb, 0::smallint, 10::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص10', 'verified', 'baraem-08', 8::smallint),
    ('baraem-09', 'شارة الثقافة الرقمية', $j${"items": ["لكي يتحصل البرعم على شارة الثقافة الرقمية أن يجتاز ما يلي:", "1. يتعرف على الأجزاء الخارجية للجهاز.", "2. يتعرف على كيفية تشغيل الجهاز وغلقه.", "3. يستخدم برامج الرسام لرسم (فواكه - خضروات - أشكال).", "4. يستخدم لوحة المفاتيح لكتابة اسمه وبعض الكلمات والجمل القصيرة."]}$j$::jsonb, 0::smallint, 11::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص11', 'verified', 'baraem-09', 9::smallint),
    ('baraem-10', 'شارة الأشغال اليدوية', $j${"items": ["لكي يتحصل البرعم على شارة الأشغال اليدوية أن يجتاز ما يلي:", "1. يقوم بعمل أشكال من الصلصال.", "2. يقوم بملء أشكال بالألوان.", "3. يرسم على الخشب بالقلم الرصاص.", "4. يكون أشكالا من خامات البيئة.", "5. يعرف ماهية الأشياء المستهلكة في المنزل وكيفية الحفاظ عليها."]}$j$::jsonb, 0::smallint, 11::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص11', 'verified', 'baraem-10', 10::smallint),
    ('baraem-11', 'شارة المقتني', $j${"items": ["لكي يتحصل البرعم على شارة المقتني عليه أن يجتاز ما يلي:", "1. يقتني (3) أنواع من أشياء يختارها على أن يرتبها وينظمها مثل طوابع البريد وعملات..إلخ.", "2. يشري مقتنياته عن طريق التبادل مع ثلاثة من هواة المجموعات.", "3. يسجل مصدر وتاريخ حصوله على ما يقتنيه في سجل خاص.", "4. يشارك في معرض المقتنيات الذي تقيمه الفرقة."]}$j$::jsonb, 0::smallint, 12::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص12', 'verified', 'baraem-11', 11::smallint),
    ('baraem-12', 'شارة المتحدث', $j${"items": ["لكي يتحصل البرعم على شارة المتحدث عليه أن يجتاز ما يلي:", "1. يسير جلسة حوار أو ندوة مع زملائه حول أحد الموضوعات لمدة (5) دقائق على الأقل.", "2. يجيد إلقاء كلمة من إختياره.", "3. يجيد قراءة جزء من كتاب أو مجلة أو صحيفة بلغة عربية سليمة.", "4. يحسن التعبير عن موضوع يحدد له، وأن يتحدث باسم فرقته في إحدى المناسبات."]}$j$::jsonb, 0::smallint, 12::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص12', 'needs_visual_review', 'baraem-12', 12::smallint),
    ('baraem-13', 'شارة صديق المجتمع', $j${"items": ["لكي يتحصل البرعم على شارة صديق المجتمع أن يجتاز ما يلي:", "1. يشارك في حملة نظافة داخل حيه.", "2. يحسن إعداد فراشه وتنظيف ملابسه ومسح حذائه،", "3. يشارك مع فرقته في تأدية حملة توعية للنظافة.", "4. يعد سلا للقمامة ووضعها في الأماكن المختلفة."]}$j$::jsonb, 0::smallint, 13::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص13', 'verified', 'baraem-13', 13::smallint),
    ('baraem-14', 'شارة المسعف', $j${"items": ["لكي يتحصل البرعم على شارة المسعف أن يجتاز ما يلي:", "1. يعدد صفات المسعف.", "2. يشرح الضرر الناشئ عن الجرح مع معرفة أنواع الجروح.", "3. يعرف كيفية تنظيف الجروح البسيطة والتعامل مع الكدمات.", "4. يحسن إيقاف «نزيف الأنف».", "5. يحدد محتويات حقيبة الإسعاف."]}$j$::jsonb, 0::smallint, 13::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص13', 'verified', 'baraem-14', 14::smallint),
    ('baraem-15', 'شارة المستكشف', $j${"items": ["لكي يتحصل البرعم على شارة المستكشف عليه أن يجتاز ما يلي:", "1. يشارك في (3) جولات على الأقل لزيارة معالم البيئة التي يعيش فيها.", "2. يشارك مع فرقته في رحلة على الأقل لأماكن التخييم.", "3. يجمع بعض عينات البيئة مثل (ريش طيور - أزهار - أوراق أشجار - أصداف - قواقع ... إلخ).", "4. يذكر الجهات الأصلية والفرعية."]}$j$::jsonb, 0::smallint, 14::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص14', 'verified', 'baraem-15', 15::smallint),
    ('baraem-16', 'شارة المواطنة', $j${"items": ["يقوم بسرد قصة عن تاريخ وطنه. لكي يتحصل البرعم على شارة المواطنة عليه أن يجتاز ما يلي:", "1. يذكر نبذة تاريخية ومعلومات عن بلده (عدد السكان - المساحة...الخ).", "2. يذكر (10) من المحافظات وما تتميز به من معالم دينية وغيرها.", "3. يرسم علم بلاده.", "4. يحفظ مقطعين من النشيد الوطني."]}$j$::jsonb, 0::smallint, 14::smallint, 'دليل  شارات  لمرحلة البراعم.pdf ص14', 'verified', 'baraem-16', 16::smallint),
    ('ashbal-61', 'شارة لاعب الفريق', $j${"items": ["لكي يتحصل الشبل على شارة لاعب الفريق (3) متطلبات مما يلي:", "1. يكون لاعباً مواطناً في فريق أو لعبة جماعية...", "2. يشارك في (3) مباريات على الأقل للعبة التي يمارسها.", "3. يحصل على تزكية من المشرف على فريقه بأنه لاعب مواظب على التدريب.", "4. يعرف قانون اللعبة التي يجيدها.", "5. يتخلى بالأخلاق الرياضية الطيبة."]}$j$::jsonb, 1::smallint, 17::smallint, 'دليل شارات هوايات الأشبال.pdf ص17', 'verified', 'ashbal-61', 61::smallint),
    ('ashbal-63', 'شارة المحافظ على المياه', $j${"items": ["لكي يتحصل الشبل على شارة المحافظ على المياه عليه أن يجتاز ما يلي:", "1. يحفظ (3) آيات عن المياه ورد ذكرها في القرآن الكريم.", "2. يشرح كيفية المحافظة على المياه.", "3. يعرف فائدة المياه بالنسبة (للإنسان / الحيوان / الزراعة).", "4. يذكر المكونات العلمية للماء.", "5. يوضح كيفية عمل وحدات التوليد الهيدروكهربائية؟"]}$j$::jsonb, 1::smallint, 26::smallint, 'دليل شارات هوايات الأشبال.pdf ص26', 'verified', 'ashbal-63', 62::smallint),
    ('ashbal-64', 'شارة المزارع', $j${"items": ["لكي يتحصل الشبل على شارة المزارع (3) متطلبات مما يلي:", "1. يذكر أسماء وأشكال الآلات المستخدمة في الزراعة.", "2. يعد لوحة من الآتي: أربعة محاصيل زراعية ومواسم زراعتها - ثلاث حشرات من الحشرات الضارة بالزرع وكيفية مقاومتها - ريش ثلاثة طيور من أصدقاء الفلاح.", "3. أن يتعرف على الماشية التي يستخدمها الفلاح والطيور المساعدة له في الحقل (أصدقاء الفلاح).", "4. أن يقوم بزراعة نوعين من النباتات على قطعة من القطن."]}$j$::jsonb, 1::smallint, 30::smallint, 'دليل شارات هوايات الأشبال.pdf ص30', 'verified', 'ashbal-64', 63::smallint),
    ('ashbal-65', 'شارة قارئ القرآن', $j${"items": ["لكي يتحصل الشبل على شارة قارئ القرآن (5) متطلبات مما يلي:", "1. يتلو غيباً جزءاً كاملاً من القرآن الكريم تلاوة صحيحة.", "2. يطبق أحكام التجويد التالية: النون الساكنة والتنوين - الميم المشددة.", "3. النون المشددة - أحكام اللام في لفظ الجلالة.", "4. يقرأ آيات من القرآن الكريم في افتتاح إحدى المناسبات التي يشارك بها أو في طابور الصباح أو الإذاعة بالمدرسة.", "5. يشارك في مسابقة لحفظ القرآن الكريم.", "6. يتلو غيباً خمس آيات من القرآن الكريم تؤكد على معاني بنود القانون الكشفي ويفسرها.", "7. يذكر مناسبة نزول ثلاث من قصار السور."]}$j$::jsonb, 1::smallint, 36::smallint, 'دليل شارات هوايات الأشبال.pdf ص36', 'verified', 'ashbal-65', 64::smallint),
    ('ashbal-66', 'شارة هاوي الثقافة المقدسية', $j${"items": ["لكي يتحصل الشبل على شارة هاوي الثقافة المقدسية (4) متطلبات مما يلي:", "1. يحفظ أول 5 آيات من سورة الإسراء ويدرك معانيها.", "2. يعدد مجموعة من الأنبياء الذين زاروا القدس.", "3. يدرك ما يحيط بالقدس من تغييرات تاريخية، وأثر ذلك في حقوق المسلمين والمسيحيين فيها.", "4. يتقن تتبع أبرز معالم مدينة القدس على خارطة القدس.", "5. يعرف الأمم التي تعاقبت على المدينة وأبرز الأحداث التي مرت بها في التاريخ القديم."]}$j$::jsonb, 1::smallint, 43::smallint, 'دليل شارات هوايات الأشبال.pdf ص43', 'verified', 'ashbal-66', 65::smallint),
    ('ashbal-67', 'شارة صديق المرور', $j${"items": ["لكي يتحصل الشبل على شارة صديق المرور (4) متطلبات مما يلي:", "1. يعرف مدلول إشارات المرور.", "2. يعرف (4) لوحات وعلامات مرورية.", "3. يذكر دور شرطي المرور في تنظيم الحركة المرورية في الشارع.", "4. يذكر آداب السير في الشارع.", "5. يرسم لوحة معبرة عن خطر السرعة وعواقبها.", "6. يشارك في أسبوع المرور مع فرقته."]}$j$::jsonb, 1::smallint, 59::smallint, 'دليل شارات هوايات الأشبال.pdf ص59', 'verified', 'ashbal-67', 66::smallint),
    ('ashbal-68', 'شارة العلاقات العامة', $j${"items": ["لكي يتحصل الشبل على شارة العلاقات العامة (4) متطلبات من بينها رقم (5) مما يلي:", "1. يتمسك بالأخلاق الحميدة التي تؤكد العلاقات الطيبة بينه وبين زملائه والآخرين.", "2. يذكر ثلاثاً من الآيات القرآنية أو الأحاديث النبوية التي تتحدث عن حسن المعاملة مع الآخرين.", "3. يعتني بالنظافة ويتبع العادات الصحيحة في كافة تصرفاته.", "4. يساهم مع أعضاء الفرقة في إنجاح أنشطة الفرقة.", "5. يقدم لوالديه هدية من إنتاجه الخاص في عيد ميلادهما."]}$j$::jsonb, 1::smallint, 62::smallint, 'دليل شارات هوايات الأشبال.pdf ص62', 'verified', 'ashbal-68', 67::smallint),
    ('ashbal-69', 'شارة مكافح الفيروسات', $j${"items": ["لكي يتحصل الشبل على شارة مكافح الفيروسات (4) متطلبات مما يلي:", "1. يذكر تعريف مصطلح الفيروس.", "2. يذكر (3) من الفيروسات المختلفة وطرق الوقاية منها.", "3. يحدد (3) من التطعيمات أو الأمصال اللازمة للحماية من الفيروسات.", "4. يعد قائمة بأهم الأماكن الطبية والصحية التي تتعامل مع الفيروسات بالمنطقة المحيطة.", "5. يعد (2) من الرسومات للتوعية بمخاطر الفيروسات."]}$j$::jsonb, 1::smallint, 64::smallint, 'دليل شارات هوايات الأشبال.pdf ص64', 'verified', 'ashbal-69', 68::smallint),
    ('ashbal-70', 'شارة هاوي علوم الفضاء', $j${"items": ["لكي يتحصل الشبل على شارة هاوي علوم الفضاء (6) متطلبات مما يلي:", "1. يشرح الجاذبية الأرضية مستعيناً بمغناطيس.", "2. يشرح مفهوم إنعدام الوزن و يقوم بتقليد رائد الفضاء.", "3. يشاهد فيلماً علمياً عن الفضاء و يعلق عليه.", "4. يشرح الفرق بين النجم و الكوكب.", "5. يحدد الإتجاهات الأصلية بواسطة الشمس.", "6. يشرح الدورة القمرية في الشهر العربي ويرسم شكلاً لها.", "7. يجمع صوراً لـ(10) أقمار صناعية أو مركبات فضائية أو صواريخ."]}$j$::jsonb, 1::smallint, 70::smallint, 'دليل شارات هوايات الأشبال.pdf ص70', 'verified', 'ashbal-70', 69::smallint),
    ('ashbal-71', 'شارة هاوي الثقافة الرقمية', $j${"items": ["لكي يتحصل الشبل على شارة هاوي الثقافة الرقمية (5) متطلبات مما يلي (على أن يكون من ضمنها رقم 5):", "1. يوضح وظيفة كل أجزاء جهاز الكمبيوتر.", "2. يعرف كيفية تشغيل وإغلاق الجهاز.", "3. يستطيع فتح ملف وطريقة تخزينه ويجيد الوصول إلى الملفات وفتحها (برامج الألعاب و الرسم - كتابة.... الخ).", "4. يستعمل برنامج الرسام لرسم أشكال هندسية.", "5. ينشئ ملفاً على الجهاز حول إنجازات السداسي أو الفرقة كتابة ورسماً.", "6. يجيد نقل المعلومات من الوسائط المتعددة (USB-CD-memory card) إلى الحاسب الآلي والعكس."]}$j$::jsonb, 1::smallint, 71::smallint, 'دليل شارات هوايات الأشبال.pdf ص71', 'verified', 'ashbal-71', 70::smallint),
    ('ashbal-72', 'شارة هاوي النماذج البحرية', $j${"items": ["لكي يتحصل الشبل على شارة هاوي النماذج البحرية عليه أن يجتاز ما يلي:", "1. يعد نموذجاً مبسطاً لقارب طوله قدم على الأقل يطفو على الماء.", "2. يعد بالخشب الأركت منظراً بحرياً يعلق على الحائط (قارب - سفينة - صارى - فنار ..... إلخ).", "3. يحتفظ بمجموعة صور لقوارب وعائمات بحرية .... إلخ لا تقل عن عشر صور مع ذكر أسمائها كلما أمكن.", "4. يعد (3) نماذج من أدوات الإنقاذ (البانانا ، عصا الإنقاذ، طوق النجاة ، وحدة عائمة.......)."]}$j$::jsonb, 1::smallint, 74::smallint, 'دليل شارات هوايات الأشبال.pdf ص74', 'verified', 'ashbal-72', 71::smallint),
    ('ashbal-73', 'شارة هاوي الثقافة الجوية', $j${"items": ["لكي يتحصل الشبل على شارة هاوي الثقافة الجوية عليه أن يجتاز ما يلي:", "1. يعرف أنواع الطائرات (شراعية - مروحية- ... إلخ).", "2. يعرف أنواع إشارات المورس الضوئية.", "3. يكتب ورقة عن قصة الطيران."]}$j$::jsonb, 1::smallint, 83::smallint, 'دليل شارات هوايات الأشبال.pdf ص83', 'verified', 'ashbal-73', 72::smallint),
    ('ashbal-74', 'شارة المصمم', $j${"items": ["لكي يتحصل الشبل على شارة المصمم (3) متطلبات مما يلي:", "1. يستخدم بعض برامج الرسم في تكوين لوحة فنية بالكمبيوتر.", "2. يعرف الفرق بين التصميمات المختلفة التي تتم باستخدام تقنية معالجة الصور.", "3. يعرف الفرق بين البرامج المستخدمة في تصميم الجرافيك.", "4. يشرح لقائدة الخطوات العملية لتصميم بدائي على الكمبيوتر."]}$j$::jsonb, 1::smallint, 89::smallint, 'دليل شارات هوايات الأشبال.pdf ص89', 'verified', 'ashbal-74', 73::smallint),
    ('ashbal-75', 'شارة الكهربائى', $j${"items": ["لكي يتحصل الشبل على شارة الكهربائى (4) متطلبات مما يلي:", "1. يتعرف على الأدوات المستخدمة في أعمال الكهرباء وتجميع صور لها.", "2. يتعرف على (3) أنواع من المواسير و(3) أنواع من الأسلاك المستخدمة.", "3. يحدد احتياطات الأمن والسلامة عند عمل التركيبات الكهربائية.", "4. يستطيع قراءة العداد الكهربائي وتسجيل التغييرات لمدة أسبوع.", "5. يعرف بعض المصطلحات المستخدمة في أعمال الكهرباء.", "6. يذكر (3) أنواع من المواد الموصلة إلى الكهرباء و(3) أنواع من المواد العازلة."]}$j$::jsonb, 1::smallint, 102::smallint, 'دليل شارات هوايات الأشبال.pdf ص102', 'verified', 'ashbal-75', 74::smallint),
    ('kashafa-66', 'شارة رامي القوس والسهم', $j${"items": ["لكي يتحصل الكشاف على شارة رامي القوس والسهم 5 متطلبات مما يلي (على أن يكون من ضمنها رقم 6):", "1. يحدد الأجزاء الرئيسية للقوس والسهم.", "2. يذكر نبذة تاريخية عن الرمي بالقوس والسهم وأهميته في الحروب قديماً.", "3. يذكر قواعد الأمان الأساسية للرامي وأدواته وميدان الرماية.", "4. يذكر أنواع السهام المستعملة.", "5. يوضح كيفية تثبيت الوتر في القوس.", "6. يرمى (50) سهماً على هدف ثابت من على بعد (20) متراً لتحقيق (30) نقطة."]}$j$::jsonb, 2::smallint, 14::smallint, 'دليل شارات هوايات الكشافة.pdf ص14', 'verified', 'kashafa-66', 65::smallint),
    ('kashafa-67', 'شارة صياد السمك', $j${"items": ["لكي يتحصل الكشاف على شارة صياد السمك 5 متطلبات مما يلي (على أن يكون من ضمنها رقم 6):", "1. يذكر الفصول التي يكثر بها السمك.", "2. يجيد استخدام الصنارة وتركيب الطعم ومعرفة أنواعه.", "3. يذكر (5) من أنواع السمك الموجودة في البيئة.", "4. يتعرف على الوسائل التي تتبعها دولته في تنمية الثروة السمكية.", "5. يربى بعض أسماك الزينة ومتابعة تطور حياتها وذكر أنواع الغذاء المقدم لها.", "6. يصطاد (2) من أنواع السمك."]}$j$::jsonb, 2::smallint, 16::smallint, 'دليل شارات هوايات الكشافة.pdf ص16', 'verified', 'kashafa-67', 66::smallint),
    ('kashafa-68', 'شارة هاوي الشطرنج', $j${"items": ["لكي يتحصل الكشاف على شارة هاوي الشطرنج 5 متطلبات مما يلي (على أن يكون من ضمنها رقم 3):", "1. يشرح تاريخ بداية اللعبة.", "2. يشرح طريقة نقل القطع أو حركتها.", "3. يفوز مرتبين في مسابقة على مستوى فرقته.", "4. يكون على دراية كاملة بقانون اللعبة.", "5. يشارك في مسابقة على مستوى الفرقة أو المدرسة.", "6. يشرح إحدى الخطط المستخدمة في اللعبة."]}$j$::jsonb, 2::smallint, 21::smallint, 'دليل شارات هوايات الكشافة.pdf ص21', 'verified', 'kashafa-68', 67::smallint),
    ('kashafa-69', 'شارة صديق الأشجار', $j${"items": ["لكي يتحصل الكشاف على شارة صديق الأشجار 5 متطلبات مما يلي (على أن يكون من ضمنها رقم 7):", "1. يشرح أهمية الأشجار العلاجية (الطبية).", "2. يذكر بعض أنواع النباتات العلاجية (الطبية).", "3. يوضح الأهمية الروحية لإحدى ثمار الأشجار (مثل التمور، الزيتون ... إلخ).", "4. يذكر الآيات والأحاديث النبوية الشريفة التي تذكر فوائد الأشجار (النخيل، الزيتون، التين، الرمان... إلخ).", "5. يشرح 3 من طرق إكثار الأشجار.", "6. يشرح أهمية الأشجار في الحفاظ على البيئة.", "7. يشارك في مشروع زرع الأشجار في بيئته (زرع 10 شجيرات)."]}$j$::jsonb, 2::smallint, 25::smallint, 'دليل شارات هوايات الكشافة.pdf ص25', 'verified', 'kashafa-69', 68::smallint),
    ('kashafa-70', 'شارة صديق الطبيعة', $j${"items": ["لكي يتحصل الكشاف على شارة صديق الطبيعة أن يجتاز ما يلي:", "1. يعد سجلاً لفصلين من فصول السنة مبيّناً بالتواريخ أوقات رؤيته لثلاثة مما يأتي: (نوعين من الطيور أو من الحيوانات أو من الأزهار أو من الحشرات أو من الفراشات أو من الديدان، ويوضح ذلك بالرسم بالقلم) مع حفظ عينات لما يستطيع جمعه منها.", "2. يشرح 5 أضرار للتدخين وتأثيره في البيئة والإنسان.", "3. يوضح أسباب تلوث التربة وتأثير ذلك على النباتات وما يجب اتخاذه.", "4. يوضح ثلاثة من الأخطار التي تهدد حياة طيور وأسماك وحيوانات البيئة و3 طرق لتفاديها.", "5. يشارك بأحد المشروعات البيئية، (التشجير/ التطهير/ نظافة الشواطئ/ نظافة مجرى مائي/ ردم بركة إلخ).", "6. يقدم ورقة عمل في أحد الموضوعات التالية: الزهور البرية/ حياة الطيور/ التلوث البيئي/ الفراشات والحشرات/ الأحياء المائية/ الحيوانات البرية/ الحشائش/ الصخور والحفريات/ مظاهر الحياة على شواطئ البحر والبحيرات."]}$j$::jsonb, 2::smallint, 26::smallint, 'دليل شارات هوايات الكشافة.pdf ص26', 'verified', 'kashafa-70', 69::smallint),
    ('kashafa-71', 'شارة المحافظ على الطاقة', $j${"items": ["لكي يتحصل الكشاف على شارة المحافظ على الطاقة 5 متطلبات مما يلي:", "1. يعرف معنى الطاقة ومصادرها.", "2. يعرف الطاقة المائية واستخداماتها.", "3. يجمع (3) صور وفيديو من أنواع مصادر الطاقة.", "4. يشرح فكرة السخان الشمسي.", "5. يعرف (5) من الوسائل المختلفة للحصول على الطاقة.", "6. يوقد ناراً مستخدماً الطاقة الشمسية.", "7. يزور إحدى محطات توليد الطاقة ويكتب تقريراً عنها."]}$j$::jsonb, 2::smallint, 27::smallint, 'دليل شارات هوايات الكشافة.pdf ص27', 'verified', 'kashafa-71', 70::smallint),
    ('kashafa-72', 'شارة المحافظ على المياه', $j${"items": ["لكي يتحصل الكشاف على شارة المحافظ على المياه 5 متطلبات مما يلي:", "1. يحفظ (3) آيات عن المياه ورد ذكرها في القرآن الكريم.", "2. يعرف مصادر المياه في بلده وطرق المحافظة عليها (الآبار/ الأمطار/...إلخ).", "3. يعرف طرق الري الزراعي الموفرة للمياه.", "4. يشارك في زيارة لإحدى محطات إنتاج المياه (الجوفية/ التحلية... إلخ).", "5. يشرح الدورة الكاملة للماء في الطبيعة.", "6. يعرف المكونات الأساسية للمياه والنسبة الصحية للكلور المسموح بها في مياه الشرب وفوائدها."]}$j$::jsonb, 2::smallint, 28::smallint, 'دليل شارات هوايات الكشافة.pdf ص28', 'verified', 'kashafa-72', 71::smallint),
    ('kashafa-73', 'شارة مربي الحيوانات', $j${"items": ["لكي يتحصل الكشاف على شارة مربي الحيوانات أن يجتاز ما يلي:", "1. يقوم بتربية أحد الحيوانات الأليفة لمدة أربعة أشهر مع إعطاء دليل على ذلك.", "2. يقرأ بحثاً، أو مقالاً أو كتاباً أو وثيقة أو قصة أو يشاهد فيما عن تربية الحيوانات.", "3. يصوّر مقطع فيديو للحيوان الذي يربيه.", "4. يساعد أحد أصدقائه (في الفرقة أو خارجها) في تربية الحيوانات.", "5. يشرح وجه الشبه بين الحيوان الذي يربيه وأحد الحيوانات الأخرى والأنواع المختلفة للحيوان الذي يربيه."]}$j$::jsonb, 2::smallint, 30::smallint, 'دليل شارات هوايات الكشافة.pdf ص30', 'verified', 'kashafa-73', 72::smallint),
    ('kashafa-74', 'شارة هاوي الثقافة العامة', $j${"items": ["لكي يتحصل الكشاف على شارة هاوي الثقافة العامة 5 متطلبات مما يلي (على أن يكون من ضمنها رقم 3):", "1. يقرأ (6) كتب في موضوعات مختلفة (علمية - أدبية - فنية...إلخ) على أن يستطيع كتابة ملخصين لكتابين يصلحان للنشر.", "2. يذكر بعض المشروعات العامة في وطنه مدعوما بما يذكره بالإحصاءات والخطوط البيانية ويقوم بزيارتها وتقديم تقرير عن مشروع مدعم بالصور.", "3. يستطيع التحدث عن ثروات وطنه، وطريقة استغلالها وفائدتها لنمو المجتمع المحلي.", "4. يتابع تطورات وقضايا الساعة ويناقش فيها ويكتب موضوعا عنها.", "5. يشرح بعض المفاهيم المتداولة مثل ( النظام العالمي الجديد - العولمة - ثورة الاتصالات - ........إلخ).", "6. يشارك في أحد المشاريع العلمية في دولته أو أي دولة أخرى ويقوم بالاشتراك بأحد نوادي هواة التعارف الدولية.", "7. يذكر أسماء ثلاث أقدم جامعات إسلامية واثنتين من الجامعات الدينية الأخرى في العالم ويكتب تقريرا عن واحدة منها."]}$j$::jsonb, 2::smallint, 48::smallint, 'دليل شارات هوايات الكشافة.pdf ص48', 'verified', 'kashafa-74', 73::smallint),
    ('kashafa-75', 'شارة الرحالة', $j${"items": ["لكي يتحصل الكشاف على شارة الرحالة 5 متطلبات مما يلي (على أن يكون من ضمنها رقم 4):", "1. يحدد الاتجاهات بأكثر من طريقة ووسيلة.", "2. يوضح عمليا طريقة ترتيب وحمل معدات الخلاء.", "3. يشارك في رحلتين خلوتين يقطع فيهما (10 كلم).", "4. يرفق خريطة خطة سيره لمكان التخييم مستخدماً البوصلة وأهم معالم الطريق.", "5. ينظم معرضاً في ركن طبيعته يشمل المقتنيات والأشياء التي جمعها من البيئة التي سار فيها أثناء الرحلة.", "6. يسرد لأفراد فرقته سيرة أحد الرحالة العرب."]}$j$::jsonb, 2::smallint, 53::smallint, 'دليل شارات هوايات الكشافة.pdf ص53', 'verified', 'kashafa-75', 74::smallint),
    ('kashafa-76', 'شارة هاوي أعمال ريادة', $j${"items": ["لكي يتحصل الكشاف على شارة هاوي أعمال ريادة أن يجتاز ما يلي:", "1. يوضح الفرق بين أنواع الحبال واستخدام كل نوع.", "2. يوضح الفرق بين العقدة والربطة والدورة.", "3. يدرب طليعته على كيفية استخدام الحبال لـ (3) عقد وربطتين ودورة مع ذكر استخدام كل منها.", "4. يعد لوحة عليها (6) من العقد والدورات والربطات مع بيان استخداماتها.", "5. يوضح النماذج المختلفة لأعمال الريادة (برج - كبري - بوابة ... إلخ).", "6. يتعاون مع زملائه في عمل الركن الخلوي للطبيعة.", "7. يشارك في إقامة بوابة كشفية لفرقته."]}$j$::jsonb, 2::smallint, 61::smallint, 'دليل شارات هوايات الكشافة.pdf ص61', 'verified', 'kashafa-76', 75::smallint),
    ('kashafa-77', 'شارة صديق المرور', $j${"items": ["لكي يتحصل الكشاف على شارة صديق المرور أن يجتاز ما يلي:", "1. يذكر طريقة احتساب المسافة الفاصلة في السرعة بين سيارتين.", "2. يعرف (10) من علامات وإشارات المرور.", "3. يعرف السرعة القصوى داخل المدن.", "4. يعرف أدوات الأمن والسلامة داخل وسائل النقل.", "5. يذكر الطرق السريعة داخل مدينته.", "6. يشارك في أسبوع المرور مع فرقته."]}$j$::jsonb, 2::smallint, 68::smallint, 'دليل شارات هوايات الكشافة.pdf ص68', 'verified', 'kashafa-77', 76::smallint),
    ('kashafa-78', 'شارة دارس الثروات الطبيعية', $j${"items": ["لكي يتحصل الكشاف على شارة دارس الثروات الطبيعية 7 متطلبات مما يلي:", "1. يرسم خريطة وطنه ويوضح عليها أماكن ثروات باطن الأرض.", "2. يوضح أسباب وجود شعلات في نهاية مداخن حقول النفط.", "3. يذكر المواد التي تستخلص من النفط.", "4. يذكر الطرق التي ينقل بها النفط الخام من مكانه إلى أماكن تكريره واستهلاكه.", "5. يكتب خطوات استخراج ثروات باطن الأرض.", "6. يذكر طرق التنقيب عن النفط والغاز الطبيعي والمعادن وأهم استخداماتها.", "7. يذكر القيمة الاقتصادية لمنتجات النفط و/أو المعادن في بلاده.", "8. يدون تقريراً يتضمن: كمية ما ينتج و ما يستهلك من النفط والمعادن الطبيعية / احتياطي كل من النفط والغاز الطبيعي في بلاده / وسائل نقل النفط من الحقل الى مناطق تكريره وتصديره."]}$j$::jsonb, 2::smallint, 78::smallint, 'دليل شارات هوايات الكشافة.pdf ص78', 'needs_visual_review', 'kashafa-78', 77::smallint),
    ('kashafa-79', 'شارة مصمم مواقع إنترنت', $j${"items": ["لكي يتحصل الكشاف على شارة مصمم مواقع إنترنت 5 متطلبات مما يلي (على أن يكون من ضمنها رقم 3):", "1. يذكر 3 برامج لتصميم المواقع ويشرح كيفية استخدام كل واحد منها.", "2. يذكر المصطلحات الخاصة بتصميم المواقع ويشرح معناها.", "3. يصمم 3 صفحات لموقع كشفي أو شخصي أو لطبيعته.", "4. يصمم صفحة لفرقته على موقع تفاعلي.", "5. يقوم بتحميل موقعه على أحد المواقع المجانية.", "6. يتقن عملية تخزين المعلومات ورفعها على الموقع الخاص به."]}$j$::jsonb, 2::smallint, 81::smallint, 'دليل شارات هوايات الكشافة.pdf ص81', 'verified', 'kashafa-79', 78::smallint),
    ('kashafa-80', 'شارة هاوي إنتاج الأفلام', $j${"items": ["لكي يتحصل الكشاف على شارة هاوي إنتاج الأفلام 5 متطلبات مما يلي:", "1. يشارك في إنتاج فيلم صغير لا يتعدى الـ 5 دقائق مستخدما صورا وموسيقى وكلمات.", "2. يشرح المكونات الرئيسية للكاميرا الرقمية و الفيديو.", "3. يشرح أجزاء أحد أفلام الكرتون المشهورة.", "4. يشرح عناصر تصوير الفيديو: (السيناريو - حركة وكادر الكامير - الإضاءة - العدسات... إلخ).", "5. يكتب سيناريو وحوار فيلم صغير لمدة لا تزيد على 5 دقائق.", "6. يكتب مساراً خاصاً بالفيلم على شكل مشاهد."]}$j$::jsonb, 2::smallint, 85::smallint, 'دليل شارات هوايات الكشافة.pdf ص85', 'verified', 'kashafa-80', 79::smallint),
    ('kashafa-81', 'شارة هاوي مِهَن بحرية', $j${"items": ["لكي يتحصل الكشاف على شارة هاوي مهن بحرية يجتاز (5) متطلبات مما يلي على أن يكون رقم (5) من ضمنها:", "1. يذكر أجزاء محرك ميكانيكي يركب خارج الفلايك مع الصيانة وكيفية تركيبه على الفلايك.", "2. يوضح كيفية تشغيل المحرك والسير به والأسباب العلمية التي تؤدى إلى دفع القارب للأمام وللخلف.", "3. يعرف طرق شق الأخشاب وتجهيزها وسمد ثغرة في قارب وتحديد التلف وطرق الإصلاح وكذلك المجداف والدفة.", "4. يعرف الحياكة بالمخرار والمبير مع عمل عروة ورڤعة وإصلاح غطاء من القماش للقارب.", "5. يجيد العقد البحرية وعمل تكاية من الحبال.", "6. يجيد إعداد سطح للدهان عن طريق الرشم وإعداد وسحب المعجون والصنفرة واستخدام الفرش وصيانتها بعد الاستعمال.", "7. يعرف طريقة دهان البوية وممارسة ذلك بالنسبة للأجزاء الداخلية للقارب والمجاديف والدفة والصاري."]}$j$::jsonb, 2::smallint, 92::smallint, 'دليل شارات هوايات الكشافة.pdf ص92', 'verified', 'kashafa-81', 80::smallint),
    ('kashafa-82', 'شارة المنزلق على الماء', $j${"items": ["لكي يتحصل الكشاف على شارة المنزلق على الماء أن يجتاز ما يلي:", "1. يجيد السباحة لمسافة 200 متر على الأقل.", "2. يعرف كيفية ارتداء الزحافات في الماء.", "3. يحفظ اتزانه على لوحة الأنزلاق.", "4. ينزلق خلف لنش مسافة كيلو متر واحد على الأقل."]}$j$::jsonb, 2::smallint, 93::smallint, 'دليل شارات هوايات الكشافة.pdf ص93', 'verified', 'kashafa-82', 81::smallint),
    ('kashafa-83', 'شارة الغواص', $j${"items": ["لكي يتحصل الكشاف على شارة الغواص أن يجتاز ما يلي:", "1. يجيد تجهيز الكشاف طبياً لعملية الغطس تحت الماء وإجراء الكشف المبدئي له.", "2. يحصل على شارة سباح.", "3. يحصل على شارة منقذ.", "4. يتمزن على الغوص تحت الماء في عمق مناسب.", "5. يشرح الملابس وأجهزة الغوص مع مساعدة فرد أو مجموعة وهي ترتدي الملابس والأجهزة."]}$j$::jsonb, 2::smallint, 94::smallint, 'دليل شارات هوايات الكشافة.pdf ص94', 'verified', 'kashafa-83', 82::smallint),
    ('kashafa-84', 'شارة الرسام', $j${"items": ["لكي يتحصل الكشاف على شارة الرسام أن يجتاز ما يلي:", "1. يجيد الرسم باستعمال القلم والفرشاة والألوان مع مراعاة النسب الصحيحة للأشياء.", "2. يذكر (3) من أشهر الرسامين العرب وبعض أعمالهم.", "3. يجيد المجموعات التالية: الرسم والتلوين على الزجاج والقماش / الزخرفة وعمل نماذج لبعض الأوراق لتزيين الحوائط / الحفر على الخشب والصابون.", "4. يتقن تركيب الألوان.", "5. يزين نادي فرقته مستخدماً خامات البيئة.", "6. يذكر سيرة ذاتية لأحد الفنانين المعاصرين."]}$j$::jsonb, 2::smallint, 110::smallint, 'دليل شارات هوايات الكشافة.pdf ص110', 'verified', 'kashafa-84', 83::smallint),
    ('kashafa-85', 'شارة مصمم الجرافيك', $j${"items": ["لكي يتحصل الكشاف على شارة مصمم الجرافيك أن يجتاز ما يلي:", "1. يصمم إحدى البطاقات الخاصة بدعوة للأنشطة أو التهنئة.", "2. يصمم نشرة عن فرقته الكشفية.", "3. يعالج إحدى الصور باستخدام برامج التصميم بحيث يغير في شكلها.", "4. يصمم رمزا لفرقته باستخدام أحد برامج التصميم.", "5. يذكر أهم برامج التصميم."]}$j$::jsonb, 2::smallint, 111::smallint, 'دليل شارات هوايات الكشافة.pdf ص111', 'verified', 'kashafa-85', 84::smallint),
    ('kashafa-86', 'شارة الموسيقى', $j${"items": ["لكي يتحصل الكشاف على شارة الموسيقى أن يجتاز ما يلي:", "1. يعرف نبذة عن تاريخ الموسيقى.", "2. يذكر بعض الموسيقيين العرب.", "3. يذكر أنواع الآلات الموسيقية مع شرح إحداها.", "4. يجيد العزف على إحدى الآلات.", "5. يعمل آلة موسيقية من المواد المتوفرة في بيئته."]}$j$::jsonb, 2::smallint, 115::smallint, 'دليل شارات هوايات الكشافة.pdf ص115', 'verified', 'kashafa-86', 85::smallint),
    ('kashafa-87', 'شارة هاوي الأشغال الفنية', $j${"items": ["لكي يتحصل الكشاف على شارة هاوي الأشغال الفنية 7 متطلبات مما يلي:", "1. يشارك في ورشة عمل فنية.", "2. يعرف تركيب الألوان وتكوين ألوان أخرى جديدة.", "3. يعرف كيفية تكبير وتصغير الرسومات.", "4. يمارس الرسم والحرق على الخشب.", "5. يعرف كيفية الرسم على الزجاج وتنسيق الألوان.", "6. يستخدم خامات البيئة في عمل لوحات فنية.", "7. يذكر كيفية الاستفادة من الأشياء المستهلكة في المنزل في أعمال فنية.", "8. ينتج أشكالا فنية (عجينة السيراميك....)."]}$j$::jsonb, 2::smallint, 116::smallint, 'دليل شارات هوايات الكشافة.pdf ص116', 'needs_visual_review', 'kashafa-87', 86::smallint),
    ('kashafa-88', 'شارة هاوي الأشغال اليدوية', $j${"items": ["لكي يتحصل الكشاف على شارة هاوي الاشغال اليدوية يجتاز المتطلبات التالية:", "1. يذكر بعض الخامات المستخدمة في الأشغال اليدوية ومصادرها وكيفية إعدادها.", "2. يذكر (3) أنواع من الخشب المتوفر في بيئته ويحدد بعض الأغراض التي تستخدم فيها.", "3. يصنع نماذج لمقاعد وأوتاد من خامات البيئة.", "4. يجيد صب القوالب (الأواني الفخارية - نماذج بالطين أوالبلاستيك).", "5. يشارك في (2) من ورش عمل فنية."]}$j$::jsonb, 2::smallint, 128::smallint, 'دليل شارات هوايات الكشافة.pdf ص128', 'verified', 'kashafa-88', 87::smallint),
    ('motaqadem-90', 'شارة الرامي', $j${"items": ["لكي يتحصل الكشاف المتقدم على شارة الرامي أن يجتاز ما يلي:", "1. يشارك في إعداد ميدان الرمي مراعيا قواعد السلامة.", "2. يوضح كيفية تثبيت الوتر.", "3. يجيد الرمي بالقوس والسهم.", "4. يذكر أنواع السهام المستعملة.", "5. يشارك في إحدى المسابقات ويحصل على نتائج جيدة."]}$j$::jsonb, 3::smallint, 11::smallint, 'دليل شارات هوايات المتقدم.pdf ص11', 'verified', 'motaqadem-90', 90::smallint)
  ) as v(code, name_ar, req, level, page, ref, state, raw_name, ord)
  where not exists (
    select 1 from badges b where b.organization_id = v_org and b.code = v.code
  );

  -- ---------------------------------------------------------------- proof
  -- The counts this migration claims, asserted rather than reported, so a partial apply fails here instead of
  -- leaving the catalogue quietly short.
  declare
    v_baraem int; v_ashbal int; v_kashafa int; v_motaqadem int; v_ver int; v_flag int;
  begin
    select count(*) filter (where programme_level = 0),
           count(*) filter (where code like 'ashbal-%'),
           count(*) filter (where code like 'kashafa-%'),
           count(*) filter (where code like 'motaqadem-%'),
           count(*) filter (where review_state = 'verified'),
           count(*) filter (where review_state = 'needs_visual_review')
      into v_baraem, v_ashbal, v_kashafa, v_motaqadem, v_ver, v_flag
      from badges where organization_id = v_org;

    if v_baraem <> 16 then
      raise exception '0185: expected 16 Cubs badges, found %', v_baraem;
    end if;
    if v_ashbal <> 74 then
      raise exception '0185: expected 74 أشبال rows (60 existing + 14 new), found %', v_ashbal;
    end if;
    if v_kashafa <> 87 then
      raise exception '0185: expected 87 كشافة rows (64 existing + 23 new), found %', v_kashafa;
    end if;
    if v_motaqadem <> 90 then
      raise exception '0185: expected 90 متقدم rows (89 existing + 1 new), found %', v_motaqadem;
    end if;
    if exists (select 1 from badges where organization_id = v_org
                and code in ('baraem-03','baraem-12','kashafa-78','kashafa-87')
                and review_state = 'verified') then
      raise exception '0185: a page that does not settle its wording was loaded as verified';
    end if;

    raise notice '0185 part 2: براعم %, أشبال %, كشافة %, متقدم % — verified %, needs_visual_review %',
      v_baraem, v_ashbal, v_kashafa, v_motaqadem, v_ver, v_flag;
  end;
end $$;

commit;
