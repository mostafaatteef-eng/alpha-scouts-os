-- baraem-03 item 5: the stray closing bracket the owner pointed at, removed.
--
-- 0263 tried to do this with `regexp_replace(item, '\)\s*$', '')`, which assumes the bracket is the last character. In
-- the row the item reads «... فوطة الوجه والمائدة).» — the bracket is followed by the sentence's full stop, so the
-- pattern never matched and 0263 corrected only the first of the two words. Measured on production after 0263: item 1
-- reads «تهوية الأسرّة» (shadda present, as intended) and item 5 still ends «والمائدة).».
--
-- This file removes a closing bracket that sits immediately before the final full stop, and nothing else. It is
-- idempotent: a second run finds no such bracket and changes nothing. Guarded like 0263, so a database without
-- badges.code is left alone with a notice instead of failing.
do $$
declare
  v_updated integer;
begin
  if to_regclass('public.badges') is null
     or not exists (
       select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'badges' and column_name = 'code'
     ) then
    raise notice '0264: no badges.code on this database; nothing to correct';
    return;
  end if;

  if not exists (select 1 from badges where code = 'baraem-03') then
    raise notice '0264: no baraem-03 row; nothing to correct';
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
                          when item like '5.%' then regexp_replace(item, '\)\.\s*$', '.')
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
  raise notice '0264: baraem-03 stray bracket corrected (% row)', v_updated;
end $$;
