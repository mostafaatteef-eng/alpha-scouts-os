-- 0247_ashbal_65_choose_five_of_eight.sql — a badge that asks for five of its eight requirements.
--
-- Owner's ruling, relayed by main 2026-12-28 5:02 PM: «اختر خمسة من ثمانية». So all eight items stay on the badge,
-- exactly as the page prints them, and the badge carries a required count of 5. Nothing is deleted to make the
-- count fit.
--
-- The page: «دليل شارات هوايات الأشبال.pdf» ص36. Header «لكي يتحصل الشبل على شارة قارئ القرآن عليه أن يجتاز (5)
-- متطلبات مما يلي:» followed by eight numbered lines, where lines 3 and 4 are the detail of line 2's «أحكام التجويد
-- التالية». They are printed with their own numbers, so all eight are carried as separate items, which is what the
-- choose-5 reading needs.
--
-- Typographic note: lines 3 and 4 print with a leading hyphen after the number («3. - النون الساكنة...»). That leading
-- dash is dropped here as list punctuation; the dashes between the terms are kept. No word changes.
--
-- The column: badges has no field for "how many of these items are required", so this migration adds one, nullable,
-- and uses it on this row only:
--     requirements_required_count integer   null = every item is required (every other badge in the system)
-- The add is guarded with if not exists, so it is a no-op if the queue adds the column first.
--
-- review_state: ashbal-65 has been needs_visual_review since 0198 because the count could not be read off the page.
-- The owner has now settled the count and the page's eight items were read by eye, so the row becomes verified with
-- requirements_review='extraction_reviewed'. No other row changes.

begin;

alter table badges add column if not exists requirements_required_count integer;

comment on column badges.requirements_required_count is
  'How many of requirements.items must be completed. Null means all items are required.';

update badges set
  requirements = $j${"items": ["لكي يتحصل الشبل على شارة قارئ القرآن عليه أن يجتاز (5) متطلبات مما يلي:", "1. يتلو غيباً جزءاً كاملاً من القرآن الكريم تلاوة صحيحة.", "2. يطبق أحكام التجويد التالية:", "3. النون الساكنة والتنوين - الميم المشددة.", "4. النون المشددة - أحكام اللام في لفظ الجلالة.", "5. يقرأ آيات من القرآن الكريم في افتتاح إحدى المناسبات التي يشارك بها أو في طابور الصباح أو الإذاعة بالمدرسة.", "6. يشارك في مسابقة لحفظ القرآن الكريم.", "7. يتلو غيباً خمس آيات من القرآن الكريم تؤكد على معاني بنود القانون الكشفي ويفسرها.", "8. يذكر مناسبة نزول ثلاث من قصار السور."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 36,
  source_ref = 'دليل شارات هوايات الأشبال.pdf ص36',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed',
  requirements_required_count = 5
where code = 'ashbal-65';

do $$
declare n_items int; n_req int; st text; n_other int;
begin
  -- Same convention as 0196: a database built from these files alone has no badges to check.
  if not exists (select 1 from badges where code = 'ashbal-65') then
    raise notice '0247: no ashbal-65 row here; skipping the assertions';
    return;
  end if;
  select jsonb_array_length(requirements->'items') - 1, requirements_required_count, review_state
    into n_items, n_req, st
    from badges where code = 'ashbal-65';
  select count(*) into n_other from badges where requirements_required_count is not null and code <> 'ashbal-65';
  raise notice '0247: ashbal-65 items %, required %, state %, other rows with a count %', n_items, n_req, st, n_other;
  if n_items <> 8 then raise exception '0247: expected 8 items on ashbal-65, found %', n_items; end if;
  if n_req <> 5 then raise exception '0247: required count is % not 5', n_req; end if;
  if st <> 'verified' then raise exception '0247: ashbal-65 is not verified'; end if;
  if n_other <> 0 then raise exception '0247: % other badges got a required count', n_other; end if;
  raise notice '0247: ok — 8 items, choose 5';
end $$;

commit;
