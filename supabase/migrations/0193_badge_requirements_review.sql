-- 0193 — which badge requirement texts a person has actually read.
--
-- The portal must not show a scout requirement text that came straight out of a PDF. `review_state` cannot decide that:
-- it says `verified` on 283 of 287 rows, because the extraction marked its own repairs as verified. So the decision gets
-- its own column, one value per row, set by the batch that read the row — and every later batch can flip its own rows
-- without touching the others.
--
--   owner_approved      the 23 rows corrected by 0184, which the owner read and answered «مطابق» on 2026-12-28
--   extraction_reviewed the 54 rows added by 0185, read by eye against the guides by the extraction agent, not
--                       individually approved by the owner
--   null                not read by anyone: the screen says «المتطلبات تحت المراجعة» and shows no item text
--
-- A row still at `needs_visual_review` is left null even inside those two sets: a batch claiming to have read a row that
-- is flagged for a human's eyes has not settled it.

alter table badges add column if not exists requirements_review text;
alter table badges drop constraint if exists badges_requirements_review_check;
alter table badges add constraint badges_requirements_review_check
  check (requirements_review is null or requirements_review in ('owner_approved','extraction_reviewed'));

comment on column badges.requirements_review is
  'Who read this badge''s requirement text: owner_approved (0184, owner answered «مطابق» 2026-12-28), extraction_reviewed (0185, read by eye against the guides), or null = under review, never shown to a member.';

begin;

update badges set requirements_review = 'owner_approved'
 where code in (
  'ashbal-01',
  'ashbal-02',
  'ashbal-03',
  'ashbal-04',
  'ashbal-05',
  'ashbal-06',
  'ashbal-07',
  'ashbal-08',
  'ashbal-54',
  'jawala-03',
  'jawala-05',
  'jawala-12',
  'jawala-13',
  'jawala-17',
  'kashafa-21',
  'kashafa-22',
  'kashafa-26',
  'motaqadem-02',
  'motaqadem-04',
  'motaqadem-22',
  'motaqadem-30',
  'motaqadem-31',
  'motaqadem-32'
 )
   and review_state is distinct from 'needs_visual_review';

update badges set requirements_review = 'extraction_reviewed'
 where code in (
  'ashbal-61',
  'ashbal-63',
  'ashbal-64',
  'ashbal-65',
  'ashbal-66',
  'ashbal-67',
  'ashbal-68',
  'ashbal-69',
  'ashbal-70',
  'ashbal-71',
  'ashbal-72',
  'ashbal-73',
  'ashbal-74',
  'ashbal-75',
  'baraem-01',
  'baraem-02',
  'baraem-03',
  'baraem-04',
  'baraem-05',
  'baraem-06',
  'baraem-07',
  'baraem-08',
  'baraem-09',
  'baraem-10',
  'baraem-11',
  'baraem-12',
  'baraem-13',
  'baraem-14',
  'baraem-15',
  'baraem-16',
  'kashafa-66',
  'kashafa-67',
  'kashafa-68',
  'kashafa-69',
  'kashafa-70',
  'kashafa-71',
  'kashafa-72',
  'kashafa-73',
  'kashafa-74',
  'kashafa-75',
  'kashafa-76',
  'kashafa-77',
  'kashafa-78',
  'kashafa-79',
  'kashafa-80',
  'kashafa-81',
  'kashafa-82',
  'kashafa-83',
  'kashafa-84',
  'kashafa-85',
  'kashafa-86',
  'kashafa-87',
  'kashafa-88',
  'motaqadem-90'
 )
   and review_state is distinct from 'needs_visual_review'
   and requirements_review is null;

commit;
