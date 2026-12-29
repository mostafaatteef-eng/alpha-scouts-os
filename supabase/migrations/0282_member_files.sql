-- 0282_member_files.sql — M19 gets the area it never had, over the table 0122 already owns.
--
-- The member's own file screen has held document links since 0122: a kind, a description, an HTTPS address, a document
-- date and an expiry. What the product never had is the office's view of them — every member's papers in one place,
-- the ones about to lapse before they lapse, and a way to take down a link that was filed against the wrong child.
--
-- **No new way to store a document.** B-04 settled that an attachment is a link, and 0122 implements it with its own
-- row-level security, audit trigger and two SECURITY DEFINER scope helpers. This file adds a read model and one act on
-- top of that table; it adds no table, no bucket and no second permission story. The helpers are reused by name, so a
-- change to who may read a child's papers changes both screens at once.
--
-- **Nothing is deleted.** Archiving sets `archived_at` and the reason, the row stays, and the audit trigger 0122
-- already installs records who did it. A retention period per document kind is the owner's policy and is not set here;
-- the screen says what is true — the record is kept, the link is what expires.
--
-- The area stands on the `members` key the shell already answers (the registry the papers belong to), and answers the
-- finer questions inside with `app.member_files_capabilities()` — 0067's pattern, one module along.

alter table public.member_document_links
  add column if not exists archived_reason text;

comment on column public.member_document_links.archived_reason is
  'Why a link was taken down (wrong member, superseded, withdrawn by the family). The row and its audit stay.';

-- ---------------------------------------------------------------- what this person may do here
create or replace function app.member_files_capabilities()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return jsonb_build_object(
    -- Reading is the module's own question: the same helper the table's policy asks, so the screen and the rows agree.
    'view',   (app.is_admin() or app.has_permission('members.view', null)),
    'update', (app.is_admin() or app.has_permission('members.update', null))
  );
end $$;

revoke all on function app.member_files_capabilities() from public, anon;
grant execute on function app.member_files_capabilities() to authenticated;

create or replace function public.member_files_capabilities()
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.member_files_capabilities()
$$;

revoke all on function public.member_files_capabilities() from public, anon;
grant execute on function public.member_files_capabilities() to authenticated;

-- ---------------------------------------------------------------- the office's view
-- One row per live link the caller may see. `state` is computed here, not in the screen: a document is expired on the
-- day after its `expires_on`, expiring when that day is within sixty, and otherwise valid. The Cairo day is the day the
-- office means, so `current_date` is read in the session's timezone (the application sets Africa/Cairo).
create or replace function app.member_documents_overview(p_state text default null)
returns table (
  document_id uuid, member_id uuid, member_name_ar text, scout_code text, unit_ar text,
  kind text, description text, external_url text, document_date date, expires_on date,
  state text, days_left int, created_at timestamptz, created_by_name text,
  archived_at timestamptz, archived_reason text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('members.view', null)) then
    raise exception 'not permitted to read member documents' using errcode = '42501';
  end if;
  if p_state is not null and p_state not in ('valid', 'expiring', 'expired', 'archived') then
    raise exception 'unknown document state' using errcode = '22023';
  end if;

  return query
   with live as (
    select d.id as document_id, d.member_id,
           concat_ws(' ', m.first_name_ar, m.father_name_ar, m.grandfather_name_ar, m.last_name_ar) as member_name_ar,
           m.scout_code as scout_code, u.name_ar as unit_ar,
           d.kind, d.description, d.external_url, d.document_date, d.expires_on,
           case
             when d.archived_at is not null then 'archived'
             when d.expires_on is null then 'valid'
             when d.expires_on < current_date then 'expired'
             when d.expires_on <= current_date + 60 then 'expiring'
             else 'valid'
           end as state,
           case when d.expires_on is null then null else (d.expires_on - current_date) end as days_left,
           d.created_at, p.full_name_ar as created_by_name,
           d.archived_at, d.archived_reason
      from public.member_document_links d
      join public.members m on m.id = d.member_id
      left join public.units u on u.id = m.unit_id
      left join public.profiles p on p.id = d.created_by
     where app.can_view_member_document_links(d.member_id)
   )
   select live.document_id, live.member_id, live.member_name_ar, live.scout_code, live.unit_ar,
          live.kind, live.description, live.external_url, live.document_date, live.expires_on,
          live.state, live.days_left, live.created_at, live.created_by_name,
          live.archived_at, live.archived_reason
     from live
    where p_state is null or live.state = p_state
    order by (live.archived_at is not null),
             (live.expires_on is not null and live.expires_on < current_date) desc,
             live.expires_on nulls last,
             live.scout_code;
end $$;

revoke all on function app.member_documents_overview(text) from public, anon;
grant execute on function app.member_documents_overview(text) to authenticated;

-- The filter is applied by the caller's own where clause on the returned state, so one function answers the four tabs
-- and the count above each of them is the count of the rows below it.

-- ---------------------------------------------------------------- taking a link down
create or replace function app.archive_member_document(p_document uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_member uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'taking a document down needs a reason' using errcode = '23502';
  end if;

  select d.member_id into v_member from public.member_document_links d where d.id = p_document for update;
  if not found then
    raise exception 'unknown document' using errcode = '23503';
  end if;
  if not app.can_update_member_document_links(v_member) then
    raise exception 'not permitted to change this member''s documents' using errcode = '42501';
  end if;

  update public.member_document_links
     set archived_at = now(), archived_reason = btrim(p_reason)
   where id = p_document and archived_at is null;
end $$;

revoke all on function app.archive_member_document(uuid, text) from public, anon;
grant execute on function app.archive_member_document(uuid, text) to authenticated;

comment on function app.archive_member_document(uuid, text) is
  'Takes a link down without deleting it: the row, its reason and its audit stay. B-04 means there are no bytes to remove.';
-- Records itself, so the drift gate can see it and the harness proves the row exists.
insert into supabase_migrations.schema_migrations (version, name)
values ('0282', 'member_files')
on conflict (version) do nothing;
