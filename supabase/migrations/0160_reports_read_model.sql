-- 0160_reports_read_model.sql — M22: the five reports, each reading the number its own screen already owns.
--
-- The governing rule of this module, in the owner's words: **any number in a report must equal the same number on its
-- original screen.** A report that computes attendance its own way is wrong even when its arithmetic is right, because
-- the two screens then disagree and the reader trusts neither. So this file contains no second definition of anything:
--
--   * attendance  -> `app.attendance_rates()` (0060) — started meetings only, present+late is attendance, a member with
--                   no register row stays in the denominator and is reported as unrecorded;
--   * fees        -> `app.fees_arrears()` (0098, corrected in 0120) — the balance is the invoice total minus its credit
--                   notes minus its non-reversed payments, computed there and nowhere else;
--   * library     -> `app.library_loans_list()` / `app.library_items_list()` (0113) and `app.library_overdue_days()`;
--   * activities  -> `('registered','attended')` counted as registered, the same expression `0100`'s dashboard uses;
--   * progression -> `member_rank_history` and `member_badges` as `0080f` writes them (a badge counts when it is
--                   `approved` and carries the day it was awarded).
--
-- **The false zero.** A cell with no data behind it is `null` here, never `0`. A rate whose denominator is zero is
-- `null`; an amount in a year with no invoices at all is `null`. The interface prints «مش معروف» for a null, because a
-- zero tells the reader "nothing is wrong" while saying nothing at all.
--
-- **One entry point.** `app.report_run()` answers every report with one envelope — kind, period, filters, totals,
-- groups, rows — so the screen renders five reports with one component and the export writes five files with one
-- writer. Each branch asks the permission its own module already asks; this file invents no permission code and adds
-- no key to `app.my_capabilities()` (seven modules are being merged in parallel and that object is the most fragile
-- thing in the system).

-- ---------------------------------------------------------------- what the screen may open

/**
 * The stages and units a report can be filtered by, and which reports this account may run.
 *
 * The tab bar reads this and nothing else: a tab is drawn when the server says the person may open it, so a tab and
 * the function behind it cannot disagree. The expressions are the ones the report branches below ask.
 */
create or replace function app.report_filters(p_organization uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_attendance boolean;
  v_fees boolean;
  v_progression boolean;
  v_activities boolean;
  v_library boolean;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  v_attendance := app.is_admin() or app.has_permission('attendance.view', null)
                  or app.has_permission('attendance.update', null);
  v_fees := app.is_admin() or app.has_permission('finance.view', null)
            or app.has_permission('finance.create', null) or app.has_permission('finance.update', null);
  v_progression := app.is_admin() or app.has_permission('progression.view', null);
  v_activities := app.is_admin() or app.has_permission('activities.view', null);
  v_library := app.is_admin() or app.has_permission('inventory.view', null);

  if not (v_attendance or v_fees or v_progression or v_activities or v_library) then
    raise exception 'not allowed to run a report' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'can', jsonb_build_object(
      'attendance', v_attendance, 'fees', v_fees, 'progression', v_progression,
      'activities', v_activities, 'library', v_library
    ),
    'stages', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'nameAr', s.name_ar, 'nameEn', s.name_en)
                       order by s.sort_order, s.name_ar)
        from scout_stages s where s.organization_id = p_organization
    ), '[]'::jsonb),
    'units', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'code', u.code, 'nameAr', u.name_ar, 'nameEn', u.name_en,
                                          'stageId', u.stage_id)
                       order by u.name_ar)
        from units u
        join organizational_sections sec on sec.id = u.section_id
       where sec.organization_id = p_organization and u.is_active
    ), '[]'::jsonb),
    'years', coalesce((
      select jsonb_agg(jsonb_build_object('id', y.id, 'code', y.code, 'isCurrent', y.is_current,
                                          'startsOn', y.starts_on, 'endsOn', y.ends_on)
                       order by y.starts_on desc)
        from membership_years y where y.organization_id = p_organization
    ), '[]'::jsonb),
    -- Today in Cairo: the screen opens its period on this day, not on the browser's idea of today.
    'today', app.cairo_today()
  );
end $$;

revoke all on function app.report_filters(uuid) from public;
grant execute on function app.report_filters(uuid) to authenticated;

-- ---------------------------------------------------------------- the five reports

/**
 * One report, one envelope.
 *
 * p_kind          attendance | fees | progression | activities | library
 * p_from / p_to   the period, as dates in Cairo. Each kind bounds its own column of that period: attendance and
 *                 activities bound the *event* (a meeting's start, an activity's start), fees bound the *payments
 *                 received*, library bounds the *loan*, progression bounds the *award day*.
 * p_stage/p_unit  optional scope, applied to the member (or, for an activity, to the activity's unit).
 * p_year          the membership year of the fees report; null takes the current year, then the latest.
 */
create or replace function app.report_run(
  p_organization uuid,
  p_kind text,
  p_from date default null,
  p_to date default null,
  p_stage uuid default null,
  p_unit uuid default null,
  p_year uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_today date := app.cairo_today();
  v_from date;
  v_to date;
  v_year uuid;
  v_result jsonb;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  if v_kind not in ('attendance', 'fees', 'progression', 'activities', 'library') then
    perform app.save_problem('report_unknown', jsonb_build_object('kind', coalesce(p_kind, '')));
  end if;

  -- The period each kind opens on when the screen has not chosen one yet. A report never opens on "everything": an
  -- unbounded range is the query that gets slower every month and answers a question nobody asked.
  v_to := coalesce(p_to, v_today);
  v_from := coalesce(p_from,
    case v_kind
      when 'attendance' then v_to - 84          -- twelve weeks: the window the dashboard reads
      when 'fees' then v_to - 365
      when 'progression' then v_to - 90
      when 'activities' then v_to - 90
      else v_to - 30                            -- library: the last month of loans
    end);

  if v_to < v_from then
    perform app.save_problem('period_invalid', jsonb_build_object('from', v_from::text, 'to', v_to::text));
  end if;

  -- ---------------------------------------------------------------- attendance
  if v_kind = 'attendance' then
    if not (app.is_admin() or app.has_permission('attendance.view', null)
            or app.has_permission('attendance.update', null)) then
      raise exception 'not allowed to read attendance reports' using errcode = '42501';
    end if;

    with scoped as (
      select r.member_id, r.scout_code, r.full_name_ar, r.unit_id, r.unit_code, r.unit_name_ar,
             m.stage_id, st.name_ar as stage_name_ar, st.name_en as stage_name_en,
             r.meetings_count, r.present_count, r.late_count, r.absent_count, r.excused_count,
             (r.meetings_count - r.present_count - r.late_count - r.absent_count - r.excused_count)::int as unrecorded_count,
             r.rate_percent
        from app.attendance_rates(p_organization, v_from, v_to) r
        join members m on m.id = r.member_id
        left join scout_stages st on st.id = m.stage_id
       where (p_stage is null or m.stage_id = p_stage)
         and (p_unit is null or r.unit_id = p_unit)
    ),
    totals as (
      select count(*)::int as members,
             coalesce(sum(meetings_count), 0)::int as meetings,
             coalesce(sum(present_count), 0)::int as present,
             coalesce(sum(late_count), 0)::int as late,
             coalesce(sum(absent_count), 0)::int as absent,
             coalesce(sum(excused_count), 0)::int as excused,
             coalesce(sum(unrecorded_count), 0)::int as unrecorded
        from scoped
    ),
    groups as (
      select unit_id, unit_name_ar, unit_code, stage_name_ar, stage_name_en,
             count(*)::int as members,
             sum(meetings_count)::int as meetings,
             sum(present_count)::int as present,
             sum(late_count)::int as late,
             sum(absent_count)::int as absent,
             sum(excused_count)::int as excused,
             sum(unrecorded_count)::int as unrecorded
        from scoped
       group by unit_id, unit_name_ar, unit_code, stage_name_ar, stage_name_en
    )
    select jsonb_build_object(
      'kind', 'attendance',
      'period', jsonb_build_object('from', v_from, 'to', v_to),
      'filters', jsonb_build_object('stageId', p_stage, 'unitId', p_unit, 'yearId', null),
      'totals', jsonb_build_object(
        'members', t.members,
        'meetings', t.meetings,
        'eligible', t.meetings,
        'present', t.present,
        'late', t.late,
        'absent', t.absent,
        'excused', t.excused,
        'unrecorded', t.unrecorded,
        -- A rate with no meeting behind it is unknown, not 0%: a zero would read as "everybody was absent".
        'ratePercent', case when t.meetings = 0 then null
                            else round(100.0 * (t.present + t.late) / t.meetings)::int end
      ),
      'groups', coalesce((
        select jsonb_agg(jsonb_build_object(
          'unitId', g.unit_id, 'unitCode', g.unit_code, 'unitNameAr', g.unit_name_ar,
          'stageNameAr', g.stage_name_ar, 'stageNameEn', g.stage_name_en,
          'members', g.members, 'meetings', g.meetings, 'present', g.present, 'late', g.late,
          'absent', g.absent, 'excused', g.excused, 'unrecorded', g.unrecorded,
          'ratePercent', case when g.meetings = 0 then null
                              else round(100.0 * (g.present + g.late) / g.meetings)::int end
        ) order by g.unit_name_ar, g.unit_code)
        from groups g
      ), '[]'::jsonb),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', s.member_id, 'code', s.scout_code, 'name', s.full_name_ar,
          'unitNameAr', s.unit_name_ar, 'stageNameAr', s.stage_name_ar,
          'meetings', s.meetings_count, 'present', s.present_count, 'late', s.late_count,
          'absent', s.absent_count, 'excused', s.excused_count, 'unrecorded', s.unrecorded_count,
          'ratePercent', s.rate_percent
        ) order by s.unit_name_ar, s.full_name_ar)
        from scoped s
      ), '[]'::jsonb),
      'generatedAt', now()
    ) into v_result
    from totals t;

    return v_result;
  end if;

  -- ---------------------------------------------------------------- fees
  if v_kind = 'fees' then
    if not (app.is_admin() or app.has_permission('finance.view', null)
            or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
      raise exception 'not allowed to read fees reports' using errcode = '42501';
    end if;

    v_year := coalesce(p_year,
      (select y.id from membership_years y where y.organization_id = p_organization and y.is_current limit 1),
      (select y.id from membership_years y where y.organization_id = p_organization order by y.starts_on desc limit 1));

    with owing as (
      select a.member_id, a.scout_code, a.member_name, a.stage_name_ar, a.unit_name_ar,
             a.due_minor, a.paid_minor, a.balance_minor, a.oldest_due, a.days_late, m.stage_id, m.unit_id
        from app.fees_arrears(v_year) a
        join members m on m.id = a.member_id
       where (p_stage is null or m.stage_id = p_stage)
         and (p_unit is null or m.unit_id = p_unit)
    ),
    year_invoices as (
      select count(*)::int as invoices,
             coalesce(sum(i.total_minor
               - coalesce((select sum(c.amount_minor) from invoice_credits c where c.invoice_id = i.id), 0)), 0)::bigint
               as invoiced_minor
        from invoices i
       where i.membership_year_id = v_year and i.state <> 'void'
    ),
    period_payments as (
      select count(*)::int as payments, coalesce(sum(p.amount_minor), 0)::bigint as collected_minor
        from payments p
       where p.membership_year_id = v_year
         and p.reversed_at is null
         and p.received_on between v_from and v_to
    ),
    groups as (
      select coalesce(stage_name_ar, '—') as stage_name_ar,
             count(*)::int as members_owing,
             sum(due_minor)::bigint as due_minor,
             sum(paid_minor)::bigint as paid_minor,
             sum(balance_minor)::bigint as balance_minor,
             count(*) filter (where days_late > 0)::int as overdue_members
        from owing
       group by coalesce(stage_name_ar, '—')
    )
    select jsonb_build_object(
      'kind', 'fees',
      'period', jsonb_build_object('from', v_from, 'to', v_to),
      'filters', jsonb_build_object('stageId', p_stage, 'unitId', p_unit, 'yearId', v_year),
      'yearCode', (select y.code from membership_years y where y.id = v_year),
      'totals', jsonb_build_object(
        -- What the year asked for: invoices minus their credit notes. Null when the year holds no invoice at all —
        -- a year nobody has billed is unknown, not "nothing owed".
        'invoicedMinor', case when yi.invoices = 0 then null else yi.invoiced_minor end,
        'collectedMinor', case when yi.invoices = 0 and pp.payments = 0 then null else pp.collected_minor end,
        'outstandingMinor', case when yi.invoices = 0 then null
                                 else coalesce((select sum(balance_minor) from owing), 0)::bigint end,
        'membersOwing', (select count(*)::int from owing),
        'overdueMembers', (select count(*)::int from owing where days_late > 0),
        'invoices', yi.invoices,
        'payments', pp.payments,
        -- Collection rate over the year: what came in, against what the year asked for.
        'ratePercent', case when yi.invoiced_minor = 0 then null
                            else round(100.0 * least(pp.collected_minor, yi.invoiced_minor) / yi.invoiced_minor)::int end
      ),
      'groups', coalesce((
        select jsonb_agg(jsonb_build_object(
          'stageNameAr', g.stage_name_ar, 'members', g.members_owing, 'dueMinor', g.due_minor,
          'paidMinor', g.paid_minor, 'balanceMinor', g.balance_minor, 'overdueMembers', g.overdue_members
        ) order by g.balance_minor desc, g.stage_name_ar)
        from groups g
      ), '[]'::jsonb),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', o.member_id, 'code', o.scout_code, 'name', o.member_name,
          'stageNameAr', o.stage_name_ar, 'unitNameAr', o.unit_name_ar,
          'dueMinor', o.due_minor, 'paidMinor', o.paid_minor, 'balanceMinor', o.balance_minor,
          'oldestDue', o.oldest_due, 'daysLate', o.days_late
        ) order by o.balance_minor desc, o.days_late desc, o.member_name)
        from owing o
      ), '[]'::jsonb),
      'generatedAt', now()
    ) into v_result
    from year_invoices yi cross join period_payments pp;

    return v_result;
  end if;

  -- ---------------------------------------------------------------- progression
  if v_kind = 'progression' then
    if not (app.is_admin() or app.has_permission('progression.view', null)) then
      raise exception 'not allowed to read progression reports' using errcode = '42501';
    end if;

    with promotions as (
      select 'promotion'::text as event_kind, h.member_id, m.scout_code,
             m.first_name_ar || ' ' || m.last_name_ar as member_name,
             st.name_ar as stage_name_ar, u.name_ar as unit_name_ar,
             coalesce(pr.name_ar, pr.code, '—') as detail_ar, h.achieved_on as event_on
        from member_rank_history h
        join members m on m.id = h.member_id
        left join scout_stages st on st.id = m.stage_id
        left join units u on u.id = m.unit_id
        left join programme_ranks pr on pr.organization_id = h.organization_id
                                    and pr.programme_level = h.programme_level
                                    and pr.rank_order = h.rank_order
       where h.organization_id = p_organization
         and h.achieved_on between v_from and v_to
         and (p_stage is null or m.stage_id = p_stage)
         and (p_unit is null or m.unit_id = p_unit)
    ),
    badges as (
      select 'badge'::text as event_kind, mb.member_id, m.scout_code,
             m.first_name_ar || ' ' || m.last_name_ar as member_name,
             st.name_ar as stage_name_ar, u.name_ar as unit_name_ar,
             b.name_ar as detail_ar, (mb.awarded_at at time zone 'Africa/Cairo')::date as event_on
        from member_badges mb
        join members m on m.id = mb.member_id
        join badges b on b.id = mb.badge_id
        left join scout_stages st on st.id = m.stage_id
        left join units u on u.id = m.unit_id
       where m.organization_id = p_organization
         and mb.status = 'approved'
         and mb.awarded_at is not null
         and (mb.awarded_at at time zone 'Africa/Cairo')::date between v_from and v_to
         and (p_stage is null or m.stage_id = p_stage)
         and (p_unit is null or m.unit_id = p_unit)
    ),
    events as (select * from promotions union all select * from badges),
    groups as (
      select coalesce(stage_name_ar, '—') as stage_name_ar,
             count(*) filter (where event_kind = 'promotion')::int as promotions,
             count(*) filter (where event_kind = 'badge')::int as badges,
             count(distinct member_id)::int as members
        from events
       group by coalesce(stage_name_ar, '—')
    )
    select jsonb_build_object(
      'kind', 'progression',
      'period', jsonb_build_object('from', v_from, 'to', v_to),
      'filters', jsonb_build_object('stageId', p_stage, 'unitId', p_unit, 'yearId', null),
      'totals', jsonb_build_object(
        'promotions', (select count(*)::int from promotions),
        'badges', (select count(*)::int from badges),
        'members', (select count(distinct member_id)::int from events)
      ),
      'groups', coalesce((
        select jsonb_agg(jsonb_build_object(
          'stageNameAr', g.stage_name_ar, 'promotions', g.promotions, 'badges', g.badges, 'members', g.members
        ) order by g.stage_name_ar)
        from groups g
      ), '[]'::jsonb),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'kind', e.event_kind, 'id', e.member_id, 'code', e.scout_code, 'name', e.member_name,
          'stageNameAr', e.stage_name_ar, 'unitNameAr', e.unit_name_ar,
          'detailAr', e.detail_ar, 'on', e.event_on
        ) order by e.event_on desc, e.member_name)
        from events e
      ), '[]'::jsonb),
      'generatedAt', now()
    ) into v_result;

    return v_result;
  end if;

  -- ---------------------------------------------------------------- activities
  if v_kind = 'activities' then
    if not (app.is_admin() or app.has_permission('activities.view', null)) then
      raise exception 'not allowed to read activities reports' using errcode = '42501';
    end if;

    with picked as (
      select a.id, a.title_ar, a.status::text as status, a.starts_at, a.capacity, a.unit_id,
             u.name_ar as unit_name_ar, u.stage_id, st.name_ar as stage_name_ar,
             count(r.id) filter (where r.state in ('registered', 'attended'))::int as registered,
             count(r.id) filter (where r.state = 'attended')::int as attended,
             count(r.id) filter (where r.state = 'waitlisted')::int as waitlisted,
             count(r.id) filter (where r.state = 'no_show')::int as no_show,
             count(r.id) filter (where r.state = 'cancelled')::int as cancelled
        from activities a
        left join units u on u.id = a.unit_id
        left join scout_stages st on st.id = u.stage_id
        left join activity_registrations r on r.activity_id = a.id
       where a.organization_id = p_organization
         -- A draft is not yet an activity anybody could attend; a cancelled one did not happen. Both stay out of a
         -- report about what took place; the activities screen is where they are seen.
         and a.status in ('approved', 'open', 'closed')
         and (a.starts_at at time zone 'Africa/Cairo')::date between v_from and v_to
         and (p_stage is null or u.stage_id = p_stage)
         and (p_unit is null or a.unit_id = p_unit)
       group by a.id, a.title_ar, a.status, a.starts_at, a.capacity, a.unit_id, u.name_ar, u.stage_id, st.name_ar
    ),
    groups as (
      select coalesce(unit_name_ar, '—') as unit_name_ar, coalesce(stage_name_ar, '—') as stage_name_ar,
             count(*)::int as activities,
             sum(registered)::int as registered,
             sum(attended)::int as attended,
             sum(capacity) filter (where capacity is not null)::int as capacity,
             count(*) filter (where capacity is not null)::int as capacity_activities
        from picked
       group by coalesce(unit_name_ar, '—'), coalesce(stage_name_ar, '—')
    )
    select jsonb_build_object(
      'kind', 'activities',
      'period', jsonb_build_object('from', v_from, 'to', v_to),
      'filters', jsonb_build_object('stageId', p_stage, 'unitId', p_unit, 'yearId', null),
      'totals', jsonb_build_object(
        'activities', (select count(*)::int from picked),
        'registered', (select coalesce(sum(registered), 0)::int from picked),
        'attended', (select coalesce(sum(attended), 0)::int from picked),
        'waitlisted', (select coalesce(sum(waitlisted), 0)::int from picked),
        'noShow', (select coalesce(sum(no_show), 0)::int from picked),
        'capacity', (select sum(capacity)::int from picked where capacity is not null),
        'capacityActivities', (select count(*)::int from picked where capacity is not null),
        -- How full the activities that state a capacity were. Null when none of them does: unknown, not 0%.
        'fillPercent', (
          select case when sum(capacity) is null or sum(capacity) = 0 then null
                      else round(100.0 * sum(registered) / sum(capacity))::int end
            from picked where capacity is not null
        ),
        -- Of those registered, how many turned up. Null when nobody was registered.
        'attendancePercent', (
          select case when sum(registered) = 0 then null
                      else round(100.0 * sum(attended) / sum(registered))::int end
            from picked
        )
      ),
      'groups', coalesce((
        select jsonb_agg(jsonb_build_object(
          'unitNameAr', g.unit_name_ar, 'stageNameAr', g.stage_name_ar, 'activities', g.activities,
          'registered', g.registered, 'attended', g.attended,
          'capacity', g.capacity, 'capacityActivities', g.capacity_activities
        ) order by g.unit_name_ar)
        from groups g
      ), '[]'::jsonb),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', p.id, 'titleAr', p.title_ar, 'status', p.status, 'startsAt', p.starts_at,
          'unitNameAr', p.unit_name_ar, 'stageNameAr', p.stage_name_ar,
          'capacity', p.capacity, 'registered', p.registered, 'attended', p.attended,
          'waitlisted', p.waitlisted, 'noShow', p.no_show, 'cancelled', p.cancelled,
          'fillPercent', case when p.capacity is null or p.capacity = 0 then null
                              else round(100.0 * p.registered / p.capacity)::int end
        ) order by p.starts_at desc)
        from picked p
      ), '[]'::jsonb),
      'generatedAt', now()
    ) into v_result;

    return v_result;
  end if;

  -- ---------------------------------------------------------------- library
  if not (app.is_admin() or app.has_permission('inventory.view', null)) then
    raise exception 'not allowed to read library reports' using errcode = '42501';
  end if;

  with loans as (
    select l.loan_id, l.item_id, l.code, l.name_ar, l.kind, l.member_id, l.member_name, l.scout_code,
           l.lent_on, l.due_on, l.returned_at, l.days_overdue,
           m.unit_id, m.stage_id, u.name_ar as unit_name_ar, st.name_ar as stage_name_ar,
           case when l.returned_at is null then 'out'
                when l.days_overdue > 0 then 'late_return'
                else 'on_time' end as state
      from app.library_loans_list(p_organization, 'all') l
      join members m on m.id = l.member_id
      left join units u on u.id = m.unit_id
      left join scout_stages st on st.id = m.stage_id
     where (p_stage is null or m.stage_id = p_stage)
       and (p_unit is null or m.unit_id = p_unit)
  ),
  items as (
    select i.item_id, i.kind, i.state, i.is_archived
      from app.library_items_list(p_organization, true) i
  ),
  in_period as (
    select * from loans where lent_on between v_from and v_to
  )
  select jsonb_build_object(
    'kind', 'library',
    'period', jsonb_build_object('from', v_from, 'to', v_to),
    'filters', jsonb_build_object('stageId', p_stage, 'unitId', p_unit, 'yearId', null),
    'totals', jsonb_build_object(
      'items', (select count(*)::int from items where not is_archived),
      'onLoan', (select count(*)::int from items where state = 'on_loan'),
      'overdueNow', (select count(*)::int from items where state = 'overdue'),
      'loansInPeriod', (select count(*)::int from in_period),
      'returnsInPeriod', (select count(*)::int from in_period where returned_at is not null),
      'lateReturnsInPeriod', (select count(*)::int from in_period where returned_at is not null and days_overdue > 0),
      -- On-time share of the returns that happened in the period. Null when nothing came back: unknown, not 100%.
      'onTimePercent', (
        select case when count(*) filter (where returned_at is not null) = 0 then null
                    else round(100.0 * count(*) filter (where returned_at is not null and days_overdue = 0)
                               / count(*) filter (where returned_at is not null))::int end
          from in_period
      )
    ),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', g.kind, 'items', g.items, 'onLoan', g.on_loan, 'overdue', g.overdue,
        'loansInPeriod', g.loans_in_period
      ) order by g.items desc, g.kind)
      from (
        select i.kind,
               count(*) filter (where not i.is_archived)::int as items,
               count(*) filter (where i.state = 'on_loan')::int as on_loan,
               count(*) filter (where i.state = 'overdue')::int as overdue,
               (select count(*)::int from in_period p where p.kind = i.kind) as loans_in_period
          from items i
         group by i.kind
      ) g
    ), '[]'::jsonb),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.loan_id, 'code', l.code, 'itemNameAr', l.name_ar, 'kind', l.kind,
        'memberName', l.member_name, 'scoutCode', l.scout_code,
        'unitNameAr', l.unit_name_ar, 'stageNameAr', l.stage_name_ar,
        'lentOn', l.lent_on, 'dueOn', l.due_on, 'returnedOn', (l.returned_at at time zone 'Africa/Cairo')::date,
        'daysOverdue', case when l.days_overdue > 0 then l.days_overdue else null end,
        'state', l.state
      ) order by l.lent_on desc, l.code)
      from in_period l
    ), '[]'::jsonb),
    'generatedAt', now()
  ) into v_result;

  return v_result;
end $$;

revoke all on function app.report_run(uuid, text, date, date, uuid, uuid, uuid) from public;
grant execute on function app.report_run(uuid, text, date, date, uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- what the browser calls
-- Invoker rights: the wrapper adds no second answer, and the permission checks above are the authorization.

create or replace function public.report_run(
  p_organization uuid,
  p_kind text,
  p_from date default null,
  p_to date default null,
  p_stage uuid default null,
  p_unit uuid default null,
  p_year uuid default null
)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select app.report_run(p_organization, p_kind, p_from, p_to, p_stage, p_unit, p_year) $$;

revoke all on function public.report_run(uuid, text, date, date, uuid, uuid, uuid) from public, anon;
grant execute on function public.report_run(uuid, text, date, date, uuid, uuid, uuid) to authenticated;

create or replace function public.report_filters(p_organization uuid)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select app.report_filters(p_organization) $$;

revoke all on function public.report_filters(uuid) from public, anon;
grant execute on function public.report_filters(uuid) to authenticated;
