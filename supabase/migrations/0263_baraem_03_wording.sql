-- baraem-03 (شارة النافع): the two words the owner corrected on 28 December.
--
-- The page was read to him as the guide prints it, and he confirmed the reading with exactly two corrections:
--
--   1. «تهوية الأسرة» is «تهوية الأسرّة» — the beds, not the family. The shadda is the whole difference, and without it
--      the requirement reads as a domestic chore about the family rather than about airing a child's bedding.
--   2. «فوطة الوجه والمائدة).» ends in a bracket that opens nowhere: the guide's own stray closing parenthesis.
--
-- Nothing else on the page changes: the six items, their order and the page reference stay as 0185 wrote them. The row
-- stays needs_visual_review until the owner has seen the corrected page, because the state is his decision, not this
-- migration's.
--
-- Both edits are written as replacements rather than as a rewritten array, so the statement is idempotent: run it
-- twice and the second run changes nothing. A database that predates 0185 — or one built from this branch alone, where
-- badges.code does not exist yet — is left alone instead of failing the whole migration run.
do $$
declare
  v_updated integer;
begin
  if to_regclass('public.badges') is null
     or not exists (
       select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'badges' and column_name = 'code'
     ) then
    raise notice '0263: no badges.code on this database; nothing to correct';
    return;
  end if;

  if not exists (select 1 from badges where code = 'baraem-03') then
    raise notice '0263: no baraem-03 row; nothing to correct';
    return;
  end if;

  update badges b
     set requirements = jsonb_set(
           b.requirements,
           '{items}',
           coalesce(
             (
               select jsonb_agg(
                        case
                          when item like '1.%' then replace(item, 'الأسرة', 'الأسرّة')
                          when item like '5.%' then regexp_replace(item, '\)\s*$', '')
                          else item
                        end
                        order by ord
                      )
                 from jsonb_array_elements_text(b.requirements -> 'items') with ordinality as e(item, ord)
             ),
             '[]'::jsonb
           )
         )
   where b.code = 'baraem-03';

  get diagnostics v_updated = row_count;
  raise notice '0263: baraem-03 wording corrected (% row)', v_updated;
end $$;
