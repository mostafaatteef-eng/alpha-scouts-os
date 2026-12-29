-- 0280_contact_requests.sql — the first thing in this product an anonymous stranger can write to.
--
-- The landing page needs a way for a visitor to reach the group. Everything else that writes to this database is
-- behind a session; this is not, so the shape is copied from the one public endpoint that already exists
-- (0026, the enrolment window) rather than invented:
--
--   * a hidden honeypot field. Filled, the call answers exactly like a success and nothing is written, so a bot learns
--     nothing from the response;
--   * length caps on every field, checked in the function, because a cap that lives only in the browser is a suggestion;
--   * a hard daily ceiling per client, counted in a table that holds no personal data - the network, the outcome and the
--     time. Not the name, not the message;
--   * no public read. `contact_requests` has RLS on and no policy for anon or authenticated: the only way to see a
--     request is the staff function below, and the only way to change one is to mark it handled.
--
-- Nothing here reads members, guardians or profiles. A public form is not an enquiry desk for the register.

create table if not exists public.contact_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id),
  name text not null,
  contact text not null,
  message text not null,
  locale text not null default 'ar',
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid,
  constraint contact_requests_name_len check (char_length(name) between 2 and 80),
  constraint contact_requests_contact_len check (char_length(contact) between 5 and 120),
  constraint contact_requests_message_len check (char_length(message) between 10 and 2000),
  constraint contact_requests_locale check (locale in ('ar', 'en'))
);

create index if not exists contact_requests_open_idx
  on public.contact_requests (created_at desc) where handled_at is null;

alter table public.contact_requests enable row level security;

-- Staff read through the policy below, and only staff: `anon` and `public` appear in no policy on this table, which is
-- the property the assertion at the end of the file checks. The screen itself reads the board function, which returns the
-- count and the rows together; this policy exists so the table is not a hole with RLS on and nothing said about who may
-- read it.
drop policy if exists contact_requests_staff_read on public.contact_requests;
create policy contact_requests_staff_read on public.contact_requests
  for select to authenticated
  using (app.is_admin() or app.has_permission('messaging.view', null));

-- The ledger the ceiling counts. Deliberately holds no personal data: if this table ever leaks it names networks and
-- outcomes, not people.
create table if not exists public.contact_attempts (
  id bigserial primary key,
  network inet,
  outcome text not null,
  created_at timestamptz not null default now()
);
create index if not exists contact_attempts_network_idx on public.contact_attempts (network, created_at desc);
alter table public.contact_attempts enable row level security;

-- Nobody reads the ledger. The policy says so in the one place a reader would look, instead of leaving the table with RLS
-- on and no answer to "who may see this".
drop policy if exists contact_attempts_nobody on public.contact_attempts;
create policy contact_attempts_nobody on public.contact_attempts
  for select to authenticated using (false);

create or replace function public.submit_contact_request(
  p_organization uuid,
  p_payload jsonb,
  p_network inet default null
)
returns table (status text)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_contact text := btrim(coalesce(p_payload ->> 'contact', ''));
  v_message text := btrim(coalesce(p_payload ->> 'message', ''));
  v_locale text := case when coalesce(p_payload ->> 'locale', 'ar') = 'en' then 'en' else 'ar' end;
  v_network inet := coalesce(p_network, inet_client_addr());
  v_today int;
  v_ceiling constant int := 5;
begin
  -- The honeypot first, and it answers like a success. A field no person can see is filled only by a script.
  if btrim(coalesce(p_payload ->> 'website', '')) <> ''
     or btrim(coalesce(p_payload ->> 'company', '')) <> '' then
    insert into contact_attempts (network, outcome) values (v_network, 'honeypot');
    status := 'recorded';
    return next;
    return;
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'contact_name_length' using errcode = '22023';
  end if;
  if char_length(v_contact) < 5 or char_length(v_contact) > 120 then
    raise exception 'contact_reach_length' using errcode = '22023';
  end if;
  if char_length(v_message) < 10 or char_length(v_message) > 2000 then
    raise exception 'contact_message_length' using errcode = '22023';
  end if;

  -- The ceiling is per client per day, not per minute: a person who writes twice because they forgot something is not
  -- an attack, and a script that writes sixty times is.
  select count(*) into v_today
  from contact_attempts a
  where a.network = v_network
    and a.outcome = 'allowed'
    and a.created_at > now() - interval '1 day';
  if v_today >= v_ceiling then
    insert into contact_attempts (network, outcome) values (v_network, 'rate_limited');
    status := 'rate_limited';
    return next;
    return;
  end if;

  insert into contact_requests (organization_id, name, contact, message, locale)
  values (p_organization, v_name, v_contact, v_message, v_locale);
  insert into contact_attempts (network, outcome) values (v_network, 'allowed');

  status := 'recorded';
  return next;
end;
$$;

revoke all on function public.submit_contact_request(uuid, jsonb, inet) from public;
grant execute on function public.submit_contact_request(uuid, jsonb, inet) to anon, authenticated;

-- What the staff screen reads. One answer with the open count and the rows, so the screen cannot draw a count and a list
-- that disagree with each other.
create or replace function app.contact_requests_board(p_include_handled boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_rows jsonb;
  v_open int;
begin
  if not (app.is_admin() or app.has_permission('messaging.view', null)) then
    raise exception 'not permitted' using errcode = '42501';
  end if;

  select count(*) into v_open from contact_requests where handled_at is null;

  select coalesce(jsonb_agg(row order by row_created desc), '[]'::jsonb) into v_rows
  from (
    select jsonb_build_object(
             'id', r.id,
             'name', r.name,
             'contact', r.contact,
             'message', r.message,
             'locale', r.locale,
             'createdAt', r.created_at,
             'handledAt', r.handled_at
           ) as row,
           r.created_at as row_created
    from contact_requests r
    where p_include_handled or r.handled_at is null
    order by r.created_at desc
    limit 200
  ) s;

  return jsonb_build_object('open', v_open, 'requests', v_rows);
end;
$$;

revoke all on function app.contact_requests_board(boolean) from public;
grant execute on function app.contact_requests_board(boolean) to authenticated;

create or replace function public.contact_requests_board(p_include_handled boolean default false)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public, app
as $$ select app.contact_requests_board(p_include_handled) $$;

revoke all on function public.contact_requests_board(boolean) from public, anon;
grant execute on function public.contact_requests_board(boolean) to authenticated;

create or replace function public.mark_contact_request_handled(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  me uuid := app.current_user_id();
  v_row contact_requests%rowtype;
begin
  if not (app.is_admin() or app.has_permission('messaging.view', null)) then
    raise exception 'not permitted' using errcode = '42501';
  end if;
  update contact_requests set handled_at = coalesce(handled_at, now()), handled_by = coalesce(handled_by, me)
  where id = p_id
  returning * into v_row;
  if not found then
    raise exception 'contact_request_not_found' using errcode = '22023';
  end if;
  return jsonb_build_object('id', v_row.id, 'handledAt', v_row.handled_at);
end;
$$;

revoke all on function public.mark_contact_request_handled(uuid) from public, anon;
grant execute on function public.mark_contact_request_handled(uuid) to authenticated;

-- Assert what was produced, not that a row was touched: RLS on with no policy is the property that keeps an anonymous
-- caller from reading what another stranger wrote, and a grant that ran against the wrong signature leaves the screen
-- calling a function that does not exist.
do $$
begin
  if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relname = 'contact_requests' and c.relrowsecurity) then
    raise exception '0280: contact_requests does not have row level security on';
  end if;
  if exists (select 1 from pg_policies
             where schemaname = 'public' and tablename = 'contact_requests'
               and (roles && array['anon', 'public']::name[])) then
    raise exception '0280: a policy on contact_requests admits anon - that is a public read';
  end if;
  if has_table_privilege('anon', 'public.contact_requests', 'select') then
    raise exception '0280: anon can select contact_requests';
  end if;
  if not has_function_privilege('anon', 'public.submit_contact_request(uuid, jsonb, inet)', 'execute') then
    raise exception '0280: anon cannot call submit_contact_request';
  end if;
  if has_function_privilege('anon', 'public.contact_requests_board(boolean)', 'execute') then
    raise exception '0280: anon can call the staff board';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0280', 'contact_requests')
on conflict (version) do nothing;
