-- 0187_rank_badge_counts_final_curriculum.sql — every rank's badge count on the curriculum, with its page.
-- The owner's ruling, recorded here: الدليل التربوي / المنهج governs, given on 2026-12-28 in answer to the
-- cross-check against بطاقة التقدم. This migration is the final alignment; the earlier 0186 carried the same
-- change marked provisional and is superseded by this file, which is self-sufficient and idempotent.
--
-- The two sets, rank by rank, both read page by page on 2026-12-28. The curriculum value is what this migration
-- stores; the card value stays here so the disagreement is visible to anyone reading the migration later and
-- nothing has to be re-read.
--
--   الرتبة                  المخزَّن الآن (المنهج)            بطاقة التقدم (لا تُستعمل)
--   أشبال القبول            0  (منهج اشبال ص49)               0
--   أشبال المبتدئ           4  (دليل تربوى اشبال ص22)         1
--   أشبال الثاني            4  (دليل تربوى اشبال ص23)         2
--   أشبال الأول             5  (دليل تربوى اشبال ص23)         3
--   كشافة القبول            0  (منهج كشافة ص56)               0
--   كشافة المبتدئ           3  (الدليل التربوى كشافة ص18)      2
--   كشافة الثاني            4  (الدليل التربوى كشافة ص21)      3
--   كشافة الأول             5  (الدليل التربوى كشافة ص22)      3
--   متقدم القبول            0  (منهج المتقدم ص56)             0
--   متقدم المبتدئ           3  (الدليل التربوى متقدم ص26)      2
--   متقدم الثاني            4  (الدليل التربوى متقدم ص27)      3
--   متقدم الأول             5  (الدليل التربوى متقدم ص27)      3
--   جوالة القبول            0  (منهج الجوالة ص52، ص66)         0
--   جوالة المبتدئ           2  (منهج الجوالة ص66)              1
--   جوالة الثاني            3  (منهج الجوالة ص67)              — لا تذكر
--   جوالة الأول             4  (منهج الجوالة ص67)              — لا تذكر
--
-- Rank names. The جوالة card calls its ranks القبول / التدريب / الأعداد / تنمية المجتمع; the model calls them
-- القبول / المبتدئ / الثاني / الأول. The curriculum is not silent here: منهج الجوالة ص52 names the three
-- promotion ranks «الجوال المبتدئ»، «الجوال الثاني»، «الجوال الأول» under «مرحلة القبول». The model's names are
-- therefore the curriculum's and they stay unchanged. No name is touched by this migration.
--
-- Not touched: months_min / months_max, steps_count, extra_ar, badge rows, review_state, stage bands, member data.
-- (The cards give القبول a flat 3 months where the model stores 1-3; that is a separate question and is left as is.)
--
-- Not in scope: the four sea cards (شبل/كشاف/متقدم/جوال بحري) — a separate programme with no rows in the model.

begin;

do $$
declare
  v_org uuid;
  v_changed int;
begin
  select id into v_org from organizations where code = 'alpha-scouts';
  -- Same precedent as 0185 and 0080: a database built from these files alone has no organisation and no ranks, so there
  -- is nothing to align and nothing to assert. On production the organisation exists and every check below ran when this
  -- was applied.
  if v_org is null then
    raise notice '0187: no alpha-scouts organisation here; skipping';
    return;
  end if;

  with target(code, badges, ref) as (values
    ('ashbal-acceptance',    0, 'منهج اشبال.pdf ص49؛ بطاقة تقدم الأشبال ص2 (تقول 0)'),
    ('ashbal-beginner',      4, 'دليل تربوى اشبال.pdf ص22؛ بطاقة تقدم الأشبال ص2 (تقول 1)'),
    ('ashbal-second',        4, 'دليل تربوى اشبال.pdf ص23؛ بطاقة تقدم الأشبال ص2 (تقول 2)'),
    ('ashbal-first',         5, 'دليل تربوى اشبال.pdf ص23؛ بطاقة تقدم الأشبال ص2 (تقول 3)'),
    ('kashafa-acceptance',   0, 'منهج كشافة.pdf ص56؛ بطاقة تقدم الكشاف ص2 (تقول 0)'),
    ('kashafa-beginner',     3, 'الدليل التربوى كشافة.pdf ص18؛ بطاقة تقدم الكشاف ص2 (تقول 2)'),
    ('kashafa-second',       4, 'الدليل التربوى كشافة.pdf ص21؛ بطاقة تقدم الكشاف ص2 (تقول 3)'),
    ('kashafa-first',        5, 'الدليل التربوى كشافة.pdf ص22؛ بطاقة تقدم الكشاف ص2 (تقول 3)'),
    ('motaqadem-acceptance', 0, 'منهج المتقدم.pdf ص56؛ بطاقة تقدم المتقدم ص2 (تقول 0)'),
    ('motaqadem-beginner',   3, 'الدليل التربوى متقدم.pdf ص26؛ بطاقة تقدم المتقدم ص2 (تقول 2)'),
    ('motaqadem-second',     4, 'الدليل التربوى متقدم.pdf ص27؛ بطاقة تقدم المتقدم ص2 (تقول 3)'),
    ('motaqadem-first',      5, 'الدليل التربوى متقدم.pdf ص27؛ بطاقة تقدم المتقدم ص2 (تقول 3)'),
    ('jawala-acceptance',    0, 'منهج الجوالة.pdf ص52، ص66؛ بطاقة تقدم الجوالة ص2 (تقول 0)'),
    ('jawala-beginner',      2, 'منهج الجوالة.pdf ص52، ص66؛ بطاقة تقدم الجوالة ص2 (تقول 1)'),
    ('jawala-second',        3, 'منهج الجوالة.pdf ص52، ص67؛ بطاقة تقدم الجوالة ص2 (لا تذكر)'),
    ('jawala-first',         4, 'منهج الجوالة.pdf ص52، ص67؛ بطاقة تقدم الجوالة ص2 (لا تذكر)')
  )
  update programme_ranks r
     set badges_required = t.badges,
         source_ref = t.ref,
         badges_note_ar = null
    from target t
   where r.organization_id = v_org
     and r.code = t.code
     and (r.badges_required is distinct from t.badges
          or r.source_ref is distinct from t.ref
          or r.badges_note_ar is not null);
  get diagnostics v_changed = row_count;
  raise notice '0187: % rank row(s) updated', v_changed;

  if exists (select 1 from programme_ranks r where r.organization_id = v_org
              and r.code not in ('ashbal-acceptance','ashbal-beginner','ashbal-second','ashbal-first',
                                 'kashafa-acceptance','kashafa-beginner','kashafa-second','kashafa-first',
                                 'motaqadem-acceptance','motaqadem-beginner','motaqadem-second','motaqadem-first',
                                 'jawala-acceptance','jawala-beginner','jawala-second','jawala-first')
              and r.programme_level between 1 and 4) then
    raise exception '0187: a rank row exists that the curriculum table does not cover — align it before applying';
  end if;
end $$;

-- ---------------------------------------------------------------- proof
-- The four stages read exactly the curriculum's numbers, every row cites a page, and no rank can read as
-- "the source is silent" any more.
do $$
declare
  v_org uuid;
  v_lvl int;
  v_expect text;
  v_got text;
  v_n int;
  v_names text;
begin
  select id into v_org from organizations where code = 'alpha-scouts';
  -- No organisation, no ranks to prove anything about (see the note above).
  if v_org is null then
    raise notice '0187: no alpha-scouts organisation here; skipping the proof';
    return;
  end if;

  for v_lvl, v_expect in
    select * from (values
      (1, '0 / 4 / 4 / 5'), (2, '0 / 3 / 4 / 5'), (3, '0 / 3 / 4 / 5'), (4, '0 / 2 / 3 / 4')
    ) as t(level, expect)
  loop
    select string_agg(badges_required::text, ' / ' order by rank_order) into v_got
      from programme_ranks where organization_id = v_org and programme_level = v_lvl;
    if v_got is distinct from v_expect then
      raise exception '0187: level % reads %, expected %', v_lvl, v_got, v_expect;
    end if;
  end loop;

  select count(*) into v_n from programme_ranks
   where organization_id = v_org and programme_level between 1 and 4 and badges_required is null;
  if v_n <> 0 then raise exception '0187: % rank(s) still store a null badge count', v_n; end if;

  select count(*) into v_n from programme_ranks
   where organization_id = v_org and programme_level between 1 and 4
     and (source_ref is null or source_ref not like '%ص%');
  if v_n <> 0 then raise exception '0187: % rank(s) cite no page', v_n; end if;

  -- The جوالة rank names must still be the curriculum's (المبتدئ / الثاني / الأول), not the card's
  -- (التدريب / الأعداد / تنمية المجتمع). This migration never writes name_ar; the check proves it.
  select string_agg(name_ar, ' / ' order by rank_order) into v_names
    from programme_ranks where organization_id = v_org and programme_level = 4;
  if v_names like '%التدريب%' or v_names like '%الأعداد%' then
    raise exception '0187: جوالة rank names read «%» — the card''s names, not the curriculum''s', v_names;
  end if;

  raise notice '0187: أشبال 0/4/4/5، كشافة 0/3/4/5، متقدم 0/3/4/5، جوالة 0/2/3/4 — كل صف يذكر صفحته';
end $$;

commit;
