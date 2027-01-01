-- 0354 — one door for a notice addressed to a role.
--
-- Why: `notifications` (0007) has a row per person and 0277 built the reader, the unique key on
-- (user_id, kind, subject_id) and the audience rule "the audience is the gate of the screen behind it"
-- (`app.notification_audience(permission, unit)`). What it did not have is a way to say «كل القادة» or «كل أولياء
-- الأمور» — every producer so far recomputes an audience from a permission, and a caller that wants to address a role
-- had nowhere to stand. The owner's decision on 1 January: one row per person (not a role column — the read state has
-- to be per person anyway, and a role column drags a read-receipts table and its RLS behind it), and every write goes
-- through one function so the fan-out has a single place to change if the size ever justifies it.
--
-- What this adds:
--   * `app.role_audience(role, unit)` — the active accounts holding that role, unexpired, in the organisation or in the
--     given unit. Not the permission resolver: a role is what the owner asked to address.
--   * `app.deliver_role_notice(...)` — the fan-out itself, with no caller guard, because a trigger that fires on a
--     public form has no session to check. Internal only.
--   * `app.notify_audience(role, scope, title, body, link, kind, event_key)` — the one door the owner named, gated to
--     an administrator or the configuration permission, which is what writing to a whole role costs.
--   * one unique index so the same event never writes two rows for the same person. The event key is the sixth
--     argument when a caller has one, and the digest of (title, body, link) when it does not — so the five-argument call
--     the owner asked for is already de-duplicated.
--
-- What it deliberately does not do: it does not put a sentence in the database. A row carries the facts and a `kind`;
-- the interface chooses the words, which is the rule 0277 wrote and the reason the client has a closed kind map.

begin;

-- ---------------------------------------------------------------- who holds a role

create or replace function app.role_audience(p_role text, p_unit uuid default null)
returns setof uuid
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select distinct ur.user_id
    from user_roles ur
    join profiles pr on pr.id = ur.user_id and pr.is_active
   where ur.role_code = p_role
     and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
     -- An organisation-wide grant reaches the whole organisation; a unit-scoped one reaches only that unit's notices.
     and (ur.scope_type = 'organization' or p_unit is null or ur.scope_id = p_unit);
$$;

comment on function app.role_audience(text, uuid) is
  'The active accounts holding p_role, unexpired, organisation-wide or in p_unit (0354). This is the audience of a role notice; it is not the permission resolver.';

-- ---------------------------------------------------------------- the fan-out, with no caller to check

create or replace function app.deliver_role_notice(
  p_role text,
  p_scope uuid,
  p_title text,
  p_body text,
  p_link text,
  p_kind text,
  p_event_key text
) returns integer
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_key text;
  v_count integer := 0;
begin
  -- The event key is what makes "the same event" a fact instead of a guess: a caller that knows the row it is about
  -- passes it; a caller that does not gets the digest of what it is sending, so the identical notice twice is one row.
  v_key := coalesce(
    nullif(btrim(coalesce(p_event_key, '')), ''),
    md5(coalesce(p_title, '') || '|' || coalesce(p_body, '') || '|' || coalesce(p_link, ''))
  );

  insert into notifications (user_id, kind, subject_id, payload)
  select u,
         coalesce(nullif(btrim(coalesce(p_kind, '')), ''), 'role_notice'),
         null,
         jsonb_build_object('event', v_key, 'role', p_role, 'title', p_title, 'body', p_body, 'link', p_link)
    from app.role_audience(p_role, p_scope) u
  on conflict (user_id, kind, ((payload ->> 'event'))) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end $$;

comment on function app.deliver_role_notice(text, uuid, text, text, text, text, text) is
  'Writes one notification row per person holding p_role in p_scope, once per event key (0354). No caller guard: it is called by triggers that have no session. Callers with a session use app.notify_audience.';

-- The uniqueness the de-duplication leans on. An expression index, because the event identity for these rows lives in
-- the payload rather than in a subject row — and a NULL event (every row 0277 wrote) is never a conflict.
create unique index if not exists notifications_audience_once_idx
  on notifications (user_id, kind, ((payload ->> 'event')));

-- ---------------------------------------------------------------- the one door

create or replace function app.notify_audience(
  p_role text,
  p_scope uuid,
  p_title text,
  p_body text,
  p_link text,
  p_kind text default 'role_notice',
  p_event_key text default null
) returns integer
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_who uuid := app.current_user_id();
begin
  if v_who is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- A notice to a whole role is a communication act, not a read: it costs the configuration permission or the
  -- administrator role, the same door the configuration screens use.
  if not (app.is_admin() or app.has_permission('configuration')) then
    raise exception 'not allowed to send a notice to a role' using errcode = '42501';
  end if;
  if p_role is null or not exists (select 1 from roles r where r.code = p_role) then
    raise exception 'no such role: %', coalesce(p_role, '(null)') using errcode = '22023';
  end if;
  if p_title is null or btrim(p_title) = '' then
    raise exception 'a notice needs a title' using errcode = '22023';
  end if;
  -- A notice whose link opens a screen that refuses is a bug report, not a notification. Every screen in this product
  -- is reached by a path that starts at the root.
  if p_link is null or p_link not like '/%' then
    raise exception 'a notice needs a link to a screen that starts with /' using errcode = '22023';
  end if;

  return app.deliver_role_notice(p_role, p_scope, p_title, p_body, p_link, p_kind, p_event_key);
end $$;

comment on function app.notify_audience(text, uuid, text, text, text, text, text) is
  'The one door for a notice addressed to a role (0354, owner''s decision 2026-01-01): one row per person, once per event. Administrator or configuration permission only.';

-- ---------------------------------------------------------------- the public side

create or replace function public.notify_audience(
  p_role text,
  p_scope uuid,
  p_title text,
  p_body text,
  p_link text,
  p_kind text default 'role_notice',
  p_event_key text default null
) returns integer
language sql
volatile
security invoker
set search_path = pg_catalog, public, app
as $$ select app.notify_audience(p_role, p_scope, p_title, p_body, p_link, p_kind, p_event_key) $$;

revoke all on function public.notify_audience(text, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.notify_audience(text, uuid, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------- one real producer, so the door is not a museum
--
-- A new application reaching the intake is the event an administrator acts on next, and the queue screen already lists
-- it (`/admin/admissions`). The notice is a side channel: it must never be the reason a family's application fails to
-- save, so the delivery is wrapped and a failure is swallowed rather than raised.

create or replace function app.notify_admission_received()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_arrived boolean;
begin
  -- `old` is not assigned on an insert, so the two cases are spelled separately rather than in one OR: a bare
  -- `old.status` on the insert path raises "record old is not assigned yet" and the application would be lost.
  if tg_op = 'INSERT' then
    v_arrived := new.status = 'received';
  else
    v_arrived := new.status = 'received' and old.status is distinct from 'received';
  end if;

  -- A synthetic row is a fixture the seed writes, not a family waiting for an answer. Notifying about it would train
  -- the administrators to ignore the bell.
  if v_arrived and not coalesce(new.is_synthetic, false) then
    begin
      perform app.deliver_role_notice(
        'admin',
        null,
        'طلب التحاق جديد',
        btrim(new.first_name_ar || ' ' || new.father_name_ar || ' ' || new.last_name_ar),
        '/admin/admissions',
        'admission_received',
        'admission:' || new.id::text
      );
    exception when others then
      -- A notification is not worth a lost application.
      null;
    end;
  end if;
  return new;
end $$;

drop trigger if exists admission_applications_notify on public.admission_applications;
create trigger admission_applications_notify
  after insert or update of status on public.admission_applications
  for each row execute function app.notify_admission_received();

-- ---------------------------------------------------------------- the shape this file produced
do $$
declare
  v_def text;
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'app' and p.proname = 'role_audience') then
    raise exception '0354: app.role_audience is missing';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'app' and p.proname = 'notify_audience' and p.prosecdef) then
    raise exception '0354: app.notify_audience is missing or is not security definer';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'app' and p.proname = 'deliver_role_notice' and p.prosecdef) then
    raise exception '0354: app.deliver_role_notice is missing or is not security definer';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'notify_audience') then
    raise exception '0354: the public wrapper is missing';
  end if;

  if has_function_privilege('anon', 'public.notify_audience(text, uuid, text, text, text, text, text)', 'execute') then
    raise exception '0354: anon can send a notice to a role';
  end if;
  if not has_function_privilege('authenticated', 'public.notify_audience(text, uuid, text, text, text, text, text)', 'execute') then
    raise exception '0354: authenticated cannot reach the door';
  end if;

  -- The de-duplication is the index, so the index is the thing asserted — by its expression, not by its name.
  select indexdef into v_def from pg_indexes
   where schemaname = 'public' and tablename = 'notifications' and indexname = 'notifications_audience_once_idx';
  if v_def is null or v_def not like '%UNIQUE%' or v_def not like '%payload ->> ''event''%' then
    raise exception '0354: the once-per-event index is missing or does not cover (user_id, kind, payload->>event)';
  end if;

  if not exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                  where c.relname = 'admission_applications' and t.tgname = 'admission_applications_notify' and not t.tgisinternal) then
    raise exception '0354: the admission notice trigger is missing';
  end if;

  raise notice '0354: one door for a notice to a role, once per event, one row per person';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0354', 'one_door_for_a_notice_to_a_role')
on conflict (version) do nothing;

commit;
