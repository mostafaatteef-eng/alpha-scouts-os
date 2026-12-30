-- 0323 - the security logs are closed to clients, indexed for their own questions, and kept for ninety days.
--
-- Why (A-10): `login_attempts` grew without a policy - it had row level security and no client grants, which is the
-- right default, but nothing removed old rows and nothing stated the retention. A log that is never pruned is a
-- growing copy of who tried to sign in, kept forever, and "forever" is not a retention decision anybody made.
--
-- What this migration does: states the retention as a function the database owns (`app.prune_security_logs()`, 90 days
-- on `public.login_attempts` and on `app.activation_attempts` from 0322), and re-states the closed grants and the
-- indexes the log is read by, so the next reader sees the decision rather than inferring it from an absence.
--
-- The pruning is a function, not a cron job: this database has no scheduler installed, and a function that exists and
-- is called is better than a schedule that pretends. `app.prune_security_logs()` is safe to call at any time and
-- returns how many rows it removed, so whoever wires it to a scheduler can see what it did.
--
-- The assertions check the shape this migration produced - grants, indexes and the function's definition - never a row
-- of data.

begin;

create index if not exists login_attempts_at_idx on public.login_attempts (created_at);

revoke all on public.login_attempts from public;
revoke all on public.login_attempts from anon, authenticated;

create or replace function app.prune_security_logs()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_login int;
  v_activation int;
begin
  delete from public.login_attempts where created_at < now() - interval '90 days';
  get diagnostics v_login = row_count;

  delete from app.activation_attempts where attempted_at < now() - interval '90 days';
  get diagnostics v_activation = row_count;

  return jsonb_build_object('login_attempts', v_login, 'activation_attempts', v_activation,
                            'kept_days', 90);
end $$;

revoke all on function app.prune_security_logs() from public;
revoke all on function app.prune_security_logs() from anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('app.prune_security_logs()'::regprocedure);
  v_indexes int;
begin
  if strpos(v_def, 'interval ''90 days''') = 0 then
    raise exception 'the pruning function does not state the ninety days';
  end if;
  if strpos(v_def, 'login_attempts') = 0 then
    raise exception 'the pruning function does not touch login_attempts';
  end if;
  select count(*)::int into v_indexes from pg_indexes where tablename = 'login_attempts';
  if v_indexes < 4 then
    raise exception 'login_attempts has % indexes, expected at least 4 (primary key, identifier, ip, time)', v_indexes;
  end if;
  if has_table_privilege('anon', 'public.login_attempts', 'select')
     or has_table_privilege('authenticated', 'public.login_attempts', 'select') then
    raise exception 'login_attempts is readable by a client role';
  end if;
  if (select relrowsecurity from pg_class where oid = 'public.login_attempts'::regclass) is not true then
    raise exception 'login_attempts does not have row level security';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0323', 'security_logs_keep_ninety_days', 'asos-agent', now())
on conflict (version) do nothing;

commit;
