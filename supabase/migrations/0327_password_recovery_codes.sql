-- 0327_password_recovery_codes.sql — a person who forgot the password sets a new one without an email.
--
-- Why not email. Every code-based account — staff and guardian alike — is created with a synthetic address
-- `c<code>@login.alpha-scouts.invalid` (0171), a TLD that cannot receive mail, so a reset link can never reach the
-- person it is for. Supabase's default mailer refuses every address outside the project team and sends two messages
-- an hour on every plan (docs, 2026-12-19), so the product cannot lean on email for this. The owner's decision
-- (2026-12-31): an administrator issues a one-time recovery code and hands it over, and the person chooses their own
-- new password on `#/reset-password`.
--
-- Three rules this file keeps:
--   * The code is generated and hashed in the edge function, never here — the rule 0029 set for activation codes. The
--     raw code must not reach the connection log or a backup; this file only ever sees the hash.
--   * A new issue revokes every older live code for that person, so one code is live at a time.
--   * Nothing here writes `auth.users`. The password is set through GoTrue's admin API by the edge function, so the
--     hash is produced by the auth server and never by SQL.
--
-- The table is server-only: it lives in `private`, a schema PostgREST does not expose, next to `private.owner_pw_backup`.
-- The edge function reaches it with the service role; the browser has no path to it at all.

-- An earlier draft of this file put the table in `public`. It was applied empty and nothing has written to it, so the
-- move is a drop of that empty table rather than a copy. Guarded on emptiness so the file can never delete a row.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'password_recovery_codes') then
    if exists (select 1 from public.password_recovery_codes) then
      raise exception 'public.password_recovery_codes is not empty: move its rows before running this file';
    end if;
    drop table public.password_recovery_codes;
  end if;
end $$;

create schema if not exists private;

create table if not exists private.password_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  code_hash text not null unique,
  state text not null default 'issued' check (state in ('issued', 'used', 'revoked', 'expired')),
  issued_by uuid references public.profiles(id),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  constraint password_recovery_expiry_after_issue_ck check (expires_at > issued_at),
  constraint password_recovery_used_shape_ck check ((state = 'used') = (used_at is not null))
);

comment on table private.password_recovery_codes is
  'One-time codes an administrator issues so a person who forgot the password can set a new one on #/reset-password. Server-only: RLS on with no policy, and no grant to anon or authenticated.';

comment on column private.password_recovery_codes.code_hash is
  'The PBKDF2 hash produced by the edge function. The raw code never reaches the database, the connection log or a backup.';

alter table private.password_recovery_codes enable row level security;

create index if not exists password_recovery_codes_live_idx
  on private.password_recovery_codes (user_id) where state = 'issued';

-- Defence in depth: the schema is not exposed, and even a caller who reached it holds no privilege on the table.
grant usage on schema private to service_role;
revoke all on private.password_recovery_codes from anon, authenticated;

-- Issue and use both land in the change log, through the same trigger every other audited table uses.
create trigger password_recovery_codes_audit
  after insert or update on private.password_recovery_codes
  for each row execute function app.audit_row();

-- ---------------------------------------------------------------- issue (an administrator, with a session)

/**
 * Records a code the edge function already generated and hashed.
 *
 * `p_user_id` must belong to an account that exists in `staff_accounts`: a recovery code for a person with no account
 * is a dead end for them and a surprise for whoever hands it over. Issuing revokes the previous live code first, so a
 * code the administrator read out yesterday stops working the moment a new one is issued — the failure a person can
 * actually hit is "the old slip still works", and this is how it cannot.
 */
create or replace function app.issue_password_recovery_code(
  p_user_id uuid,
  p_code_hash text,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_id uuid;
begin
  if not (app.has_permission('roles') or app.is_admin()) then
    raise exception 'not_allowed_to_issue_recovery_codes' using errcode = '42501';
  end if;
  if length(coalesce(p_code_hash, '')) < 32 then
    raise exception 'a code hash is required' using errcode = '22023';
  end if;
  if p_expires_at is null or p_expires_at <= now() then
    raise exception 'expiry_required' using errcode = '22023';
  end if;
  if not exists (select 1 from staff_accounts s where s.user_id = p_user_id) then
    raise exception 'account_required' using errcode = '22023';
  end if;

  update private.password_recovery_codes
     set state = 'revoked'
   where user_id = p_user_id and state = 'issued';

  insert into private.password_recovery_codes (user_id, code_hash, issued_by, expires_at)
  values (p_user_id, p_code_hash, app.current_user_id(), p_expires_at)
  returning id into v_id;

  return v_id;
end $$;

revoke all on function app.issue_password_recovery_code(uuid, text, timestamptz) from public, anon;
grant execute on function app.issue_password_recovery_code(uuid, text, timestamptz) to authenticated;

-- PostgREST exposes `public` only, so the client reaches the function through this thin wrapper.
create or replace function public.issue_password_recovery_code(
  p_user_id uuid,
  p_code_hash text,
  p_expires_at timestamptz
)
returns uuid
language sql
security invoker
set search_path = pg_catalog, public, app, auth, extensions
as $$ select app.issue_password_recovery_code(p_user_id, p_code_hash, p_expires_at) $$;

revoke all on function public.issue_password_recovery_code(uuid, text, timestamptz) from public, anon;
grant execute on function public.issue_password_recovery_code(uuid, text, timestamptz) to authenticated;

-- ---------------------------------------------------------------- find and settle (the edge function, service role)

/**
 * The live code for one login code, with its hash, so the edge function can compare and decide.
 *
 * Service role only: it returns a hash, and it answers "does this login code exist" — the one question the browser is
 * never allowed to ask. A wrong login code returns no row, and the caller answers with the same generic failure a
 * wrong code produces, so the two are indistinguishable from outside.
 */
create or replace function app.find_password_recovery(p_login_code text)
returns table (code_id uuid, user_id uuid, code_hash text, expires_at timestamptz)
language sql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
  select c.id, c.user_id, c.code_hash, c.expires_at
    from private.password_recovery_codes c
    join public.staff_accounts s on s.user_id = c.user_id
   where upper(btrim(s.login_code)) = upper(btrim(coalesce(p_login_code, '')))
     and c.state = 'issued'
   order by c.issued_at desc
   limit 1
$$;

revoke all on function app.find_password_recovery(text) from public, anon, authenticated;

/**
 * Records what the attempt did. A correct code is spent; a wrong one counts against the code and expires it on the
 * fifth, which is the ceiling a six-to-eight character code needs to be worth anything.
 *
 * On success the account stops demanding a password change: the person has just chosen this password themselves.
 */
create or replace function app.settle_password_recovery(p_code_id uuid, p_ok boolean)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, app, auth, extensions
as $$
declare
  v_user uuid;
begin
  update private.password_recovery_codes
     set attempts = attempts + 1,
         state = case
                   when p_ok then 'used'
                   when attempts + 1 >= 5 then 'expired'
                   else 'issued'
                 end,
         used_at = case when p_ok then now() else used_at end
   where id = p_code_id and state = 'issued'
   returning user_id into v_user;

  if p_ok and v_user is not null then
    update staff_accounts
       set must_change_password = false
     where user_id = v_user;
  end if;
end $$;

revoke all on function app.settle_password_recovery(uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------- the file records itself

-- Every migration from 0260 onwards records its own version: a file that runs without leaving its row makes production
-- look unapplied forever, and the drift gate compares exactly these rows.
insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0327', 'password_recovery_codes', 'asos-agent')
on conflict (version) do nothing;
