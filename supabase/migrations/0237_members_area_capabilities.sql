-- 0237_members_area_capabilities.sql — the guardians area's tab bar asks the database, not a permission code.
--
-- The client already calls `members_area_capabilities` (src/core/guardians/index.ts:248) and nothing ever defined it:
-- not on main, not on any branch, not in the last sixty commits. That is the defect the code-columns gate was built
-- to catch, and this is the function it caught.
--
-- Contract, approved by main 2026-12-28:
--   app.members_area_capabilities() returns table(tab_key text, visible boolean), security definer, search_path pinned,
--   execute granted to authenticated only.
--   * a guardian (a row in `guardians` whose user_id is the caller) linked through `member_guardians` to at least one
--     member in the caller's organization -> one row ('guardians', true)
--   * a caller who has a guardians row but no linked member in this organization -> zero rows (a real guardian whose
--     children are not in this registry yet; not an error)
--   * anyone with no guardians row at all -> 42501, which the client already maps to `forbidden`
--
-- What it reads is only what somebody entered: the link table and the guardian's user id. It invents no capability,
-- no permission code and no tab. `guardians` carries no organization_id, so the organization comes through the link:
-- member_guardians -> members.organization_id.
--
-- The tab list today is one entry, because the only tab key the code knows is 'guardians' (GuardiansPreview.tsx:47).
-- A second tab is a row added here with a reason, not a `true` for everything.

create or replace function app.members_area_capabilities()
returns table (tab_key text, visible boolean)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_org uuid := app.current_organization_id();
begin
  if v_user is null then
    raise exception 'members_area_capabilities: not signed in' using errcode = '42501';
  end if;

  if not exists (select 1 from guardians g where g.user_id = v_user) then
    raise exception 'members_area_capabilities: not a guardian' using errcode = '42501';
  end if;

  if exists (
    select 1
      from guardians g
      join member_guardians mg on mg.guardian_id = g.id
      join members m on m.id = mg.member_id
     where g.user_id = v_user
       and m.organization_id = v_org
  ) then
    return query select 'guardians'::text, true;
  end if;

  return;
end $$;

revoke all on function app.members_area_capabilities() from public;
grant execute on function app.members_area_capabilities() to authenticated;

create or replace function public.members_area_capabilities()
returns table (tab_key text, visible boolean)
language sql
security invoker
set search_path = pg_catalog, public, app
as $$ select * from app.members_area_capabilities() $$;

revoke all on function public.members_area_capabilities() from public, anon;
grant execute on function public.members_area_capabilities() to authenticated;
