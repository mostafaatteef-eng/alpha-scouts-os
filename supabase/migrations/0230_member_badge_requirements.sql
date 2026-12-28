-- 0181_member_badge_requirements.sql — Phase 02: a scout can read what a badge actually asks for.
--
-- The member's badge area says which badges exist and how full each one is (`app.my_badges`, 0065, and the measures
-- `my_member_home` carries). It never says **what the badge asks for**, because the requirement text was machine-read
-- off the guides and, for most rows, visibly broken: «من بينها رقم):3 يعرف معني الطاقة وأن يذكر من صورها (5 المختلفة
-- ومصادركل منها». 0193 fixed that by adding `badges.requirements_review` — a marker saying who read the text:
-- `owner_approved` (the owner answered «مطابق»), `extraction_reviewed` (read by eye against the guides), or null.
--
-- The rule this function enforces is 0193's own comment: **null is never shown to a member.** A scout reading a
-- garbled line would think the badge asks something it does not, and there is no way for them to tell the difference
-- between a hard requirement and an extraction error. So a badge under review comes back with `reviewed = false` and
-- **no items at all**, and the screen writes «المتطلبات تحت المراجعة». That is a sentence about the product's
-- diligence, not about the scout.
--
-- **No per-item state.** A badge is signed off as a whole by a leader (`approve_badge`, 0155); nothing records whether
-- a scout met line 3. The items are therefore a list to read, not a checklist, and this function returns no per-item
-- tick that would imply otherwise.
--
-- The function takes no argument, like the rest of the member portal: the member is resolved from the session, so
-- there is no id to pass and no other scout's badges to ask for.

create or replace function app.my_badge_requirements()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_member uuid;
  v_org uuid;
  v_level smallint;
  v_rows jsonb;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select m.id, m.organization_id into v_member, v_org
    from members m where m.user_id = v_user order by m.created_at limit 1;
  if v_member is null then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  v_level := app.member_programme_level(v_member);

  select coalesce(jsonb_agg(row order by row ->> 'name_ar'), '[]'::jsonb)
    into v_rows
    from (
      select jsonb_build_object(
               'code', b.code,
               'name_ar', b.name_ar,
               'earned', exists (
                 select 1 from member_badges mb
                  where mb.member_id = v_member and mb.badge_id = b.id and mb.status = 'approved'
               ),
               'reviewed', b.requirements_review is not null,
               'review', b.requirements_review,
               -- The text, and only when a person has read it. `jsonb_array_elements_text` keeps the order the guide
               -- gave, which is the order a leader reads out.
               'items', case
                          when b.requirements_review is null then '[]'::jsonb
                          else coalesce((
                            select jsonb_agg(item order by ordinal)
                              from jsonb_array_elements_text(coalesce(b.requirements -> 'items', '[]'::jsonb))
                                   with ordinality as t(item, ordinal)
                          ), '[]'::jsonb)
                        end
             ) as row
        from badges b
       where b.organization_id = v_org
         and b.programme_level = v_level
         and b.review_state = 'verified'
    ) rows;

  return jsonb_build_object('badges', v_rows);
end $$;

revoke all on function app.my_badge_requirements() from public;
grant execute on function app.my_badge_requirements() to authenticated;

comment on function app.my_badge_requirements() is
  'The badges of the caller''s own stage with their requirement lines, and no lines at all for a badge whose text nobody has read yet (0181).';

create or replace function public.my_badge_requirements()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select app.my_badge_requirements() $$;

revoke all on function public.my_badge_requirements() from public, anon;
grant execute on function public.my_badge_requirements() to authenticated;
