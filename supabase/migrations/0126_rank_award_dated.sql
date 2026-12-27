-- 0126_rank_award_dated.sql — the rank is awarded on a day, by a person, and only once.
--
-- `app.award_rank` (0080f) recorded a rank with today's date and an optional note, and it worked. Two things were
-- missing beside the stage move 0126 adds, and they are the same two things:
--
--   1. **The day.** A promotion agreed on Sunday for the first of the month was recorded as Sunday. The record is what
--      a certificate, a report and the next rank's clock read, so the day it takes effect is an input, not `now()`.
--   2. **The second press.** The unique constraint on `member_rank_history` stopped the same rank twice, but it did it
--      with a duplicate-key error the screen could not turn into a sentence — and two presses that arrived together
--      both read the state before either wrote. The member row is now locked before the state is read, and the
--      duplicate is a refusal code like every other (`rank_already_awarded`).
--
-- The gate is widened to the code a leader actually holds. `progression.manage` has no holder in the role templates
-- (0012 builds them from `%.view` / `%.create` / `%.update`), so the award button was refused for every leader and
-- worked only for the administrator — the defect AGENTS.md names: «a permission that nobody holds closes the screen to
-- everybody». `progression.update` is the code the leader's template carries, and 0126's `app.can_advance_programme`
-- asks for it; this file uses the same function, so the two acts cannot disagree about who may perform them.
--
-- What the effective date may be. Today or earlier, never in the future: a promotion is recorded, not scheduled. A
-- past date is allowed because the move may have been agreed earlier and written later — and the note beside it is
-- where the reason goes. Eligibility itself is evaluated on the day it is recorded, exactly as 0080f evaluated it; the
-- date does not re-open a condition that is unmet today, and the record says which day it takes effect.

-- The old signature has to go rather than sit beside the new one: a call with two arguments would keep resolving to it,
-- and the version without the lock and without the date would stay the one the browser ran. The public wrapper goes
-- first, because it is the caller.
drop function if exists public.award_rank(uuid, text);
drop function if exists app.award_rank(uuid, text);

create or replace function app.award_rank(
  p_member uuid,
  p_note text default null,
  p_effective_on date default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_m members%rowtype;
  v_state jsonb;
  v_next jsonb;
  v_note text;
  v_on date;
  v_id uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- Locked before the state is read: two presses that arrive together are serialised here, so the second one reads the
  -- rank the first one wrote and is refused with a code instead of a duplicate-key error.
  select * into v_m from members where id = p_member for update;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not app.can_advance_programme(v_m.unit_id) then
    raise exception 'not allowed to award a rank in this unit' using errcode = '42501';
  end if;

  v_on := coalesce(p_effective_on, app.cairo_today());
  if v_on > app.cairo_today() then
    perform app.save_problem('effective_on_future',
      jsonb_build_object('today', to_char(app.cairo_today(), 'YYYY-MM-DD')));
  end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');

  v_state := app.programme_state(p_member);
  if v_state -> 'next' is null or jsonb_typeof(v_state -> 'next') = 'null' then
    perform app.save_problem('rank_complete');
  end if;
  v_next := v_state -> 'next';
  if not (v_next ->> 'eligible')::boolean then
    perform app.save_problem('rank_not_eligible', jsonb_build_object('blockers', v_next -> 'blockers'));
  end if;

  begin
    insert into member_rank_history (organization_id, member_id, programme_level, rank_order, achieved_on, recorded_by, note)
    values (v_m.organization_id, p_member, (v_state ->> 'level')::smallint, (v_next ->> 'order')::smallint,
            v_on, app.current_user_id(), v_note)
    returning id into v_id;
  exception when unique_violation then
    -- The constraint is the second line of defence; this is the sentence the first line could not write.
    perform app.save_problem('rank_already_awarded');
  end;

  perform app.audit_write('progression.rank_awarded', 'member_rank_history', v_id, 'create', 'success',
    jsonb_build_object('member_id', p_member, 'level', v_state ->> 'level', 'rank_order', v_next ->> 'order',
                       'effective_on', v_on), 'internal');

  return app.programme_state(p_member);
end $$;

revoke all on function app.award_rank(uuid, text, date) from public;
grant execute on function app.award_rank(uuid, text, date) to authenticated;

create or replace function public.award_rank(
  p_member uuid,
  p_note text default null,
  p_effective_on date default null)
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.award_rank(p_member, p_note, p_effective_on)
$$;

revoke all on function public.award_rank(uuid, text, date) from public, anon;
grant execute on function public.award_rank(uuid, text, date) to authenticated;

-- ---------------------------------------------------------------- the area, at the door
--
-- The `progression` key is written at the one place the shell reads (0086's pattern: rename the door, append to
-- whatever it answers). It widens by one code, so a leader who may move a scout finds the screen — the same expression
-- `app.can_advance_programme` asks, so the menu and the button cannot disagree.

do $$
begin
  if to_regprocedure('app.my_capabilities_door_0125()') is null then
    alter function app.my_capabilities() rename to my_capabilities_door_0125;
  end if;
end $$;

revoke all on function app.my_capabilities_door_0125() from public, anon, authenticated;

create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.my_capabilities_door_0125()
         - 'applications'
         || jsonb_build_object(
              'messaging.view',      app.can_use_messaging('messages.view'),
              'messaging.send',      app.can_use_messaging('messages.send'),
              'messaging.broadcast', app.can_use_messaging('messages.broadcast'),
              'messaging.read',      app.can_use_messaging('messages.view'),
              'progression',         (app.is_admin() or app.has_permission('progression.view', null)
                                                       or app.has_permission('progression.update', null)
                                                       or app.has_permission('progression.manage', null)),
              'consents',            (app.is_admin() or app.has_permission('consent.view', null)
                                                       or app.has_permission('consent.update', null)))
$$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;

create or replace function public.my_capabilities()
returns jsonb
language sql security invoker set search_path = pg_catalog, public, app as $$
  select app.my_capabilities()
$$;

revoke all on function public.my_capabilities() from public, anon;
grant execute on function public.my_capabilities() to authenticated;
