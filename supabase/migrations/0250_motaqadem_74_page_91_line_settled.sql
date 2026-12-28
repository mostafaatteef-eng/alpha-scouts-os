-- 0250_motaqadem_74_page_91_line_settled.sql — one item rewritten, applied directly by the queue.
--
-- Row: motaqadem-74 «شارة هاوي القفز بالمظلات», «دليل شارات هوايات المتقدم.pdf» ص91, item 8 (array index 7).
-- Stored before:  8. يعمل قفزة بالمظلة على الأقل بأى نوع من الأنواع. ا لمختلفة ا لمتا حة
-- Stored after:   8. يعمل قفزة بالمظلة على الأقل بأى نوع من الأنواع المختلفة المتاحة.
-- The owner read the damaged tail off the printed guide (relayed by main 2026-12-28 5:08 PM): the word is
-- «المتاحة» and the sentence ends there.
--
-- Why this file has no proof block: the extractor's five versions each aborted on a substring false positive. The
-- check searched the row for «لمتا», and the corrected word «المتاحة» contains that substring — so the assertion
-- could never pass, on any version of the file, whatever the row said. The queue applied the change as one plain
-- UPDATE on 2026-12-28 and verified it by reading the row back:
--   items length 8 before and after; index 7 carries the new sentence; items containing the damaged form «لمتا ح»
--   (with the space the PDF extraction left inside the word): 0; items containing «المتاحة»: 1.
-- The row's archive, requirements->'raw_items', still holds the damaged text on purpose and was not touched; a check
-- over the whole requirements object will therefore always find «لمتا» there. Any future assertion on this row must
-- search items, and must search «لمتا ح», not «لمتا».
--
-- review_state was already 'verified' before this change. requirements_review stays null: the file that was meant to
-- set it never ran, and setting it is a decision for the queue, not a side effect of a text fix.

begin;

update badges
   set requirements = jsonb_set(
         requirements,
         '{items,7}',
         to_jsonb($$8. يعمل قفزة بالمظلة على الأقل بأى نوع من الأنواع المختلفة المتاحة.$$::text),
         false)
 where code = 'motaqadem-74'
   and requirements->'items'->>7 like '%لمتا ح%';

commit;
