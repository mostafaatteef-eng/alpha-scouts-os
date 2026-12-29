-- 0302_the_service_role_can_read_a_guardian_code.sql
--
-- 0300 revoked every grant on `guardian_activation_codes` and 0301 added a policy that lets no client read it.
-- That was right for clients and wrong for the one reader that has to look a code up: the activation function
-- runs as the service role and selects the live code before it calls `consume_guardian_code`. With no grant at
-- all, that select returned nothing and every guardian activation answered `invalid` — the function was
-- refusing correctly against a table it could not see.
--
-- Found by walking it: the fixture guardian, a code issued through `app.issue_guardian_code`, and a 400 from
-- the live function with nothing wrong in the code or the row.
--
-- SELECT only. The service role has no business writing this table: the two security-definer functions are the
-- writers, and they carry the audit events.

grant select on public.guardian_activation_codes to service_role;

do $do$
begin
  if not exists (
    select 1 from information_schema.role_table_grants
    where table_name = 'guardian_activation_codes' and grantee = 'service_role' and privilege_type = 'SELECT'
  ) then
    raise exception '0302: the service role still cannot read a guardian code';
  end if;

  if exists (
    select 1 from information_schema.role_table_grants
    where table_name = 'guardian_activation_codes' and grantee = 'service_role'
      and privilege_type in ('INSERT', 'UPDATE', 'DELETE')
  ) then
    raise exception '0302: the service role was given more than SELECT';
  end if;
end
$do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0302', 'the_service_role_can_read_a_guardian_code')
on conflict (version) do nothing;

commit;
