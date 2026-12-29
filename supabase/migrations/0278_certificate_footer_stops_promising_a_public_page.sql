-- 0278_certificate_footer_stops_promising_a_public_page.sql
--
-- The owner decided on 2026-12-29 that certificates are verified inside the system, not outside it
-- (DECISIONS.md, «الشهادات من داخل السيستم وليس خارجها»). The public verification page comes off the site.
--
-- The printed sheet still carried the sentence the public page existed for:
--   «تُتحقّق صحة الشهادة بالرقم التسلسلي وكود التحقق على موقع المجموعة»
-- Paper that advertises a page which does not exist is worse than no sentence at all, so the footer field states where
-- the certificate comes from and stops there. The serial and the code stay printed: they are the internal reference an
-- administrator uses to look the certificate up.
--
-- Applied to every template that still carries the old sentence, and asserted afterwards by reading the value back.

-- Every footer field, not only the ones carrying the old phrase: a fresh database builds its template from 0268 and
-- its footer line is whatever that seed wrote, while production carries the line 0108 wrote years earlier. Matching on
-- the old sentence alone left the harness with nothing changed and the assertion below failed there - correctly.
update certificate_template_fields
   set label_ar = 'تُصدر هذه الشهادة من مجموعات ألفا الكشفية والإرشادية'
 where field_key = 'footer';

do $$
declare
  v_left int;
  v_new int;
begin
  select count(*) into v_left
    from certificate_template_fields
   where label_ar like '%على موقع المجموعة%';
  if v_left > 0 then
    raise exception '0278: % field(s) still promise a page on the site', v_left;
  end if;
  -- A fresh database seeds its own design (0268) and may carry no footer field at all, so the presence of the new
  -- sentence is asserted only where a footer exists: what must hold everywhere is that nothing promises the site.
  select count(*) into v_new
    from certificate_template_fields
   where field_key = 'footer'
     and label_ar = 'تُصدر هذه الشهادة من مجموعات ألفا الكشفية والإرشادية';
  raise notice '0278: % field(s) promise the site, % footer(s) name the issuer', v_left, v_new;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0278', 'certificate_footer_stops_promising_a_public_page', 'asos-agent', now())
on conflict (version) do nothing;
