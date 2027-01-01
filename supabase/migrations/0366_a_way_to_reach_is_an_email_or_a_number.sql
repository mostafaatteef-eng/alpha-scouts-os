-- 0374 — a way to reach the sender is an address or a number, not one free field.
--
-- The owner's decision on 2027-01-01. The form had one `contact` box, so the screen could not tell a mailbox from a
-- phone, and the reply buttons had to guess by looking for an @ — which is a guess, not a fact. Two nullable columns
-- with one rule between them: at least one is there.
--
-- The old column is migrated, not dropped blind: every row with an @ becomes the email, every other row the phone, and
-- the migration refuses to finish if a single row would be left with neither.

-- The old column stops being required: it is the record of what was typed, not the way to reach anybody.
alter table public.contact_requests alter column contact drop not null;

alter table public.contact_requests add column if not exists contact_email text;
alter table public.contact_requests add column if not exists contact_phone text;

update public.contact_requests
   set contact_email = btrim(contact)
 where contact_email is null and contact_phone is null
   and position('@' in coalesce(contact, '')) > 1;

update public.contact_requests
   set contact_phone = btrim(contact)
 where contact_email is null and contact_phone is null
   and coalesce(btrim(contact), '') <> '';

do $$
declare
  v_orphans int;
begin
  select count(*) into v_orphans from public.contact_requests
   where coalesce(btrim(contact_email), '') = '' and coalesce(btrim(contact_phone), '') = '';
  if v_orphans > 0 then
    raise exception '0374: % row(s) would be left with no way to reach the sender', v_orphans using errcode = '55000';
  end if;
end $$;

alter table public.contact_requests
  add constraint contact_requests_reachable_ck
  check (coalesce(btrim(contact_email), '') <> '' or coalesce(btrim(contact_phone), '') <> '');

-- The address has to look like one, and the number has to be digits with an optional + and spaces.
alter table public.contact_requests
  add constraint contact_requests_email_shape_ck
  check (contact_email is null or contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$');

alter table public.contact_requests
  add constraint contact_requests_phone_shape_ck
  check (contact_phone is null or (contact_phone ~ '^\+?[0-9 ]{6,20}$' and length(regexp_replace(contact_phone, '[^0-9]', '', 'g')) between 8 and 15));

comment on column public.contact_requests.contact_email is
  'The sender''s address, when the form was given one. Nullable; at least one of the two columns is present (0374).';
comment on column public.contact_requests.contact_phone is
  'The sender''s number, when the form was given one. Nullable; at least one of the two columns is present (0374).';
comment on column public.contact_requests.contact is
  'Superseded by contact_email / contact_phone (0374). Kept as the record of what the visitor typed; nothing reads it.';

-- ---------------------------------------------------------------- the write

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
  v_email text := nullif(btrim(coalesce(p_payload ->> 'contact_email', p_payload ->> 'email', '')), '');
  v_phone text := nullif(btrim(coalesce(p_payload ->> 'contact_phone', p_payload ->> 'phone', '')), '');
  v_legacy text := nullif(btrim(coalesce(p_payload ->> 'contact', '')), '');
  v_message text := btrim(coalesce(p_payload ->> 'message', ''));
  v_locale text := case when coalesce(p_payload ->> 'locale', 'ar') = 'en' then 'en' else 'ar' end;
  v_network inet := coalesce(inet_client_addr(), '0.0.0.0'::inet);
  v_today int;
  v_ceiling constant int := 20;
begin
  -- The honeypot first, and it answers like a success. A field no person can see is filled only by a script.
  if btrim(coalesce(p_payload ->> 'website', '')) <> ''
     or btrim(coalesce(p_payload ->> 'company', '')) <> '' then
    insert into contact_attempts (network, outcome) values (v_network, 'honeypot');
    status := 'recorded';
    return next;
    return;
  end if;

  -- A caller that still sends the old single field is read the way the migration reads the table: an @ is an address,
  -- anything else is a number. A caller that sends both is taken at its word.
  if v_email is null and v_phone is null and v_legacy is not null then
    if position('@' in v_legacy) > 1 then v_email := v_legacy; else v_phone := v_legacy; end if;
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'contact_name_length' using errcode = '22023';
  end if;
  if v_email is null and v_phone is null then
    raise exception 'contact_reach_required' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then
    raise exception 'contact_email_shape' using errcode = '22023';
  end if;
  if v_phone is not null then
    if v_phone !~ '^\+?[0-9 ]{6,20}$'
       or length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 8 and 15 then
      raise exception 'contact_phone_shape' using errcode = '22023';
    end if;
  end if;
  if char_length(v_message) < 10 or char_length(v_message) > 2000 then
    raise exception 'contact_message_length' using errcode = '22023';
  end if;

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

  insert into contact_requests (organization_id, name, contact_email, contact_phone, message, locale)
  values (p_organization, v_name, v_email, v_phone, v_message, v_locale);
  insert into contact_attempts (network, outcome) values (v_network, 'allowed');

  status := 'recorded';
  return next;
end;
$$;

revoke all on function public.submit_contact_request(uuid, jsonb, inet) from public;
grant execute on function public.submit_contact_request(uuid, jsonb, inet) to anon, authenticated;

-- ---------------------------------------------------------------- the read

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
             'contactEmail', r.contact_email,
             'contactPhone', r.contact_phone,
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

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'contact_requests'
                    and column_name in ('contact_email', 'contact_phone') group by table_name having count(*) = 2) then
    raise exception 'the two reach columns are missing after 0374' using errcode = '55000';
  end if;
  if pg_get_functiondef('app.contact_requests_board(boolean)'::regprocedure) not like '%contactEmail%' then
    raise exception 'the board still answers the old single contact field after 0374' using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0366', 'a_way_to_reach_is_an_email_or_a_number', 'asos-agent')
on conflict (version) do nothing;

commit;
