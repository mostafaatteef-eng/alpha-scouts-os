-- 0122_member_document_links.sql
-- Owner decision B-04: external HTTPS links only. No upload bucket or file bytes.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    execute 'drop policy if exists member_documents_private_read on storage.objects';
    execute 'drop policy if exists member_documents_private_insert on storage.objects';
    execute 'drop policy if exists member_documents_private_delete on storage.objects';
    execute 'drop policy if exists member_documents_private_sensitive_read on storage.objects';

    if exists (select 1 from storage.objects where bucket_id = 'member-documents-private') then
      raise exception 'member-documents-private contains objects; reconcile them before removing the temporary bucket'
        using errcode = '55000';
    end if;

    -- The bucket itself is never deleted here. Supabase refuses a direct delete from `storage.buckets` by design
    -- (`storage.protect_delete`): a bucket that goes away takes its objects with it, and that is a decision for the
    -- Storage API and a person, not for a migration. If the bucket is empty and unwanted, remove it there.
  end if;
end $$;

drop index if exists public.documents_member_created_idx;
drop index if exists public.documents_supersedes_idx;

alter table public.documents
  drop column if exists review_status,
  drop column if exists reviewed_by,
  drop column if exists reviewed_at,
  drop column if exists review_note,
  drop column if exists version,
  drop column if exists supersedes_id;

create table public.member_document_links (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  kind text not null check (kind in (
    'personal_photo', 'birth_certificate', 'guardian_consent',
    'identity_document', 'certificate', 'other'
  )),
  description text not null check (length(btrim(description)) between 1 and 500),
  external_url text not null check (
    length(external_url) between 9 and 2048
    and external_url ~* '^https://[^/?#[:space:]@]+'
    and external_url !~ '[[:cntrl:]]'
    and external_url !~* '^https://[^/]*@'
  ),
  document_date date not null,
  expires_on date,
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references public.profiles(id),
  constraint member_document_expiry_ck
    check (expires_on is null or expires_on >= document_date),
  constraint member_document_archive_ck
    check ((archived_at is null) = (archived_by is null))
);

create index member_document_links_member_date_idx
  on public.member_document_links(member_id, document_date desc, created_at desc)
  where archived_at is null;

alter table public.member_document_links enable row level security;
grant select, insert, update on public.member_document_links to authenticated;

-- SECURITY DEFINER helpers are required here: querying public.members directly from an
-- RLS policy would re-apply members_read and hide members granted by registry overrides.
create or replace function app.can_view_member_document_links(p_member uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  return app.is_admin()
    or exists (
      select 1
        from public.members m
       where m.id = p_member
         and (
           app.can_access_member(m.id)
           or m.unit_id in (select unit_id from app.member_registry_units())
         )
    );
end $$;

create or replace function app.can_update_member_document_links(p_member uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  return app.is_admin()
    or exists (
      select 1
        from public.members m
        join app.my_permitted_units(array['members.update'], array['role', 'override']) permitted
          on permitted.unit_id = m.unit_id
       where m.id = p_member
    );
end $$;

revoke all on function app.can_view_member_document_links(uuid) from public, anon;
revoke all on function app.can_update_member_document_links(uuid) from public, anon;
grant execute on function app.can_view_member_document_links(uuid) to authenticated;
grant execute on function app.can_update_member_document_links(uuid) to authenticated;

create policy member_document_links_read
  on public.member_document_links for select to authenticated
  using (app.can_view_member_document_links(member_id));

create policy member_document_links_insert
  on public.member_document_links for insert to authenticated
  with check (
    created_by = app.current_user_id()
    and updated_by = app.current_user_id()
    and app.can_update_member_document_links(member_id)
  );

create policy member_document_links_update
  on public.member_document_links for update to authenticated
  using (app.can_update_member_document_links(member_id))
  with check (
    updated_by = app.current_user_id()
    and app.can_update_member_document_links(member_id)
  );

create or replace function app.member_document_link_touch()
returns trigger
language plpgsql
set search_path = pg_catalog, public, app
as $$
begin
  new.updated_at := now();
  new.updated_by := app.current_user_id();

  if new.member_id is distinct from old.member_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'document ownership and creation history are immutable'
      using errcode = '42501';
  end if;

  if new.archived_at is distinct from old.archived_at then
    new.archived_by := case
      when new.archived_at is null then null
      else app.current_user_id()
    end;
  elsif new.archived_by is distinct from old.archived_by then
    raise exception 'archive actor is immutable'
      using errcode = '42501';
  end if;

  return new;
end $$;

create or replace function app.member_document_link_audit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v public.member_document_links%rowtype;
  v_action text;
begin
  if tg_op = 'DELETE' then
    v := old;
    v_action := 'delete';
  else
    v := new;
    v_action := lower(tg_op);
  end if;

  perform app.audit_write(
    'member.document_link_' || v_action,
    'member_document_links',
    v.id,
    v_action,
    'success',
    jsonb_build_object(
      'member_id', v.member_id,
      'kind', v.kind,
      'document_date', v.document_date,
      'archived', v.archived_at is not null
    ),
    'restricted'
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

revoke all on function app.member_document_link_touch() from public, anon, authenticated;
revoke all on function app.member_document_link_audit() from public, anon, authenticated;

create trigger member_document_links_touch
  before update on public.member_document_links
  for each row execute function app.member_document_link_touch();

create trigger member_document_links_audit
  after insert or update or delete on public.member_document_links
  for each row execute function app.member_document_link_audit();

comment on table public.member_document_links is
  'External links only by owner decision B-04; file bytes are not stored and URL availability is not verified.';
comment on column public.member_document_links.external_url is
  'HTTPS URL; anyone who has it may be able to open it. Never use public links for sensitive health or identity records.';
