-- 0307_the_contact_ceiling_counts_the_connection.sql — the ceiling stops counting a number the caller chose.
--
-- 0280 gave the public contact form a daily ceiling of five per client, and took the client from
-- `coalesce(p_network, inet_client_addr())`. The parameter is part of the public RPC signature, so any anonymous caller
-- could send a different value on every request and receive a fresh allowance of five each time. The ceiling was
-- therefore optional, and the two tables it protects — the inbox the staff read and the ledger the ceiling counts —
-- were an unlimited write path for anyone with a loop.
--
-- The address is now read from the connection and nothing else. The parameter stays in the signature because the
-- public API is a deployed contract: PostgREST resolves a function by its argument list, and dropping an argument would
-- break every caller that still sends it. Its value is simply no longer an input to any decision.
--
-- `inet_client_addr()` answers null on a unix-socket connection. A null key would make the count `where network = null`
-- — never true — which is the same unlimited path by another route, so a null is folded into one shared bucket. A
-- database reached only over a socket is one client, and giving it one allowance is the conservative reading.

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
  -- The connection, never p_network: a value the caller supplies cannot key a limit on the caller.
  v_network inet := coalesce(inet_client_addr(), '0.0.0.0'::inet);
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

  -- The ceiling is per client per day, not per minute: a person who writes twice because he forgot something is not an
  -- attack, and a script that writes sixty times is.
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

comment on function public.submit_contact_request(uuid, jsonb, inet) is
  'Public contact form. The daily ceiling counts inet_client_addr(); the third argument is accepted for the deployed signature and ignored.';

-- The version row is part of the migration: a file that ran without recording itself leaves production
-- looking unapplied for ever, and the drift gate reading a database that is already changed.
insert into supabase_migrations.schema_migrations (version, name)
values ('0307', 'the_contact_ceiling_counts_the_connection')
on conflict (version) do nothing;
