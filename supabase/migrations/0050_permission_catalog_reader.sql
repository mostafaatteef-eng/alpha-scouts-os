-- 0050 — the catalogue the permission matrix is built from.
--
-- The matrix needs every permission with its module, and `permissions` is not granted to clients. One narrow
-- reader, behind the same permission that guards the screen, instead of granting the table.
create or replace function app.list_permissions()
returns table (code text, module text, description text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.has_permission('roles.view') or app.has_permission('roles.manage')) then
    raise exception 'not allowed to read the permission catalogue' using errcode = '42501';
  end if;
  return query select p.code, p.module, p.description from permissions p order by p.module, p.code;
end $$;

revoke all on function app.list_permissions() from public;
grant execute on function app.list_permissions() to authenticated;

create or replace function public.list_permissions()
returns table (code text, module text, description text)
language sql security invoker set search_path = public, app
as $$ select * from app.list_permissions() $$;

revoke all on function public.list_permissions() from public;
revoke all on function public.list_permissions() from anon, service_role;
grant execute on function public.list_permissions() to authenticated;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at) values
  ('0048', 'permission_catalog_reader', 'asos-agent', now())
on conflict (version) do nothing;
