-- 0320_camp_read_layer.sql — what the camp screen reads, and the one thing it writes.
--
-- The camp is an activity (kind = 'camp') and the owner's four sections hang off it: risks (0289), budget (0290),
-- evaluation (0291) — each with its own read and write function already — and the guardian's answer per participant,
-- which had no read and no way to be recorded by the administration. This file adds the missing three:
--
--   * `app.camp_detail(p_activity)` — the camp's own header, so the screen does not have to guess it from a list.
--   * `app.camp_consents(p_activity)` — one row per registered participant with the answer and how it was taken.
--     `consent_status = 'none'` means nobody answered yet; it is not a refusal (0319 made those different facts).
--   * `app.camp_consent_record(p_activity, p_member, p_answer)` — the administration records the answer the guardian
--     gave. `recorded_channel = 'staff'` says so on the row, so the screen can print «إداري» beside it instead of
--     implying the guardian answered through a portal that has no consents screen.
--
-- Authorization is the doors that already exist: `activities.view` to read, `activities.update` to write, admin bypass.

begin;

create or replace function app.camp_detail(p_activity uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_body jsonb;
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read this camp' using errcode = '42501';
  end if;

  select jsonb_build_object(
           'activity_id', a.id,
           'title_ar', a.title_ar,
           'status', a.status::text,
           'starts_at', a.starts_at,
           'ends_at', a.ends_at,
           'location', a.location,
           'capacity', a.capacity,
           'registered', (select count(*)::int from activity_registrations r
                           where r.activity_id = a.id and r.state <> 'cancelled'),
           'responsible_name', p.full_name_ar,
           'cost_minor', a.cost_minor,
           'unit_name_ar', u.name_ar,
           'organization_id', a.organization_id
         )
    into v_body
    from activities a
    left join profiles p on p.id = a.responsible_user_id
    left join units u on u.id = a.unit_id
   where a.id = p_activity;

  if v_body is null then
    raise exception 'camp_not_found' using errcode = '22023';
  end if;
  return v_body;
end;
$$;

comment on function app.camp_detail(uuid) is
  'The camp header for the camp screen: dates, place, capacity, registered count, responsible and cost (0320).';

create or replace function app.camp_consents(p_activity uuid)
returns table (member_id uuid, scout_code text, name_ar text, registration_state text,
               consent_status text, recorded_channel text, answered_at timestamptz, recorded_by_name text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)) then
    raise exception 'not allowed to read the consents of this camp' using errcode = '42501';
  end if;

  return query
    select m.id, m.scout_code, btrim(m.first_name_ar || ' ' || m.last_name_ar), r.state::text,
           coalesce(c.status, 'none'), c.recorded_channel,
           c.granted_at, pr.full_name_ar
      from activity_registrations r
      join members m on m.id = r.member_id
      left join consents c on c.member_id = m.id and c.activity_id = p_activity and c.kind = 'camp'
      left join profiles pr on pr.id = c.recorded_by
     where r.activity_id = p_activity
     order by m.first_name_ar, m.last_name_ar;
end;
$$;

comment on function app.camp_consents(uuid) is
  'One row per registered participant: the guardian''s answer, how it was taken, and when (0320).';

create or replace function app.camp_consent_record(p_activity uuid, p_member uuid, p_answer text)
returns text
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_guardian uuid;
  v_who uuid := app.current_user_id();
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to record a consent for this camp' using errcode = '42501';
  end if;
  if p_answer is null or p_answer not in ('granted', 'refused') then
    raise exception 'the answer must be granted or refused' using errcode = '22023';
  end if;
  if not exists (select 1 from activity_registrations r
                  where r.activity_id = p_activity and r.member_id = p_member and r.state <> 'cancelled') then
    raise exception 'this member is not registered on this camp' using errcode = '23503';
  end if;

  -- A grant names the guardian it came from: the member's primary link, which the register already holds.
  if p_answer = 'granted' then
    select mg.guardian_id into v_guardian
      from member_guardians mg
     where mg.member_id = p_member
     order by mg.is_primary desc
     limit 1;
    if v_guardian is null then
      raise exception 'this member has no guardian on file, so a grant cannot be recorded' using errcode = '23503';
    end if;
  end if;

  insert into consents (member_id, kind, activity_id, text_version, granted_by_guardian_id, status,
                        recorded_by, recorded_channel, granted_at)
  values (p_member, 'camp', p_activity, 'v1', v_guardian, p_answer, v_who, 'staff', now())
  on conflict (member_id, kind, activity_id, text_version) do update
    set status = excluded.status,
        granted_by_guardian_id = excluded.granted_by_guardian_id,
        recorded_by = excluded.recorded_by,
        recorded_channel = excluded.recorded_channel;

  return p_answer;
end;
$$;

comment on function app.camp_consent_record(uuid, uuid, text) is
  'The administration records the answer the guardian gave for one participant, marked channel = staff (0320).';

revoke all on function app.camp_detail(uuid) from public, anon;
revoke all on function app.camp_consents(uuid) from public, anon;
revoke all on function app.camp_consent_record(uuid, uuid, text) from public, anon;
grant execute on function app.camp_detail(uuid) to authenticated;
grant execute on function app.camp_consents(uuid) to authenticated;
grant execute on function app.camp_consent_record(uuid, uuid, text) to authenticated;

-- The shape this migration produced, asserted on the catalog rather than on any row.
do $$
declare
  v_src text;
begin
  select pg_get_functiondef('app.camp_consents(uuid)'::regprocedure) into v_src;
  if v_src not like '%activity_registrations%' or v_src not like '%recorded_channel%' then
    raise exception '0320: camp_consents does not read the registrations and the recording channel';
  end if;

  select pg_get_functiondef('app.camp_consent_record(uuid, uuid, text)'::regprocedure) into v_src;
  if v_src not like '%''staff''%' or v_src not like '%on conflict%' then
    raise exception '0320: camp_consent_record does not write the staff channel through an upsert';
  end if;
  if has_function_privilege('anon', 'app.camp_consent_record(uuid, uuid, text)', 'execute') then
    raise exception '0320: an anonymous caller can record a consent';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0320', 'camp_read_layer', 'asos-agent', now())
on conflict (version) do nothing;

commit;
