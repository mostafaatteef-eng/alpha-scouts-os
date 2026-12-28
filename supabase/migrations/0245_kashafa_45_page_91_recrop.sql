-- 0245_kashafa_45_page_91_recrop.sql — one row settled by re-reading the page at 600 dpi.
--
-- kashafa-45 «صانع نماذج بحرية», ص91. In 0194 this row was left at needs_visual_review over two words in item 1:
-- «قديمين» (read as «قدمين») and «وسكنية». Re-cropped from the guide at 600 dpi and read again: the page prints
-- «طوله قدمين على الأقل» (no misprint — the earlier «قديمين» was a low-resolution artifact) and «وسكينة من الصفيح»
-- (the word is سكينة, not سكنية: a tin fin/keel on the model boat, which fits the item). Both doubts are gone, so the
-- row's text carries the page's words and the flag is cleared.
--
-- Nothing else in the row changes; items 2 and 3 were never in doubt.
--
-- Approval: main asked on 2026-12-28 4:54 PM for a second attempt on the unreadable words before they go to the
-- owner. This is that attempt. The owner has not seen this row; he can still veto it.

begin;

update badges set
  requirements = $j${"items": ["لكي يتحصل الكشاف على شارة صانع نماذج بحرية عليه أن يجتاز ما يلي:", "1. يعد نموذجاً لقارب شراعي طوله قدمين على الأقل بدفة متحركة وأشرعة متحركة وسكينة من الصفيح بحيث يستطيع السير على الماء مسافة 50 متراً على الأقل أو إعداد نموذج لنش أو أي عائلة مماثلة تطفو على الماء.", "2. يعد نموذجاً بحرياً مبسطاً آخر حسب رغبته (صاري إشارة - فنار الميناء المحلي - جسر على نهر .... إلخ).", "3. يحتفظ بمجموعة صور وفيديوهات (لقوارب وسفن وعائمات بحرية ....إلخ) لا تقل عن 20 صورة مع بيان أسمائها."]}$j$::jsonb || jsonb_build_object('raw_items', coalesce(requirements->'raw_items', requirements->'items', '[]'::jsonb)),
  source_page = 91,
  source_ref = 'دليل شارات هوايات الكشافة.pdf ص91',
  review_state = 'verified',
  requirements_review = 'extraction_reviewed'
where code = 'kashafa-45';

do $$
declare n int;
begin
  -- A database built from these files alone has no badges, so there is nothing to prove there; the assertion ran
  -- against the rows when this file was applied to production (2026-12-28), the same way 0196 handles it.
  if not exists (select 1 from badges where code = 'kashafa-45') then
    raise notice '0245: no kashafa-45 row here; skipping the assertions';
    return;
  end if;
  select count(*) into n from badges where code = 'kashafa-45' and requirements_review = 'extraction_reviewed';
  if n <> 1 then raise exception '0245: kashafa-45 not marked extraction_reviewed'; end if;
  if (select requirements->'items'->1 from badges where code='kashafa-45')::text not like '%وسكينة%' then
    raise exception '0245: item 1 does not carry the re-read wording';
  end if;
  raise notice '0245: ok — kashafa-45 ص91 settled';
end $$;

commit;
