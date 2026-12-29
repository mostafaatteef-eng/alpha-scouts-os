-- 0277_notifications_and_audit_read.sql — the two surfaces the phase-02 audit scored as missing.
--
-- 1. `notifications` (0007) had a table, RLS and no producer and no reader. This file builds the smallest real path:
--    one event that writes a row when it happens (a badge is recorded and waits for approval), and two conditions that
--    are true for a while and are materialised when the person who can act asks (a meeting that finished with no
--    register, an invoice past its due date with a balance). Every row names one subject, one recipient, and one
--    screen that exists.
--
-- 2. `audit_log` (0008) records every change and had no way to read it. This file adds the read: a paged list with the
--    actor, the action, the module and the fields that changed, a filter by module and by Cairo date, and the same
--    rows for the export. Only an administrator may read it, which is the policy 0009 already set on the table.
--
-- Three rules this file keeps, all from `docs/phase-02/NOTIFICATION_CANDIDATES.md`:
--
--   * **One row per (event kind, subject, recipient).** A unique index does it, so a sweep that runs on every page load
--     cannot duplicate a row, and a row the person has cleared does not come back.
--   * **A recipient can act.** The audience is computed from the same permission the acting screen checks
--     (`app.notification_audience`), so a row is never a refusal waiting to happen.
--   * **The database stores facts; the interface writes words.** A row carries names, dates and amounts; the sentence
--     is a locale key chosen by `kind`.
--
-- What this file deliberately does not do: no scheduled job (there is none in this project's environment), no digest,
-- no notification for an action the system already took, and no row written for a person about a child outside their
-- scope — the audience is the permission, and the permission is scoped.

-- ---------------------------------------------------------------- the row, made unique and stable

alter table notifications add column if not exists subject_id uuid;

comment on column notifications.subject_id is
  'The row the notification is about: a member_badges id, a meetings id, an invoices id. With kind and user_id it is the identity of the event, which is what stops a second sweep writing the same thing twice.';

comment on column notifications.kind is
  'A closed set written by this migration: badge_pending, meeting_register_missing, invoice_overdue. The interface maps it to a sentence and a screen.';

create unique index if not exists notifications_once_idx
  on notifications (user_id, kind, subject_id);

-- The bell asks for the unread ones on every screen; the reader asks for the newest ones. One index serves both.
create index if not exists notifications_recent_idx
  on notifications (user_id, created_at desc);

-- ---------------------------------------------------------------- who can act

/**
 * The accounts that hold a permission in a scope, read from the same tables `app.has_permission` reads.
 *
 * The audience of a notification and the gate on the screen behind it have to be the same set, or the row leads
 * somebody to a refusal. So this mirrors the resolver: a role grant that has not expired, or an allow override that has
 * not expired, in the organisation's scope or in the row's own unit; and a deny override removes the person again.
 *
 * Two resolver branches are not expanded here, and both are measured facts rather than omissions: `delegations` are
 * temporary and rare, and an appointment grants nothing at all today because `position_definitions.role_code` is empty
 * in the data (verify-schema records that measurement in its 0256 block). A person who holds authority only through a
 * delegation therefore does not receive the notification; they still see the work on its own screen, which is where the
 * product puts it for everybody.
 */
create or replace function app.notification_audience(p_permission text, p_unit uuid default null)
returns setof uuid
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  with candidates as (
    select ur.user_id, ur.scope_type, ur.scope_id
      from user_roles ur
      join role_permissions rp on rp.role_code = ur.role_code
     where rp.permission_code = p_permission
       and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
    union
    -- An administrator may act on every screen (`app.is_admin() or app.has_permission(...)` is the gate pattern the
    -- project settled on), so an audience that left them out would be a screen without the person who opens it.
    select ur.user_id, ur.scope_type, ur.scope_id
      from user_roles ur
     where ur.role_code = 'admin'
       and (ur.expires_on is null or ur.expires_on >= app.cairo_today())
    union
    select o.user_id, o.scope_type, o.scope_id
      from permission_overrides o
     where o.permission_code = p_permission
       and o.effect = 'allow'
       and (o.expires_at is null or o.expires_at > now())
  )
  select distinct c.user_id
    from candidates c
   where (c.scope_type = 'organization' or p_unit is null or c.scope_id = p_unit)
     and not exists (
       select 1
         from permission_overrides d
        where d.user_id = c.user_id
          and d.permission_code = p_permission
          and d.effect = 'deny'
          and (d.expires_at is null or d.expires_at > now())
          and (d.scope_type = 'organization' or p_unit is null or d.scope_id = p_unit)
     );
$$;

revoke all on function app.notification_audience(text, uuid) from public, anon;
grant execute on function app.notification_audience(text, uuid) to authenticated;

comment on function app.notification_audience(text, uuid) is
  'The accounts that hold p_permission in p_unit (or organisation-wide). The audience of a notification is the gate of the screen behind it.';

-- ---------------------------------------------------------------- producer one: a badge waits for approval

/**
 * Records, for the people who may approve it, that a badge is waiting.
 *
 * The event is the row itself: `member_badges` reaches `status = 'pending'` when a leader records an award, and
 * `app.badge_queue` already lists exactly these rows for exactly this audience. This only tells them it happened
 * without opening the queue. The person who recorded it is not notified — they cannot approve their own entry, and a
 * row that leads to your own refusal is noise.
 */
create or replace function app.notify_badge_pending()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_unit uuid;
  v_member text;
  v_badge text;
  v_recipient uuid;
begin
  -- Only the move into 'pending'. A later edit of a pending row is not a second event.
  if new.status <> 'pending' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'pending' then
    return new;
  end if;

  select m.unit_id, m.first_name_ar || ' ' || m.last_name_ar
    into v_unit, v_member
    from members m
   where m.id = new.member_id;
  select b.name_ar into v_badge from badges b where b.id = new.badge_id;

  for v_recipient in select app.notification_audience('progression.approve', v_unit) loop
    if v_recipient is distinct from new.awarded_by then
      insert into notifications (user_id, kind, subject_id, payload)
      values (
        v_recipient,
        'badge_pending',
        new.id,
        jsonb_build_object(
          'member_id', new.member_id,
          'member_name', v_member,
          'badge_id', new.badge_id,
          'badge_name', v_badge,
          'unit_id', v_unit,
          -- The moment the award was recorded. The row's own `created_at` is the moment the notification was written,
          -- which for this producer is the same transaction — the screen shows one time when they are the same instant.
          'awarded_at', coalesce(new.awarded_at, now())))
      on conflict (user_id, kind, subject_id) do nothing;
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists member_badges_notify_pending on member_badges;
create trigger member_badges_notify_pending
  after insert or update of status on member_badges
  for each row execute function app.notify_badge_pending();

comment on function app.notify_badge_pending() is
  'One notification per approver when a badge is recorded and waits. Written in the same transaction as the award, so an award that rolls back leaves no row.';

-- ---------------------------------------------------------------- producers two and three: conditions true now

/**
 * Writes the caller's own notifications for the conditions that are true today and have no single event to hang on.
 *
 * There is no scheduled job in this project, so the honest producer is the reader: when a person opens the bell or the
 * notifications screen, the conditions that concern them are evaluated and materialised for them alone. Nothing is
 * written for anybody else, which is why this can be called by any signed-in account.
 *
 * Two conditions:
 *   * a meeting that has finished and has no register at all — the unit's attendance takers are the audience;
 *   * an invoice past its due date with money still owed — the people who may record a payment are the audience.
 *
 * The arithmetic of the balance is the one `app.fees_arrears` uses (total, minus credits, minus unreversed payments),
 * written once here rather than invented again.
 */
create or replace function app.notifications_sweep()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  me uuid := app.current_user_id();
  r record;
  written integer := 0;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- A meeting that has finished and still has no register. Two hours is the allowance for a meeting with no end time
  -- (`meetings.ends_at` is nullable); thirty days is how far back a missing register is still worth chasing.
  for r in
    select mt.id, mt.unit_id, mt.title_ar, mt.starts_at, u.name_ar as unit_name
      from meetings mt
      join units u on u.id = mt.unit_id
     where coalesce(mt.ends_at, mt.starts_at + interval '2 hours') < now()
       and mt.starts_at > now() - interval '30 days'
       and not exists (select 1 from attendance a where a.meeting_id = mt.id)
       and me in (select app.notification_audience('attendance.update', mt.unit_id))
     order by mt.starts_at desc
     limit 50
  loop
    insert into notifications (user_id, kind, subject_id, payload)
    values (
      me,
      'meeting_register_missing',
      r.id,
      jsonb_build_object(
        'meeting_id', r.id,
        'meeting_title', r.title_ar,
        'unit_id', r.unit_id,
        'unit_name', r.unit_name,
        'starts_at', r.starts_at))
    on conflict (user_id, kind, subject_id) do nothing;
    if found then
      written := written + 1;
    end if;
  end loop;

  -- An invoice past its due date with a balance. The audience is whoever may record a payment against it.
  if me in (select app.notification_audience('finance.update', null)) then
    for r in
      select i.id,
             i.due_on,
             i.serial,
             my.code as year_code,
             m.scout_code,
             m.first_name_ar || ' ' || m.last_name_ar as member_name,
             i.total_minor
               - coalesce((select sum(c.amount_minor) from invoice_credits c where c.invoice_id = i.id), 0)
               - coalesce((select sum(p.amount_minor) from payments p
                            where p.invoice_id = i.id and p.reversed_at is null), 0) as balance_minor
        from invoices i
        join members m on m.id = i.member_id
        join membership_years my on my.id = i.membership_year_id
       where i.state in ('issued', 'partly_paid')
         and i.due_on < app.cairo_today()
       order by i.due_on
       limit 50
    loop
      if r.balance_minor > 0 then
        insert into notifications (user_id, kind, subject_id, payload)
        values (
          me,
          'invoice_overdue',
          r.id,
          jsonb_build_object(
            'invoice_id', r.id,
            'invoice_number', r.year_code || '-' || lpad(r.serial::text, 4, '0'),
            'member_code', r.scout_code,
            'member_name', r.member_name,
            'due_on', r.due_on,
            'balance_minor', r.balance_minor,
            'days_late', app.cairo_today() - r.due_on))
        on conflict (user_id, kind, subject_id) do nothing;
        if found then
          written := written + 1;
        end if;
      end if;
    end loop;
  end if;

  return written;
end $$;

revoke all on function app.notifications_sweep() from public, anon;
grant execute on function app.notifications_sweep() to authenticated;

comment on function app.notifications_sweep() is
  'Materialises the caller''s own notifications for conditions that are true now. Idempotent through notifications_once_idx; writes nothing for anybody else.';

-- ---------------------------------------------------------------- the reader

/**
 * What the caller has waiting: the unread count and the newest rows.
 *
 * The sweep runs first, in the same call, so the count the bell draws is the count the screen lists. The row carries
 * the facts (`kind`, the names, the dates, the amount) and the id of the subject; the screen writes the sentence and
 * chooses the link.
 */
create or replace function app.my_notifications(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  me uuid := app.current_user_id();
  v_rows jsonb;
  v_unread integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  perform app.notifications_sweep();

  select count(*) into v_unread from notifications n where n.user_id = me and n.read_at is null;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', n.id,
           'kind', n.kind,
           'subject_id', n.subject_id,
           'payload', n.payload,
           'created_at', n.created_at,
           'read_at', n.read_at) order by n.read_at nulls first, n.created_at desc), '[]'::jsonb)
    into v_rows
    from (
      select * from notifications n
       where n.user_id = me
       order by n.read_at nulls first, n.created_at desc
       limit greatest(coalesce(p_limit, 50), 1)
    ) n;

  return jsonb_build_object('unread', v_unread, 'rows', v_rows);
end $$;

revoke all on function app.my_notifications(integer) from public, anon;
grant execute on function app.my_notifications(integer) to authenticated;

/** Clears one row. Returns whether it was there and unread, so the screen can say what happened. */
create or replace function app.notification_read(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  me uuid := app.current_user_id();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  update notifications set read_at = now()
   where id = p_id and user_id = me and read_at is null;
  return found;
end $$;

revoke all on function app.notification_read(uuid) from public, anon;
grant execute on function app.notification_read(uuid) to authenticated;

/** Clears everything the caller has. Returns how many rows that was. */
create or replace function app.notifications_read_all()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  me uuid := app.current_user_id();
  cleared integer;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  update notifications set read_at = now()
   where user_id = me and read_at is null;
  get diagnostics cleared = row_count;
  return cleared;
end $$;

revoke all on function app.notifications_read_all() from public, anon;
grant execute on function app.notifications_read_all() to authenticated;

-- ---------------------------------------------------------------- reading the audit log

/**
 * The module a change belongs to, from the table it happened on.
 *
 * `audit_log.entity_type` is the table name (`app.audit_row` writes `tg_table_name`), which is precise but not how a
 * person thinks about their own system: nobody opens «سجل التغييرات» looking for `position_definitions`. The mapping
 * groups the audited tables into the areas the menu already uses. An unmapped table keeps its own name, so a new audit
 * trigger appears in the filter on the day it is added rather than disappearing.
 */
create or replace function app.audit_module_of(p_entity_type text)
returns text
language sql
immutable
as $$
  select case p_entity_type
    when 'members' then 'members'
    when 'units' then 'organization'
    when 'subunits' then 'organization'
    when 'position_definitions' then 'organization'
    when 'leadership_positions' then 'organization'
    when 'applications' then 'applications'
    when 'application_windows' then 'applications'
    when 'application_decisions' then 'applications'
    when 'transactions' then 'finance'
    when 'safeguarding_incidents' then 'safeguarding'
    when 'user_roles' then 'access'
    when 'permission_overrides' then 'access'
    when 'delegations' then 'access'
    when 'staff_accounts' then 'access'
    else p_entity_type
  end
$$;

grant execute on function app.audit_module_of(text) to authenticated;

/** The modules that actually have rows, with their counts: the filter is drawn from the log, not from a list in code. */
create or replace function app.audit_modules()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('audit.view', null)) then
    raise exception 'not allowed to read the audit log' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('module', m.module, 'rows', m.rows) order by m.rows desc, m.module), '[]'::jsonb)
      from (
        select app.audit_module_of(a.entity_type) as module, count(*) as rows
          from audit_log a
         group by 1
      ) m
  );
end $$;

revoke all on function app.audit_modules() from public, anon;
grant execute on function app.audit_modules() to authenticated;

/**
 * One page of the log: who, what, when, and which fields changed.
 *
 * `p_from` and `p_to` are Cairo dates, inclusive at both ends, because every date in this product is a Cairo date and
 * a change made at 00:30 belongs to that day, not to the previous UTC one. `p_module` is the output of
 * `app.audit_module_of`; null means every module.
 *
 * The actor's name is read from `profiles` at query time. `audit_log` stores the id, and an id is what survives a
 * rename: the log says who did it, the profile says what they are called now.
 */
create or replace function app.audit_page(
  p_module text default null,
  p_from date default null,
  p_to date default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_from timestamptz := case when p_from is null then null else (p_from::timestamp at time zone 'Africa/Cairo') end;
  v_to timestamptz := case when p_to is null then null else ((p_to + 1)::timestamp at time zone 'Africa/Cairo') end;
  v_rows jsonb;
  v_total integer;
begin
  if not (app.is_admin() or app.has_permission('audit.view', null)) then
    raise exception 'not allowed to read the audit log' using errcode = '42501';
  end if;

  select count(*) into v_total
    from audit_log a
   where (p_module is null or app.audit_module_of(a.entity_type) = p_module)
     and (v_from is null or a.created_at >= v_from)
     and (v_to is null or a.created_at < v_to);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', page.id,
           'at', page.created_at,
           'action', page.action,
           'entity_type', page.entity_type,
           'entity_id', page.entity_id,
           'module', app.audit_module_of(page.entity_type),
           'actor_id', page.actor_id,
           'actor_name', p.full_name_ar,
           'fields', page.fields) order by page.created_at desc, page.id desc), '[]'::jsonb)
    into v_rows
    from (
      select a.id, a.created_at, a.action, a.entity_type, a.entity_id, a.actor_id,
             -- The fields that actually differ. `updated_at` is a column that changes because something changed, and
             -- printing it as the change is how a log becomes unreadable.
             (select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
                from (
                  select key as k
                    from jsonb_each(case when a.after is null then '{}'::jsonb else a.after end)
                   where a.before is null or a.after is null
                      or (a.before -> key) is distinct from (a.after -> key)
                  union
                  select key as k
                    from jsonb_each(case when a.before is null then '{}'::jsonb else a.before end)
                   where a.after is not null and (a.after -> key) is null
                ) keys
               where k <> 'updated_at') as fields
        from audit_log a
       where (p_module is null or app.audit_module_of(a.entity_type) = p_module)
         and (v_from is null or a.created_at >= v_from)
         and (v_to is null or a.created_at < v_to)
       order by a.created_at desc, a.id desc
       limit least(greatest(coalesce(p_limit, 100), 1), 5000)
      offset greatest(coalesce(p_offset, 0), 0)
    ) page
    left join profiles p on p.id = page.actor_id;

  return jsonb_build_object('total', v_total, 'rows', v_rows);
end $$;

revoke all on function app.audit_page(text, date, date, integer, integer) from public, anon;
grant execute on function app.audit_page(text, date, date, integer, integer) to authenticated;

comment on function app.audit_page(text, date, date, integer, integer) is
  'One page of audit_log for an administrator: actor name, action, module, and the fields that differ. Cairo dates, inclusive.';


-- ---------------------------------------------------------------- the door: one new area key

-- The audit screen is a screen, so the menu may only offer it to somebody who can open it (0075's rule). The area is
-- `audit`, and its holder is whoever administers the system or is given `audit.view` — the catalogue code exists since
-- 0012 and no template grants it, so today that is the administrator, and a role designed later can be given it
-- without a second migration. `app.audit_page` and `app.audit_modules` ask the same question, so the menu and the
-- screen cannot disagree.
create or replace function app.my_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.my_capabilities_door_0202()
         || jsonb_build_object(
              'curriculum', (app.is_admin()
                             or app.has_permission('curriculum.view', null)
                             or app.has_permission('curriculum.manage', null)),
              'audit', (app.is_admin() or app.has_permission('audit.view', null)))
$$;

revoke all on function app.my_capabilities() from public;
grant execute on function app.my_capabilities() to authenticated;

-- ---------------------------------------------------------------- the wrappers the client calls

create or replace function public.my_notifications(p_limit integer default 50)
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.my_notifications(p_limit) $$;

create or replace function public.notification_read(p_id uuid)
returns boolean language sql security definer set search_path = pg_catalog, public, app
as $$ select app.notification_read(p_id) $$;

create or replace function public.notifications_read_all()
returns integer language sql security definer set search_path = pg_catalog, public, app
as $$ select app.notifications_read_all() $$;

create or replace function public.audit_page(p_module text default null, p_from date default null, p_to date default null,
                                              p_limit integer default 100, p_offset integer default 0)
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.audit_page(p_module, p_from, p_to, p_limit, p_offset) $$;

create or replace function public.audit_modules()
returns jsonb language sql security definer set search_path = pg_catalog, public, app
as $$ select app.audit_modules() $$;

grant execute on function public.my_notifications(integer) to authenticated;
grant execute on function public.notification_read(uuid) to authenticated;
grant execute on function public.notifications_read_all() to authenticated;
grant execute on function public.audit_page(text, date, date, integer, integer) to authenticated;
grant execute on function public.audit_modules() to authenticated;

-- The patch that carried this file left the record out, so the migration created its functions and then did not say so:
-- production answered `has_0277 = 0` with the count stuck at 208. A migration that does not record itself is invisible to
-- every drift check, which is the one thing the gate exists to catch. Added here, and re-run: the creates above are
-- `create or replace`, so applying it again is the same end state.
insert into supabase_migrations.schema_migrations (version, name, created_by, inserted_at)
values ('0277', 'notifications_and_audit_read', 'asos-agent', now())
on conflict (version) do nothing;
