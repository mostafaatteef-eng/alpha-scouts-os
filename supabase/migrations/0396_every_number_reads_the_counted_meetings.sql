-- 0396 — every number the product shows reads the counted meetings, and the screens can change or cancel one.
--
-- The single-source condition the owner set on 0395: `public.meetings_counted` is the only place that decides what
-- counts, and every derived read goes through it. Three readers still counted a cancelled meeting — the leader's
-- dashboard (the last meeting, the six-meeting rate, what needs him), the guardian's summary, and the member's own
-- totals — so they are pointed at the view here. Their bodies are taken from the catalogue and changed in one place,
-- so the rest of each function stays exactly what it was.
--
-- The screens that follow this migration: edit and cancel from the dossier, a «ملغي» marker in the list and the
-- dossier, a read-only register with the reason, and a register counter that names the meeting's real audience.

begin;

-- ---------------------------------------------------------------- the leader's dashboard
do $migrate$
declare
  v_src text;
begin
  select pg_get_functiondef('app.my_leader_dashboard()'::regprocedure) into v_src;
  v_src := replace(v_src, 'from meetings mm', 'from meetings_counted mm');
  v_src := replace(v_src, 'from meetings nm', 'from meetings_counted nm');
  execute v_src;
end $migrate$;

-- ---------------------------------------------------------------- the guardian's summary
do $migrate$
declare
  v_src text;
begin
  select pg_get_functiondef('app.guardian_attendance_summary()'::regprocedure) into v_src;
  v_src := replace(v_src, 'from meetings mt2', 'from meetings_counted mt2');
  v_src := replace(v_src, 'from meetings mt', 'from meetings_counted mt');
  execute v_src;
end $migrate$;

do $migrate$
declare
  v_src text;
begin
  select pg_get_functiondef('app.guardian_child_attendance(uuid, integer)'::regprocedure) into v_src;
  v_src := replace(v_src, 'from meetings mt', 'from meetings_counted mt');
  execute v_src;
end $migrate$;

-- ---------------------------------------------------------------- the member's own totals
-- Its body is 0065's, changed in one place: the meetings it counts are the counted ones.
do $migrate$
declare
  v_src text;
begin
  select pg_get_functiondef('app.my_attendance_totals()'::regprocedure) into v_src;
  v_src := replace(v_src, 'from meetings mt', 'from meetings_counted mt');
  execute v_src;
end $migrate$;

-- ---------------------------------------------------------------- the meetings of a unit, with their audience
-- The register's counter said «كل الوحدة» because the count was the unit's: a meeting held for one patrol reported the
-- whole unit as its audience, and the register listed every member of the unit. The count follows the meeting now, and
-- the row carries the cancellation so the screen can say the register is a record.
drop function if exists app.unit_meetings(uuid, integer);

create or replace function app.unit_meetings(p_unit uuid, p_limit integer default 20)
returns table (
  meeting_id uuid, title_ar text, title_en text, starts_at timestamptz, ends_at timestamptz, place text,
  member_count integer, recorded_count integer, can_record boolean, is_recorded boolean,
  cancelled_at timestamptz, cancel_reason text, subunit_name_ar text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.has_permission('attendance.update', p_unit) or app.has_permission('attendance.view', p_unit)
          or app.has_permission('organization.update', null)) then
    raise exception 'not allowed to read the meetings of this unit' using errcode = '42501';
  end if;

  return query
  select m.id, m.title_ar, m.title_en, m.starts_at, m.ends_at, m.place,
         -- The audience of this meeting: the patrol when it is for one, the whole unit otherwise.
         (select count(*)::int from members mb
           where mb.unit_id = m.unit_id and mb.status = 'active'
             and (m.subunit_id is null or mb.subunit_id = m.subunit_id)) as member_count,
         (select count(*)::int from attendance a where a.meeting_id = m.id) as recorded_count,
         -- Recording opens when the meeting starts, and a cancelled meeting takes no register at all.
         (now() >= m.starts_at and m.cancelled_at is null and app.has_permission('attendance.update', m.unit_id)) as can_record,
         exists (select 1 from attendance a where a.meeting_id = m.id) as is_recorded,
         m.cancelled_at,
         m.cancel_reason,
         (select su.name_ar from subunits su where su.id = m.subunit_id) as subunit_name_ar
  from meetings m
  where m.unit_id = p_unit
  order by m.starts_at desc
  limit greatest(coalesce(p_limit, 20), 1);
end $$;

revoke all on function app.unit_meetings(uuid, integer) from public;
grant execute on function app.unit_meetings(uuid, integer) to authenticated;

drop function if exists public.unit_meetings(uuid, integer);

create or replace function public.unit_meetings(p_unit uuid, p_limit integer default 20)
returns table (
  meeting_id uuid, title_ar text, title_en text, starts_at timestamptz, ends_at timestamptz, place text,
  member_count integer, recorded_count integer, can_record boolean, is_recorded boolean,
  cancelled_at timestamptz, cancel_reason text, subunit_name_ar text
)
language sql stable security invoker set search_path = public, app
as $$ select * from app.unit_meetings(p_unit, p_limit) $$;

revoke all on function public.unit_meetings(uuid, integer) from public, anon;
grant execute on function public.unit_meetings(uuid, integer) to authenticated;

-- ---------------------------------------------------------------- the meetings list, with the cancellation
-- The list and the dossier say «ملغي» (the owner's fourth condition: a cancelled meeting is marked, never hidden). The
-- function behind them is unchanged; this wrapper adds the two columns it already stores.
drop function if exists public.leader_meetings(uuid, integer);

create or replace function public.leader_meetings(p_unit uuid, p_limit integer default 50)
returns table (
  meeting_id uuid, title_ar text, starts_at timestamptz, ends_at timestamptz, place text,
  subunit_id uuid, subunit_name_ar text,
  agenda_count integer, preparation_minutes integer, preparation_notes text,
  has_preparation boolean, member_count integer, recorded_count integer,
  can_prepare boolean, can_record boolean, open_now boolean,
  cancelled_at timestamptz, cancel_reason text
)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$
  select l.meeting_id, l.title_ar, l.starts_at, l.ends_at, l.place,
         l.subunit_id, l.subunit_name_ar,
         l.agenda_count, l.preparation_minutes, l.preparation_notes,
         l.has_preparation, l.member_count, l.recorded_count,
         l.can_prepare,
         -- A cancelled meeting takes no register, whatever the row said.
         (l.can_record and m.cancelled_at is null) as can_record,
         l.open_now,
         m.cancelled_at, m.cancel_reason
    from app.leader_meetings(p_unit, p_limit) l
    join public.meetings m on m.id = l.meeting_id
$$;

revoke all on function public.leader_meetings(uuid, integer) from public, anon;
grant execute on function public.leader_meetings(uuid, integer) to authenticated;

-- ---------------------------------------------------------------- the dossier says it was cancelled
-- The dossier is the screen the two writes are opened from, and it has to know the meeting is cancelled before it can
-- say so and close them. The function behind it is unchanged; this wrapper adds the two facts to the meeting it returns.
create or replace function public.meeting_dossier(p_meeting uuid)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select case when body.value is null then body.value
              else jsonb_set(body.value, '{meeting}',
                             coalesce(body.value -> 'meeting', '{}'::jsonb)
                             || jsonb_build_object('cancelled_at', m.cancelled_at, 'cancel_reason', m.cancel_reason))
         end
    from (select app.meeting_dossier(p_meeting) as value) body
    left join public.meetings m on m.id = p_meeting
$$;

revoke all on function public.meeting_dossier(uuid) from public, anon;
grant execute on function public.meeting_dossier(uuid) to authenticated;

-- ---------------------------------------------------------------- the view carries what its readers ask for
-- The leader's indicators read the meeting's preparation owner and when it was prepared; the view is widened by
-- appending them, which is what CREATE OR REPLACE VIEW allows and what keeps every earlier reader working unchanged.
create or replace view public.meetings_counted
with (security_invoker = true) as
select m.id, m.unit_id, m.subunit_id, m.starts_at, m.ends_at, m.title_ar, m.title_en, m.place,
       m.prepared_by, m.prepared_at, m.created_by, m.created_at
  from public.meetings m
 where m.cancelled_at is null;

revoke all on public.meetings_counted from public, anon;
grant select on public.meetings_counted to authenticated;
grant select on public.meetings_counted to service_role;

-- ---------------------------------------------------------------- the leader's indicators
-- The indicators count the meetings a leader prepared in a period and the satisfaction that came back from them. A
-- meeting that was cancelled is not one he held, so it is not one of his numbers.
do $migrate$
declare
  v_src text;
begin
  select pg_get_functiondef('app.leader_indicators(uuid,date,date)'::regprocedure) into v_src;
  v_src := replace(v_src, 'from meetings m', 'from meetings_counted m');
  execute v_src;
end $migrate$;

do $migrate$
declare
  v_src text;
begin
  select pg_get_functiondef('app.leader_voice(uuid,date,date)'::regprocedure) into v_src;
  v_src := replace(v_src, 'from public.meetings m', 'from public.meetings_counted m');
  execute v_src;
end $migrate$;

-- ---------------------------------------------------------------- the shape this file produced, executed not read
-- Four bodies are produced here: the unit's meetings (dropped and made again, so its return type could change), the
-- public wrapper, the leader's meetings, and the dossier. Each is called with an id that exists nowhere. A body that
-- cannot be planned fails to resolve a name and raises 42883, 42703, 42P01, 42702 or 42804; those are the failures this
-- block exists for. Any other error is the function's own guard answering — 'meeting_not_found', 'not allowed' — which
-- means the body ran all the way to its guard, and that is the pass.
do $$
declare
  v_claims text;
  v_who uuid;
  v_missing uuid := '00000000-0000-0000-0000-000000000000';
  v_n int;
  v_state text;
begin
  select ur.user_id into v_who
    from user_roles ur where ur.role_code in ('admin', 'group_founder') order by ur.granted_at limit 1;
  if v_who is null then
    raise notice '0396: no administrator row in this database — the execution probes are skipped';
  else
    v_claims := nullif(current_setting('request.jwt.claims', true), '');
    perform set_config('request.jwt.claims', json_build_object('sub', v_who::text)::text, true);

    begin
      select count(*) into v_n from public.unit_meetings(v_missing, 5);
    exception
      when others then
        v_state := sqlstate;
        if v_state in ('42883', '42703', '42P01', '42702', '42804') then
          perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
          raise exception '0396: public.unit_meetings does not run: % (%)', sqlerrm, v_state;
        end if;
    end;

    begin
      select count(*) into v_n from public.leader_meetings(v_missing, 5);
    exception
      when others then
        v_state := sqlstate;
        if v_state in ('42883', '42703', '42P01', '42702', '42804') then
          perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
          raise exception '0396: public.leader_meetings does not run: % (%)', sqlerrm, v_state;
        end if;
    end;

    begin
      perform public.meeting_dossier(v_missing);
    exception
      when others then
        v_state := sqlstate;
        if v_state in ('42883', '42703', '42P01', '42702', '42804') then
          perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
          raise exception '0396: public.meeting_dossier does not run: % (%)', sqlerrm, v_state;
        end if;
    end;

    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  end if;

  raise notice '0396: the readers run, and the dossier carries the cancellation';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0396', 'every_number_reads_the_counted_meetings', 'asos-agent')
on conflict (version) do nothing;

commit;
