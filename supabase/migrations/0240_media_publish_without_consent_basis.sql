-- 0240_media_publish_without_consent_basis.sql — the product no longer asks who agreed to publish a photograph.
--
-- Owner's decision (relayed 2026-12-28, answered «شيله» when the consequence was put to him plainly): the publishing
-- basis comes out of the product. This migration removes the two things that made it a gate — the constraint that
-- refused `published` without a basis, and the three parameters on the create function that fed it — so a publication
-- no longer demands a consent basis to be published.
--
-- What this migration deliberately does NOT do, and why:
--
--   * The columns stay. `consent_basis`, `consent_given_by`, `consent_recorded_on` and `consent_note` are the record of
--     who agreed to publish one particular photograph of one particular child. Dropping a column destroys that record
--     for every row that has one, and a one-word instruction is not authority to destroy it. If the owner later says the
--     columns themselves go, that is a separate act: a backup, its own migration, and a decision about the rows.
--   * Existing values stay where they are. Nothing is nulled, nothing is migrated out.
--
-- The state to carry forward, in one sentence: publishing has no consent gate by the owner's decision of 2026-12-28;
-- the four columns still exist and any historical value in them is untouched; nothing in the product asks for them any
-- more, and `app.create_media_publication` no longer accepts them, so a new publication cannot record a basis even by
-- accident. The permission that matters for publishing is unchanged: `media.approve`.

begin;

-- ---------------------------------------------------------------- the gate comes off

alter table public.media_publications
  drop constraint if exists media_published_requires_consent;

comment on column public.media_publications.consent_basis is
  'Historical only. Publishing no longer requires a basis (owner decision 2026-12-28, 0240): the product does not ask for one, and a new row cannot carry one. Existing values are kept as the record of who agreed to publish that photograph.';
comment on column public.media_publications.consent_given_by is
  'Historical only, as consent_basis. Who gave publication consent, by name; a guardian may never have an account here.';
comment on column public.media_publications.consent_recorded_on is
  'Historical only, as consent_basis. The date the consent was recorded.';
comment on column public.media_publications.consent_note is
  'Historical only, as consent_basis.';

-- ---------------------------------------------------------------- the create function stops asking

-- A second signature with the old count would make every call ambiguous, so the old one goes first (the same shape
-- 0046 used when it added the two size parameters).
drop function if exists app.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date, bigint, text);
drop function if exists public.create_media_publication(text, text, text, text, text, text, text, text, integer, text, text, date, bigint, text);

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

  -- `p_storage_path` is the path of the original in the private bucket. The public copy does not exist yet, so
  -- `storage_path` stays NULL until publishing. The consent columns are not written: the product does not ask.
  insert into media_publications (
    private_path, storage_path, kind, title_ar, title_en, description_ar, description_en, alt_ar, alt_en,
    display_order, uploaded_by, byte_size, content_sha256
  ) values (
    btrim(p_storage_path), null, coalesce(p_kind, 'image'), btrim(p_title_ar), p_title_en,
    p_description_ar, p_description_en, coalesce(nullif(btrim(p_alt_ar), ''), p_title_ar), p_alt_en,
    coalesce(p_display_order, 100), app.current_user_id(), p_byte_size, nullif(btrim(p_content_sha256), '')
  )
  returning id into v_id;

  perform app.audit_write('media.created', 'media_publications', v_id, 'create', 'success',
    jsonb_build_object('kind', p_kind, 'path', p_storage_path), 'internal');
  return v_id;
end $$;

revoke all on function app.create_media_publication(text, text, text, text, text, text, text, text, integer, bigint, text) from public;
grant execute on function app.create_media_publication(text, text, text, text, text, text, text, text, integer, bigint, text) to authenticated;

create or replace function public.create_media_publication(
  p_storage_path text, p_kind text, p_title_ar text, p_title_en text,
  p_description_ar text, p_description_en text, p_alt_ar text, p_alt_en text,
  p_display_order integer, p_byte_size bigint default null, p_content_sha256 text default null
)
returns uuid
language sql security invoker set search_path = public, app
as $$
  select app.create_media_publication($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
$$;

revoke all on function public.create_media_publication(text, text, text, text, text, text, text, text, integer, bigint, text) from public;
revoke all on function public.create_media_publication(text, text, text, text, text, text, text, text, integer, bigint, text) from anon, service_role;
grant execute on function public.create_media_publication(text, text, text, text, text, text, text, text, integer, bigint, text) to authenticated;

commit;
