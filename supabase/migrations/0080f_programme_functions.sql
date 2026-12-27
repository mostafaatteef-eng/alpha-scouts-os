-- 0080f_programme_functions.sql — the ladder, the reads, the awarding, and the catalogue entry point
--
-- Part of the mechanical split of `0080_programme_ranks_and_badges.sql` (see `0080a`). This file is the rest of that
-- migration: the stage ladder, the two read functions, the award and revoke functions, the public wrappers, and the
-- coordinator that writes the catalogue.

-- ---------------------------------------------------------------- the stage ladder, in one place

/**
 * Writes the curriculum onto the nine stage rows. Idempotent, and the only place the ladder's numbers exist.
 *
 * `supabase/seed.sql` creates the rows (the organisation record is the owner's configuration, not a migration), and
 * calls this function at its end; this migration calls it too, for a database that already has the rows. One
 * definition, two callers — the alternative was the same nine age bands written twice, which is how the rover band
 * came to disagree with the curriculum in the first place.
 *
 * The four levels carry the curriculum: unit name, small group, slogan, colour, the unit leader's qualification, and
 * the source page. Both genders' rows carry the same level and the same band — the owner's decision «نفس المراحل» —
 * and only the boys' rows carry the curriculum's own text, because the curriculum that was extracted is theirs.
 * البراعم (4-6) has no level: the curriculum has no stage for that age.
 */
create or replace function app.programme_stage_defaults()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid;
begin
  select o.id into v_org from organizations o where o.code = 'alpha-scouts';
  if v_org is null then
    return;
  end if;

  -- The age ladder. 7-11 / 11-15 / 15-17 / 17-26 as written in the curricula; stored as inclusive integers, so the
  -- band is «from the 7th birthday until the day before the next stage's first birthday» and the bands still tile.
  update scout_stages s
     set min_age = v.min_age, max_age = v.max_age, programme_level = v.level
    from (values
      ('ashbal',               1::smallint,  7::smallint, 10::smallint),
      ('kashafa',              2::smallint, 11::smallint, 14::smallint),
      ('kashaf-motaqadem',     3::smallint, 15::smallint, 16::smallint),
      ('jawala',               4::smallint, 17::smallint, 26::smallint),
      ('zahrat',               1::smallint,  7::smallint, 10::smallint),
      ('murshidat',            2::smallint, 11::smallint, 14::smallint),
      ('murshidat-motaqademat',3::smallint, 15::smallint, 16::smallint),
      ('jawalat',              4::smallint, 17::smallint, 26::smallint)
    ) as v(code, level, min_age, max_age)
   where s.organization_id = v_org
     and s.code = v.code;

  -- البراعم: outside the curriculum, and left exactly where it was except for the level, which is what makes it
  -- outside. Its band (4-6) is the owner's and the curriculum says nothing about it.
  update scout_stages s
     set programme_level = null
   where s.organization_id = v_org
     and s.code = 'baraem';

  -- What the curriculum says about each level, on the boys' row only (the source is theirs). The girls' rows take the
  -- level and the band and keep their own names.
  update scout_stages s
     set unit_name_ar = v.unit_ar, small_group_ar = v.group_ar, slogan_ar = v.slogan_ar,
         colour_ar = v.colour_ar, leader_qualification_ar = v.leader_ar, source_ref = v.ref,
         min_badges_per_stage = v.min_badges, journey_kind = v.journey_kind,
         journey_note_ar = v.journey_note, journey_ref = v.journey_ref
    from (values
      (1::smallint, 'فرقة الأشبال', 'سداسي (6 أفراد)', 'أبذل جهدي', 'الأصفر',
       'قائد الفرقة: 19 سنة على الأقل وحاصل على الشارة الخشبية', 'منهج اشبال.pdf ص9',
       null::smallint, 'stations',
       'المغامرة: 3 محطات. المحطة الأولى 20 خطوة، والثانية 19، والثالثة 18. التنقل من محطة لأخرى لا يجري إلا بعد استيفاء جميع الخطوات، ويجوز الانطلاق بأي خطوة دون تسلسل رقمي.',
       'الدليل التربوى أشبال.pdf ص22'),
      (2::smallint, 'فرقة الفتيان', 'طليعة (6–8 أفراد)', 'كن مستعدًا', 'الأخضر',
       'قائد الفرقة: حاصل على الشارة الخشبية ومؤهل قائد فتيان', 'منهج كشافة.pdf ص11',
       null::smallint, 'progress_card',
       'مغامرتي: بعد القبول تبدأ 3 مراتب رئيسة، وكل المتطلبات إجبارية ما عدا اختيارية محددة، مع بطاقة تقدم مزدوجة (إجبارية + اختيارية).',
       'الدليل التربوى كشافة.pdf ص17، ص20'),
      (3::smallint, 'فرقة الكشاف المتقدم', 'طليعة (6–8 أفراد)', 'أفق واسع', 'القرمزي (الأحمر القاتم)',
       'قائد الفرقة: حاصل على الشارة الخشبية ومؤهل قائد كشاف متقدم', 'منهج المتقدم.pdf ص11',
       null::smallint, 'stations',
       'دليل المتقدم: 3 محطات (المبتدئ 20 خطوة، الثاني 19، الأول 18)، والانتقال بعد استيفاء جميع الخطوات، مع عرض خطوة أمام الزملاء في 10–12 دقيقة.',
       'الدليل التربوى متقدم.pdf ص26'),
      (4::smallint, 'عشيرة', 'رهط (6–8 جوالين)', 'تنمية المجتمع', 'الأحمر',
       'قائد العشيرة: 21 سنة على الأقل ومؤهل لقيادة عشيرة جوالة', 'منهج الجوالة.pdf ص9',
       9::smallint, 'tracks',
       'مسار الجوال العربي: 3 مسارات (العلمي، الابتكاري، الإنساني)؛ كل مسار يُعادل مرتبة، ولا ترتيب إلزاميًا بين المسارات.',
       'منهج الجوالة.pdf ص68؛ الدليل التربوى جوالة.pdf ص16')
    ) as v(level, unit_ar, group_ar, slogan_ar, colour_ar, leader_ar, ref, min_badges, journey_kind, journey_note, journey_ref)
   where s.organization_id = v_org
     and s.programme_level = v.level
     and s.gender = 'male';
end $$;

revoke all on function app.programme_stage_defaults() from public;
grant execute on function app.programme_stage_defaults() to authenticated;

select app.programme_stage_defaults();

-- ---------------------------------------------------------------- reading the ladder

/**
 * The four levels, with the band a person reads.
 *
 * `from_age`/`to_age` are the numbers printed on a stage card: 7-11, 11-15, 15-17, 17-26. They are derived, not
 * stored — `to_age` is the next level's first age, and the last level ends at its own `max_age`. That is how the
 * curriculum's overlapping wording (المتقدم 15-17 and الجوالة 17-26) becomes one unambiguous ladder without writing
 * a number the source does not contain.
 */
create or replace function app.programme_ladder()
returns table (
  level smallint, min_age smallint, max_age smallint, from_age smallint, to_age smallint,
  stage_code text, name_ar text, name_en text, unit_name_ar text, small_group_ar text, slogan_ar text,
  colour_ar text, leader_qualification_ar text, source_ref text, min_badges_per_stage smallint,
  journey_kind text, journey_note_ar text, journey_ref text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid;
begin
  select o.id into v_org from organizations o where o.code = 'alpha-scouts';
  if v_org is null then
    return;
  end if;

  return query
    with stages as (
      select distinct on (s.programme_level)
             s.programme_level as lvl, s.min_age, s.max_age, s.code, s.name_ar, s.name_en,
             s.unit_name_ar, s.small_group_ar, s.slogan_ar, s.colour_ar, s.leader_qualification_ar,
             s.source_ref, s.min_badges_per_stage, s.journey_kind, s.journey_note_ar, s.journey_ref
        from scout_stages s
       where s.organization_id = v_org
         and s.programme_level is not null
       order by s.programme_level, (s.gender = 'male') desc, s.sort_order
    )
    select st.lvl, st.min_age, st.max_age, st.min_age,
           coalesce(lead(st.min_age) over (order by st.lvl), st.max_age),
           st.code, st.name_ar, st.name_en, st.unit_name_ar, st.small_group_ar, st.slogan_ar,
           st.colour_ar, st.leader_qualification_ar, st.source_ref, st.min_badges_per_stage,
           st.journey_kind, st.journey_note_ar, st.journey_ref
      from stages st
     order by st.lvl;
end $$;

revoke all on function app.programme_ladder() from public;
grant execute on function app.programme_ladder() to authenticated;

/**
 * Which level a member is in, by age alone.
 *
 * The stage the member is *placed* in is not consulted: the owner's decision is that the stage follows the birthday,
 * so the answer has to come from the birthday. The placement is compared with it and reported, because a member
 * sitting in the wrong unit is a fact the leader needs to see, not one to hide.
 */
create or replace function app.member_programme_level(p_member uuid)
returns smallint
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_age int;
  v_level smallint;
begin
  select * into v_m from members where id = p_member;
  if not found then
    return null;
  end if;
  v_age := extract(year from age(app.cairo_today(), v_m.birth_date))::int;

  select s.programme_level into v_level
    from scout_stages s
   where s.organization_id = v_m.organization_id
     and s.programme_level is not null
     and v_age between s.min_age and s.max_age
   order by s.programme_level
   limit 1;

  return v_level;
end $$;

revoke all on function app.member_programme_level(uuid) from public;
grant execute on function app.member_programme_level(uuid) to authenticated;



-- ---------------------------------------------------------------- what one member has, and what is missing

/**
 * The state of one member's progression, as numbers and codes.
 *
 * Where each number comes from, and why it is read the way it is:
 *
 *   * **the rank's duration** is the time spent *in* that rank before the next one is due — قبول 1-3 months, then
 *     6-9, 9-12, 9-12 (منهج الجوالة ص52 and the same table in the other three curricula);
 *   * **the badge count** belongs to the rank being *earned*: المبتدئ 4 in أشبال, and in الجوالة 2 then 3 then 4 —
 *     which is 9, the minimum the source states for the whole stage. That arithmetic is the evidence for reading the
 *     number this way; read the other way the three numbers would not add up to the stage minimum;
 *   * **the step count** belongs to the station being earned for the same reason: «المبتدئ 20 خطوة» is what the
 *     المبتدئ card asks for.
 *
 * Nothing here reads attendance or service hours. The owner's decision is that promotion is on the curriculum and
 * nothing else, and those two numbers are indicators on the leader's dashboard.
 *
 * This function asks no permission: it is the internal answer, and the two callers below (`member_progression` for a
 * leader, `my_programme` in 0081 for the member) each ask their own question before calling it. It is not granted to
 * `authenticated`.
 */
create or replace function app.programme_state(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_age int;
  v_level smallint;
  v_placed smallint;
  v_stage scout_stages%rowtype;
  v_rank programme_ranks%rowtype;
  v_next programme_ranks%rowtype;
  v_since date;
  v_since_source text;
  v_months int;
  v_badges_in_rank int;
  v_badges_total int;
  v_steps int;
  v_steps_total int;
  v_missing int;
  v_blockers jsonb := '[]'::jsonb;
  v_next_json jsonb;
  v_move_age smallint;
  v_next_level smallint;
  v_ladder jsonb;
begin
  select * into v_m from members where id = p_member;
  if not found then
    return null;
  end if;

  v_age := extract(year from age(app.cairo_today(), v_m.birth_date))::int;
  v_level := app.member_programme_level(p_member);
  select s.* into v_stage from scout_stages s where s.id = v_m.stage_id;
  v_placed := v_stage.programme_level;

  select to_jsonb(l) into v_ladder from app.programme_ladder() l where l.level = v_level;

  if v_level is null then
    return jsonb_build_object(
      'member', jsonb_build_object(
        'id', v_m.id, 'scout_code', v_m.scout_code,
        'first_name_ar', v_m.first_name_ar, 'last_name_ar', v_m.last_name_ar,
        'first_name_en', v_m.first_name_en, 'last_name_en', v_m.last_name_en,
        'birth_date', v_m.birth_date, 'age', v_age,
        'unit_id', v_m.unit_id, 'stage_code', v_stage.code,
        'stage_name_ar', v_stage.name_ar, 'stage_name_en', v_stage.name_en,
        'status', v_m.status::text),
      'level', null, 'ladder', null, 'placed_level', v_placed,
      'rank', null, 'next', null,
      'badges_total', 0, 'steps_total', 0,
      'stage_due', jsonb_build_object('next_level', null, 'move_on_age', null, 'due', false));
  end if;

  -- The current rank: the highest one recorded, and القبول when nothing is recorded. A member with no history row is
  -- not "unranked": every scout starts at القبول, and the source says so.
  select r.* into v_rank
    from programme_ranks r
   where r.organization_id = v_m.organization_id
     and r.programme_level = v_level
     and r.rank_order = coalesce(
           (select max(h.rank_order) from member_rank_history h
             where h.member_id = p_member and h.programme_level = v_level), 0);

  if v_rank.id is null then
    -- The catalogue has not been loaded for this organisation; saying so is better than inventing a rank.
    return jsonb_build_object(
      'member', jsonb_build_object('id', v_m.id, 'scout_code', v_m.scout_code, 'age', v_age,
                                   'unit_id', v_m.unit_id, 'stage_code', v_stage.code,
                                   'stage_name_ar', v_stage.name_ar, 'status', v_m.status::text),
      'level', v_level, 'ladder', v_ladder, 'placed_level', v_placed,
      'rank', null, 'next', null, 'badges_total', 0, 'steps_total', 0,
      'stage_due', jsonb_build_object('next_level', null, 'move_on_age', null, 'due', false));
  end if;

  select h.achieved_on into v_since
    from member_rank_history h
   where h.member_id = p_member and h.programme_level = v_level and h.rank_order = v_rank.rank_order;
  if v_since is not null then
    v_since_source := 'rank';
  elsif v_rank.rank_order = 0 then
    -- القبول starts when the scout joined. When the joining date is not recorded either, the record's own date is the
    -- only start there is — and `since_source` says which of the two was used, so nobody has to guess.
    v_since := coalesce(v_m.joined_on, v_m.created_at::date);
    v_since_source := case when v_m.joined_on is not null then 'joined_on' else 'created_at' end;
  end if;

  if v_since is not null then
    v_months := (extract(year from age(app.cairo_today(), v_since)) * 12
                 + extract(month from age(app.cairo_today(), v_since)))::int;
  end if;

  select r.* into v_next
    from programme_ranks r
   where r.organization_id = v_m.organization_id
     and r.programme_level = v_level
     and r.rank_order = v_rank.rank_order + 1;

  -- Badges of the rank being earned, counted from the day the current rank began: the source requires each rank's
  -- badges to be different from the previous rank's, so a badge earned two ranks ago is not this rank's badge.
  select count(*)::int into v_badges_in_rank
    from member_badges mb
    join badges b on b.id = mb.badge_id
   where mb.member_id = p_member
     and b.programme_level = v_level
     and mb.status = 'approved'
     and (v_since is null
          or coalesce((mb.awarded_at at time zone 'Africa/Cairo')::date, app.cairo_today()) >= v_since);

  select count(*)::int into v_badges_total
    from member_badges mb
    join badges b on b.id = mb.badge_id
   where mb.member_id = p_member and b.programme_level = v_level and mb.status = 'approved';

  select count(*)::int into v_steps_total
    from member_journey_steps js
    join programme_ranks r on r.id = js.rank_id
   where js.member_id = p_member and r.programme_level = v_level;

  v_next_json := null;
  if v_next.id is not null then
    select count(*)::int into v_steps
      from member_journey_steps js
     where js.member_id = p_member and js.rank_id = v_next.id;

    -- The time in the current rank, against the current rank's own duration.
    if v_rank.months_min is not null then
      if v_months is null then
        v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'rank_start_unknown'));
      elsif v_months < v_rank.months_min then
        v_missing := v_rank.months_min - v_months;
        v_blockers := v_blockers || jsonb_build_array(
          jsonb_build_object('code', 'months', 'have', v_months, 'need', v_rank.months_min, 'missing', v_missing));
      end if;
    end if;

    -- The badges of the next rank's card.
    if v_next.badges_required is not null and v_badges_in_rank < v_next.badges_required then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object('code', 'badges', 'have', v_badges_in_rank,
                           'need', v_next.badges_required, 'missing', v_next.badges_required - v_badges_in_rank));
    end if;

    -- The steps of the next rank's station.
    if v_next.steps_count is not null and v_steps < v_next.steps_count then
      v_blockers := v_blockers || jsonb_build_array(
        jsonb_build_object('code', 'steps', 'have', v_steps,
                           'need', v_next.steps_count, 'missing', v_next.steps_count - v_steps));
    end if;

    v_next_json := jsonb_build_object(
      'id', v_next.id,
      'order', v_next.rank_order,
      'code', v_next.code,
      'name_ar', v_next.name_ar,
      'name_en', v_next.name_en,
      'months', jsonb_build_object(
        'need_min', v_rank.months_min, 'need_max', v_rank.months_max,
        'have', v_months, 'missing', case when v_months is null or v_rank.months_min is null then null
                                          else greatest(v_rank.months_min - v_months, 0) end),
      'badges', jsonb_build_object(
        'need', v_next.badges_required, 'have', v_badges_in_rank,
        'missing', case when v_next.badges_required is null then null
                        else greatest(v_next.badges_required - v_badges_in_rank, 0) end,
        'note_ar', v_next.badges_note_ar),
      'steps', case when v_next.steps_count is null then null else jsonb_build_object(
        'need', v_next.steps_count, 'have', v_steps,
        'missing', greatest(v_next.steps_count - v_steps, 0)) end,
      'eligible', jsonb_array_length(v_blockers) = 0,
      'blockers', v_blockers);
  end if;

  -- The stage change is age alone: the next level's first age is the birthday that moves the scout up.
  select l.level, l.min_age into v_next_level, v_move_age
    from app.programme_ladder() l
   where l.level = v_level + 1;

  return jsonb_build_object(
    'member', jsonb_build_object(
      'id', v_m.id, 'scout_code', v_m.scout_code,
      'first_name_ar', v_m.first_name_ar, 'last_name_ar', v_m.last_name_ar,
      'first_name_en', v_m.first_name_en, 'last_name_en', v_m.last_name_en,
      'birth_date', v_m.birth_date, 'age', v_age,
      'unit_id', v_m.unit_id, 'stage_code', v_stage.code,
      'stage_name_ar', v_stage.name_ar, 'stage_name_en', v_stage.name_en,
      'status', v_m.status::text),
    'level', v_level,
    'ladder', v_ladder,
    'placed_level', v_placed,
    'rank', jsonb_build_object(
      'order', v_rank.rank_order, 'code', v_rank.code, 'name_ar', v_rank.name_ar, 'name_en', v_rank.name_en,
      'since', v_since, 'since_source', v_since_source, 'months_in_rank', v_months,
      'months_min', v_rank.months_min, 'months_max', v_rank.months_max,
      'badges_required', v_rank.badges_required, 'steps_count', v_rank.steps_count,
      'source_ref', v_rank.source_ref),
    'next', v_next_json,
    'badges_total', v_badges_total,
    'steps_total', v_steps_total,
    'stage_due', jsonb_build_object(
      'next_level', v_next_level, 'move_on_age', v_move_age,
      'due', (v_move_age is not null and v_age >= v_move_age)));
end $$;

revoke all on function app.programme_state(uuid) from public, anon, authenticated;

/**
 * One member's progression, for a leader who may see that member's unit.
 */
create or replace function app.member_progression(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select m.unit_id into v_unit from members m where m.id = p_member;
  if v_unit is null then
    perform app.save_problem('member_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.view', v_unit)) then
    raise exception 'not allowed to read this member''s progression' using errcode = '42501';
  end if;
  return app.programme_state(p_member);
end $$;

revoke all on function app.member_progression(uuid) from public;
grant execute on function app.member_progression(uuid) to authenticated;

/**
 * The unit's members with their progression, for the leader's screen. One read: the roster and the panel behind it
 * cannot disagree about a member's rank.
 */
create or replace function app.programme_roster(p_unit uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('progression.view', p_unit)) then
    raise exception 'not allowed to read this unit''s progression' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(app.programme_state(m.id) order by m.first_name_ar, m.last_name_ar)
      from members m
     where m.unit_id = p_unit
       and m.status in ('active', 'applicant')), '[]'::jsonb);
end $$;

revoke all on function app.programme_roster(uuid) from public;
grant execute on function app.programme_roster(uuid) to authenticated;

/** The units this person may see progression for — the same expansion the write functions ask. */
create or replace function app.my_programme_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select * from app.my_permitted_units(array['progression.view', 'progression.manage', 'progression.approve'])
$$;

revoke all on function app.my_programme_units() from public;
grant execute on function app.my_programme_units() to authenticated;

/**
 * The badge catalogue of one level, with the page each badge was read from and its review state.
 *
 * The eleven rows the extraction flagged, and the five whose name it lost, are returned too — hidden they would be a
 * quiet claim that the catalogue is complete. `review_state` is what the screen shows beside them.
 */
create or replace function app.programme_catalogue(p_level smallint)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not (app.is_admin() or app.has_permission('progression.view', null)) then
    raise exception 'not allowed to read the badge catalogue' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id, 'code', b.code, 'name_ar', b.name_ar, 'name_source_ar', b.name_source_ar,
             'page', b.source_page, 'source_ref', b.source_ref, 'review_state', b.review_state,
             'items', coalesce(b.requirements -> 'items', '[]'::jsonb),
             'item_count', jsonb_array_length(coalesce(b.requirements -> 'items', '[]'::jsonb)),
             'fixes', coalesce(b.requirements -> 'fixes', '{}'::jsonb))
           order by b.sort_order, b.code)
      from badges b
     where b.programme_level = p_level), '[]'::jsonb);
end $$;

revoke all on function app.programme_catalogue(smallint) from public;
grant execute on function app.programme_catalogue(smallint) to authenticated;

-- ---------------------------------------------------------------- awarding

/**
 * Moves a member up one rank.
 *
 * Refused unless every condition the curriculum states is met — and the refusal carries the numbers, so the screen can
 * say what is missing instead of "not eligible". The conditions are read from `programme_state`, the same answer the
 * leader's screen shows: a button that is offered and then refused, or a rule enforced twice with two different
 * results, is exactly what one source is meant to prevent.
 */
create or replace function app.award_rank(p_member uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_state jsonb;
  v_next jsonb;
  v_id uuid;
begin
  select * into v_m from members where id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to award a rank in this unit' using errcode = '42501';
  end if;

  v_state := app.programme_state(p_member);
  if v_state -> 'next' is null or jsonb_typeof(v_state -> 'next') = 'null' then
    perform app.save_problem('rank_complete');
  end if;
  v_next := v_state -> 'next';
  if not (v_next ->> 'eligible')::boolean then
    perform app.save_problem('rank_not_eligible', jsonb_build_object('blockers', v_next -> 'blockers'));
  end if;

  insert into member_rank_history (organization_id, member_id, programme_level, rank_order, achieved_on, recorded_by, note)
  values (v_m.organization_id, p_member, (v_state ->> 'level')::smallint, (v_next ->> 'order')::smallint,
          app.cairo_today(), app.current_user_id(), nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;

  perform app.audit_write('progression.rank_awarded', 'member_rank_history', v_id, 'create', 'success',
    jsonb_build_object('member_id', p_member, 'level', v_state ->> 'level', 'rank_order', v_next ->> 'order'),
    'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.award_rank(uuid, text) from public;
grant execute on function app.award_rank(uuid, text) to authenticated;

/**
 * Awards one hobby badge to a member.
 *
 * The badge has to belong to the member's own level: a rovers' badge on a cub is not a promotion, it is a data error,
 * and it would then count toward a rank it has nothing to do with.
 */
create or replace function app.award_programme_badge(p_member uuid, p_badge uuid, p_evidence text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_b badges%rowtype;
  v_level smallint;
  v_id uuid;
begin
  select * into v_m from members where id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to award a badge in this unit' using errcode = '42501';
  end if;

  select * into v_b from badges where id = p_badge;
  if not found or v_b.programme_level is null then
    perform app.save_problem('badge_not_found');
  end if;
  if v_b.review_state <> 'verified' then
    perform app.save_problem('badge_under_review', jsonb_build_object('review_state', v_b.review_state));
  end if;

  v_level := app.member_programme_level(p_member);
  if v_level is null or v_b.programme_level <> v_level then
    perform app.save_problem('badge_not_for_stage', jsonb_build_object('badge_level', v_b.programme_level::text,
                                                                      'member_level', coalesce(v_level::text, '')));
  end if;

  if exists (select 1 from member_badges mb where mb.member_id = p_member and mb.badge_id = p_badge
               and mb.status <> 'revoked') then
    perform app.save_problem('badge_already_awarded');
  end if;

  insert into member_badges (member_id, badge_id, status, evidence, awarded_by, awarded_at)
  values (p_member, p_badge, 'approved', nullif(btrim(coalesce(p_evidence, '')), ''), app.current_user_id(), now())
  on conflict (member_id, badge_id) do update
     set status = 'approved', evidence = excluded.evidence, awarded_by = excluded.awarded_by,
         awarded_at = excluded.awarded_at, revoked_at = null, revoke_reason = null
  returning id into v_id;

  perform app.audit_write('progression.badge_awarded', 'member_badges', v_id, 'create', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge, 'level', v_b.programme_level), 'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.award_programme_badge(uuid, uuid, text) from public;
grant execute on function app.award_programme_badge(uuid, uuid, text) to authenticated;

/** Takes a badge back, with the reason kept. A revoked badge is not deleted: the claim existed. */
create or replace function app.revoke_programme_badge(p_member uuid, p_badge uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_id uuid;
begin
  select * into v_m from members where id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to revoke a badge in this unit' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    perform app.save_problem('revoke_reason_required');
  end if;

  update member_badges mb
     set status = 'revoked', revoked_at = now(), revoke_reason = btrim(p_reason)
   where mb.member_id = p_member and mb.badge_id = p_badge and mb.status <> 'revoked'
  returning mb.id into v_id;

  if v_id is null then
    perform app.save_problem('badge_not_awarded');
  end if;

  perform app.audit_write('progression.badge_revoked', 'member_badges', v_id, 'update', 'success',
    jsonb_build_object('member_id', p_member, 'badge_id', p_badge), 'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.revoke_programme_badge(uuid, uuid, text) from public;
grant execute on function app.revoke_programme_badge(uuid, uuid, text) to authenticated;

/**
 * Records one step of the journey, against the rank whose card lists it.
 *
 * The step number is checked against that rank's own count — the source's numbers, 20 / 19 / 18, are the only limit
 * there is. A step outside the card is a typo, not a requirement.
 */
create or replace function app.record_journey_step(p_member uuid, p_rank uuid, p_step smallint)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_r programme_ranks%rowtype;
  v_id uuid;
begin
  select * into v_m from members where id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to record a step in this unit' using errcode = '42501';
  end if;

  select * into v_r from programme_ranks where id = p_rank;
  if not found then
    perform app.save_problem('rank_not_found');
  end if;
  if v_r.programme_level <> coalesce(app.member_programme_level(p_member), -1) then
    perform app.save_problem('rank_not_for_stage', jsonb_build_object('rank_level', v_r.programme_level::text));
  end if;
  if v_r.steps_count is null then
    perform app.save_problem('rank_has_no_steps');
  end if;
  if p_step is null or p_step < 1 or p_step > v_r.steps_count then
    perform app.save_problem('step_out_of_range', jsonb_build_object('max', v_r.steps_count::text));
  end if;

  insert into member_journey_steps (member_id, rank_id, step_no, done_on, recorded_by)
  values (p_member, p_rank, p_step, app.cairo_today(), app.current_user_id())
  on conflict (member_id, rank_id, step_no) do nothing
  returning id into v_id;

  if v_id is null then
    perform app.save_problem('step_already_recorded', jsonb_build_object('step', p_step::text));
  end if;

  perform app.audit_write('progression.step_recorded', 'member_journey_steps', v_id, 'create', 'success',
    jsonb_build_object('member_id', p_member, 'rank_id', p_rank, 'step_no', p_step), 'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.record_journey_step(uuid, uuid, smallint) from public;
grant execute on function app.record_journey_step(uuid, uuid, smallint) to authenticated;

/** Undoes a step recorded by mistake. The audit row keeps that it existed. */
create or replace function app.undo_journey_step(p_member uuid, p_rank uuid, p_step smallint)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_id uuid;
begin
  select * into v_m from members where id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not (app.is_admin() or app.has_permission('progression.manage', v_m.unit_id)) then
    raise exception 'not allowed to undo a step in this unit' using errcode = '42501';
  end if;

  delete from member_journey_steps js
   where js.member_id = p_member and js.rank_id = p_rank and js.step_no = p_step
  returning js.id into v_id;

  if v_id is null then
    perform app.save_problem('step_not_recorded');
  end if;

  perform app.audit_write('progression.step_undone', 'member_journey_steps', v_id, 'delete', 'success',
    jsonb_build_object('member_id', p_member, 'rank_id', p_rank, 'step_no', p_step), 'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.undo_journey_step(uuid, uuid, smallint) from public;
grant execute on function app.undo_journey_step(uuid, uuid, smallint) to authenticated;

-- ---------------------------------------------------------------- the public wrappers
-- Invoker wrappers, like every other module's (0032): the browser calls `public.*`, and the permission is asked inside.

create or replace function public.programme_ladder()
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select coalesce(jsonb_agg(to_jsonb(l) order by l.level), '[]'::jsonb) from app.programme_ladder() l
$$;

create or replace function public.my_programme_units()
returns table (unit_id uuid, unit_code text, unit_name_ar text, scope text)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.my_programme_units()
$$;

create or replace function public.programme_roster(p_unit uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.programme_roster(p_unit)
$$;

create or replace function public.member_progression(p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.member_progression(p_member)
$$;

create or replace function public.programme_catalogue(p_level smallint)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.programme_catalogue(p_level)
$$;

create or replace function public.award_rank(p_member uuid, p_note text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.award_rank(p_member, p_note)
$$;

create or replace function public.award_programme_badge(p_member uuid, p_badge uuid, p_evidence text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.award_programme_badge(p_member, p_badge, p_evidence)
$$;

create or replace function public.revoke_programme_badge(p_member uuid, p_badge uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.revoke_programme_badge(p_member, p_badge, p_reason)
$$;

create or replace function public.record_journey_step(p_member uuid, p_rank uuid, p_step smallint)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.record_journey_step(p_member, p_rank, p_step)
$$;

create or replace function public.undo_journey_step(p_member uuid, p_rank uuid, p_step smallint)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.undo_journey_step(p_member, p_rank, p_step)
$$;

revoke all on function public.programme_ladder() from public, anon;
revoke all on function public.my_programme_units() from public, anon;
revoke all on function public.programme_roster(uuid) from public, anon;
revoke all on function public.member_progression(uuid) from public, anon;
revoke all on function public.programme_catalogue(smallint) from public, anon;
revoke all on function public.award_rank(uuid, text) from public, anon;
revoke all on function public.award_programme_badge(uuid, uuid, text) from public, anon;
revoke all on function public.revoke_programme_badge(uuid, uuid, text) from public, anon;
revoke all on function public.record_journey_step(uuid, uuid, smallint) from public, anon;
revoke all on function public.undo_journey_step(uuid, uuid, smallint) from public, anon;

grant execute on function public.programme_ladder() to authenticated;
grant execute on function public.my_programme_units() to authenticated;
grant execute on function public.programme_roster(uuid) to authenticated;
grant execute on function public.member_progression(uuid) to authenticated;
grant execute on function public.programme_catalogue(smallint) to authenticated;
grant execute on function public.award_rank(uuid, text) to authenticated;
grant execute on function public.award_programme_badge(uuid, uuid, text) to authenticated;
grant execute on function public.revoke_programme_badge(uuid, uuid, text) to authenticated;
grant execute on function public.record_journey_step(uuid, uuid, smallint) to authenticated;
grant execute on function public.undo_journey_step(uuid, uuid, smallint) to authenticated;

-- ---------------------------------------------------------------- the catalogue, called once
--
-- The catalogue lives in five functions now (the split is a size constraint, not a design change). This is the one name
-- `supabase/seed.sql` and this migration call, so the entry point did not move.

create or replace function app.programme_seed_catalogue()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  perform app.programme_seed_ranks_and_rules();
  perform app.programme_seed_badges_1();
  perform app.programme_seed_badges_2();
  perform app.programme_seed_badges_3();
end $$;

revoke all on function app.programme_seed_catalogue() from public;
grant execute on function app.programme_seed_catalogue() to authenticated;

select app.programme_seed_catalogue();
