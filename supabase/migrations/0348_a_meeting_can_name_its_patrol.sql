-- 0348_a_meeting_can_name_its_patrol.sql — the audience the owner asked for: the whole unit by default, a patrol if chosen.
--
-- `meetings.subunit_id` has been there since 0251 with a trigger that refuses a patrol from another unit, and
-- `my_meeting_subunits()` has been answering since then too — but nothing ever wrote the column: `create_meeting` had
-- no parameter for it. So the audience was a fact the schema could hold and the product could not record.
--
-- Optional, and the default is what every meeting on the project already is: no patrol, the whole unit. Nothing that
-- exists changes shape.

begin;

-- one function, three arguments, the third optional: the two-argument form is dropped so a caller cannot end up on the
-- old body and lose the patrol without an error.
drop function if exists public.create_meeting(uuid, jsonb);
drop function if exists app.create_meeting(uuid, jsonb);

create or replace function app.create_meeting(p_unit uuid, p_payload jsonb, p_subunit uuid default null)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid;
begin
  if not app.has_permission('attendance.update', p_unit) then
    raise exception 'not allowed to schedule a meeting for this unit' using errcode = '42501';
  end if;

  if coalesce(btrim(coalesce(p_payload ->> 'title_ar', '')), '') = '' then
    raise exception 'a meeting needs an Arabic title' using errcode = '22023';
  end if;
  if nullif(p_payload ->> 'starts_at', '') is null then
    raise exception 'a meeting needs a start' using errcode = '22023';
  end if;

  -- the patrol is the audience when it is named, and it must be one of this unit's: the trigger says so again on the
  -- write, but a clear refusal here is the one the screen can repeat to the person.
  if p_subunit is not null and not exists (
       select 1 from subunits s where s.id = p_subunit and s.unit_id = p_unit and s.is_active) then
    raise exception 'subunit_not_in_unit' using errcode = '22023';
  end if;

  insert into meetings (unit_id, subunit_id, title_ar, title_en, starts_at, ends_at, place, created_by)
  values (p_unit, p_subunit, btrim(p_payload ->> 'title_ar'), nullif(btrim(coalesce(p_payload ->> 'title_en', '')), ''),
          (p_payload ->> 'starts_at')::timestamptz, nullif(p_payload ->> 'ends_at', '')::timestamptz,
          nullif(btrim(coalesce(p_payload ->> 'place', '')), ''), app.current_user_id())
  returning id into v_id;

  perform app.audit_write('meeting.created', 'meetings', v_id, 'create', 'success',
    jsonb_build_object('unit_id', p_unit, 'subunit_id', p_subunit), 'internal');
  return v_id;
end $$;

revoke all on function app.create_meeting(uuid, jsonb, uuid) from public;
grant execute on function app.create_meeting(uuid, jsonb, uuid) to authenticated;

create or replace function public.create_meeting(p_unit uuid, p_payload jsonb, p_subunit uuid default null)
returns uuid
language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.create_meeting(p_unit, p_payload, p_subunit) $$;

revoke all on function public.create_meeting(uuid, jsonb, uuid) from public, anon;
grant execute on function public.create_meeting(uuid, jsonb, uuid) to authenticated;

do $$
begin
  if to_regprocedure('public.create_meeting(uuid,jsonb,uuid)') is null then
    raise exception 'the meeting door is missing its third argument' using errcode = '55000';
  end if;
  if to_regprocedure('public.create_meeting(uuid,jsonb)') is not null then
    raise exception 'the old two-argument door is still open' using errcode = '55000';
  end if;
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0348', 'meeting_names_its_patrol', 'asos-agent')
on conflict (version) do nothing;

commit;
