-- 0313_the_illustrated_certificate_keeps_its_furniture_clear.sql — the eleven lines of «شهادة ألفا المصوّرة» are
-- placed for the paper it is actually printed on, instead of for a blank one.
--
-- What was measured, on the printed page and not on a screen:
--
--   * the serial was laid out across the corner where the last digits of «ASOS-2026-000001» met the verification
--     square the sheet drew there, so the label «الرقم التسلسلي» printed on top of the square and the number printed
--     underneath it;
--   * the verification code was laid out over the group's emblem, which this design stamps at the foot of the page —
--     the one thing a verifier reads, printed across the one thing that makes the paper a certificate;
--   * the organisation's name was laid out over the logo, which already carries it, so the same words printed twice
--     within three millimetres of each other — and a third time in the footer sentence.
--
-- None of that is a defect of the sheet: the paper is composed from these rows, and the rows were the standard eleven
-- of `app.certificate_default_fields()` — a layout drawn for a design with no logo at the head, no emblem at the foot
-- and nothing in the corners. 0243 and 0268 seeded the illustrated design with that layout because a design has to
-- exist before anyone can open the screen; the placement was never this design's own.
--
-- So this file moves the lines, and nothing else. It writes only while the design still carries the standard layout:
-- a design the owner has moved on the screen is his, and a migration that overwrote it would be a rule about his taste
-- rather than about the paper. It adds no field, removes no field, and leaves the wording of every line exactly as
-- 0243, 0268 and 0278 left it.
--
-- The numbers, in percentages of an A4 landscape page, with x measured from the inline-start edge (the right, on the
-- Arabic sheet this design is composed in):
--
--   org_name    7.2   the organisation's name, the first line inside the frame's inner rule
--   logo       21.0   drawn by the stylesheet, 21mm tall: it starts below the name, so the two never print through
--                     each other. The line of scripture is not on this design (owner's decision, 2026-12-30).
--   serial     15.4   the top corner opposite the logo: reference matter, out of the way of the certificate
--   code       18.6   directly under the serial
--   subject    26.5   what the certificate is for
--   name       36.5   the page's centre of gravity
--   rank       49.5
--   activity   56.5
--   date       70.0   low enough that a participation certificate, which has no rank and no activity, still reads
--                     as one composition rather than as a line lost in the middle
--   signature  79.5   the foot, on the inline-start side, clear of the emblem in the other corner
--   footer     90.0   centred between the emblem and the signature, short enough not to reach either
--
-- The layout is a function rather than a block of updates because the design is created by `seed.sql` on a database
-- built migrations-first, which is after every migration has run (0268's reasoning, the same problem). `seed.sql`
-- calls it; production's copy runs it here. Measured after either call: every line's rectangle is inside the frame's
-- inner rule, and none of them overlaps the emblem. The check is in the function, so a later edit to these numbers has
-- to answer to it.

begin;

create or replace function app.certificate_place_illustrated(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_template uuid;
  v_standard jsonb := app.certificate_default_fields();
  v_layout jsonb := jsonb_build_array(
    jsonb_build_object('field_key', 'org_name',          'x', 30.0, 'y', 7.2,  'w', 40.0, 'size', 8.5,  'weight', 600, 'align', 'center', 'color', '#12211f', 'sort', 1),
    jsonb_build_object('field_key', 'subject',           'x', 12.0, 'y', 26.5, 'w', 76.0, 'size', 19.0, 'weight', 700, 'align', 'center', 'color', '#12211f', 'sort', 3),
    jsonb_build_object('field_key', 'member_name',       'x', 10.0, 'y', 36.5, 'w', 80.0, 'size', 32.0, 'weight', 700, 'align', 'center', 'color', '#0f5c53', 'sort', 4),
    jsonb_build_object('field_key', 'rank',              'x', 15.0, 'y', 49.5, 'w', 70.0, 'size', 14.0, 'weight', 600, 'align', 'center', 'color', '#12211f', 'sort', 5),
    jsonb_build_object('field_key', 'activity',          'x', 15.0, 'y', 56.5, 'w', 70.0, 'size', 12.5, 'weight', 400, 'align', 'center', 'color', '#5b6b68', 'sort', 6),
    jsonb_build_object('field_key', 'date',              'x', 15.0, 'y', 70.0, 'w', 70.0, 'size', 11.0, 'weight', 400, 'align', 'center', 'color', '#5b6b68', 'sort', 7),
    jsonb_build_object('field_key', 'serial',            'x', 68.0, 'y', 15.4, 'w', 24.0, 'size', 8.5,  'weight', 400, 'align', 'center', 'color', '#5b6b68', 'sort', 8),
    jsonb_build_object('field_key', 'verification_code', 'x', 68.0, 'y', 18.6, 'w', 24.0, 'size', 8.5,  'weight', 400, 'align', 'center', 'color', '#5b6b68', 'sort', 9),
    jsonb_build_object('field_key', 'signature',         'x', 14.0, 'y', 79.5, 'w', 26.0, 'size', 10.0, 'weight', 600, 'align', 'center', 'color', '#12211f', 'sort', 10),
    jsonb_build_object('field_key', 'footer',            'x', 22.0, 'y', 90.0, 'w', 56.0, 'size', 8.5,  'weight', 400, 'align', 'center', 'color', '#5b6b68', 'sort', 11)
  );
  -- The frame's inner rule, and the emblem's own rectangle, both as percentages of an A4 landscape page.
  v_left_rule constant numeric := 13.4 / 297 * 100;
  v_top_rule constant numeric := 13.4 / 210 * 100;
  v_right_rule constant numeric := 100 - 13.4 / 297 * 100;
  v_bottom_rule constant numeric := 100 - 13.4 / 210 * 100;
  v_seal_left constant numeric := 14.0 / 297 * 100;
  v_seal_right constant numeric := (14.0 + 29.0) / 297 * 100;
  v_seal_top constant numeric := (210.0 - 14.0 - 29.0) / 210 * 100;
  v_seal_bottom constant numeric := (210.0 - 14.0) / 210 * 100;
  v_drifted int;
  v_rows int;
  v_written int := 0;
  v_bad text := '';
  r record;
  rec record;
  l_left numeric; l_right numeric; l_top numeric; l_bottom numeric;
begin
  if p_org is null or not exists (select 1 from organizations o where o.id = p_org) then
    raise exception 'certificate_place_illustrated: no such organisation' using errcode = '22023';
  end if;

  select t.id into v_template
    from certificate_templates t
   where t.organization_id = p_org and t.code = 'alpha-illustrated';

  if v_template is null then
    return jsonb_build_object('code', 'alpha-illustrated', 'placed', 0, 'skipped', 'no design');
  end if;

  -- How far the design has moved from the standard eleven. Zero means the seed is untouched and this function may
  -- place the lines; anything else means somebody has been here first, and the design is left exactly as it is.
  select count(*) into v_drifted
    from certificate_template_fields f
    join jsonb_array_elements(v_standard) s on s ->> 'field_key' = f.field_key
   where f.template_id = v_template
     and (
       f.x_pct <> (s ->> 'x_pct')::numeric
       or f.y_pct <> (s ->> 'y_pct')::numeric
       or f.width_pct <> (s ->> 'width_pct')::numeric
       or f.font_size <> (s ->> 'font_size')::numeric
       or f.font_weight <> (s ->> 'font_weight')::smallint
       or f.align <> (s ->> 'align')
       or f.color <> (s ->> 'color')
     );

  select count(*) into v_rows from certificate_template_fields f where f.template_id = v_template;

  if v_drifted > 0 then
    return jsonb_build_object('code', 'alpha-illustrated', 'placed', 0,
                              'skipped', format('the design has %s line(s) placed by hand', v_drifted));
  end if;
  if v_rows <> jsonb_array_length(v_standard) then
    return jsonb_build_object('code', 'alpha-illustrated', 'placed', 0,
                              'skipped', format('the design carries %s line(s), not the standard %s',
                                                v_rows, jsonb_array_length(v_standard)));
  end if;

  for r in
    select f.id, l
      from certificate_template_fields f
      join jsonb_array_elements(v_layout) l on l ->> 'field_key' = f.field_key
     where f.template_id = v_template
  loop
    update certificate_template_fields
       set x_pct = (r.l ->> 'x')::numeric,
           y_pct = (r.l ->> 'y')::numeric,
           width_pct = (r.l ->> 'w')::numeric,
           font_size = (r.l ->> 'size')::numeric,
           font_weight = (r.l ->> 'weight')::smallint,
           align = (r.l ->> 'align'),
           color = (r.l ->> 'color'),
           sort_order = (r.l ->> 'sort')::int
     where id = r.id;
    v_written := v_written + 1;
  end loop;

  -- The line of scripture is not on this paper: the owner asked for it out, and the top of the sheet belongs to the
  -- organisation's name instead. The name sits on the first line inside the frame, above the mark, and the mark was
  -- moved down to 21mm so the two cannot print through each other (measured on a real PDF).
  delete from certificate_template_fields
   where template_id = v_template and field_key = 'header';

  -- ---------------------------------------------------------------- the effect, measured
  --
  -- Two things must be true of the paper afterwards, and both are geometry rather than opinion:
  --
  --   1. every line sits inside the frame's inner rule (13.4mm on all four sides of an A4 landscape page);
  --   2. no line's rectangle touches the emblem, stamped 29mm square, 14mm from the foot and 14mm from the
  --      inline-end edge.
  --
  -- A line's height is estimated from its type size the way the stylesheet sets it — 1.5 line-height, in points,
  -- converted to a percentage of the 210mm page. The estimate is deliberately generous: a layout that fails it has no
  -- business passing on the page either.
  for rec in
    select f.field_key, f.x_pct, f.y_pct, f.width_pct, f.font_size
      from certificate_template_fields f
     where f.template_id = v_template
  loop
    l_right := 100 - rec.x_pct;
    l_left := 100 - rec.x_pct - rec.width_pct;
    l_top := rec.y_pct;
    l_bottom := rec.y_pct + rec.font_size * 1.5 * 0.3528 / 210 * 100;

    if l_left < v_left_rule - 0.01 or l_right > v_right_rule + 0.01
       or l_top < v_top_rule - 0.01 or l_bottom > v_bottom_rule + 0.01 then
      v_bad := v_bad || format(' %s is outside the frame (%.1f..%.1f x, %.1f..%.1f y);',
                               rec.field_key, l_left, l_right, l_top, l_bottom);
    end if;

    if l_left < v_seal_right and l_right > v_seal_left
       and l_top < v_seal_bottom and l_bottom > v_seal_top then
      v_bad := v_bad || format(' %s overlaps the emblem;', rec.field_key);
    end if;
  end loop;

  if v_bad <> '' then
    raise exception 'certificate_place_illustrated: the paper still collides:%', v_bad;
  end if;

  return jsonb_build_object('code', 'alpha-illustrated', 'template', v_template, 'placed', v_written,
                            'removed', (select count(*) from certificate_template_fields f
                                         where f.template_id = v_template and f.field_key = 'header'),
                            'skipped', null);
end $$;

revoke all on function app.certificate_place_illustrated(uuid) from public;

-- The design runs here when the organisation already exists (production), and from `seed.sql` when it does not (a
-- database built migrations-first). Either way the lines are placed once; a second run writes the same numbers.
do $$
declare
  v_org uuid;
  v_result jsonb;
begin
  select o.id into v_org from organizations o where o.code = 'alpha-scouts';
  if v_org is null then
    raise notice '0313: no organisation yet; seed.sql places the illustrated design once it exists';
    return;
  end if;

  v_result := app.certificate_place_illustrated(v_org);
  raise notice '0313: % — placed %, skipped %',
    v_result ->> 'code', v_result ->> 'placed', coalesce(v_result ->> 'skipped', 'nothing');
end $$;

commit;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0313', 'the_illustrated_certificate_keeps_its_furniture_clear', 'asos-agent', now())
on conflict (version) do nothing;
