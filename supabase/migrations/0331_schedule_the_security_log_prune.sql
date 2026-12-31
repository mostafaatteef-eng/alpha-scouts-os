-- 0331_schedule_the_security_log_prune.sql — 0323 wrote the ninety-day rule; this file is what actually runs it.
--
-- `app.prune_security_logs()` was built with no scheduler behind it, so the retention promise in 0323 was a function
-- nobody called. `pg_cron` is available on this project (enabled 2026-12-31) and runs inside the database, so the job
-- needs no external runner and no secret.
--
-- 03:15 in the database's timezone, once a day: outside school hours in Cairo and clear of the nightly backup window.
-- The guard matters because a database built from these files for a check (CI) has no `pg_cron` schema: the job is
-- created where the extension is installed, and skipped where it is not, instead of failing the whole migration set.

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    if exists (select 1 from cron.job where jobname = 'prune-security-logs') then
      perform cron.unschedule('prune-security-logs');
    end if;
    perform cron.schedule('prune-security-logs', '15 3 * * *', $job$select app.prune_security_logs()$job$);
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0331', 'schedule_the_security_log_prune', 'asos-agent')
on conflict (version) do nothing;
