-- 0268_member_certificates_and_the_seeded_design.sql — the scout can see his own certificate, and the design the
-- print screens draw is seeded rather than assumed.
--
-- The audit found two halves of one gap:
--
--   1. `certificate_templates` was empty, so `app.certificate_request` and `app.certificates_issue` had no design to
--      read and every ask stopped at «no design». 0243 seeds «شهادة ألفا المصوّرة», but it seeds only when the
--      organisation already exists — and a database built migrations-first has no organisation until `seed.sql`
--      runs. So the seed is now a function that can be called again at any time, and `seed.sql` calls it. A design
--      the owner has already edited is never reset: the function writes only when the code is absent.
--   2. Nothing let a scout read his own certificate. `certificates_list` and `certificate_print` are the staff
--      register and ask `progression.view` / `progression.manage`, which a scout does not hold — correctly. A
--      certificate belongs to the member it was issued for, and the person who hangs it on a wall is that member.
--      `app.my_certificates()` takes no member id (0065's rule: a function with no such parameter can only answer
--      about the caller), and `app.my_certificate_print()` prints one certificate that must belong to the caller.
--
-- Nothing here issues anything. The ask is still the stage leader's (`certificate_request`, 0241) and the grant is
-- still the group leader's (`certificate_decide`, 0242); the member's side is read-only, plus the honest sentence
-- «مستنية اعتماد قائد المجموعة» while an ask is open. A member cannot approve his own certificate, and this file
-- adds no path that would let him.

begin;

-- ---------------------------------------------------------------- the design, as the printer draws it

/**
 * One design, in the exact shape the print screen reads.
 *
 * 0110 builds this object inline inside `app.certificate_print`. It is lifted out here because the member's print
 * function needs the same object, and two copies of a JSON shape drift the first time a column is added. The staff
 * function keeps its own inline build (it is applied, and an applied file is never edited); `verify-schema.mjs`
 * compares the two payloads for the same certificate, so a drift fails the gate instead of printing a blank page.
 */
create or replace function app.certificate_design_payload(p_template uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select jsonb_build_object(
           'id', t.id, 'code', t.code, 'name_ar', t.name_ar, 'name_en', t.name_en,
           'orientation', t.orientation::text, 'border_style', t.border_style,
           'border_color', t.border_color, 'background_color', t.background_color,
           'accent_color', t.accent_color, 'background_path', t.background_path,
           'seal', t.seal, 'logo', t.logo,
           'fields', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'field_key', f.field_key, 'label_ar', f.label_ar, 'label_en', f.label_en,
                      'x_pct', f.x_pct, 'y_pct', f.y_pct, 'width_pct', f.width_pct,
                      'font_size', f.font_size, 'font_weight', f.font_weight,
                      'align', f.align, 'color', f.color, 'sort_order', f.sort_order)
                    order by f.sort_order, f.field_key)
               from certificate_template_fields f where f.template_id = t.id), '[]'::jsonb))
    from certificate_templates t
   where t.id = p_template
$$;

revoke all on function app.certificate_design_payload(uuid) from public;
grant execute on function app.certificate_design_payload(uuid) to authenticated;

-- ---------------------------------------------------------------- the design that already exists in the product

/**
 * Seeds «شهادة ألفا المصوّرة» for one organisation, and answers what it found.
 *
 * Idempotent by code, and it measures its own effect: a seed that writes nothing because it half-failed is the defect
 * this function exists to close, so a fresh seed asserts the eleven lines are there before it returns. A design the
 * owner has since edited is left exactly as it is — the whole reason the check is on the code and not on the row.
 *
 * What it does not invent: the artwork. `background_path` stays null (0243's reasoning), because pointing at a file
 * nobody uploaded renders a broken certificate and calls it designed. The colours are the product's own palette.
 */
create or replace function app.certificate_seed_designs(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_template uuid;
  v_fields int;
  v_expected int := jsonb_array_length(app.certificate_default_fields());
  v_seeded boolean := false;
begin
  if p_org is null or not exists (select 1 from organizations o where o.id = p_org) then
    raise exception 'certificate_seed_designs: no such organisation' using errcode = '22023';
  end if;

  select t.id into v_template
    from certificate_templates t
   where t.organization_id = p_org and t.code = 'alpha-illustrated';

  if v_template is null then
    insert into certificate_templates (
      organization_id, code, name_ar, name_en, orientation, border_style, border_color,
      background_color, accent_color, background_path, seal, logo, is_active, created_by)
    values (
      p_org, 'alpha-illustrated', 'شهادة ألفا المصوّرة', 'Alpha illustrated certificate',
      'landscape', 'double', '#0f5c53', '#fffdf7', '#b8860b', null, true, true, true, null)
    returning id into v_template;
    v_seeded := true;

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
      from jsonb_array_elements(app.certificate_default_fields()) f;
  end if;

  select count(*) into v_fields from certificate_template_fields f where f.template_id = v_template;

  -- Only a seed this call wrote is measured against the standard layout. A design the owner has edited may carry two
  -- lines on purpose, and refusing that would make the seed a rule about his design instead of about its existence.
  if v_seeded and v_fields <> v_expected then
    raise exception 'certificate_seed_designs: the design was seeded with % lines, the layout defines %',
      v_fields, v_expected;
  end if;

  return jsonb_build_object(
    'template', v_template,
    'code', 'alpha-illustrated',
    'seeded', v_seeded,
    'fields', v_fields,
    'active', (select t.is_active from certificate_templates t where t.id = v_template));
end $$;

revoke all on function app.certificate_seed_designs(uuid) from public;

-- The seed runs here when the organisation already exists (production), and from `seed.sql` when it does not (a
-- database built migrations-first). Either way the row exists once, and a second run writes nothing.
do $$
declare
  v_org uuid;
  v_result jsonb;
begin
  select o.id into v_org from organizations o where o.code = 'alpha-scouts';
  if v_org is null then
    raise notice '0268: no organisation yet; seed.sql seeds the certificate design once it exists';
    return;
  end if;

  v_result := app.certificate_seed_designs(v_org);
  raise notice '0268: certificate design % — seeded=%, lines=%',
    v_result ->> 'code', v_result ->> 'seeded', v_result ->> 'fields';

  -- The effect, measured rather than assumed: the table the issuing functions read is no longer empty.
  if not exists (
    select 1 from certificate_templates t
     where t.organization_id = v_org and t.is_active
       and exists (select 1 from certificate_template_fields f where f.template_id = t.id)
  ) then
    raise exception '0268: no active certificate design after the seed';
  end if;
end $$;

-- ---------------------------------------------------------------- the scout's own certificates

/**
 * The certificates issued to the caller, the asks still waiting for a decision, and whether a design exists at all.
 *
 * No member id, on purpose (0065): the account is resolved from the session, so this function cannot be pointed at
 * somebody else. A revoked certificate is listed with its state — «this was issued and then withdrawn» is a fact the
 * holder needs, not something to hide from him.
 *
 * `designReady` is not decoration: without an active design no certificate can be issued to anyone, and a screen that
 * says «لم تصدر شهادتك بعد» in that state is telling the member to wait for something nobody can do. The screen says
 * which of the two it is.
 */
create or replace function app.my_certificates()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_member members%rowtype;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into v_member from members m where m.user_id = v_user order by m.created_at limit 1;
  if not found then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'certificates', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id,
               'serial', c.serial,
               'verification_code', c.verification_code,
               'kind', c.kind::text,
               'subject_ar', c.subject_ar,
               'issued_on', to_char(c.issued_on, 'YYYY-MM-DD'),
               'state', c.state::text,
               'template_name_ar', (select t.name_ar from certificate_templates t where t.id = c.template_id),
               'revoked_on', case when c.revoked_on is null then null
                                  else to_char(c.revoked_on, 'YYYY-MM-DD') end)
             order by c.issued_on desc, c.serial desc)
        from certificates c
       where c.member_id = v_member.id
    ), '[]'::jsonb),
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object(
               'kind', r.kind::text,
               'subject_ar', r.subject_ar,
               'issued_on', to_char(r.issued_on, 'YYYY-MM-DD'),
               'requested_at', to_char(r.requested_at at time zone 'Africa/Cairo', 'YYYY-MM-DD'))
             order by r.requested_at desc)
        from certificate_requests r
       where r.member_id = v_member.id and r.state = 'pending'
    ), '[]'::jsonb),
    'designReady', exists (
      select 1 from certificate_templates t
       where t.organization_id = v_member.organization_id and t.is_active));
end $$;

revoke all on function app.my_certificates() from public;
grant execute on function app.my_certificates() to authenticated;

/**
 * One certificate, printed for the member it belongs to.
 *
 * The same document shape `app.certificate_print` returns, so the print screen and the paper component are the ones
 * that already exist. The difference is the gate: this one answers only for a certificate whose `member_id` is the
 * caller's, and refuses anything else with the same `42501` a permission refusal uses — a scout cannot use it to read
 * a classmate's certificate by guessing an id.
 *
 * The design is returned **as it is now** and the facts **as they were then**, exactly as the staff print does: the
 * snapshot is frozen at issue, and a later rename does not rewrite a certificate on a wall.
 */
create or replace function app.my_certificate_print(p_certificate uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_member members%rowtype;
  v_cert certificates%rowtype;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into v_member from members m where m.user_id = v_user order by m.created_at limit 1;
  if not found then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  select * into v_cert from certificates c where c.id = p_certificate and c.member_id = v_member.id;
  if not found then
    raise exception 'not your certificate' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'template', app.certificate_design_payload(v_cert.template_id),
    'certificates', jsonb_build_array(jsonb_build_object(
      'id', v_cert.id,
      'serial', v_cert.serial,
      'verification_code', v_cert.verification_code,
      'state', v_cert.state::text,
      'snapshot', v_cert.snapshot)));
end $$;

revoke all on function app.my_certificate_print(uuid) from public;
grant execute on function app.my_certificate_print(uuid) to authenticated;

-- ---------------------------------------------------------------- the artwork, for the member it was printed for

-- A design may carry an uploaded background (0108 keeps it in the private `certificates` bucket). The staff print signs
-- it under `progression.view`; a scout holds no such key, so without this rule his own certificate would print without
-- the artwork the organisation chose — a certificate that looks different from the one the office printed, which is the
-- one thing a certificate cannot be. The rule is narrow on purpose: the object may be read only by the member whose own
-- certificate was printed on it, and only while that certificate exists.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    execute 'drop policy if exists certificate_design_read_own on storage.objects';
    execute $p$create policy certificate_design_read_own on storage.objects
      for select to authenticated
      using (bucket_id = 'certificates'
             and exists (
               select 1
                 from certificates c
                 join certificate_templates t on t.id = c.template_id
                 join members m on m.id = c.member_id
                where t.background_path = storage.objects.name
                  and m.user_id = app.current_user_id()))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------- the doors the client calls
-- Invoker rights: the identity stays the session's, and every rule above still runs inside the definer function.

create or replace function public.my_certificates()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.my_certificates()
$$;

revoke all on function public.my_certificates() from public, anon;
grant execute on function public.my_certificates() to authenticated;

create or replace function public.my_certificate_print(p_certificate uuid)
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.my_certificate_print(p_certificate)
$$;

revoke all on function public.my_certificate_print(uuid) from public, anon;
grant execute on function public.my_certificate_print(uuid) to authenticated;

commit;
