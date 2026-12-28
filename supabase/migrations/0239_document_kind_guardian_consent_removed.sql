-- 0239_document_kind_guardian_consent_removed.sql — the document kind the owner removed is removed here too.
--
-- Owner's decision (relayed 2026-12-28, answered «١» at 1:46): the guardian-consent form is not part of the product, and
-- neither is a document kind that files a scan of it. The consent module was withdrawn in 0189 and the media consent
-- scope is gone; `guardian_consent` survived as one of the six kinds a member's file could carry, in this check list,
-- in the client's type, in the member screen's list of kinds, and in both locale files. Half of that decision was
-- executed and half was not, which reads as done in a report and is not done.
--
-- What this migration does NOT touch: `consent_basis` on `media_publications` (0036) and the publish form that asks for
-- it. That is the record of who agreed to publish one particular photograph of one child, which is a different act from
-- the consent form that was removed, and the owner has not been asked about it yet.
--
-- Existing rows: a row already filed under this kind is a document a family handed in. The constraint cannot be
-- narrowed over such a row, and silently deleting it would destroy a record; so the migration refuses, names the count,
-- and the decision about those rows is made by a person rather than by an apply.

begin;

do $$
declare
  v_count int;
begin
  select count(*) into v_count from public.member_document_links where kind = 'guardian_consent';
  if v_count > 0 then
    raise exception 'document kind: % row(s) are filed as guardian_consent; decide what happens to them before narrowing the check',
      v_count using errcode = '22023';
  end if;
end $$;

alter table public.member_document_links drop constraint if exists member_document_links_kind_check;

alter table public.member_document_links
  add constraint member_document_links_kind_check check (kind in (
    'personal_photo', 'birth_certificate',
    'identity_document', 'certificate', 'other'
  ));

comment on column public.member_document_links.kind is
  'What kind of document this is. Five kinds: a personal photo, a birth certificate, an identity document, a certificate the organisation issued, and other. The guardian-consent kind was removed by the owner''s decision on 2026-12-28 (0239).';

commit;
