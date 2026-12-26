-- 0026_public_application_endpoint.sql — the endpoint the public form actually calls.
--
-- Why this exists. `app.submit_public_application` was written in 0017 and granted to `anon`, but
-- the `app.` schema is not exposed through PostgREST, so an anonymous caller reaching the API got
-- "permission denied for schema app". The public enrolment window therefore could not work at all,
-- and no test caught it because every test called the function directly, as a database role.
--
-- This wrapper is the reachable entry point. Its rules, as the owner set them on 2026-12-26:
--
--   * It is for the public. It does not call `app.is_admin()` or `app.has_permission()` — those
--     answer "may this staff member do this", and a guardian has no staff role.
--   * The window decides. A submission is accepted only inside an enabled, in-date row of
--     `application_windows`. The hourly limits come from that same row, not from constants.
--   * A hidden honeypot field. Filled, the call is answered exactly like a success and nothing is
--     written, so a bot learns nothing from the response.
--   * It never reads `members`, `guardians` or `profiles`. A public form is not an enquiry desk for
--     the register: the only rows it touches are `application_windows`, `applications` and
--     `application_attempts`.
--   * It returns the reference and the status. No row echo, no ids, no personal data.
--
-- On the one-time code: 0017's `app.public_window_state` closes the window when `otp_delivery` is
-- `none`, which it is. That gate belongs to the OTP flow, and the owner's approved public form does
-- not use SMS — it is window + hourly limit + honeypot + human review. So this function reads the
-- window row itself and does not call `public_window_state`. `app.public_window_state` and the OTP
-- functions stay exactly as they are, for the day a provider is connected.
--
-- `search_path` is pinned in the definition (not at call time), and the function is SECURITY DEFINER
-- with an explicit, narrow body: no dynamic SQL, no identifier interpolation, every value bound.

create or replace function public.submit_public_application(
  p_organization uuid,
  p_payload jsonb,
  p_network inet default null
)
returns table (status text, reference text)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_first text := btrim(coalesce(p_payload ->> 'first_name_ar', ''));
  v_last text := btrim(coalesce(p_payload ->> 'last_name_ar', ''));
  v_guardian text := btrim(coalesce(p_payload ->> 'guardian_name', ''));
  v_relation text := btrim(coalesce(p_payload ->> 'guardian_relation', ''));
  v_gender text := btrim(coalesce(p_payload ->> 'gender', ''));
  v_birth date;
  v_phone text;
  v_network inet := coalesce(p_network, inet_client_addr());
  v_window application_windows%rowtype;
  v_per_phone int;
  v_per_network int;
  v_reference text;
  v_seq int;
begin
  -- The honeypot is checked before anything else, and it answers like a success. A bot that fills a
  -- field no person can see gets a reference that was never stored; nothing is written.
  if btrim(coalesce(p_payload ->> 'website', '')) <> ''
     or btrim(coalesce(p_payload ->> 'company', '')) <> '' then
    status := 'recorded';
    reference := 'APP-' || to_char(now(), 'YYYY') || '-' ||
                 lpad(((floor(random() * 9000) + 1000)::int)::text, 4, '0');
    return next;
    return;
  end if;

  -- Validation. The messages name the field, because a guardian typing their own child's name is
  -- not an attacker; they are a person who needs to know what is missing.
  if length(v_first) < 2 or length(v_first) > 60 then
    raise exception 'first name is required' using errcode = '22023';
  end if;
  if length(v_last) < 2 or length(v_last) > 60 then
    raise exception 'last name is required' using errcode = '22023';
  end if;
  if length(v_guardian) < 3 or length(v_guardian) > 120 then
    raise exception 'guardian name is required' using errcode = '22023';
  end if;
  if v_relation not in ('father', 'mother', 'guardian') then
    raise exception 'guardian relation must be father, mother or guardian' using errcode = '22023';
  end if;
  if v_gender not in ('male', 'female') then
    raise exception 'gender must be male or female' using errcode = '22023';
  end if;
  begin
    v_birth := (p_payload ->> 'birth_date')::date;
  exception when others then
    raise exception 'birth date is required' using errcode = '22023';
  end;
  if v_birth >= current_date then
    raise exception 'birth date must be in the past' using errcode = '22023';
  end if;

  v_phone := regexp_replace(coalesce(p_payload ->> 'guardian_phone', ''), '[^0-9+]', '', 'g');
  if v_phone !~ '^\+?[0-9]{8,15}$' then
    raise exception 'a guardian phone number is required' using errcode = '22023';
  end if;

  if not exists (select 1 from organizations o where o.id = p_organization) then
    raise exception 'unknown organisation' using errcode = '22023';
  end if;

  -- The window. One enabled, in-date row per organisation; its limits govern this call.
  select * into v_window
  from application_windows w
  where w.organization_id = p_organization
    and w.is_enabled
    and now() between w.opens_at and w.closes_at
  order by w.opens_at desc
  limit 1;
  if not found then
    insert into application_attempts (organization_id, phone, network, kind, outcome)
    values (p_organization, v_phone, v_network, 'submit', 'window_closed');
    status := 'window_closed';
    reference := null;
    return next;
    return;
  end if;

  select count(*) into v_per_phone
  from applications a
  where a.organization_id = p_organization
    and a.guardian_phone = v_phone
    and a.submitted_at > now() - interval '1 hour';
  select count(*) into v_per_network
  from application_attempts at
  where at.organization_id = p_organization
    and at.network = v_network
    and at.kind = 'submit'
    and at.outcome = 'allowed'
    and at.created_at > now() - interval '1 hour';
  if v_per_phone >= v_window.max_per_phone_per_hour
     or v_per_network >= v_window.max_per_network_per_hour then
    insert into application_attempts (organization_id, phone, network, kind, outcome)
    values (p_organization, v_phone, v_network, 'submit', 'rate_limited');
    status := 'rate_limited';
    reference := null;
    return next;
    return;
  end if;

  select count(*) + 1 into v_seq from applications a where a.organization_id = p_organization;
  v_reference := 'APP-' || to_char(now(), 'YYYY') || '-' || lpad(v_seq::text, 4, '0');

  insert into applications (
    organization_id, reference, first_name_ar, last_name_ar, gender, birth_date, school,
    guardian_name, guardian_phone, guardian_relation, source, notes
  ) values (
    p_organization, v_reference, v_first, v_last, v_gender::app.gender, v_birth,
    nullif(btrim(coalesce(p_payload ->> 'school', '')), ''),
    v_guardian, v_phone, v_relation, 'public_form',
    nullif(btrim(coalesce(p_payload ->> 'notes', '')), '')
  );

  insert into application_attempts (organization_id, phone, network, kind, outcome)
  values (p_organization, v_phone, v_network, 'submit', 'allowed');

  status := 'recorded';
  reference := v_reference;
  return next;
end;
$$;

-- 0025 granted anon execute on `public.submit_application`, the staff-facing counter entry. That
-- grant was removed on the remote by hand, but the file still carried it, so replaying the
-- migrations would bring it back. Closed here so the file and the database say the same thing.
revoke all on function public.submit_application(uuid, jsonb) from anon;
revoke all on function public.submit_application(uuid, jsonb) from public;
grant execute on function public.submit_application(uuid, jsonb) to authenticated;

-- The rule from 0023 and 0025, applied here with one deliberate exception: this is the public
-- enrolment window, so an anonymous caller must be able to run it. Nothing else follows it.
revoke all on function public.submit_public_application(uuid, jsonb, inet) from public;
revoke all on function public.submit_public_application(uuid, jsonb, inet) from service_role;
grant execute on function public.submit_public_application(uuid, jsonb, inet) to anon, authenticated;
