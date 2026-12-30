-- 0315_the_hot_foreign_keys_get_an_index.sql — the twelve foreign keys the product actually filters on.
--
-- Measured on production (stuqksfglmttcgidjbhs) on 2026-12-30: `pg_constraint` × `pg_index` reports ~70 foreign-key
-- columns with no index whose leading column is the column itself. Postgres does not index a foreign key for you, and
-- the schema declared the constraints without the indexes.
--
-- That is free today and expensive tomorrow, and the numbers say which tables it will be:
--   user_roles   seq_scan 1,424,470   idx_scan 1,305,087   (30 rows today)
--   profiles     seq_scan   622,719   idx_scan     1,326
--   members      seq_scan   101,808   idx_scan   242,482
--   units        seq_scan    31,330   idx_scan       548
--   guardians    seq_scan    16,698   idx_scan       640
-- At 30 rows a sequential scan is the right plan; at 5,000 members every permission check that walks these tables
-- stops being free. The permission decisions run inside row-level-security policies, so their cost multiplies by the
-- number of rows a screen returns.
--
-- Scope: the twelve columns the product filters or joins on. The other ~58 stay as they are — an index on a column
-- nobody filters costs every write and buys nothing. This is a starting point to be measured, not a blanket sweep:
-- after it is applied, compare `EXPLAIN (ANALYZE, BUFFERS)` for the capability, registry and attendance reads, and
-- `pg_stat_user_tables.seq_scan` for these tables after a week of real traffic.
--
-- Plain `create index if not exists`, not `concurrently`: a migration runs inside a transaction, and `concurrently`
-- cannot. At this size the lock is a moment, and `if not exists` makes the file safe to re-run.

begin;

create index if not exists user_roles_role_code_idx on user_roles (role_code);
create index if not exists members_user_id_idx on members (user_id);
create index if not exists guardians_user_id_idx on guardians (user_id);
create index if not exists attendance_recorded_by_idx on attendance (recorded_by);
create index if not exists activity_registrations_member_id_idx on activity_registrations (member_id);
create index if not exists safeguarding_incidents_member_id_idx on safeguarding_incidents (member_id);
create index if not exists invoices_created_by_idx on invoices (created_by);
create index if not exists transactions_activity_id_idx on transactions (activity_id);
create index if not exists units_parent_unit_id_idx on units (parent_unit_id);
create index if not exists conversations_audience_unit_id_idx on conversations (audience_unit_id);
create index if not exists conversations_audience_section_id_idx on conversations (audience_section_id);
create index if not exists media_publications_uploaded_by_idx on media_publications (uploaded_by);

-- What this file produced: the twelve indexes exist after it runs. Whether the planner picks them at today's row
-- counts is not asserted here — that is a measurement, not a schema fact, and it belongs in the report.
do $do$
declare
  v_missing text;
begin
  select string_agg(name, ', ') into v_missing
    from unnest(array[
      'user_roles_role_code_idx', 'members_user_id_idx', 'guardians_user_id_idx',
      'attendance_recorded_by_idx', 'activity_registrations_member_id_idx',
      'safeguarding_incidents_member_id_idx', 'invoices_created_by_idx',
      'transactions_activity_id_idx', 'units_parent_unit_id_idx',
      'conversations_audience_unit_id_idx', 'conversations_audience_section_id_idx',
      'media_publications_uploaded_by_idx']) as name
   where not exists (
     select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'i' and c.relname = name
   );
  if v_missing is not null then
    raise exception '0315: these indexes were not created: %', v_missing;
  end if;
end $do$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0315', 'the_hot_foreign_keys_get_an_index', 'asos-agent', now())
on conflict (version) do nothing;

commit;
