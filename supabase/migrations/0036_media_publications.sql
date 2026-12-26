-- 0036_media_publications.sql — published media, with the consent that allows publishing it.
--
-- Until now the public page carried a poster as a file in the repository. That is the wrong place for a
-- photograph of a child: a file has no consent, no record of who approved it, and no way to withdraw it
-- without a deploy. A publication is a row here, and the row is what the page reads.
--
-- The rules this migration puts in the database, not in the screen:
--   1. **Nothing is public unless it is `published`.** Row level security lets an anonymous visitor read
--      published rows only, and the grant on the table is column by column, so the approver's identity
--      is never part of what a visitor can ask for.
--   2. **Published means consent was recorded.** The check constraint refuses `published` without a
--      consent basis, who gave it and when — the state cannot be reached by forgetting a form field.
--   3. **Withdrawing keeps the reason.** An unpublished row must say why, and the reason is audited.
--   4. **The bucket is the store, the row is the path.** Images live in Supabase Storage; the table holds
--      the object path. No image path is written in the application code.

create table if not exists media_publications (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  kind text not null default 'image' check (kind in ('image', 'poster')),
  title_ar text not null,
  title_en text,
  description_ar text,
  description_en text,
  alt_ar text not null,
  alt_en text,
  display_order integer not null default 100,
  status text not null default 'draft' check (status in ('draft', 'published', 'unpublished')),
  -- Consent is about a person, and that person may have no account here: a guardian signs a form, not a
  -- login. The name and the date are the record; a user id is attached when the approver has one.
  consent_basis text check (consent_basis is null or consent_basis in ('organization_owner', 'guardian_written', 'staff_release')),
  consent_given_by text,
  consent_recorded_on date,
  consent_note text,
  uploaded_by uuid references profiles(id),
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  published_at timestamptz,
  unpublished_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint media_published_requires_consent check (
    status <> 'published'
    or (consent_basis is not null and consent_given_by is not null and consent_recorded_on is not null and approved_at is not null)
  ),
  constraint media_unpublished_requires_reason check (
    status <> 'unpublished' or (unpublished_reason is not null and btrim(unpublished_reason) <> '')
  )
);

comment on table media_publications is
  'Media approved for the public page. A row is the publication; the image itself lives in Supabase Storage.';
comment on column media_publications.consent_given_by is
  'Who gave publication consent, by name. A guardian may never have an account in this system.';

create index if not exists media_publications_public_idx
  on media_publications (display_order, published_at desc)
  where status = 'published';

alter table media_publications enable row level security;

-- Supabase grants new tables to anon/authenticated by default. Take that back and grant deliberately:
-- a visitor may read the columns the page needs, and nothing about who approved the row.
revoke all on media_publications from anon, authenticated;
grant select (id, kind, title_ar, title_en, description_ar, description_en, alt_ar, alt_en,
              storage_path, display_order, status, published_at) on media_publications to anon;
grant select on media_publications to authenticated;

drop policy if exists media_publications_public_read on media_publications;
create policy media_publications_public_read on media_publications
  for select to anon
  using (status = 'published');

drop policy if exists media_publications_staff_read on media_publications;
create policy media_publications_staff_read on media_publications
  for select to authenticated
  using (app.has_permission('media.view'));

-- ---------------------------------------------------------------- reading and writing

create or replace function app.list_media_publications()
returns table (
  id uuid, kind text, title_ar text, title_en text, description_ar text, description_en text,
  alt_ar text, alt_en text, storage_path text, display_order integer, status text,
  consent_basis text, consent_given_by text, consent_recorded_on date,
  published_at timestamptz, unpublished_reason text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.has_permission('media.view') then
    raise exception 'not allowed to read the media list' using errcode = '42501';
  end if;
  return query
    select m.id, m.kind, m.title_ar, m.title_en, m.description_ar, m.description_en,
           m.alt_ar, m.alt_en, m.storage_path, m.display_order, m.status,
           m.consent_basis, m.consent_given_by, m.consent_recorded_on,
           m.published_at, m.unpublished_reason
    from media_publications m
    order by m.display_order, m.created_at;
end $$;

create or replace function app.create_media_publication(
  p_storage_path text,
  p_kind text,
  p_title_ar text,
  p_title_en text,
  p_description_ar text,
  p_description_en text,
  p_alt_ar text,
  p_alt_en text,
  p_display_order integer,
  p_consent_basis text,
  p_consent_given_by text,
  p_consent_recorded_on date
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_id uuid;
begin
  if not app.has_permission('media.create') then
    raise exception 'not allowed to add media' using errcode = '42501';
  end if;
  if coalesce(btrim(p_storage_path), '') = '' or coalesce(btrim(p_title_ar), '') = '' then
    raise exception 'a publication needs a stored file and an Arabic title' using errcode = '22023';
  end if;

  insert into media_publications (
    storage_path, kind, title_ar, title_en, description_ar, description_en, alt_ar, alt_en,
    display_order, consent_basis, consent_given_by, consent_recorded_on, uploaded_by
  ) values (
    btrim(p_storage_path), coalesce(p_kind, 'image'), btrim(p_title_ar), p_title_en,
    p_description_ar, p_description_en, coalesce(nullif(btrim(p_alt_ar), ''), p_title_ar), p_alt_en,
    coalesce(p_display_order, 100), p_consent_basis, p_consent_given_by, p_consent_recorded_on,
    app.current_user_id()
  )
  returning id into v_id;

  perform app.audit_write('media.created', 'media_publications', v_id, 'create', 'success',
    jsonb_build_object('kind', p_kind, 'path', p_storage_path), 'internal');
  return v_id;
end $$;

create or replace function app.publish_media(p_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_row media_publications%rowtype;
begin
  if not app.has_permission('media.approve') then
    raise exception 'not allowed to publish media' using errcode = '42501';
  end if;
  select * into v_row from media_publications where id = p_id for update;
  if not found then
    raise exception 'no such publication' using errcode = 'P0002';
  end if;
  -- Consent is checked by the constraint, so this update fails in the database's own words rather than
  -- publishing a photograph whose consent was never recorded.
  update media_publications
     set status = 'published', approved_by = app.current_user_id(), approved_at = now(),
         published_at = now(), unpublished_reason = null, updated_at = now()
   where id = p_id;

  perform app.audit_write('media.published', 'media_publications', p_id, 'approve', 'success',
    jsonb_build_object('path', v_row.storage_path, 'title', v_row.title_ar), 'internal');
end $$;

create or replace function app.unpublish_media(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_row media_publications%rowtype;
begin
  if not app.has_permission('media.approve') then
    raise exception 'not allowed to unpublish media' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'unpublishing needs a reason' using errcode = '22023';
  end if;
  select * into v_row from media_publications where id = p_id for update;
  if not found then
    raise exception 'no such publication' using errcode = 'P0002';
  end if;

  update media_publications
     set status = 'unpublished', unpublished_reason = btrim(p_reason), updated_at = now()
   where id = p_id;

  perform app.audit_write('media.unpublished', 'media_publications', p_id, 'archive', 'success',
    jsonb_build_object('path', v_row.storage_path, 'reason', btrim(p_reason)), 'internal');
end $$;

revoke all on function app.list_media_publications() from public;
grant execute on function app.list_media_publications() to authenticated;
revoke all on function app.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date) from public;
grant execute on function app.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date) to authenticated;
revoke all on function app.publish_media(uuid) from public;
grant execute on function app.publish_media(uuid) to authenticated;
revoke all on function app.unpublish_media(uuid, text) from public;
grant execute on function app.unpublish_media(uuid, text) to authenticated;

-- ---------------------------------------------------------------- public wrappers (PostgREST)

create or replace function public.list_media_publications()
returns table (
  id uuid, kind text, title_ar text, title_en text, description_ar text, description_en text,
  alt_ar text, alt_en text, storage_path text, display_order integer, status text,
  consent_basis text, consent_given_by text, consent_recorded_on date,
  published_at timestamptz, unpublished_reason text
)
language sql stable security invoker set search_path = public, app
as $$ select * from app.list_media_publications() $$;

create or replace function public.create_media_publication(
  p_storage_path text, p_kind text, p_title_ar text, p_title_en text,
  p_description_ar text, p_description_en text, p_alt_ar text, p_alt_en text,
  p_display_order integer, p_consent_basis text, p_consent_given_by text, p_consent_recorded_on date
)
returns uuid
language sql security invoker set search_path = public, app
as $$
  select app.create_media_publication($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
$$;

create or replace function public.publish_media(p_id uuid)
returns void
language sql security invoker set search_path = public, app
as $$ select app.publish_media(p_id) $$;

create or replace function public.unpublish_media(p_id uuid, p_reason text)
returns void
language sql security invoker set search_path = public, app
as $$ select app.unpublish_media(p_id, p_reason) $$;

revoke all on function public.list_media_publications() from public;
revoke all on function public.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date) from public;
revoke all on function public.publish_media(uuid) from public;
revoke all on function public.unpublish_media(uuid, text) from public;
revoke all on function public.list_media_publications() from anon, service_role;
revoke all on function public.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date) from anon, service_role;
revoke all on function public.publish_media(uuid) from anon, service_role;
revoke all on function public.unpublish_media(uuid, text) from anon, service_role;
grant execute on function public.list_media_publications() to authenticated;
grant execute on function public.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date) to authenticated;
grant execute on function public.publish_media(uuid) to authenticated;
grant execute on function public.unpublish_media(uuid, text) to authenticated;

-- Publishing to the public page is an administrator's act. The role templates in 0012 gave the admin
-- media.view/create/update; approving is the one that makes something visible to the world, so it is
-- granted here explicitly rather than inferred from the module.
insert into role_permissions (role_code, permission_code) values ('admin', 'media.approve')
on conflict do nothing;

-- ---------------------------------------------------------------- storage

-- The bucket belongs to the project, not to this database, so it is created only where a storage schema
-- exists (a Supabase project). The test harness has none, and skips this block.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('media-public', 'media-public', true, 5242880,
            array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end $$;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    execute 'drop policy if exists media_public_read on storage.objects';
    execute $p$create policy media_public_read on storage.objects
      for select using (bucket_id = 'media-public')$p$;
    execute 'drop policy if exists media_staff_insert on storage.objects';
    execute $p$create policy media_staff_insert on storage.objects
      for insert to authenticated
      with check (bucket_id = 'media-public' and app.has_permission('media.create'))$p$;
    execute 'drop policy if exists media_staff_update on storage.objects';
    execute $p$create policy media_staff_update on storage.objects
      for update to authenticated
      using (bucket_id = 'media-public' and app.has_permission('media.create'))$p$;
    execute 'drop policy if exists media_staff_delete on storage.objects';
    execute $p$create policy media_staff_delete on storage.objects
      for delete to authenticated
      using (bucket_id = 'media-public' and app.has_permission('media.create'))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------- the five rows that exist today

-- The bazaar poster and the four cleaned activity photographs. The owner gave publication consent for
-- them on 26 December 2026; that statement is the consent basis recorded on each row. The logo is printed
-- inside each photograph, so the page draws no badge over it.
insert into media_publications (
  storage_path, kind, title_ar, title_en, description_ar, description_en, alt_ar, alt_en,
  display_order, status, consent_basis, consent_given_by, consent_recorded_on, approved_at, published_at
) values
  ('bazaar-alpha.jpg', 'poster', 'بازار ألفا', 'Alpha Bazaar',
   'بازار خيري ينظمه الأعضاء وأولياء الأمور، والدخل يذهب إلى أنشطة المجموعات.',
   'A charity bazaar run by members and guardians; the proceeds go to the groups'' activities.',
   'بوستر بازار ألفا: عنوان بالخط الكبير، وخلفية ورقية بزينة زرقاء وصفراء.',
   'Alpha Bazaar poster: a large headline on a paper background with blue and yellow decoration.',
   10, 'published', 'organization_owner', 'Mostafa Atef', date '2026-12-26', now(), now()),
  ('activity-kayak.jpg', 'image', 'رحلة تجديف', 'A kayaking day',
   'من أنشطة المجموعة: التدريب على الماء والثقة بالنفس.',
   'From the group''s activities: time on the water, and confidence built by doing it.',
   'فتاة في قارب تجديف تحمل سترة نجاة، على الماء في نور المساء.',
   'A girl in a kayak wearing a life jacket, on the water in the evening light.',
   20, 'published', 'organization_owner', 'Mostafa Atef', date '2026-12-26', now(), now()),
  ('activity-leader-circle.jpg', 'image', 'حلقة القادة', 'The leaders'' circle',
   'قائد يتحدث مع الأعضاء في اجتماع المجموعة.',
   'A leader talking with members at a group meeting.',
   'قائد كشافة يتحدث مع أعضاء شباب في الهواء الطلق، وهم يضحكون.',
   'A scout leader talking with young members outdoors, laughing.',
   30, 'published', 'organization_owner', 'Mostafa Atef', date '2026-12-26', now(), now()),
  ('activity-conversation.jpg', 'image', 'حوار في الاجتماع', 'A conversation at the meeting',
   'أعضاء يتحدثون في لقاء المجموعة عن رحلة اكتشاف الذات.',
   'Members talking at a group meeting about getting to know themselves.',
   'عضوتان تجلسان وجهًا لوجه في حوار داخل قاعة.',
   'Two members sitting face to face in conversation indoors.',
   40, 'published', 'organization_owner', 'Mostafa Atef', date '2026-12-26', now(), now()),
  ('activity-drawing.jpg', 'image', 'ورشة الرسم', 'A drawing workshop',
   'كل عضو يحكي جزء من عالمه، بطريقته الخاصة.',
   'Every member tells part of their world in their own way.',
   'طفل يرسم بالقلم على ورقة على طاولة مليئة بالألوان.',
   'A child drawing on paper at a table covered in colour.',
   50, 'published', 'organization_owner', 'Mostafa Atef', date '2026-12-26', now(), now())
on conflict (storage_path) do nothing;
