-- 0367 — a message from the public site notifies the administrators.
--
-- The owner's decision on 2027-01-01. Until now a message from a stranger was written to `contact_requests` and nobody
-- was told: the only way to find it was to open the screen. A trigger now writes a notification for the two roles that
-- read that screen, the moment the row lands.
--
-- A trigger, not a line inside the submit function: the notice belongs to the row, so a row written by any other path
-- gets the same notice. `app.deliver_role_notice` (0354) is the internal door — no permission, because it is not called
-- by a person — and the audience is `admin` and `config_admin`, the two roles the screen answers to.

create or replace function app.notice_a_contact_request()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_who text := btrim(coalesce(new.name, ''));
begin
  -- Two roles, one event: a person in both gets one row, because the event key is the same for both calls.
  perform app.deliver_role_notice(
    'admin', null, 'رسالة جديدة من الموقع',
    v_who || ' — ' || left(btrim(coalesce(new.message, '')), 120),
    '/admin/contact-requests', 'contact_request', 'contact_request:' || new.id::text
  );
  perform app.deliver_role_notice(
    'config_admin', null, 'رسالة جديدة من الموقع',
    v_who || ' — ' || left(btrim(coalesce(new.message, '')), 120),
    '/admin/contact-requests', 'contact_request', 'contact_request:' || new.id::text
  );
  return new;
end $$;

revoke all on function app.notice_a_contact_request() from public;

drop trigger if exists contact_requests_notice on public.contact_requests;
create trigger contact_requests_notice after insert on public.contact_requests
  for each row execute function app.notice_a_contact_request();

comment on trigger contact_requests_notice on public.contact_requests is
  'A message from the public site notifies the administrators the moment it lands (0367, owner''s decision 2027-01-01).';

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'contact_requests_notice') then
    raise exception 'the contact notice trigger is missing after 0367' using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0367', 'contact_message_notifies_the_administrators', 'asos-agent')
on conflict (version) do nothing;

commit;
