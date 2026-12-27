-- 0121_member_private_documents.sql
-- Private, member-scoped files. The database metadata remains in documents; bytes never enter public storage.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'member-documents-private',
      'member-documents-private',
      false,
      26214400,
      array['application/pdf', 'image/jpeg', 'image/png']
    )
    on conflict (id) do update
      set public = false,
          file_size_limit = 26214400,
          allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];
  end if;
end $$;

alter table public.documents
  add column if not exists review_status text not null default 'submitted',
  add column if not exists reviewed_by uuid references public.profiles(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text,
  add column if not exists version integer not null default 1,
  add column if not exists supersedes_id uuid references public.documents(id);

alter table public.documents
  drop constraint if exists documents_review_status_ck;
alter table public.documents
  add constraint documents_review_status_ck
  check (review_status in ('submitted', 'approved', 'rejected'));

alter table public.documents
  drop constraint if exists documents_version_ck;
alter table public.documents
  add constraint documents_version_ck check (version > 0);

create index if not exists documents_member_created_idx
  on public.documents (owner_id, created_at desc)
  where owner_type = 'member';

create index if not exists documents_supersedes_idx
  on public.documents (supersedes_id)
  where supersedes_id is not null;

comment on column public.documents.review_status is
  'Membership-file review state. Sensitive health and safeguarding records use their dedicated protected workflow, not this member-files screen.';
comment on column public.documents.supersedes_id is
  'Optional previous document version. The original row is retained for traceability.';

-- Object keys are member UUID / generated object name. No client-supplied path can cross member boundaries.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    execute 'drop policy if exists member_documents_private_read on storage.objects';
    execute $policy$
      create policy member_documents_private_read on storage.objects
      for select to authenticated
      using (
        bucket_id = 'member-documents-private'
        and app.can_access_member(((storage.foldername(name))[1])::uuid)
      )
    $policy$;

    execute 'drop policy if exists member_documents_private_insert on storage.objects';
    execute $policy$
      create policy member_documents_private_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'member-documents-private'
        and app.has_permission('members.update', null)
        and app.can_access_member(((storage.foldername(name))[1])::uuid)
      )
    $policy$;

    execute 'drop policy if exists member_documents_private_delete on storage.objects';
    execute $policy$
      create policy member_documents_private_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'member-documents-private'
        and app.has_permission('members.update', null)
        and app.can_access_member(((storage.foldername(name))[1])::uuid)
      )
    $policy$;
  end if;
end $$;


-- Generic membership-file views must never widen the existing health/safeguarding boundary.
-- The restrictive policies are ANDed with the permissive policies from 0009.
drop policy if exists documents_member_sensitive_read on public.documents;
create policy documents_member_sensitive_read on public.documents
  as restrictive for select to authenticated
  using (
    owner_type <> 'member'
    or kind not in ('medical', 'health', 'health_record', 'safeguarding', 'safeguarding_incident', 'incident')
    or app.can_read_sensitive(owner_id)
  );

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    execute 'drop policy if exists member_documents_private_sensitive_read on storage.objects';
    execute $policy$
      create policy member_documents_private_sensitive_read on storage.objects
      as restrictive for select to authenticated
      using (
        bucket_id <> 'member-documents-private'
        or exists (
          select 1
          from public.documents d
          where d.owner_type = 'member'
            and d.storage_path = name
            and (
              d.kind not in ('medical', 'health', 'health_record', 'safeguarding', 'safeguarding_incident', 'incident')
              or app.can_read_sensitive(d.owner_id)
            )
        )
      )
    $policy$;
  end if;
end $$;
