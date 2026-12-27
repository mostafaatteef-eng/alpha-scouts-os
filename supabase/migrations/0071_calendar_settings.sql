-- 0071_calendar_settings.sql — the week starts on Saturday, and Cairo's day is computed in one place.
--
-- Two things every calendar needs and no screen should decide on its own:
--
--   1. **Which day the week starts on.** In Egypt a week starts on Saturday, and a month grid whose first column is
--      Sunday puts every real week on the wrong row. It is a setting, not a constant: `calendar/settings` carries
--      `week_start` (6 = Saturday, Postgres `extract(dow)`), the default is Saturday, and an organisation that wants
--      another week changes it from the configuration screen without a deployment. `app.calendar_week_bounds` is the
--      one answer to "which week contains this day", so a report and a screen cannot disagree about it.
--   2. **What time it is in Cairo.** Egypt reinstated daylight saving in 2023: clocks move forward on the last Friday
--      of April and back on the last Thursday of October. Every timestamp in this database is `timestamptz` (UTC), and
--      anything that needs a wall clock or a day asks `app.cairo_day` / `app.cairo_clock` — which read the tz database
--      through `at time zone 'Africa/Cairo'` rather than adding a fixed +2. A fixed offset is wrong for half the year,
--      and it is wrong in the one direction nobody notices until a meeting appears an hour early.
--
-- Neither function touches an existing object: both are new, and the configuration row is created only where an
-- organisation exists (the same guard 0044 uses, so the harness's no-organisation branch stays true).

-- ---------------------------------------------------------------- Cairo's day, one definition

create or replace function app.cairo_day(p_at timestamptz)
returns date
language sql
immutable
as $$ select (p_at at time zone 'Africa/Cairo')::date $$;

comment on function app.cairo_day(timestamptz) is
  'The Cairo calendar day a UTC instant falls on, through the tz database (Egypt observes DST since 2023).';

create or replace function app.cairo_clock(p_at timestamptz)
returns time
language sql
immutable
as $$ select (p_at at time zone 'Africa/Cairo')::time $$;

comment on function app.cairo_clock(timestamptz) is
  'The Cairo wall clock of a UTC instant. Twice a year the same wall clock happens twice or not at all; this answers '
  'what a person would read off a clock in Cairo at that instant.';

revoke all on function app.cairo_day(timestamptz) from public;
revoke all on function app.cairo_clock(timestamptz) from public;
grant execute on function app.cairo_day(timestamptz) to authenticated;
grant execute on function app.cairo_clock(timestamptz) to authenticated;

create or replace function public.cairo_day(p_at timestamptz)
returns date language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select app.cairo_day(p_at) $$;

create or replace function public.cairo_clock(p_at timestamptz)
returns time language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select app.cairo_clock(p_at) $$;

revoke all on function public.cairo_day(timestamptz) from public, anon;
revoke all on function public.cairo_clock(timestamptz) from public, anon;
grant execute on function public.cairo_day(timestamptz) to authenticated;
grant execute on function public.cairo_clock(timestamptz) to authenticated;

-- ---------------------------------------------------------------- the settings, and their default

/**
 * The calendar's settings, with the defaults filled in.
 *
 * `week_start`: 6 is Saturday. `day_start_hour` and `day_end_hour` are the hours a day view draws before it stops
 * drawing rows, so a day that holds one 6 pm meeting is not a screen of empty hours.
 *
 * A missing or unpublished configuration answers the defaults rather than failing: the calendar must open on a fresh
 * organisation, and a screen that refuses to draw because a setting was never published is a screen that cannot be
 * used to publish it.
 */
create or replace function app.calendar_settings()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select jsonb_build_object(
    'week_start', coalesce((app.config_value('calendar', 'settings') ->> 'week_start')::int, 6),
    'day_start_hour', coalesce((app.config_value('calendar', 'settings') ->> 'day_start_hour')::int, 8),
    'day_end_hour', coalesce((app.config_value('calendar', 'settings') ->> 'day_end_hour')::int, 21)
  )
$$;

revoke all on function app.calendar_settings() from public;
grant execute on function app.calendar_settings() to authenticated;

create or replace function public.calendar_settings()
returns jsonb language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select app.calendar_settings() $$;

revoke all on function public.calendar_settings() from public, anon;
grant execute on function public.calendar_settings() to authenticated;

/**
 * The week that contains a day, under the configured first day of the week.
 *
 * `p_week_start` is only for a caller that already knows better (a test, or a report of a different week); the screens
 * pass nothing and get the organisation's setting. The arithmetic is done on Cairo dates, so a week never starts at
 * 23:00 the evening before because the server was in another timezone.
 */
create or replace function app.calendar_week_bounds(p_day date, p_week_start int default null)
returns table (week_start date, week_end date)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_start int := coalesce(p_week_start, (app.calendar_settings() ->> 'week_start')::int, 6);
  v_offset int;
begin
  if p_day is null then
    raise exception 'a week needs a day to contain' using errcode = '22023';
  end if;
  if v_start < 0 or v_start > 6 then
    raise exception 'the first day of the week must be between 0 and 6' using errcode = '22023';
  end if;

  v_offset := (extract(dow from p_day)::int - v_start + 7) % 7;
  return query select p_day - v_offset, p_day - v_offset + 6;
end $$;

revoke all on function app.calendar_week_bounds(date, int) from public;
grant execute on function app.calendar_week_bounds(date, int) to authenticated;

create or replace function public.calendar_week_bounds(p_day date, p_week_start int default null)
returns table (week_start date, week_end date)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.calendar_week_bounds(p_day, p_week_start) $$;

revoke all on function public.calendar_week_bounds(date, int) from public, anon;
grant execute on function public.calendar_week_bounds(date, int) to authenticated;

-- ---------------------------------------------------------------- the configuration row

/**
 * `calendar/settings`, published where there is an organisation and an administrator to publish it.
 *
 * The version is `published` only with an approver, which is what the configuration store's own constraint requires;
 * without one it is stored as `validated` and the reader above answers the defaults. Either way the calendar opens on
 * Saturday, and the value is visible on the configuration screen to be changed.
 */
do $$
declare
  v_org uuid;
  v_definition uuid;
  v_version uuid;
  v_approver uuid;
  v_payload jsonb := jsonb_build_object('week_start', 6, 'day_start_hour', 8, 'day_end_hour', 21);
begin
  for v_org in select id from organizations loop
    continue when exists (
      select 1 from configuration_definitions d
       where d.organization_id = v_org and d.domain = 'calendar' and d.config_key = 'settings'
    );

    insert into configuration_definitions (organization_id, domain, config_key, value_type)
    values (v_org, 'calendar', 'settings', 'map')
    returning id into v_definition;

    select ur.user_id into v_approver
      from user_roles ur
     where ur.role_code = 'admin'
       and (ur.scope_type = 'organization' or ur.scope_id is null)
       and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
     order by ur.user_id
     limit 1;

    insert into configuration_versions (
      definition_id, revision, payload, status, change_reason, approved_by, published_at, effective_from
    ) values (
      v_definition, 1, v_payload,
      case when v_approver is null then 'validated'::app.config_status else 'published'::app.config_status end,
      'بداية الأسبوع السبت — العرف المصري',
      v_approver,
      case when v_approver is null then null else now() end,
      now()
    )
    returning id into v_version;

    if v_approver is not null then
      update configuration_definitions set active_version_id = v_version, updated_at = now() where id = v_definition;
    end if;

    perform app.audit_write('configuration.seeded', 'configuration_versions', v_version, 'create', 'success',
      jsonb_build_object('domain', 'calendar', 'config_key', 'settings', 'source', 'migration 0071'), 'internal',
      'the week starts on Saturday');
  end loop;
end $$;
