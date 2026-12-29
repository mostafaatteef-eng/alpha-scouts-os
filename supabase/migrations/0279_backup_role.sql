-- The role the nightly dump authenticates as, recorded where a fresh restore can find it.
--
-- The project is on the Supabase Free plan, which includes no backups at all, so the nightly dump in
-- .github/workflows/db-backup.yml is the only copy of production that exists. It connects as asos_backup, created by hand
-- on 2026-12-29 because the postgres password is not viewable in the dashboard and resetting it would break every
-- connection that already works. A role that exists only in one project is a role a restore will not have, and the next
-- person would not know it was meant to be there. This migration is that record.
--
-- No password here, deliberately: a password in the repository is a password in every clone. The password lives in the
-- vault and in the repository secret the workflow reads. This migration creates the role, grants it the two things a
-- dump needs, and leaves the credential to whoever holds it.
--
-- bypassrls, not just read: pg_dump reads every row, and app.encryption_keys carries FORCE ROW LEVEL SECURITY, so a role
-- with pg_read_all_data alone cannot copy it. The first run of the workflow failed exactly there, with
-- «query would be affected by row-level security policy for table "encryption_keys"». A backup that silently omits the
-- key table would restore into a database that cannot decrypt anything.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'asos_backup') then
    create role asos_backup login;
  end if;
end $$;

grant pg_read_all_data to asos_backup;
alter role asos_backup bypassrls;

-- Assert the value produced, not the row count: a grant that ran against a role name with a typo leaves everything
-- looking fine and a dump that cannot read the schema.
do $$
begin
  if not exists (
    select 1 from pg_roles r
    where r.rolname = 'asos_backup' and r.rolcanlogin and r.rolbypassrls
      and pg_has_role('asos_backup', 'pg_read_all_data', 'member')
  ) then
    raise exception '0279: asos_backup is missing a login, bypassrls, or pg_read_all_data';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0279', 'backup_role')
on conflict (version) do nothing;
