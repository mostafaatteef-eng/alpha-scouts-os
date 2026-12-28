-- 0243_certificate_illustrated_template.sql — the second design, seeded so it exists before anyone opens the screen.
--
-- The owner asked for an illustrated certificate next to the standard one. A design that has to be built by hand on a
-- screen before it exists is a design nobody can see; so the row and its eleven lines are seeded here, with the same
-- default placement the save path uses (`app.certificate_default_fields()`), and the owner moves them where he wants.
--
-- Idempotent by code: run once, run again, and nothing is duplicated or overwritten. A design he has already edited is
-- never reset by a re-run, which is the whole reason the seed checks for the code before writing.
--
-- What this seed does NOT invent:
--   * the illustrated artwork. `background_path` stays null: the picture is his to upload, and a migration that points
--     at a file nobody has uploaded would render a broken certificate and call it designed.
--   * a QR flag. There is no such column, and the print layer draws the verification QR for every certificate (the
--     design branch's e4870b5). Adding a column no screen reads would be a second home for a fact with one home. If the
--     owner wants the QR optional, that is a column plus a control plus a rule about what a certificate without one
--     means — a separate act, not a seed.
--
-- The colours are the product's own (the palette in the design system), not a claim about the owner's taste.

begin;

do $$
declare
  v_org uuid;
  v_template uuid;
  v_fields jsonb;
begin
  select o.id into v_org from organizations o where o.code = 'alpha-scouts';
  if v_org is null then
    raise notice '0243: no organisation with code alpha-scouts here; skipping the seed';
    return;
  end if;

  select t.id into v_template from certificate_templates t where t.organization_id = v_org and t.code = 'alpha-illustrated';
  if v_template is not null then
    raise notice '0243: alpha-illustrated already exists; nothing written';
    return;
  end if;

  insert into certificate_templates (
    organization_id, code, name_ar, name_en, orientation, border_style, border_color,
    background_color, accent_color, background_path, seal, logo, is_active, created_by)
  values (
    v_org, 'alpha-illustrated', 'شهادة ألفا المصوّرة', 'Alpha illustrated certificate',
    'landscape', 'double', '#0f5c53', '#fffdf7', '#b8860b', null, true, true, true, null)
  returning id into v_template;

  v_fields := app.certificate_default_fields();

  insert into certificate_template_fields (
    template_id, field_key, label_ar, label_en, x_pct, y_pct, width_pct,
    font_size, font_weight, align, color, sort_order)
  select v_template,
         f ->> 'field_key',
         nullif(btrim(coalesce(f ->> 'label_ar', '')), ''),
         nullif(btrim(coalesce(f ->> 'label_en', '')), ''),
         (f ->> 'x_pct')::numeric, (f ->> 'y_pct')::numeric, (f ->> 'width_pct')::numeric,
         (f ->> 'font_size')::numeric, (f ->> 'font_weight')::smallint,
         coalesce(f ->> 'align', 'center'), coalesce(f ->> 'color', '#12211f'),
         coalesce((f ->> 'sort_order')::int, 0)
    from jsonb_array_elements(v_fields) f;

  raise notice '0243: seeded alpha-illustrated with % lines', jsonb_array_length(v_fields);
end $$;

commit;
