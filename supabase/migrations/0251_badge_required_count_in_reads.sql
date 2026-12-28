-- 0251_badge_required_count_in_reads.sql — the count a badge asks for, in the two reads that print it.
--
-- Owner's instruction, 2026-12-28 5:01 PM: «اختر خمسة من ثمانية» is decided (0247 added
-- `badges.requirements_required_count` and set it to 5 on ashbal-65) but no screen reads it, so a scout is shown eight
-- requirements as if all eight were compulsory. This migration carries the column into the two answers the screens
-- already read, and nothing else:
--
--   * `app.member_badge_ledger(p_member)` (0156) — the badge screen a leader opens for one member;
--   * `app.my_badge_requirements()` (0230) — the scout's own requirements screen.
--
-- Both functions are replaced with the bodies they have today plus one key, `required_count`, which is null on every
-- badge that requires all of its lines. No other key, ordering or rule changes: `create or replace` keeps the existing
-- grants, and the public wrappers keep calling the app functions, so nothing else has to be touched.
--
-- Idempotent: the bodies are fixed text, so running it twice writes the same functions twice. It is guarded on the
-- column so a database built from these files in order (0247 first) and a database where the column already exists
-- both end up the same.

begin;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'badges'
       and column_name = 'requirements_required_count'
  ) then
    raise exception '0251 needs badges.requirements_required_count (0247) to exist first';
  end if;
end $$;

create or replace function app.member_badge_ledger(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_level smallint;
  v_state jsonb;
  v_unit text;
  v_stage text;
  v_badges jsonb;
  v_events jsonb;
  v_counts jsonb;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  v_m := app.badge_member_row(p_member);
  if not (app.is_admin() or app.has_permission('progression.view', v_m.unit_id)) then
    raise exception 'not allowed to read this member''s badges' using errcode = '42501';
  end if;

  v_level := app.member_programme_level(p_member);
  v_state := app.programme_state(p_member);
  select u.name_ar into v_unit from units u where u.id = v_m.unit_id;
  select s.name_ar into v_stage from scout_stages s where s.id = v_m.stage_id;

  -- Every badge of the member's level, with the member's own state on it. The whole catalogue, not the earned rows:
  -- the question a leader asks is «what is left», and a list of what is earned cannot answer it.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id,
           'code', b.code,
           'name_ar', b.name_ar,
           'page', b.source_page,
           'source_ref', b.source_ref,
           'review_state', b.review_state,
           'items', coalesce(b.requirements -> 'items', '[]'::jsonb),
           'item_count', jsonb_array_length(coalesce(b.requirements -> 'items', '[]'::jsonb)),
           -- How many of those lines the badge asks for (0247). Null = every line is required.
           'required_count', b.requirements_required_count,
           'state', coalesce(mb.status::text, 'none'),
           'granted_on', (mb.awarded_at at time zone 'Africa/Cairo')::date,
           'granted_by', (select p.full_name_ar from profiles p where p.id = mb.awarded_by),
           'approved_on', (mb.approved_at at time zone 'Africa/Cairo')::date,
           'approved_by', (select p.full_name_ar from profiles p where p.id = mb.approved_by),
           'revoked_on', (mb.revoked_at at time zone 'Africa/Cairo')::date,
           'revoke_reason', mb.revoke_reason,
           'rejected_on', (mb.rejected_at at time zone 'Africa/Cairo')::date,
           'reject_reason', mb.reject_reason,
           'evidence', mb.evidence,
           -- The certificate rule: one month from the day the badge became a badge.
           'certificate_due_on', case when mb.status = 'approved' and mb.approved_at is not null
                                      then ((mb.approved_at at time zone 'Africa/Cairo')::date + interval '1 month')::date
                                 end,
           'certificate_overdue', case when mb.status = 'approved' and mb.approved_at is not null
                                       then app.cairo_today() > ((mb.approved_at at time zone 'Africa/Cairo')::date
                                                                 + interval '1 month')::date
                                  end)
         order by b.sort_order, b.code), '[]'::jsonb)
    into v_badges
    from badges b
    left join member_badges mb on mb.badge_id = b.id and mb.member_id = p_member
   where b.organization_id = v_m.organization_id
     and b.programme_level = v_level;

  select coalesce(jsonb_agg(jsonb_build_object(
           'badge_id', e.badge_id,
           'badge_code', b.code,
           'badge_name', b.name_ar,
           'action', e.action,
           'actor', (select p.full_name_ar from profiles p where p.id = e.actor_id),
           'acted_at', e.acted_at,
           'reason', e.reason)
         order by e.acted_at desc), '[]'::jsonb)
    into v_events
    from member_badge_events e
    join badges b on b.id = e.badge_id
   where e.member_id = p_member;

  select jsonb_build_object(
           'approved', count(*) filter (where mb.status = 'approved'),
           'pending', count(*) filter (where mb.status = 'pending'),
           'rejected', count(*) filter (where mb.status = 'rejected'),
           'revoked', count(*) filter (where mb.status = 'revoked'),
           'available', count(*) filter (where mb.status is null))
    into v_counts
    from badges b
    left join member_badges mb on mb.badge_id = b.id and mb.member_id = p_member
   where b.organization_id = v_m.organization_id
     and b.programme_level = v_level;

  return jsonb_build_object(
    'member', jsonb_build_object(
      'id', v_m.id,
      'scout_code', v_m.scout_code,
      'first_name_ar', v_m.first_name_ar,
      'last_name_ar', v_m.last_name_ar,
      'first_name_en', v_m.first_name_en,
      'last_name_en', v_m.last_name_en,
      'unit_id', v_m.unit_id,
      'unit_name_ar', v_unit,
      'stage_name_ar', v_stage,
      'status', v_m.status::text),
    'level', v_level,
    'counts', v_counts,
    -- The rank's own requirement, from the one function that computes it.
    'rank', jsonb_build_object(
      'name_ar', v_state -> 'rank' ->> 'name_ar',
      'next_name_ar', v_state -> 'next' ->> 'name_ar',
      'badges_have', (v_state -> 'next' -> 'badges' ->> 'have')::int,
      'badges_need', (v_state -> 'next' -> 'badges' ->> 'need')::int,
      'badges_note_ar', v_state -> 'next' -> 'badges' ->> 'note_ar',
      'badges_in_rank', v_state -> 'badges_total'),
    'badges', v_badges,
    'events', v_events);
end $$;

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
               -- How many of those lines the badge asks for (0247). Null = every line is required.
               'required_count', b.requirements_required_count,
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

revoke all on function app.member_badge_ledger(uuid) from public;
grant execute on function app.member_badge_ledger(uuid) to authenticated;
revoke all on function app.my_badge_requirements() from public;
grant execute on function app.my_badge_requirements() to authenticated;

comment on function app.member_badge_ledger(uuid) is
  'One member''s badge record: every badge of their stage with its state, its requirement lines and how many of them it asks for (0156, 0251).';

comment on function app.my_badge_requirements() is
  'The badges of the caller''s own stage with their requirement lines, how many of them the badge asks for, and no lines at all for a badge whose text nobody has read yet (0181, 0251).';

commit;
