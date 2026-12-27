-- 0108_certificate_templates.sql — the design half of M21: what a certificate looks like, and where each line sits.
--
-- A certificate is two things the organisation changes without a developer: **a design** (paper direction, frame,
-- colours, the organisation's seal and logo) and **a set of placed fields** (the scout's name, what the certificate is
-- for, the rank, the date, the serial and its verification code). Both live here as data, because the alternative —
-- a template written into the interface — means every new certificate design is a deploy.
--
-- Three decisions this file makes, and why:
--
--   1. **A field is a code, not a sentence.** `field_key` is one of a closed set, and the database decides what value
--      each one carries (0109 reads the member, the rank and the date). A template that stored the words
--      «اسم الطالب» instead of `member_name` would print the label where the name belongs.
--   2. **Positions are percentages of the page, not millimetres.** The same template has to come out right on A4 and
--      on A5, in a browser preview and in a printed PDF. A percentage is the one number that survives all four.
--   3. **The background is an image the organisation owns.** It lives in a private bucket (`certificates`), and the row
--      holds its object path — never a public URL. A certificate design is not a published photograph, so it does not
--      belong in `media_publications`, which is the consent-gated table for pictures of people.
--
-- Nothing here touches M05/M06. The ranks and badges a certificate names are **read** in 0109 and copied into the
-- certificate's own snapshot; no row of `programme_ranks`, `badges` or `member_badges` is written by this module.

-- ---------------------------------------------------------------- the closed sets

-- What a certificate is issued for. The list is the interface's to translate; a new kind is one line in a migration,
-- and the code — not a free-text word — is what a report groups by.
create type app.certificate_kind as enum ('rank', 'badge', 'activity', 'service', 'participation', 'appreciation');

-- Issued is a fact; revoked is a fact with a reason. A certificate is never deleted: the register keeps both, because
-- "this serial was issued and then withdrawn" is what a verifier needs to know.
create type app.certificate_state as enum ('issued', 'revoked');

create type app.certificate_orientation as enum ('landscape', 'portrait');

-- ---------------------------------------------------------------- the template

create table if not exists certificate_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9-]{3,32}$'),
  name_ar text not null check (btrim(name_ar) <> ''),
  name_en text,
  orientation app.certificate_orientation not null default 'landscape',
  -- The frame is a style the interface draws, not an image: four styles cover the shapes an organisation asks for,
  -- and a frame that is drawn can never be the wrong resolution.
  border_style text not null default 'double' check (border_style in ('none', 'single', 'double', 'ornament')),
  border_color text not null default '#0f5c53' check (border_color ~ '^#[0-9a-f]{6}$'),
  background_color text not null default '#ffffff' check (background_color ~ '^#[0-9a-f]{6}$'),
  accent_color text not null default '#b8860b' check (accent_color ~ '^#[0-9a-f]{6}$'),
  -- An object path in the private `certificates` bucket. NULL is a template that draws its own paper.
  background_path text,
  seal boolean not null default true,
  logo boolean not null default true,
  is_active boolean not null default true,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, code)
);

comment on table certificate_templates is
  'The designs a certificate can be printed on. One row is one design; its fields are in certificate_template_fields.';
comment on column certificate_templates.background_path is
  'Object path in the private `certificates` bucket, never a public URL: a design is read through a signed link.';
comment on column certificate_templates.is_active is
  'A retired design keeps every certificate already printed on it; it is simply not offered for a new batch.';

create trigger certificate_templates_touch before update on certificate_templates
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------- the placed fields

create table if not exists certificate_template_fields (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references certificate_templates(id) on delete cascade,
  field_key text not null check (field_key in (
    'member_name', 'subject', 'rank', 'activity', 'date', 'serial', 'verification_code',
    'org_name', 'header', 'footer', 'signature', 'custom')),
  -- A label is used by the two keys that carry words of the organisation's own (`header`, `footer`, `signature`,
  -- `custom`). Every other key takes its value from the record, so a label there would be a second name for it.
  label_ar text,
  label_en text,
  x_pct numeric(5, 2) not null check (x_pct >= 0 and x_pct <= 100),
  y_pct numeric(5, 2) not null check (y_pct >= 0 and y_pct <= 100),
  width_pct numeric(5, 2) not null check (width_pct > 0 and width_pct <= 100),
  font_size numeric(4, 1) not null default 14 check (font_size between 6 and 96),
  font_weight smallint not null default 500 check (font_weight in (400, 500, 600, 700)),
  align text not null default 'center' check (align in ('start', 'center', 'end')),
  color text not null default '#12211f' check (color ~ '^#[0-9a-f]{6}$'),
  sort_order int not null default 0
);

comment on table certificate_template_fields is
  'Where each line of a certificate sits, as a percentage of the page. A field is a code (member_name, date, serial…), '
  'so the value is read from the record and never typed into the template.';

-- One placement per key, except `custom`, which a design may use more than once (a line of scripture and a line of
-- dedication are both custom fields). A partial index says exactly that; a plain unique constraint would forbid it.
create unique index if not exists certificate_fields_key_idx
  on certificate_template_fields (template_id, field_key)
  where field_key <> 'custom';

create index if not exists certificate_fields_template_idx
  on certificate_template_fields (template_id, sort_order);

-- ---------------------------------------------------------------- the standard layout, in one place

/**
 * The eleven lines a certificate starts with, and where they sit on a landscape page.
 *
 * A new template is created with this layout rather than with nothing: an empty certificate is not a design an
 * administrator can judge, and asking them to place eleven fields before they can see anything is how a feature is
 * abandoned. The numbers are the product's own starting point, not the owner's design — the screen moves them.
 */
create or replace function app.certificate_default_fields()
returns jsonb
language sql
immutable
as $$
  select jsonb_build_array(
    jsonb_build_object('field_key', 'header',   'label_ar', 'بسم الله الرحمن الرحيم', 'x_pct', 20, 'y_pct', 7,  'width_pct', 60, 'font_size', 12, 'font_weight', 400, 'align', 'center', 'color', '#5b6b68', 'sort_order', 1),
    jsonb_build_object('field_key', 'org_name', 'x_pct', 20, 'y_pct', 14, 'width_pct', 60, 'font_size', 16, 'font_weight', 600, 'align', 'center', 'color', '#0f5c53', 'sort_order', 2),
    jsonb_build_object('field_key', 'subject',  'x_pct', 15, 'y_pct', 24, 'width_pct', 70, 'font_size', 22, 'font_weight', 700, 'align', 'center', 'color', '#12211f', 'sort_order', 3),
    jsonb_build_object('field_key', 'member_name', 'x_pct', 15, 'y_pct', 38, 'width_pct', 70, 'font_size', 30, 'font_weight', 700, 'align', 'center', 'color', '#12211f', 'sort_order', 4),
    jsonb_build_object('field_key', 'rank',     'x_pct', 15, 'y_pct', 51, 'width_pct', 70, 'font_size', 16, 'font_weight', 500, 'align', 'center', 'color', '#12211f', 'sort_order', 5),
    jsonb_build_object('field_key', 'activity', 'x_pct', 15, 'y_pct', 58, 'width_pct', 70, 'font_size', 14, 'font_weight', 400, 'align', 'center', 'color', '#5b6b68', 'sort_order', 6),
    jsonb_build_object('field_key', 'date',     'x_pct', 15, 'y_pct', 70, 'width_pct', 70, 'font_size', 13, 'font_weight', 400, 'align', 'center', 'color', '#12211f', 'sort_order', 7),
    jsonb_build_object('field_key', 'serial',   'x_pct', 6,  'y_pct', 89, 'width_pct', 30, 'font_size', 10, 'font_weight', 400, 'align', 'start',  'color', '#5b6b68', 'sort_order', 8),
    jsonb_build_object('field_key', 'verification_code', 'x_pct', 64, 'y_pct', 89, 'width_pct', 30, 'font_size', 10, 'font_weight', 400, 'align', 'end', 'color', '#5b6b68', 'sort_order', 9),
    jsonb_build_object('field_key', 'signature', 'label_ar', 'قائد المجموعة', 'x_pct', 62, 'y_pct', 78, 'width_pct', 30, 'font_size', 12, 'font_weight', 500, 'align', 'center', 'color', '#12211f', 'sort_order', 10),
    jsonb_build_object('field_key', 'footer',   'label_ar', 'تُتحقّق صحة الشهادة بالرقم التسلسلي وكود التحقق على موقع المجموعة', 'x_pct', 10, 'y_pct', 93, 'width_pct', 80, 'font_size', 9, 'font_weight', 400, 'align', 'center', 'color', '#5b6b68', 'sort_order', 11)
  )
$$;

revoke all on function app.certificate_default_fields() from public;
grant execute on function app.certificate_default_fields() to authenticated;

-- ---------------------------------------------------------------- the bucket the designs live in

-- Guarded: a local database and the in-process test database have no `storage` schema, and a migration that assumes
-- one aborts on every machine that is not Supabase.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('certificates', 'certificates', false, 5242880,
            array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false;

    execute 'drop policy if exists certificate_design_read on storage.objects';
    execute $p$create policy certificate_design_read on storage.objects
      for select to authenticated
      using (bucket_id = 'certificates'
             and (app.is_admin()
                  or app.has_permission('progression.view', null)
                  or app.has_permission('progression.manage', null)))$p$;

    execute 'drop policy if exists certificate_design_insert on storage.objects';
    execute $p$create policy certificate_design_insert on storage.objects
      for insert to authenticated
      with check (bucket_id = 'certificates' and (app.is_admin() or app.has_permission('progression.manage', null)))$p$;

    execute 'drop policy if exists certificate_design_update on storage.objects';
    execute $p$create policy certificate_design_update on storage.objects
      for update to authenticated
      using (bucket_id = 'certificates' and (app.is_admin() or app.has_permission('progression.manage', null)))$p$;

    -- Replacing a design leaves the old file behind on purpose: a certificate already printed names a path, and a
    -- deleted object would turn a printed serial into a broken page.
    execute 'drop policy if exists certificate_design_delete on storage.objects';
  end if;
end $$;

-- ---------------------------------------------------------------- access

alter table certificate_templates enable row level security;
alter table certificate_template_fields enable row level security;

-- Designs are the organisation's own artwork, not member data: anyone who may read the programme may read them. Every
-- write goes through `app.certificate_template_save` (0109), which asks `progression.manage` in one place.
drop policy if exists certificate_templates_read on certificate_templates;
create policy certificate_templates_read on certificate_templates for select to authenticated
  using (app.is_admin() or app.has_permission('progression.view', null) or app.has_permission('progression.manage', null));

drop policy if exists certificate_templates_admin_write on certificate_templates;
create policy certificate_templates_admin_write on certificate_templates for all to authenticated
  using (app.is_admin()) with check (app.is_admin());

drop policy if exists certificate_fields_read on certificate_template_fields;
create policy certificate_fields_read on certificate_template_fields for select to authenticated
  using (app.is_admin() or app.has_permission('progression.view', null) or app.has_permission('progression.manage', null));

drop policy if exists certificate_fields_admin_write on certificate_template_fields;
create policy certificate_fields_admin_write on certificate_template_fields for all to authenticated
  using (app.is_admin()) with check (app.is_admin());
