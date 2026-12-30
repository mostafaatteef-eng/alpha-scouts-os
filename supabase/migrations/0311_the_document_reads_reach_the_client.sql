-- 0311_the_document_reads_reach_the_client.sql: two wrappers 0282 forgot, and the screen that failed for it.
--
-- 0282 put the member-files reads in `app` and gave one of them a `public` wrapper (`member_files_capabilities`). The
-- other two, `member_documents_overview` and `archive_member_document`, were granted to `authenticated` in `app` only.
-- PostgREST exposes `public`, so `client.rpc('member_documents_overview')` answered "function not found" and
-- `/admin/documents` sat in its failed state («تعذّر تحميل المستندات. حاول مرة أخرى.») for the administrator who is
-- supposed to read it. A grant on a function the client cannot address is not a permission: it is a name nobody can call.
--
-- Both wrappers are `security invoker` like 0282's own wrapper: the routine underneath is already `security definer`
-- and does its own permission check, so the wrapper must not add a second, different authority.

create or replace function public.member_documents_overview(p_state text default null)
returns table (
  document_id uuid, member_id uuid, member_name_ar text, scout_code text, unit_ar text,
  kind text, description text, external_url text, document_date date, expires_on date,
  state text, days_left int, created_at timestamptz, created_by_name text,
  archived_at timestamptz, archived_reason text
)
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select * from app.member_documents_overview(p_state)
$$;

revoke all on function public.member_documents_overview(text) from public, anon;
grant execute on function public.member_documents_overview(text) to authenticated;

comment on function public.member_documents_overview(text) is
  'The member-files table the office reads. PostgREST reaches `public`; the check is inside app.member_documents_overview.';

create or replace function public.archive_member_document(p_document uuid, p_reason text)
returns void
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select app.archive_member_document(p_document, p_reason)
$$;

revoke all on function public.archive_member_document(uuid, text) from public, anon;
grant execute on function public.archive_member_document(uuid, text) to authenticated;

comment on function public.archive_member_document(uuid, text) is
  'Taking a document link down, addressable by the client. The reason and the permission are checked inside app.';

-- The file asserts the values it produced: the two names exist, the client role can execute them, and the anonymous role
-- cannot. Nothing about production data is read here.
do $$
begin
  if to_regprocedure('public.member_documents_overview(text)') is null then
    raise exception '0311 self-check: public.member_documents_overview(text) was not created';
  end if;
  if to_regprocedure('public.archive_member_document(uuid,text)') is null then
    raise exception '0311 self-check: public.archive_member_document(uuid,text) was not created';
  end if;
  if not has_function_privilege('authenticated', 'public.member_documents_overview(text)', 'execute') then
    raise exception '0311 self-check: authenticated cannot execute public.member_documents_overview';
  end if;
  if not has_function_privilege('authenticated', 'public.archive_member_document(uuid,text)', 'execute') then
    raise exception '0311 self-check: authenticated cannot execute public.archive_member_document';
  end if;
  if has_function_privilege('anon', 'public.member_documents_overview(text)', 'execute') then
    raise exception '0311 self-check: anon can execute public.member_documents_overview';
  end if;
  if has_function_privilege('anon', 'public.archive_member_document(uuid,text)', 'execute') then
    raise exception '0311 self-check: anon can execute public.archive_member_document';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0311', 'the_document_reads_reach_the_client')
on conflict (version) do nothing;
