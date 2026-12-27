-- 0110_certificates_read_and_verify.sql — issuing a batch, withdrawing one certificate, the register, the printed
-- document, and the public verification page.
--
-- Four rules shape every function here:
--
--   1. **A refusal is a code** (`app.save_problem`, 0059). The Arabic lives in the locales; a wording change is never a
--      migration.
--   2. **Scope is asked per member, in that member's unit.** `has_permission(code, null)` answers "at any scope", so a
--      unit leader would otherwise pass an organisation-wide gate. Every row is filtered by the unit it belongs to.
--   3. **What is printed is the snapshot.** The print function returns the frozen facts, never a join back to the live
--      member, badge or activity.
--   4. **Verification is public and narrow.** It needs the serial *and* the code, and it returns six facts: who, what,
--      when, which organisation, whether it still stands, and the serial. No member id, no unit, no birth date.

-- ---------------------------------------------------------------- issuing

/**
 * Issues one certificate per member, in one transaction, as one batch.
 *
 * A batch is one act: same design, same subject, same day. The serial counter is bumped once per certificate inside
 * this transaction, so a failure anywhere issues nothing — a half-issued batch would print a list with holes.
 */
create or replace function app.certificates_issue(
  p_template uuid,
  p_kind app.certificate_kind,
  p_subject_ar text,
  p_issued_on date,
  p_members uuid[],
  p_rank uuid default null,
  p_badge uuid default null,
  p_activity uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid := app.current_organization_id();
  v_template certificate_templates%rowtype;
  v_member members%rowtype;
  v_member_id uuid;
  v_subject text := btrim(coalesce(p_subject_ar, ''));
  v_day date := coalesce(p_issued_on, app.cairo_today());
  v_batch uuid;
  v_count int := 0;
  v_ids uuid[] := array[]::uuid[];
  v_rank_name text;
  v_badge_name text;
  v_activity_title text;
  v_org_name text;
  v_serial text;
  v_code text;
  v_next int;
  v_snapshot jsonb;
  v_certificate uuid;
  v_first text;
  v_last text;
  v_duplicate text;
begin
  if not (app.is_admin() or app.has_permission('progression.manage', null)) then
    raise exception 'not allowed to issue certificates' using errcode = '42501';
  end if;

  select * into v_template from certificate_templates t where t.id = p_template and t.organization_id = v_org;
  if not found then
    perform app.save_problem('template_not_found');
  end if;
  if not v_template.is_active then
    perform app.save_problem('template_inactive', jsonb_build_object('name', v_template.name_ar));
  end if;

  if v_subject = '' then
    perform app.save_problem('subject_required');
  end if;
  if p_members is null or array_length(p_members, 1) is null then
    perform app.save_problem('members_required');
  end if;
  if array_length(p_members, 1) > 500 then
    perform app.save_problem('batch_too_large', jsonb_build_object('limit', '500'));
  end if;

  -- The kind names what the certificate is for, so the record it points at is not optional: a «rank» certificate with
  -- no rank would print a line the database cannot fill.
  if p_kind = 'rank' then
    if p_rank is null then perform app.save_problem('rank_required'); end if;
    select r.name_ar into v_rank_name from programme_ranks r
     where r.id = p_rank and r.organization_id = v_org;
    if v_rank_name is null then perform app.save_problem('rank_not_found'); end if;
  elsif p_kind = 'badge' then
    if p_badge is null then perform app.save_problem('badge_required'); end if;
    select b.name_ar into v_badge_name from badges b
     where b.id = p_badge and b.organization_id = v_org;
    if v_badge_name is null then perform app.save_problem('badge_not_found'); end if;
  elsif p_kind = 'activity' then
    if p_activity is null then perform app.save_problem('activity_required'); end if;
    select a.title_ar into v_activity_title from activities a
     where a.id = p_activity and a.organization_id = v_org;
    if v_activity_title is null then perform app.save_problem('activity_not_found'); end if;
  elsif p_rank is not null or p_badge is not null or p_activity is not null then
    perform app.save_problem('subject_record_not_allowed', jsonb_build_object('kind', p_kind::text));
  end if;

  select o.name_ar into v_org_name from organizations o where o.id = v_org;

  insert into certificate_batches (organization_id, template_id, kind, subject_ar, issued_on, issued_by)
  values (v_org, p_template, p_kind, v_subject, v_day, app.current_user_id())
  returning id into v_batch;

  for v_member_id in select distinct unnest(p_members) loop
    select * into v_member from members m where m.id = v_member_id and m.organization_id = v_org;
    if not found then
      perform app.save_problem('member_not_found');
    end if;
    if not (app.is_admin() or app.has_permission('progression.manage', v_member.unit_id)) then
      perform app.save_problem('member_out_of_scope',
        jsonb_build_object('name', v_member.first_name_ar || ' ' || v_member.last_name_ar));
    end if;
    if v_member_id = any(v_ids) then
      continue;
    end if;

    -- The same certificate twice on the same day is a double-click, not a second award. A reprint is the same record
    -- printed again, which the register already offers.
    select c.serial into v_duplicate from certificates c
     where c.member_id = v_member_id and c.kind = p_kind and c.subject_ar = v_subject
       and c.issued_on = v_day and c.state = 'issued'
     limit 1;
    if v_duplicate is not null then
      perform app.save_problem('certificate_duplicate',
        jsonb_build_object('name', v_member.first_name_ar || ' ' || v_member.last_name_ar, 'serial', v_duplicate));
    end if;

    v_next := app.certificate_serial_next(v_org, extract(year from v_day)::int);
    v_serial := 'ASOS-' || to_char(v_day, 'YYYY') || '-' || lpad(v_next::text, 6, '0');
    v_code := app.certificate_code();

    v_snapshot := jsonb_build_object(
      'member_name', v_member.first_name_ar || ' ' || v_member.last_name_ar,
      'scout_code', v_member.scout_code,
      'stage_name_ar', (select s.name_ar from scout_stages s where s.id = v_member.stage_id),
      'unit_name_ar', (select u.name_ar from units u where u.id = v_member.unit_id),
      'rank_name_ar', v_rank_name,
      'badge_name_ar', v_badge_name,
      'activity_title_ar', v_activity_title,
      'org_name_ar', v_org_name,
      'template_name_ar', v_template.name_ar,
      'subject_ar', v_subject,
      'issued_on', to_char(v_day, 'YYYY-MM-DD'));

    insert into certificates (
      organization_id, batch_id, template_id, serial, verification_code, member_id, kind, subject_ar,
      rank_id, badge_id, activity_id, issued_on, issued_by, snapshot)
    values (
      v_org, v_batch, p_template, v_serial, v_code, v_member_id, p_kind, v_subject,
      p_rank, p_badge, p_activity, v_day, app.current_user_id(), v_snapshot)
    returning id into v_certificate;

    v_ids := v_ids || v_member_id;
    v_count := v_count + 1;
    v_first := coalesce(v_first, v_serial);
    v_last := v_serial;

    perform app.audit_write('certificate.issued', 'certificates', v_certificate, 'create', 'success',
      jsonb_build_object('serial', v_serial, 'kind', p_kind::text, 'member_id', v_member_id, 'batch_id', v_batch));
  end loop;

  update certificate_batches b set certificate_count = v_count where b.id = v_batch;
  perform app.audit_write('certificate.batch_issued', 'certificate_batches', v_batch, 'create', 'success',
    jsonb_build_object('count', v_count, 'kind', p_kind::text, 'subject', v_subject,
                       'template', v_template.code, 'first_serial', v_first, 'last_serial', v_last));

  return jsonb_build_object('batch_id', v_batch, 'count', v_count, 'first_serial', v_first, 'last_serial', v_last);
end $$;

revoke all on function app.certificates_issue(uuid, app.certificate_kind, text, date, uuid[], uuid, uuid, uuid) from public;
grant execute on function app.certificates_issue(uuid, app.certificate_kind, text, date, uuid[], uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- withdrawing one

/** Withdraws a certificate. The row stays: a verifier must be able to see that it was issued and then revoked. */
create or replace function app.certificates_revoke(p_certificate uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_cert certificates%rowtype;
  v_unit uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_cert from certificates c where c.id = p_certificate;
  if not found then
    perform app.save_problem('certificate_not_found');
  end if;
  select m.unit_id into v_unit from members m where m.id = v_cert.member_id;

  if not (app.is_admin() or app.has_permission('progression.manage', v_unit)) then
    raise exception 'not allowed to revoke a certificate' using errcode = '42501';
  end if;
  if v_cert.state = 'revoked' then
    perform app.save_problem('certificate_already_revoked', jsonb_build_object('serial', v_cert.serial));
  end if;
  if v_reason = '' then
    perform app.save_problem('revoke_reason_required');
  end if;

  update certificates c set
    state = 'revoked', revoked_on = app.cairo_today(), revoked_by = app.current_user_id(), revoke_reason = v_reason
  where c.id = p_certificate;

  perform app.audit_write('certificate.revoked', 'certificates', p_certificate, 'update', 'success',
    jsonb_build_object('serial', v_cert.serial, 'reason', v_reason), 'internal', v_reason);
  return jsonb_build_object('serial', v_cert.serial, 'state', 'revoked');
end $$;

revoke all on function app.certificates_revoke(uuid, text) from public;
grant execute on function app.certificates_revoke(uuid, text) to authenticated;

-- ---------------------------------------------------------------- the register

/**
 * The certificate log, newest first.
 *
 * `p_search` matches the serial, the member's name or the scout code — the three things a person has in hand when they
 * come looking for a certificate.
 */
create or replace function app.certificates_list(
  p_search text default null,
  p_kind app.certificate_kind default null,
  p_state app.certificate_state default null,
  p_from date default null,
  p_to date default null,
  p_limit int default 200
)
returns table (
  id uuid, serial text, verification_code text, member_id uuid, member_name text, scout_code text,
  kind app.certificate_kind, subject_ar text, issued_on date, state app.certificate_state,
  batch_id uuid, template_name_ar text, revoked_on date, revoke_reason text, can_revoke boolean)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_limit int := least(greatest(coalesce(p_limit, 200), 1), 500);
begin
  if not (app.is_admin() or app.has_permission('progression.view', null)
          or app.has_permission('progression.manage', null)) then
    raise exception 'not allowed to read the certificate register' using errcode = '42501';
  end if;

  return query
  select c.id, c.serial, c.verification_code, c.member_id,
         c.snapshot ->> 'member_name', c.snapshot ->> 'scout_code',
         c.kind, c.subject_ar, c.issued_on, c.state, c.batch_id,
         (select t.name_ar from certificate_templates t where t.id = c.template_id),
         c.revoked_on, c.revoke_reason,
         (app.is_admin() or app.has_permission('progression.manage', m.unit_id))
    from certificates c
    join members m on m.id = c.member_id
   where c.organization_id = app.current_organization_id()
     and (app.is_admin() or app.has_permission('progression.view', m.unit_id)
          or app.has_permission('progression.manage', m.unit_id))
     and (p_kind is null or c.kind = p_kind)
     and (p_state is null or c.state = p_state)
     and (p_from is null or c.issued_on >= p_from)
     and (p_to is null or c.issued_on <= p_to)
     and (v_search is null
          or c.serial ilike '%' || v_search || '%'
          or c.snapshot ->> 'member_name' ilike '%' || v_search || '%'
          or c.snapshot ->> 'scout_code' ilike '%' || v_search || '%')
   order by c.issued_on desc, c.serial desc
   limit v_limit;
end $$;

revoke all on function app.certificates_list(text, app.certificate_kind, app.certificate_state, date, date, int) from public;
grant execute on function app.certificates_list(text, app.certificate_kind, app.certificate_state, date, date, int) to authenticated;

-- ---------------------------------------------------------------- what the printer draws

/**
 * One batch or one certificate, with the design it was printed on, ready for the print screen.
 *
 * The design is returned **as it is now**, and the facts are returned **as they were then**: a design change after the
 * fact is a deliberate act (the same template, restyled), while a member rename is not. `background_path` is a private
 * object path; the screen signs it, because only the client holds the session that may read the bucket.
 */
create or replace function app.certificate_print(p_batch uuid default null, p_certificate uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_template_id uuid;
  v_template jsonb;
  v_rows jsonb;
begin
  if not (app.is_admin() or app.has_permission('progression.view', null)
          or app.has_permission('progression.manage', null)) then
    raise exception 'not allowed to print a certificate' using errcode = '42501';
  end if;
  if (p_batch is null) = (p_certificate is null) then
    perform app.save_problem('print_target_required');
  end if;

  if p_batch is not null then
    select b.template_id into v_template_id from certificate_batches b where b.id = p_batch;
  else
    select c.template_id into v_template_id from certificates c where c.id = p_certificate;
  end if;
  if v_template_id is null then
    perform app.save_problem('certificate_not_found');
  end if;

  select jsonb_build_object(
           'id', t.id, 'code', t.code, 'name_ar', t.name_ar, 'name_en', t.name_en,
           'orientation', t.orientation::text, 'border_style', t.border_style,
           'border_color', t.border_color, 'background_color', t.background_color,
           'accent_color', t.accent_color, 'background_path', t.background_path,
           'seal', t.seal, 'logo', t.logo,
           'fields', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'field_key', f.field_key, 'label_ar', f.label_ar, 'label_en', f.label_en,
                      'x_pct', f.x_pct, 'y_pct', f.y_pct, 'width_pct', f.width_pct,
                      'font_size', f.font_size, 'font_weight', f.font_weight,
                      'align', f.align, 'color', f.color, 'sort_order', f.sort_order)
                    order by f.sort_order, f.field_key)
               from certificate_template_fields f where f.template_id = t.id), '[]'::jsonb))
    into v_template
    from certificate_templates t where t.id = v_template_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'serial', c.serial, 'verification_code', c.verification_code,
           'state', c.state::text, 'snapshot', c.snapshot) order by c.serial), '[]'::jsonb)
    into v_rows
    from certificates c
    join members m on m.id = c.member_id
   where c.organization_id = app.current_organization_id()
     and (p_batch is null or c.batch_id = p_batch)
     and (p_certificate is null or c.id = p_certificate)
     and (app.is_admin() or app.has_permission('progression.view', m.unit_id)
          or app.has_permission('progression.manage', m.unit_id));

  return jsonb_build_object('template', v_template, 'certificates', v_rows);
end $$;

revoke all on function app.certificate_print(uuid, uuid) from public;
grant execute on function app.certificate_print(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- the public verification page

/**
 * Answers a verifier holding a serial and a code.
 *
 * No permission, by design: the person checking a certificate is a school, an employer or a parent, and they have no
 * account. What comes back is what the certificate itself already says out loud — the holder's name, what it was for,
 * the day, the organisation, and whether it still stands. Nothing else is exposed: no member id, no unit, no guardian,
 * no date of birth.
 *
 * A wrong code and an unknown serial answer the same thing (null), so the function cannot be used to find out which
 * serials exist.
 */
create or replace function app.verify_certificate(p_serial text, p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_serial text := upper(btrim(coalesce(p_serial, '')));
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_cert certificates%rowtype;
  v_org text;
begin
  if v_serial = '' or v_code = '' then
    return null;
  end if;

  select * into v_cert from certificates c
   where c.serial = v_serial and c.verification_code = v_code
   limit 1;
  if not found then
    return null;
  end if;

  select o.name_ar into v_org from organizations o where o.id = v_cert.organization_id;

  return jsonb_build_object(
    'serial', v_cert.serial,
    'state', v_cert.state::text,
    'member_name', v_cert.snapshot ->> 'member_name',
    'subject_ar', v_cert.subject_ar,
    'issued_on', to_char(v_cert.issued_on, 'YYYY-MM-DD'),
    'org_name_ar', v_org,
    'kind', v_cert.kind::text,
    'revoked_on', case when v_cert.revoked_on is null then null else to_char(v_cert.revoked_on, 'YYYY-MM-DD') end);
end $$;

revoke all on function app.verify_certificate(text, text) from public;
grant execute on function app.verify_certificate(text, text) to anon, authenticated;

-- ---------------------------------------------------------------- the public wrappers the client calls

create or replace function public.verify_certificate(p_serial text, p_code text)
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.verify_certificate(p_serial, p_code)
$$;

revoke all on function public.verify_certificate(text, text) from public;
grant execute on function public.verify_certificate(text, text) to anon, authenticated;

create or replace function public.certificate_templates_list()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.certificate_templates_list()
$$;
revoke all on function public.certificate_templates_list() from public, anon;
grant execute on function public.certificate_templates_list() to authenticated;

create or replace function public.certificate_template_save(p_payload jsonb)
returns uuid
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.certificate_template_save(p_payload)
$$;
revoke all on function public.certificate_template_save(jsonb) from public, anon;
grant execute on function public.certificate_template_save(jsonb) to authenticated;

create or replace function public.certificates_issue(
  p_template uuid, p_kind app.certificate_kind, p_subject_ar text, p_issued_on date, p_members uuid[],
  p_rank uuid default null, p_badge uuid default null, p_activity uuid default null)
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.certificates_issue(p_template, p_kind, p_subject_ar, p_issued_on, p_members, p_rank, p_badge, p_activity)
$$;
revoke all on function public.certificates_issue(uuid, app.certificate_kind, text, date, uuid[], uuid, uuid, uuid) from public, anon;
grant execute on function public.certificates_issue(uuid, app.certificate_kind, text, date, uuid[], uuid, uuid, uuid) to authenticated;

create or replace function public.certificates_revoke(p_certificate uuid, p_reason text)
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.certificates_revoke(p_certificate, p_reason)
$$;
revoke all on function public.certificates_revoke(uuid, text) from public, anon;
grant execute on function public.certificates_revoke(uuid, text) to authenticated;

create or replace function public.certificates_list(
  p_search text default null, p_kind app.certificate_kind default null, p_state app.certificate_state default null,
  p_from date default null, p_to date default null, p_limit int default 200)
returns table (
  id uuid, serial text, verification_code text, member_id uuid, member_name text, scout_code text,
  kind app.certificate_kind, subject_ar text, issued_on date, state app.certificate_state,
  batch_id uuid, template_name_ar text, revoked_on date, revoke_reason text, can_revoke boolean)
language sql security invoker set search_path = pg_catalog, public, app as $$
  select * from app.certificates_list(p_search, p_kind, p_state, p_from, p_to, p_limit)
$$;
revoke all on function public.certificates_list(text, app.certificate_kind, app.certificate_state, date, date, int) from public, anon;
grant execute on function public.certificates_list(text, app.certificate_kind, app.certificate_state, date, date, int) to authenticated;

create or replace function public.certificate_print(p_batch uuid default null, p_certificate uuid default null)
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.certificate_print(p_batch, p_certificate)
$$;
revoke all on function public.certificate_print(uuid, uuid) from public, anon;
grant execute on function public.certificate_print(uuid, uuid) to authenticated;
