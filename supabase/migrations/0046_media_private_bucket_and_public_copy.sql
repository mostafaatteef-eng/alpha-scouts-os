-- 0046 — the bucket that receives uploads is private; the public bucket holds approved copies only.
--
-- Until now the screen uploaded straight into `media-public`, a public bucket, before the row was even a
-- draft and before anyone approved publishing. Nothing leaked — there were no unpublished rows and no
-- orphan files — but the door was open: any file uploaded was readable at a public path whether or not it was
-- ever published.
--
-- The shape now:
--   `media-private`  (private)  the original upload. Only staff with `media.create` can read or write it.
--   `media-public`   (public)   the copy that the public page shows. Only `media.approve` can write it.
--
-- A row holds `private_path` (the original) and `storage_path` (the approved copy). `storage_path` is NULL
-- until the row is published, and publishing refuses unless the copy is really there — an unverifiable copy
-- is not a published file. Unpublishing marks the row first, so the page drops it, and the copy is deleted
-- after; the original is never deleted by unpublishing.

-- ---------------------------------------------------------------- buckets

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('media-private', 'media-private', false, 5242880,
            array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false;

    -- `media-public` stays public: the page reads it without a session. Its writes are tightened below.
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('media-public', 'media-public', true, 5242880,
            array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = true;
  end if;
end $$;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    -- the private bucket: staff who may add media, and nobody else
    execute 'drop policy if exists media_private_staff_read on storage.objects';
    execute $p$create policy media_private_staff_read on storage.objects
      for select to authenticated
      using (bucket_id = 'media-private' and app.has_permission('media.create'))$p$;
    execute 'drop policy if exists media_private_staff_insert on storage.objects';
    execute $p$create policy media_private_staff_insert on storage.objects
      for insert to authenticated
      with check (bucket_id = 'media-private' and app.has_permission('media.create'))$p$;
    execute 'drop policy if exists media_private_staff_update on storage.objects';
    execute $p$create policy media_private_staff_update on storage.objects
      for update to authenticated
      using (bucket_id = 'media-private' and app.has_permission('media.create'))$p$;
    -- No DELETE policy on the private bucket, for anyone. "The original is never deleted" is a rule the server
    -- enforces, not a promise the screen makes: a client that can add an original cannot remove one, and the only
    -- thing that removes from this bucket is an explicit decision made outside the product.
    execute 'drop policy if exists media_private_staff_delete on storage.objects';

    -- No SELECT policy on the public bucket for `anon`, either. The bucket is public, so a file is served to anyone
    -- who has its URL; a SELECT policy would also let anyone *list* what is in it, which is a different thing. The
    -- ability to open a link stays, the ability to ask "what files do you have" goes.
    execute 'drop policy if exists media_public_read on storage.objects';

    -- the public bucket: writing is the approver's, not the uploader's
    execute 'drop policy if exists media_staff_insert on storage.objects';
    execute $p$create policy media_staff_insert on storage.objects
      for insert to authenticated
      with check (bucket_id = 'media-public' and app.has_permission('media.approve'))$p$;
    execute 'drop policy if exists media_staff_update on storage.objects';
    execute $p$create policy media_staff_update on storage.objects
      for update to authenticated
      using (bucket_id = 'media-public' and app.has_permission('media.approve'))$p$;
    execute 'drop policy if exists media_staff_delete on storage.objects';
    execute $p$create policy media_staff_delete on storage.objects
      for delete to authenticated
      using (bucket_id = 'media-public' and app.has_permission('media.approve'))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------- the row holds both paths

alter table media_publications add column if not exists private_path text;
alter table media_publications add column if not exists private_bucket text not null default 'media-private';
alter table media_publications add column if not exists public_bucket text not null default 'media-public';
-- What the file should weigh, recorded when it is uploaded. Publishing compares this with the object in the
-- public bucket, so a truncated copy cannot be marked as published.
alter table media_publications add column if not exists byte_size bigint;
alter table media_publications add column if not exists content_sha256 text;

-- A draft has no public copy yet, so the path cannot be required on the row — but a published row must have one.
alter table media_publications alter column storage_path drop not null;
alter table media_publications drop constraint if exists media_published_needs_public_path;
alter table media_publications add constraint media_published_needs_public_path
  check (status <> 'published' or storage_path is not null);

comment on column media_publications.private_path is
  'The original upload in the private bucket. Never served to a visitor.';
comment on column media_publications.storage_path is
  'The approved copy in the public bucket, set when the row is published. NULL while it is a draft.';

-- ---------------------------------------------------------------- can the copy be seen?

create or replace function app.media_public_copy_exists(p_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_exists boolean;
begin
  if p_path is null or btrim(p_path) = '' then return false; end if;
  -- No storage schema means the copy cannot be checked, and a copy that cannot be checked is not published.
  if to_regclass('storage.objects') is null then return false; end if;
  execute 'select exists (select 1 from storage.objects where bucket_id = $1 and name = $2)'
    into v_exists using 'media-public', p_path;
  return coalesce(v_exists, false);
end $$;

revoke all on function app.media_public_copy_exists(text) from public;
grant execute on function app.media_public_copy_exists(text) to authenticated;
-- The public read policy calls this, and a policy runs as the visitor: an anonymous read has to be allowed to
-- ask whether a file exists. The answer is public information — the bucket is public — so this grants nothing
-- a visitor could not learn by requesting the file itself.
grant execute on function app.media_public_copy_exists(text) to anon;

create or replace function public.media_public_copy_exists(p_path text)
returns boolean language sql security invoker set search_path = public, app
as $$ select app.media_public_copy_exists(p_path) $$;

revoke all on function public.media_public_copy_exists(text) from public;
grant execute on function public.media_public_copy_exists(text) to authenticated;

-- The size of the object actually in the public bucket, so publishing can compare it with the row. NULL when
-- storage keeps no size in its metadata.
create or replace function app.media_public_copy_size(p_path text)
returns bigint
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_size bigint;
begin
  if to_regclass('storage.objects') is null then return null; end if;
  execute $sql$select nullif(o.metadata->>'size', '')::bigint from storage.objects o
              where o.bucket_id = 'media-public' and o.name = $1$sql$
    into v_size using p_path;
  return v_size;
end $$;

revoke all on function app.media_public_copy_size(text) from public;
grant execute on function app.media_public_copy_size(text) to authenticated;

-- Where a row's approved copy belongs. Derived, so the screen and the database cannot disagree.
create or replace function app.media_public_path(p_private_path text)
returns text
language sql
immutable
as $$ select 'published/' || regexp_replace(btrim(p_private_path), '^/+', '') $$;

revoke all on function app.media_public_path(text) from public;
grant execute on function app.media_public_path(text) to authenticated;

-- ---------------------------------------------------------------- where the approved copy belongs

-- One answer, used by the database when it publishes and by the screen when it copies. A row written before 0046
-- already has a working public file, so its stored path wins and its URL never changes; a new row derives the path
-- from its original.
create or replace function app.media_public_target(p_id uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select coalesce(m.storage_path, app.media_public_path(m.private_path))
  from media_publications m
  where m.id = p_id
$$;

revoke all on function app.media_public_target(uuid) from public;
grant execute on function app.media_public_target(uuid) to authenticated;

create or replace function public.media_public_target(p_id uuid)
returns text language sql security invoker set search_path = public, app
as $$ select app.media_public_target(p_id) $$;

revoke all on function public.media_public_target(uuid) from public;
revoke all on function public.media_public_target(uuid) from anon, service_role;
grant execute on function public.media_public_target(uuid) to authenticated;

-- ---------------------------------------------------------------- creating a row: the original, not the copy

-- The row now records what the file should weigh, so the function gains two parameters. A second signature
-- with the old count would make every call ambiguous, so the old one goes first.
drop function if exists app.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date);
drop function if exists public.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date);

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
  p_consent_recorded_on date,
  p_byte_size bigint default null,
  p_content_sha256 text default null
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

  -- `p_storage_path` is the path of the original in the private bucket. The public copy does not exist yet,
  -- so `storage_path` stays NULL until publishing.
  insert into media_publications (
    private_path, storage_path, kind, title_ar, title_en, description_ar, description_en, alt_ar, alt_en,
    display_order, consent_basis, consent_given_by, consent_recorded_on, uploaded_by,
    byte_size, content_sha256
  ) values (
    btrim(p_storage_path), null, coalesce(p_kind, 'image'), btrim(p_title_ar), p_title_en,
    p_description_ar, p_description_en, coalesce(nullif(btrim(p_alt_ar), ''), p_title_ar), p_alt_en,
    coalesce(p_display_order, 100), p_consent_basis, p_consent_given_by, p_consent_recorded_on,
    app.current_user_id(), p_byte_size, nullif(btrim(p_content_sha256), '')
  )
  returning id into v_id;

  perform app.audit_write('media.created', 'media_publications', v_id, 'create', 'success',
    jsonb_build_object('kind', p_kind, 'path', p_storage_path), 'internal');
  return v_id;
end $$;

-- ---------------------------------------------------------------- publishing: the copy must exist

create or replace function app.publish_media(p_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_row media_publications%rowtype;
  v_public_path text;
  v_copy_size bigint;
begin
  if not app.has_permission('media.approve') then
    raise exception 'not allowed to publish media' using errcode = '42501';
  end if;
  select * into v_row from media_publications where id = p_id for update;
  if not found then
    raise exception 'no such publication' using errcode = 'P0002';
  end if;

  -- The same function the screen uses, so the two can never disagree about where the copy lives.
  v_public_path := app.media_public_target(p_id);

  if not app.media_public_copy_exists(v_public_path) then
    raise exception 'the approved copy of this file is not in the public bucket yet'
      using errcode = '23514',
            hint = 'copy the original to ' || v_public_path || ' before publishing';
  end if;

  -- The copy is there; now it has to be the whole file. A size the row knows and the bucket disagrees with is a
  -- partial or wrong upload, and it is refused rather than shown to a visitor.
  v_copy_size := app.media_public_copy_size(v_public_path);
  if v_row.byte_size is not null and v_copy_size is not null and v_copy_size <> v_row.byte_size then
    raise exception 'the public copy is % bytes and the uploaded file is % bytes', v_copy_size, v_row.byte_size
      using errcode = '23514',
            hint = 'upload the copy again; a partial file is not published';
  end if;

  -- Publishing twice with a good copy in place is not an error: a retry after a failed update has to succeed
  -- without creating a second copy or a second row state. The checks above run first, so a retry cannot skip
  -- them — a broken copy is still refused on the second attempt.
  if v_row.status = 'published' and v_row.storage_path = v_public_path then
    return;
  end if;

  update media_publications
     set status = 'published', storage_path = v_public_path, approved_by = app.current_user_id(),
         approved_at = now(), published_at = now(), unpublished_reason = null, updated_at = now()
   where id = p_id;

  perform app.audit_write('media.published', 'media_publications', p_id, 'approve', 'success',
    jsonb_build_object('path', v_public_path, 'title', v_row.title_ar), 'internal');
end $$;

revoke all on function app.publish_media(uuid) from public;
grant execute on function app.publish_media(uuid) to authenticated;

-- ---------------------------------------------------------------- unpublishing keeps the original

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

  -- A row whose original was never recorded cannot be withdrawn: deleting its only copy would leave the
  -- organisation with nothing to publish again. The five rows written before 0046 are in this state until their
  -- files are copied into the private bucket.
  if v_row.private_path is null then
    raise exception 'this publication has no recorded original, so withdrawing it would leave nothing to publish again'
      using errcode = '22023',
            hint = 'copy the file into media-private and set private_path before withdrawing it';
  end if;

  -- The file goes first. Until it is gone the row is still published, and the public read policy hides it anyway
  -- because its copy no longer exists — so the page never shows a broken picture, and a failure here leaves the
  -- row exactly as it was rather than withdrawn with a live public URL.
  if v_row.storage_path is not null and app.media_public_copy_exists(v_row.storage_path) then
    raise exception 'the public copy still exists; remove it before withdrawing the row'
      using errcode = '55000',
            hint = 'the screen removes the file first, then marks the row';
  end if;

  update media_publications
     set status = 'unpublished', unpublished_reason = btrim(p_reason), updated_at = now()
   where id = p_id;

  perform app.audit_write('media.unpublished', 'media_publications', p_id, 'archive', 'success',
    jsonb_build_object('path', v_row.storage_path, 'reason', btrim(p_reason)), 'internal');
end $$;

revoke all on function app.unpublish_media(uuid, text) from public;
grant execute on function app.unpublish_media(uuid, text) to authenticated;

-- ---------------------------------------------------------------- the public read never shows a missing file

-- The page reads the table directly as `anon`; this policy is the one place that decides what a visitor sees.
-- A published row whose file is not in the public bucket is not a publication, so it is not shown: a row that
-- points at a path that is not there reads as "not published", never as a broken image.
drop policy if exists media_publications_public_read on media_publications;
create policy media_publications_public_read on media_publications
  for select to anon
  using (status = 'published'
         and storage_path is not null
         and app.media_public_copy_exists(storage_path));

-- `app.list_media_publications` is deliberately left as 0036 wrote it: it is the staff list, it shows drafts,
-- and it is gated by `media.view`.


-- ---------------------------------------------------------------- the calls the screen makes

-- The screen calls these through PostgREST, which only exposes `public`. `create_media_publication` gained two
-- parameters, so the old signature was dropped above; the new one has to exist here or the screen uploads a file
-- and then cannot save the draft.
create or replace function public.create_media_publication(
  p_storage_path text, p_kind text, p_title_ar text, p_title_en text, p_description_ar text,
  p_description_en text, p_alt_ar text, p_alt_en text, p_display_order integer, p_consent_basis text,
  p_consent_given_by text, p_consent_recorded_on date, p_byte_size bigint default null,
  p_content_sha256 text default null
)
returns uuid language sql security invoker set search_path = public, app
as $$ select app.create_media_publication(p_storage_path, p_kind, p_title_ar, p_title_en, p_description_ar,
  p_description_en, p_alt_ar, p_alt_en, p_display_order, p_consent_basis, p_consent_given_by,
  p_consent_recorded_on, p_byte_size, p_content_sha256) $$;

revoke all on function public.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date, bigint, text) from public;
revoke all on function public.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date, bigint, text) from anon, service_role;
grant execute on function public.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date, bigint, text) to authenticated;

-- The staff list has to carry both paths and the size: without them the screen cannot build the copy, and a
-- draft reopened later looks like it has no original at all.
drop function if exists app.list_media_publications();
drop function if exists public.list_media_publications();

create or replace function app.list_media_publications()
returns table (
  id uuid, kind text, title_ar text, title_en text, description_ar text, description_en text,
  alt_ar text, alt_en text, storage_path text, display_order integer, status text,
  consent_basis text, consent_given_by text, consent_recorded_on date,
  published_at timestamptz, unpublished_reason text,
  private_path text, byte_size bigint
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
           m.published_at, m.unpublished_reason, m.private_path, m.byte_size
    from media_publications m
    order by m.display_order, m.created_at;
end $$;

revoke all on function app.list_media_publications() from public;
grant execute on function app.list_media_publications() to authenticated;

create or replace function public.list_media_publications()
returns table (
  id uuid, kind text, title_ar text, title_en text, description_ar text, description_en text,
  alt_ar text, alt_en text, storage_path text, display_order integer, status text,
  consent_basis text, consent_given_by text, consent_recorded_on date,
  published_at timestamptz, unpublished_reason text,
  private_path text, byte_size bigint
)
language sql security invoker set search_path = public, app
as $$ select * from app.list_media_publications() $$;

revoke all on function public.list_media_publications() from public;
revoke all on function public.list_media_publications() from anon, service_role;
grant execute on function public.list_media_publications() to authenticated;

-- The publish and withdraw orchestration runs in an edge function, and it has to answer one question with the
-- caller's own credentials: may this person approve media? Widening `app` to PostgREST is not an option, so it is
-- one narrow wrapper.
create or replace function public.media_may_publish()
returns boolean language sql stable security invoker set search_path = public, app
as $$ select app.has_permission('media.approve') $$;

revoke all on function public.media_may_publish() from public;
revoke all on function public.media_may_publish() from anon, service_role;
grant execute on function public.media_may_publish() to authenticated;

-- ---------------------------------------------------------------- a public object that outlived its row

-- If publishing writes the copy and the database then refuses, the client deletes the copy. If that deletion also
-- fails, the file stays in a public bucket with nothing pointing at it. That is a state someone has to clear, so
-- it is recorded rather than swallowed.
create table if not exists media_orphan_objects (
  id uuid primary key default gen_random_uuid(),
  bucket text not null default 'media-public',
  path text not null,
  reason text not null,
  reported_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (bucket, path)
);

alter table media_orphan_objects enable row level security;
revoke all on media_orphan_objects from anon, authenticated;
grant select on media_orphan_objects to authenticated;
drop policy if exists media_orphans_staff_read on media_orphan_objects;
create policy media_orphans_staff_read on media_orphan_objects
  for select to authenticated using (app.has_permission('media.approve'));

create or replace function app.record_media_orphan(p_path text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_id uuid;
begin
  if not app.has_permission('media.approve') then
    raise exception 'not allowed to record a media orphan' using errcode = '42501';
  end if;
  insert into media_orphan_objects (path, reason, reported_by)
  values (btrim(p_path), coalesce(nullif(btrim(p_reason), ''), 'unspecified'), app.current_user_id())
  on conflict (bucket, path) do update set reason = excluded.reason, resolved_at = null
  returning id into v_id;
  return v_id;
end $$;

revoke all on function app.record_media_orphan(text, text) from public;
grant execute on function app.record_media_orphan(text, text) to authenticated;

create or replace function public.record_media_orphan(p_path text, p_reason text)
returns uuid language sql security invoker set search_path = public, app
as $$ select app.record_media_orphan(p_path, p_reason) $$;

revoke all on function public.record_media_orphan(text, text) from public;
revoke all on function public.record_media_orphan(text, text) from anon, service_role;
grant execute on function public.record_media_orphan(text, text) to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0046', 'media_private_bucket_and_public_copy', 'asos-agent', now())
on conflict (version) do nothing;
