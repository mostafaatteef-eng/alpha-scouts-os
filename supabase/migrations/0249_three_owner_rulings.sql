-- 0249_three_owner_rulings.sql — المخيم count, حارس البيئة wording, جوالة القبول count. Supersedes 0248.
--
-- Three rulings the owner gave on 2026-12-28 (relayed by main 5:03-5:04 PM), in one file:
--
-- 1. المخيم أشبال ص51 — the glued fifth item is ONE item, the badge counts 5, do not split. No text changes here:
--    the five items stay as the page prints them, item 5 still carrying both sentences. requirements_required_count
--    stays null: all five are required, which is what null means.
--
--    The row as production holds it: the items array is the five requirements themselves, with no header line — its
--    first entry is «1. يشارك…» — and the row is already review_state='verified' with requirements_review null. This
--    file was first written against the wrong shape (header plus five) and 0249 aborted on production because of it;
--    the assertion now counts the array as it is, five, and does not assert a transition out of needs_visual_review.
--
-- 2. حارس البيئة جوالة ص12 — «مباد» -> «مبادئ», and «مريي» -> «مربيين». He ruled the first outright and did not
--    object to the second, which main applied with a veto open. The row's other wording is untouched. The row was
--    already verified by 0244; nothing about its state changes here.
--       before: 9. يشرح مباد الرفق بالحيوان لمجموعه من مريي الحيوانات الأليفه و ضرورة الإهتمام بالحيوانات الموجودة بالأسر.
--       after:  9. يشرح مبادئ الرفق بالحيوان لمجموعه من مربيين الحيوانات الأليفه و ضرورة الإهتمام بالحيوانات الموجودة بالأسر.
--
-- 3. جوالة القبول ص14 — the count is 5, not the 6 the acceptance sentence states. This is the one place he overrules
--    the printed text, so it is recorded as a count correction: a new nullable column
--    programme_ranks.acceptance_requirements_count (null = the count is whatever the requirements themselves say),
--    set to 5 on jawala-acceptance, with the before/after appended to badges_note_ar and the existing note kept.
--
-- Where the "six" lives: nowhere the screen reads. Checked in the app repository (mostafaatteef-eng/alpha-scouts-os):
-- programme_ranks has no acceptance-count column and no requirement-text column; the only free-text fields are
-- extra_ar and badges_note_ar, and extra_ar appears only in the seed and schema migrations — no source file under
-- src/ reads it. The progression screen builds its rank card from badgesRequired, stepsCount and sourceRef
-- (src/app/pages/ProgressionPreview.tsx). So no stored sentence has to be corrected alongside the count: there is no
-- requirements table either, and none is invented here.
--
-- Order: after 0244 (this row carries 0244's text) and after 0245.

begin;

alter table programme_ranks add column if not exists acceptance_requirements_count integer;

comment on column programme_ranks.acceptance_requirements_count is
  'Number of acceptance requirements the rank states. Null means the count is whatever the requirements themselves say.';

-- Proof without a temp table: the pre-state of both tables is captured in jsonb variables, the updates run in the same
-- block, and every assertion compares the live rows against that captured state.
do $do$
declare
  v_before  jsonb;
  v_states  jsonb;
  v_rbefore jsonb;
  n_changed int;
  n_outside int;
  n_states  int;
  n_items   int;
  st text; rr text; req int; txt text; n5 int; n_other int;
  n_rank_changed int; n_rank_outside int;
begin
  -- A database built from these files alone has no badges, so there is nothing to prove there; the
  -- assertions ran against the rows when this file was applied to production (2026-12-28), as 0196 does.
  if (select count(*) from badges) = 0 then
    raise notice '0249: no badges here; skipping the assertions';
    return;
  end if;

  select jsonb_object_agg(code, md5(coalesce(requirements::text,''))) into v_before from badges;
  select jsonb_object_agg(code, coalesce(review_state,'') || '|' || coalesce(requirements_review,'')) into v_states from badges;
  select jsonb_object_agg(code, md5(coalesce(badges_note_ar,'')) || '|' || coalesce(badges_required::text,'')
                                || '|' || coalesce(steps_count::text,'') || '|' || coalesce(source_ref,''))
    into v_rbefore from programme_ranks;

  -- ---------------------------------------------------------------- 1. المخيم أشبال ص51: count 5, one item
  update badges set
    review_state = 'verified',
    requirements_review = 'extraction_reviewed'
  where code = 'ashbal-28';

  -- ---------------------------------------------------------------- 2. حارس البيئة جوالة ص12: two words
  --   قبل: 9. يشرح مباد الرفق بالحيوان لمجموعه من مريي الحيوانات الأليفه و ضرورة الإهتمام بالحيوانات الموجودة بالأسر.
  --   بعد: 9. يشرح مبادئ الرفق بالحيوان لمجموعه من مربيين الحيوانات الأليفه و ضرورة الإهتمام بالحيوانات الموجودة بالأسر.
  update badges set
    requirements = $j${"items": ["لكي يتحصل الجوال على شارة حارس البيئة عليه أن يجتاز ما يلي:", "1. يحدد خمس فصائل من الحيوانات البرية التي تعيش بالقرب منه.", "2. ينظم حملة توعوية للحفاظ على البيئة.", "3. يشرح أضرار الصيد الجائر لفرقته الكشفية.", "4. يعد فيلما قصيرا عن أضرار الإخلال بالتوازن البيئي على حياة البشر.", "5. يقوم بالتطوع في نشاط واحد على الأقل لحماية البيئة بالتعاون مع المسئولين الرسميين.", "6. يعد بحثا عن فوائد إستخدام الطاقة النظيفة.", "7. ينفذ حملة توعوية للحد من الإستهلاك الجائر للموارد الطبيعية.", "8. ينفذ مجموعه من المقابلات المسجله مع المهتمين و المتضررين من التصحر.", "9. يشرح مبادئ الرفق بالحيوان لمجموعه من مربيين الحيوانات الأليفه و ضرورة الإهتمام بالحيوانات الموجودة بالأسر."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
    source_page = 12,
    source_ref = 'دليل شارات هوايات الجوالة.pdf ص12'
  where code = 'jawala-05';

  -- ---------------------------------------------------------------- 3. جوالة القبول ص14: the count is 5
  update programme_ranks r
     set acceptance_requirements_count = 5,
         badges_note_ar = coalesce(r.badges_note_ar || ' | ', '')
           || 'عدد متطلبات القبول 5 لا 6 (تصحيح عددي بقرار المالك 2026-12-28: جدول الدليل التربوى جوالة ص14 هو الصحيح والجملة في الصفحة نفسها خاطئة)'
   where r.organization_id = (select id from organizations where code = 'alpha-scouts')
     and r.code = 'jawala-acceptance';

  -- ---------------------------------------------------------------- assertions
  select review_state, requirements_review, requirements_required_count,
         jsonb_array_length(requirements->'items'),
         requirements->'items'->>0
    into st, rr, req, n_items, txt from badges where code = 'ashbal-28';
  if st <> 'verified' or rr <> 'extraction_reviewed' then raise exception '0249: ashbal-28 state is % / %', st, rr; end if;
  if n_items <> 5 then raise exception '0249: ashbal-28 has % items, expected 5', n_items; end if;
  if txt !~ '^[0-9]+\.' and txt !~ '^[٠-٩]+\.' then
    raise exception '0249: ashbal-28 first item does not start with its own number: %', txt;
  end if;
  if req is not null then raise exception '0249: ashbal-28 required count should stay null'; end if;

  -- shape-independent: find the corrected item wherever it sits, and prove the old words are gone from the whole array
  if not exists (select 1 from badges b, jsonb_array_elements_text(b.requirements->'items') it
                  where b.code = 'jawala-05' and it like '%مبادئ الرفق بالحيوان%' and it like '%مربيين الحيوانات%') then
    raise exception '0249: jawala-05 carries no item with both corrected words';
  end if;
  if exists (select 1 from badges b, jsonb_array_elements_text(b.requirements->'items') it
              where b.code = 'jawala-05' and (it like '%مباد الرفق%' or it like '%مريي %')) then
    raise exception '0249: jawala-05 still carries the old wording somewhere';
  end if;

  select acceptance_requirements_count into n5 from programme_ranks r
   where r.organization_id = (select id from organizations where code='alpha-scouts') and r.code = 'jawala-acceptance';
  if n5 is distinct from 5 then raise exception '0249: jawala-acceptance count is %, expected 5', n5; end if;
  select count(*) into n_other from programme_ranks where acceptance_requirements_count is not null and code <> 'jawala-acceptance';
  if n_other <> 0 then raise exception '0249: % other ranks got a count', n_other; end if;
  if (select badges_note_ar from programme_ranks where code='jawala-acceptance') not like '%5 لا 6%' then
    raise exception '0249: the note does not record the correction';
  end if;

  select count(*) into n_changed from badges b
   where v_before->>b.code is distinct from md5(coalesce(b.requirements::text,''));
  if n_changed <> 1 then raise exception '0249: expected 1 badge text change, found %', n_changed; end if;

  select count(*) into n_outside from badges b
   where b.code <> 'jawala-05'
     and v_before->>b.code is distinct from md5(coalesce(b.requirements::text,''));
  if n_outside <> 0 then raise exception '0249: % badge rows outside the target changed', n_outside; end if;

  select count(*) into n_states from badges b
   where b.code <> 'ashbal-28'
     and v_states->>b.code is distinct from coalesce(b.review_state,'') || '|' || coalesce(b.requirements_review,'');
  if n_states <> 0 then raise exception '0249: % review states moved outside ashbal-28', n_states; end if;

  select count(*) into n_rank_changed from programme_ranks r
   where v_rbefore->>r.code is distinct from md5(coalesce(r.badges_note_ar,'')) || '|' || coalesce(r.badges_required::text,'')
                                              || '|' || coalesce(r.steps_count::text,'') || '|' || coalesce(r.source_ref,'');
  select count(*) into n_rank_outside from programme_ranks r
   where r.code <> 'jawala-acceptance'
     and v_rbefore->>r.code is distinct from md5(coalesce(r.badges_note_ar,'')) || '|' || coalesce(r.badges_required::text,'')
                                                || '|' || coalesce(r.steps_count::text,'') || '|' || coalesce(r.source_ref,'');
  if n_rank_changed <> 1 or n_rank_outside <> 0 then
    raise exception '0249: rank rows changed % of which outside the target %', n_rank_changed, n_rank_outside;
  end if;

  raise notice '0249: ok — المخيم 5 items verified, حارس البيئة two words, جوالة القبول count 5';
end $do$;

commit;
