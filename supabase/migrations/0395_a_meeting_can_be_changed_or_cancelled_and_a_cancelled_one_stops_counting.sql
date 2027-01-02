-- 0395 — a meeting can be edited or cancelled, and a cancelled meeting stops counting everywhere.
--
-- Approved shape (2027-01-02). The owner's four conditions, in his words: additive only, nothing hard-deleted; both
-- functions write an audit row with the actor, the reason and the before/after of what changed; `meetings_counted` is
-- the only place that decides what counts and every derived read goes through it; a cancelled meeting still appears in
-- the list and the dossier, marked, with its register read-only and the reason shown.
--
-- What this migration does:
--   1. `meetings` gains `cancelled_at`, `cancelled_by`, `cancel_reason`, `updated_at`, `updated_by`. All nullable, no
--      backfill, no rewrite of an existing row: a meeting that was never cancelled has `cancelled_at is null`.
--   2. `public.meetings_counted` is the one rule: a meeting that has not been cancelled. Every derived read is pointed
--      at it in this file or the next, and a fifth reader goes through it too.
--   3. `app.meeting_register` follows the meeting's audience (the patrol, when the meeting is for one) and the member's
--      own `joined_on`, which is the rule `app.attendance_rates` already used — one scout, one percentage.
--   4. `app.update_meeting` and `app.cancel_meeting`: the two writes, each with its audit row.
--   5. A trigger on `attendance` refuses a row for a cancelled meeting, whichever path wrote it (the screen, the offline
--      batch, or a future caller).

begin;

-- ---------------------------------------------------------------- the columns
alter table public.meetings add column if not exists cancelled_at timestamptz;
alter table public.meetings add column if not exists cancelled_by uuid references public.profiles(id) on delete set null;
alter table public.meetings add column if not exists cancel_reason text;
alter table public.meetings add column if not exists updated_at timestamptz;
alter table public.meetings add column if not exists updated_by uuid references public.profiles(id) on delete set null;

alter table public.meetings drop constraint if exists meetings_cancelled_ck;
alter table public.meetings add constraint meetings_cancelled_ck check (
  (cancelled_at is null and cancelled_by is null) or (cancelled_at is not null and cancelled_by is not null)
);

comment on column public.meetings.cancelled_at is
  'When the meeting was cancelled, or null. A cancelled meeting keeps its attendance, its dossier and its audit trail: it '
  'is marked, not deleted (0395).';
comment on column public.meetings.cancel_reason is
  'Why it was cancelled, in the words of the person who cancelled it. Shown on the register, which is read-only for it.';

-- ---------------------------------------------------------------- the one rule
create or replace view public.meetings_counted
with (security_invoker = true) as
select m.id, m.unit_id, m.subunit_id, m.starts_at, m.ends_at, m.title_ar, m.title_en, m.place
  from public.meetings m
 where m.cancelled_at is null;

comment on view public.meetings_counted is
  'The meetings that count: every meeting that has not been cancelled (0395). Rates, quorum and the last-six figures read '
  'this view and nothing else, so the rule lives in one place.';

revoke all on public.meetings_counted from public, anon;
grant select on public.meetings_counted to authenticated;
grant select on public.meetings_counted to service_role;

-- ---------------------------------------------------------------- the register: audience and rate
create or replace function app.meeting_register(p_meeting uuid)
returns table (
  member_id uuid, scout_code text, full_name_ar text, state text, reason text, corrected boolean,
  recorded_by_name text, corrected_by_name text, corrected_at timestamptz, rate_percent int, meetings_count int
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit uuid;
  v_subunit uuid;
begin
  select m.unit_id, m.subunit_id into v_unit, v_subunit from meetings m where m.id = p_meeting;
  if v_unit is null then
    raise exception 'unknown meeting' using errcode = 'P0002';
  end if;
  if not (app.has_permission('attendance.view', v_unit) or app.has_permission('attendance.update', v_unit)
          or app.has_permission('organization.update', null)) then
    raise exception 'not allowed to read this register' using errcode = '42501';
  end if;

  return query
  select mb.id,
         mb.scout_code,
         (mb.first_name_ar || ' ' || mb.last_name_ar)::text,
         a.state::text,
         a.reason,
         (a.corrected_from is not null) as corrected,
         recorder.full_name_ar as recorded_by_name,
         corrector.full_name_ar as corrected_by_name,
         a.corrected_at,
         r.rate_percent,
         r.meetings_count
  from members mb
  left join attendance a on a.meeting_id = p_meeting and a.member_id = mb.id
  left join profiles recorder on recorder.id = a.recorded_by
  left join profiles corrector on corrector.id = a.corrected_by
  left join lateral (
    -- The same rule `app.attendance_rates` uses, which the member portal, the guardian summary and the report all read:
    -- the meetings the member was actually expected at — the ones that count, that had started, that are for his patrol
    -- or for the whole unit, and that happened after he joined. The register used to count every meeting the unit ever
    -- had, so the same scout showed one percentage here and another everywhere else (2027-01-02).
    select case when count(mt.id) = 0 then null
                else round(100.0 * count(at.id) filter (where at.state in ('present', 'late')) / count(mt.id))::int end as rate_percent,
           count(mt.id)::int as meetings_count
    from meetings_counted mt
    left join attendance at on at.meeting_id = mt.id and at.member_id = mb.id
    where mt.unit_id = v_unit
      and mt.starts_at <= now()
      and (mb.joined_on is null or mt.starts_at >= mb.joined_on)
      and (mt.subunit_id is null or mt.subunit_id = mb.subunit_id)
  ) r on true
  -- The audience of the meeting: the whole unit, or the patrol it is for.
  where mb.unit_id = v_unit and mb.status = 'active'
    and (v_subunit is null or mb.subunit_id = v_subunit)
  order by mb.first_name_ar, mb.last_name_ar;
end $$;

revoke all on function app.meeting_register(uuid) from public;
grant execute on function app.meeting_register(uuid) to authenticated;

-- ---------------------------------------------------------------- the rate, on the counted meetings
-- The body is 0060's, with one change: it reads `meetings_counted` instead of `meetings`.
do $migrate$
declare
  v_src text;
begin
  select pg_get_functiondef('app.attendance_rates(uuid,date,date)'::regprocedure) into v_src;
  -- 0060 writes the meeting as a join, not as the from-list: `left join meetings mt on mt.unit_id = mb.unit_id`. The
  -- first draft of this file replaced `from meetings mt`, matched nothing, and left the old body in place — the rate
  -- would have kept counting cancelled meetings while every assertion that read the text passed. The replace now names
  -- the join, and the block below raises if it still finds the uncounted table afterwards.
  v_src := replace(v_src, 'left join public.meetings mt', 'left join public.meetings_counted mt');
  v_src := replace(v_src, 'left join meetings mt', 'left join meetings_counted mt');
  if v_src ~ 'join (public\.)?meetings mt' then
    raise exception '0395: the rate still joins the uncounted meetings — the rewrite matched nothing';
  end if;
  execute v_src;
end $migrate$;

-- ---------------------------------------------------------------- a cancelled meeting takes no register
create or replace function app.attendance_refuses_cancelled()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if exists (select 1 from meetings m where m.id = new.meeting_id and m.cancelled_at is not null) then
    raise exception 'meeting_cancelled' using errcode = '22023',
      hint = 'this meeting was cancelled; its register is a record, not a form';
  end if;
  return new;
end $$;

revoke all on function app.attendance_refuses_cancelled() from public;

drop trigger if exists attendance_refuses_cancelled on public.attendance;
create trigger attendance_refuses_cancelled
  before insert or update on public.attendance
  for each row execute function app.attendance_refuses_cancelled();

-- ---------------------------------------------------------------- the two writes
create or replace function app.update_meeting(p_meeting uuid, p_fields jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_before public.meetings%rowtype;
  v_actor uuid := app.current_user_id();
  v_title text;
  v_starts timestamptz;
  v_ends timestamptz;
  v_place text;
begin
  select * into v_before from public.meetings m where m.id = p_meeting for update;
  if not found then
    raise exception 'unknown meeting' using errcode = 'P0002';
  end if;
  if not app.has_permission('attendance.update', v_before.unit_id) then
    raise exception 'not allowed to change this meeting' using errcode = '42501';
  end if;
  if v_before.cancelled_at is not null then
    raise exception 'meeting_cancelled' using errcode = '22023',
      hint = 'a cancelled meeting is a record; it is not edited';
  end if;

  v_title := coalesce(nullif(btrim(coalesce(p_fields ->> 'title_ar', '')), ''), v_before.title_ar);
  v_starts := coalesce((p_fields ->> 'starts_at')::timestamptz, v_before.starts_at);
  v_ends := case when p_fields ? 'ends_at' then nullif(p_fields ->> 'ends_at', '')::timestamptz else v_before.ends_at end;
  v_place := case when p_fields ? 'place' then nullif(btrim(p_fields ->> 'place'), '') else v_before.place end;

  update public.meetings
     set title_ar = v_title,
         starts_at = v_starts,
         ends_at = v_ends,
         place = v_place,
         updated_at = now(),
         updated_by = v_actor
   where id = p_meeting;

  perform app.audit_write('meeting.updated', 'meetings', p_meeting, 'update', 'success',
    jsonb_build_object(
      'before', jsonb_build_object('title_ar', v_before.title_ar, 'starts_at', v_before.starts_at,
                                   'ends_at', v_before.ends_at, 'place', v_before.place),
      'after', jsonb_build_object('title_ar', v_title, 'starts_at', v_starts, 'ends_at', v_ends, 'place', v_place)),
    'internal');

  return jsonb_build_object('meeting_id', p_meeting, 'title_ar', v_title, 'starts_at', v_starts,
                            'ends_at', v_ends, 'place', v_place);
end $$;

revoke all on function app.update_meeting(uuid, jsonb) from public;
grant execute on function app.update_meeting(uuid, jsonb) to authenticated;

create or replace function app.cancel_meeting(p_meeting uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_before public.meetings%rowtype;
  v_actor uuid := app.current_user_id();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_before from public.meetings m where m.id = p_meeting for update;
  if not found then
    raise exception 'unknown meeting' using errcode = 'P0002';
  end if;
  if not app.has_permission('attendance.update', v_before.unit_id) then
    raise exception 'not allowed to cancel this meeting' using errcode = '42501';
  end if;
  if v_before.cancelled_at is not null then
    raise exception 'meeting_already_cancelled' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'a cancellation needs a reason' using errcode = '22023',
      hint = 'the register shows it to whoever opens it';
  end if;

  update public.meetings
     set cancelled_at = now(), cancelled_by = v_actor, cancel_reason = v_reason,
         updated_at = now(), updated_by = v_actor
   where id = p_meeting;

  perform app.audit_write('meeting.cancelled', 'meetings', p_meeting, 'update', 'success',
    jsonb_build_object('reason', v_reason,
                       'before', jsonb_build_object('title_ar', v_before.title_ar, 'starts_at', v_before.starts_at)),
    'internal');

  return jsonb_build_object('meeting_id', p_meeting, 'cancelled_at', now(), 'reason', v_reason);
end $$;

revoke all on function app.cancel_meeting(uuid, text) from public;
grant execute on function app.cancel_meeting(uuid, text) to authenticated;

create or replace function public.update_meeting(p_meeting uuid, p_fields jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.update_meeting(p_meeting, p_fields) $$;

create or replace function public.cancel_meeting(p_meeting uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.cancel_meeting(p_meeting, p_reason) $$;

revoke all on function public.update_meeting(uuid, jsonb) from public, anon;
revoke all on function public.cancel_meeting(uuid, text) from public, anon;
grant execute on function public.update_meeting(uuid, jsonb) to authenticated;
grant execute on function public.cancel_meeting(uuid, text) to authenticated;

-- ---------------------------------------------------------------- the shape this file produced, executed not read
-- The rule this project keeps (0351, 0356, and 0357's repair): a migration that produces a function executes it, because
-- a body that cannot be planned applies perfectly and fails on the first person who opens the screen. `attendance_rates`
-- is the sharpest case here: its body was rewritten by a string replace, so a replace that matched nothing would leave
-- the old function in place and every assertion that read the text would still pass.
do $$
declare
  v_claims text;
  v_who uuid;
  v_src text;
  v_missing uuid := '00000000-0000-0000-0000-000000000000';
  v_n int;
begin
  if to_regclass('public.meetings_counted') is null then
    raise exception '0395: meetings_counted was not created';
  end if;
  if not has_table_privilege('authenticated', 'public.meetings_counted', 'select') then
    raise exception '0395: authenticated cannot read the counted meetings';
  end if;
  if not exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.attendance'::regclass
                    and t.tgname = 'attendance_refuses_cancelled' and not t.tgisinternal) then
    raise exception '0395: nothing guards the attendance of a cancelled meeting';
  end if;

  -- The replace must have matched. A body still reading `meetings` counts a cancelled meeting in every rate.
  select pg_get_functiondef('app.attendance_rates(uuid,date,date)'::regprocedure) into v_src;
  if v_src not like '%meetings_counted%' then
    raise exception '0395: app.attendance_rates still reads the uncounted meetings — the rewrite matched nothing';
  end if;

  select ur.user_id into v_who
    from user_roles ur where ur.role_code in ('admin', 'group_founder') order by ur.granted_at limit 1;
  if v_who is null then
    raise notice '0395: no administrator row in this database — the execution probes are skipped';
  else
    v_claims := nullif(current_setting('request.jwt.claims', true), '');
    perform set_config('request.jwt.claims', json_build_object('sub', v_who::text)::text, true);

    -- The rate runs at all, and it reads the view it was rewritten onto.
    begin
      select count(*) into v_n from app.attendance_rates(v_missing, null::date, null::date);
    exception
      when others then
        perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
        raise exception '0395: app.attendance_rates does not run: % (%)', sqlerrm, sqlstate;
    end;

    -- Each of the three new bodies must reach its own guard, not die earlier on a name it cannot resolve.
    begin
      perform * from app.meeting_register(v_missing);
    exception
      when others then
        if sqlstate <> 'P0002' then
          perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
          raise exception '0395: app.meeting_register does not run: % (%)', sqlerrm, sqlstate;
        end if;
    end;
    begin
      perform app.update_meeting(v_missing, '{}'::jsonb);
    exception
      when others then
        if sqlstate <> 'P0002' then
          perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
          raise exception '0395: app.update_meeting does not run: % (%)', sqlerrm, sqlstate;
        end if;
    end;
    begin
      perform app.cancel_meeting(v_missing, 'probe');
    exception
      when others then
        if sqlstate <> 'P0002' then
          perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
          raise exception '0395: app.cancel_meeting does not run: % (%)', sqlerrm, sqlstate;
        end if;
    end;

    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  end if;

  raise notice '0395: the rule, the register, the rate and the two writes are in place, and they run';
end $$;

insert into supabase_migrations.schema_migrations (version, name, created_by)
values ('0395', 'a_meeting_can_be_changed_or_cancelled_and_a_cancelled_one_stops_counting', 'asos-agent')
on conflict (version) do nothing;

commit;
