-- 0355 — a role notice carries its facts, not a sentence.
--
-- 0354 shipped `app.deliver_role_notice` / `app.notify_audience` with a title and a body, and the first producer
-- (a new admission) put the applicant's name in `body`. The reader cannot use that: `src/core/notifications` prints a
-- sentence chosen by `kind` and the facts it recognises, and it refuses to print words the database wrote — because a
-- caller that writes Arabic into a row has decided the reader's language for them. So the row arrived as «طلب التحاق
-- جديد» with nothing under it.
--
-- What this changes, and nothing else: both functions take a `p_facts jsonb` (defaulted, so every existing call keeps
-- working) that is merged into the payload beside the event key, and the admission producer passes the application's
-- id and the applicant's name as facts. The title and body stay in the payload as the record of what was said, but the
-- screen reads the facts.

begin;

create or replace function app.deliver_role_notice(
  p_role text,
  p_scope uuid,
  p_title text,
  p_body text,
  p_link text,
  p_kind text,
  p_event_key text,
  p_facts jsonb default '{}'::jsonb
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
  v_key := coalesce(
    nullif(btrim(coalesce(p_event_key, '')), ''),
    md5(coalesce(p_title, '') || '|' || coalesce(p_body, '') || '|' || coalesce(p_link, ''))
  );

  insert into notifications (user_id, kind, subject_id, payload)
  select u,
         coalesce(nullif(btrim(coalesce(p_kind, '')), ''), 'role_notice'),
         null,
         -- The facts go in first, then the notice's own keys overwrite any collision: a caller cannot rename the
         -- event key or the link the row is delivered by.
         coalesce(p_facts, '{}'::jsonb) || jsonb_build_object(
           'event', v_key, 'role', p_role, 'title', p_title, 'body', p_body, 'link', p_link
         )
    from app.role_audience(p_role, p_scope) u
  on conflict (user_id, kind, ((payload ->> 'event'))) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function app.notify_audience(
  p_role text,
  p_scope uuid,
  p_title text,
  p_body text,
  p_link text,
  p_kind text default 'role_notice',
  p_event_key text default null,
  p_facts jsonb default '{}'::jsonb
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
  if not (app.is_admin() or app.has_permission('configuration')) then
    raise exception 'not allowed to send a notice to a role' using errcode = '42501';
  end if;
  if p_role is null or not exists (select 1 from roles r where r.code = p_role) then
    raise exception 'no such role: %', coalesce(p_role, '(null)') using errcode = '22023';
  end if;
  if p_title is null or btrim(p_title) = '' then
    raise exception 'a notice needs a title' using errcode = '22023';
  end if;
  if p_link is null or p_link not like '/%' then
    raise exception 'a notice needs a link to a screen that starts with /' using errcode = '22023';
  end if;

  return app.deliver_role_notice(p_role, p_scope, p_title, p_body, p_link, p_kind, p_event_key, p_facts);
end $$;

create or replace function public.notify_audience(
  p_role text,
  p_scope uuid,
  p_title text,
  p_body text,
  p_link text,
  p_kind text default 'role_notice',
  p_event_key text default null,
  p_facts jsonb default '{}'::jsonb
) returns integer
language sql
volatile
security invoker
set search_path = pg_catalog, public, app
as $$ select app.notify_audience(p_role, p_scope, p_title, p_body, p_link, p_kind, p_event_key, p_facts) $$;

revoke all on function public.notify_audience(text, uuid, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.notify_audience(text, uuid, text, text, text, text, text, jsonb) to authenticated;

-- The old shapes are replaced, not kept beside the new one: two overloads of one door is the ambiguity this project
-- has paid for before (0347 turned an enum-typed parameter into text for the same reason).
drop function if exists public.notify_audience(text, uuid, text, text, text, text, text);
drop function if exists app.notify_audience(text, uuid, text, text, text, text, text);
drop function if exists app.deliver_role_notice(text, uuid, text, text, text, text, text);

-- ---------------------------------------------------------------- the producer, now passing facts

create or replace function app.notify_admission_received()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_arrived boolean;
  v_name text;
begin
  if tg_op = 'INSERT' then
    v_arrived := new.status = 'received';
  else
    v_arrived := new.status = 'received' and old.status is distinct from 'received';
  end if;

  if v_arrived and not coalesce(new.is_synthetic, false) then
    v_name := btrim(new.first_name_ar || ' ' || new.father_name_ar || ' ' || new.last_name_ar);
    begin
      perform app.deliver_role_notice(
        'admin',
        null,
        'طلب التحاق جديد',
        v_name,
        '/admin/admissions',
        'admission_received',
        'admission:' || new.id::text,
        jsonb_build_object(
          'application_id', new.id,
          'applicant_name', v_name,
          'reference', new.reference,
          'requested_unit_id', new.requested_unit_id
        )
      );
    exception when others then
      -- A notification is not worth a lost application.
      null;
    end;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- the shape this file produced
do $$
declare
  v_n integer;
begin
  -- One door per schema, at the new arity, and the old arity gone.
  select count(*) into v_n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'notify_audience';
  if v_n <> 1 then
    raise exception '0355: app.notify_audience exists % times, expected exactly one', v_n;
  end if;
  select count(*) into v_n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'notify_audience';
  if v_n <> 1 then
    raise exception '0355: public.notify_audience exists % times, expected exactly one', v_n;
  end if;
  select count(*) into v_n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname = 'deliver_role_notice';
  if v_n <> 1 then
    raise exception '0355: app.deliver_role_notice exists % times, expected exactly one', v_n;
  end if;

  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'notify_audience'
                    and pg_get_function_identity_arguments(p.oid) =
                        'p_role text, p_scope uuid, p_title text, p_body text, p_link text, p_kind text, p_event_key text, p_facts jsonb') then
    raise exception '0355: the door does not take the facts it needs';
  end if;

  if has_function_privilege('anon', 'public.notify_audience(text, uuid, text, text, text, text, text, jsonb)', 'execute') then
    raise exception '0355: anon can send a notice to a role';
  end if;
  if not has_function_privilege('authenticated', 'public.notify_audience(text, uuid, text, text, text, text, text, jsonb)', 'execute') then
    raise exception '0355: authenticated cannot reach the door';
  end if;

  raise notice '0355: a role notice carries its facts beside the event key';
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0355', 'a_role_notice_carries_its_facts')
on conflict (version) do nothing;

commit;
