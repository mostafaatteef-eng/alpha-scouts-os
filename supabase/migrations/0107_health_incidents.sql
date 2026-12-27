-- 0107_health_incidents.sql — M17: recording an incident, and reading the register.
--
-- The register is written and read through two functions and nothing else. That is not ceremony: the description of an
-- injury is a medical detail, so the table holds ciphertext and no client role holds a grant on it (0104). A row is
-- produced by `app.health_incident_write` and decrypted by `app.health_incidents_list`, both of which ask the gates in
-- 0105 before they touch a byte.
--
-- Four rules the two functions keep:
--
--   1. **The type is a row, not a string.** `kind_code` must exist in `health_incident_kinds`, so a screen cannot invent
--      a type the reports do not know, and a new type is a row in that table.
--   2. **A refusal is a code** (0059). Missing member, missing date, a date in the future, a missing description, an
--      unknown type — each comes back as a code and its parameters, and the screen writes the sentence.
--   3. **A read is an event.** The list writes `health.incidents_read` with who read it and the filter they used. The
--      summary never carries the medical text.
--   4. **The list is scoped per member.** A row appears only for a member the caller may read (`app.can_read_health`,
--      which reads the permission at that member's unit), so a leader with health on their own unit reads their own
--      unit's incidents and not the organisation's.
--
-- Idempotent: `create or replace` throughout.

create or replace function app.health_incidents_list(
  p_organization uuid,
  p_member uuid default null,
  p_kind text default null,
  p_limit integer default 100
)
returns table (
  id uuid,
  member_id uuid,
  scout_code text,
  first_name_ar text,
  last_name_ar text,
  first_name_en text,
  last_name_en text,
  unit_name_ar text,
  stage_name_ar text,
  kind_code text,
  kind_name_ar text,
  kind_name_en text,
  occurred_on date,
  description text,
  action_taken text,
  reported_by_name text,
  reported_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 200));
begin
  -- Who may open the register: the officer who reads and manages the file (`health.view` / `.update`), and the leader
  -- who records incidents (`health.create`) — a reporter who cannot see what they just reported has no way to check it,
  -- and the rows are still scoped per member below. The medical record itself is not opened by this gate.
  if not (app.is_admin()
          or app.has_permission('health.view', null)
          or app.has_permission('health.create', null)
          or app.has_permission('health.update', null)
          or app.has_permission('health.manage', null)) then
    raise exception 'not allowed to read the incident register' using errcode = '42501';
  end if;

  perform app.audit_write(
    'health.incidents_read', 'health_incidents', p_member, 'read', 'success',
    jsonb_build_object('member', p_member, 'kind', p_kind, 'limit', v_limit),
    'highly_restricted');

  -- The key is read per row, not once up front: a database with no key and no incidents answers an empty list instead of
  -- failing a screen that has nothing to show.
  return query
    select i.id,
           i.member_id,
           m.scout_code,
           m.first_name_ar,
           m.last_name_ar,
           m.first_name_en,
           m.last_name_en,
           u.name_ar,
           s.name_ar,
           i.kind_code,
           k.name_ar,
           k.name_en,
           i.occurred_on,
           pgp_sym_decrypt(i.description_enc, app.enc_key()) as description,
           case when i.action_taken_enc is null then null
                else pgp_sym_decrypt(i.action_taken_enc, app.enc_key()) end as action_taken,
           pr.full_name_ar,
           i.reported_at
      from health_incidents i
      join members m on m.id = i.member_id
      join units u on u.id = m.unit_id
      join scout_stages s on s.id = m.stage_id
      join health_incident_kinds k on k.code = i.kind_code
      left join profiles pr on pr.id = i.reported_by
     where i.organization_id = p_organization
       and (app.can_report_incident(i.member_id) or app.can_read_health(i.member_id))
       and (p_member is null or i.member_id = p_member)
       and (p_kind is null or i.kind_code = p_kind)
     order by i.occurred_on desc, i.reported_at desc
     limit v_limit;
end $$;

revoke all on function app.health_incidents_list(uuid, uuid, text, integer) from public;
grant execute on function app.health_incidents_list(uuid, uuid, text, integer) to authenticated;

create or replace function public.health_incidents_list(
  p_organization uuid,
  p_member uuid default null,
  p_kind text default null,
  p_limit integer default 100
)
returns table (
  id uuid,
  member_id uuid,
  scout_code text,
  first_name_ar text,
  last_name_ar text,
  first_name_en text,
  last_name_en text,
  unit_name_ar text,
  stage_name_ar text,
  kind_code text,
  kind_name_ar text,
  kind_name_en text,
  occurred_on date,
  description text,
  action_taken text,
  reported_by_name text,
  reported_at timestamptz
)
language sql security invoker set search_path = public, app
as $$ select * from app.health_incidents_list(p_organization, p_member, p_kind, p_limit) $$;

revoke all on function public.health_incidents_list(uuid, uuid, text, integer) from public, anon;
grant execute on function public.health_incidents_list(uuid, uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------- recording one

create or replace function app.health_incident_write(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_member uuid;
  v_kind text := nullif(btrim(coalesce(v_payload ->> 'kind_code', '')), '');
  v_date_text text := nullif(btrim(coalesce(v_payload ->> 'occurred_on', '')), '');
  v_date date;
  v_description text := nullif(btrim(coalesce(v_payload ->> 'description', '')), '');
  v_action text := nullif(btrim(coalesce(v_payload ->> 'action_taken', '')), '');
  v_organization uuid;
  v_key text;
  v_id uuid;
begin
  -- A uuid that is not a uuid is a refusal, not a cast error the screen cannot read.
  if coalesce(v_payload ->> 'member_id', '') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    v_member := (v_payload ->> 'member_id')::uuid;
  end if;
  if v_member is null then
    perform app.save_problem('incident_member_required');
  end if;

  if not app.can_report_incident(v_member) then
    raise exception 'not allowed to record an incident' using errcode = '42501';
  end if;

  select m.organization_id into v_organization from members m where m.id = v_member;
  if v_organization is null then
    perform app.save_problem('member_not_found');
  end if;

  if v_kind is null or not exists (select 1 from health_incident_kinds k where k.code = v_kind and k.is_active) then
    perform app.save_problem('incident_kind_invalid');
  end if;

  if v_date_text is null then
    perform app.save_problem('incident_date_required');
  elsif v_date_text !~ '^\d{4}-\d{2}-\d{2}$' then
    perform app.save_problem('incident_date_invalid');
  else
    v_date := v_date_text::date;
  end if;

  -- Cairo's day, not the server's: an incident recorded at 01:00 on the first of the month belongs to that month.
  if v_date > app.cairo_today() then
    perform app.save_problem('incident_date_future');
  end if;

  if v_description is null then
    perform app.save_problem('incident_description_required');
  end if;

  v_key := app.enc_key();

  insert into health_incidents (organization_id, member_id, kind_code, occurred_on, description_enc,
                                action_taken_enc, reported_by, reported_at)
  values (v_organization, v_member, v_kind, v_date,
          pgp_sym_encrypt(v_description, v_key),
          case when v_action is null then null else pgp_sym_encrypt(v_action, v_key) end,
          app.current_user_id(), now())
  returning id into v_id;

  perform app.audit_write(
    'health.incident_recorded', 'health_incidents', v_id, 'create', 'success',
    jsonb_build_object('member', v_member, 'kind', v_kind, 'occurred_on', v_date),
    'highly_restricted');

  return jsonb_build_object(
    'id', v_id,
    'member_id', v_member,
    'kind_code', v_kind,
    'occurred_on', v_date
  );
end $$;

revoke all on function app.health_incident_write(jsonb) from public;
grant execute on function app.health_incident_write(jsonb) to authenticated;

create or replace function public.health_incident_write(p_payload jsonb)
returns jsonb language sql security invoker set search_path = public, app
as $$ select app.health_incident_write(p_payload) $$;

revoke all on function public.health_incident_write(jsonb) from public, anon;
grant execute on function public.health_incident_write(jsonb) to authenticated;
