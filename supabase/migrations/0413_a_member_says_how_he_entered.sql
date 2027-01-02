-- A member created by a direct add has no application behind him, and the record said nothing about it.
--
-- The create screen says so before the form; the record has to say it too, or the office cannot tell a person who came
-- through the admissions counter from one who was entered directly. It is derived, never stored: an admission decision
-- pointing at the member is the fact, and a stored flag would drift away from it the first time a decision was added or
-- removed.
--
-- Asked as a function rather than read by the screen, because the decisions table is not the leader's to read: this
-- answers one question — did an application produce this member — and nothing else about it.

begin;

create or replace function app.member_origin(p_member uuid)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit uuid;
begin
  select m.unit_id into v_unit from members m where m.id = p_member;
  if v_unit is null then
    return null;
  end if;
  if not (app.has_permission('members.view', v_unit) or app.has_permission('members.view')) then
    raise exception 'not allowed to read this member' using errcode = '42501';
  end if;

  if exists (select 1 from admission_decisions d where d.member_id = p_member) then
    return 'admission';
  end if;
  return 'direct';
end $$;

create or replace function public.member_origin(p_member uuid)
returns text language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.member_origin(p_member) $$;

revoke all on function app.member_origin(uuid) from public;
revoke all on function public.member_origin(uuid) from public;
grant execute on function app.member_origin(uuid) to authenticated;
grant execute on function public.member_origin(uuid) to authenticated;

do $do$
begin
  if to_regprocedure('public.member_origin(uuid)') is null then
    raise exception '0413: the member origin is not reachable through the API';
  end if;
  raise notice '0413: a member record can say whether an application produced it';
end $do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0413', 'a_member_says_how_he_entered')
on conflict (version) do nothing;

commit;
