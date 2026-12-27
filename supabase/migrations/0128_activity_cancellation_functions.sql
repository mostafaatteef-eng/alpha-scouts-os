-- 0128_activity_cancellation_functions.sql — M08: charging an activity fee, calling an activity off, and returning
-- the money that was paid for it.
--
-- One rule runs through the file: **a cancellation is a transaction, not a status**. Four things happen together or
-- not at all:
--
--   1. the activity is marked cancelled with a reason, a time and a person;
--   2. every registration that was standing is cancelled with the same reason, so the roster and the member's own
--      screen agree with the activity instead of contradicting it;
--   3. every fee charged for the activity is released: an unpaid invoice is voided (it keeps its serial, so the
--      numbering stays gapless), a paid one has its payments **reversed** — never deleted — and the receipt stays
--      with the person who holds it;
--   4. the registrants are told, through `notifications`, the table 0007 created for exactly this and which nothing
--      has ever written.
--
-- Refusals are codes with parameters (`app.save_problem`), never Arabic sentences: the sentence lives in the locale
-- files, so a wording change is not a migration.
--
-- **Who may cancel.** The workflow (0052) decides which moves exist and which permission each move needs; this file
-- does not invent a second answer. A move to `cancelled` that the published workflow does not list is refused, and
-- the refusal says so. Money adds one condition of its own: reversing a payment needs `finance.approve` (0098's rule,
-- not this module's), so when there is money to return and the caller does not hold it, the cancellation is refused
-- **before** anything is written, with a code the screen turns into "a finance approver must do this".

-- ---------------------------------------------------------------- the year a fee belongs to

/**
 * The membership year an activity fee is invoiced in: the current year of the organisation, else the year that
 * contains today, else nothing. An invoice must belong to a year (0097), and guessing one would put a debt in a year
 * the treasurer is not looking at.
 */
create or replace function app.activity_fee_year(p_organization uuid)
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select y.id
    from membership_years y
   where y.organization_id = p_organization
   order by y.is_current desc,
            (app.cairo_today() between y.starts_on and y.ends_on) desc,
            y.starts_on desc
   limit 1
$$;

revoke all on function app.activity_fee_year(uuid) from public;
grant execute on function app.activity_fee_year(uuid) to authenticated;

-- ---------------------------------------------------------------- charging the fee

/**
 * Charges one member the participation fee of one activity, as a real invoice in M13's ledger.
 *
 * The amount is the activity's `cost_minor` — never a number the browser sends — so a screen cannot charge a member
 * something the activity does not say. One charge per member per activity: a second press is the same request, and
 * `fee_already_charged` says so rather than issuing a second invoice.
 */
create or replace function app.activity_fee_charge(p_activity uuid, p_member uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_member members%rowtype;
  v_registration activity_registrations%rowtype;
  v_year uuid;
  v_serial integer;
  v_invoice uuid;
  v_charge uuid;
begin
  if not (app.is_admin() or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to charge an activity fee' using errcode = '42501';
  end if;

  select * into v_activity from activities a where a.id = p_activity for update;
  if not found then perform app.save_problem('activity_not_found'); end if;
  if v_activity.status = 'cancelled' then perform app.save_problem('activity_cancelled'); end if;
  if v_activity.cost_minor is null or v_activity.cost_minor <= 0 then
    perform app.save_problem('activity_has_no_fee');
  end if;

  select * into v_member from members m where m.id = p_member;
  if not found then perform app.save_problem('member_not_found'); end if;
  if not app.member_in_scope(p_member) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;

  select * into v_registration from activity_registrations r
   where r.activity_id = p_activity and r.member_id = p_member;
  if not found or v_registration.state not in ('registered', 'attended') then
    perform app.save_problem('member_not_registered');
  end if;

  if exists (select 1 from activity_fee_charges c where c.activity_id = p_activity and c.member_id = p_member) then
    perform app.save_problem('fee_already_charged');
  end if;

  v_year := app.activity_fee_year(v_activity.organization_id);
  if v_year is null then perform app.save_problem('membership_year_missing'); end if;

  v_serial := app.fees_take_serial('invoice', v_year);

  insert into invoices (organization_id, membership_year_id, member_id, kind, serial, total_minor, due_on, created_by)
  values (v_activity.organization_id, v_year, p_member, 'activity', v_serial, v_activity.cost_minor,
          (v_activity.starts_at at time zone 'Africa/Cairo')::date, app.current_user_id())
  returning id into v_invoice;

  insert into invoice_lines (invoice_id, position, description_ar, amount_minor)
  values (v_invoice, 1, v_activity.title_ar, v_activity.cost_minor);

  insert into activity_fee_charges (organization_id, activity_id, member_id, invoice_id, amount_minor, charged_by)
  values (v_activity.organization_id, p_activity, p_member, v_invoice, v_activity.cost_minor, app.current_user_id())
  returning id into v_charge;

  perform app.audit_write('activities.fee_charged', 'activity_fee_charges', v_charge, 'create', 'success',
    jsonb_build_object('organization_id', v_activity.organization_id, 'activity_id', p_activity,
                       'member_id', p_member, 'invoice_id', v_invoice, 'amount_minor', v_activity.cost_minor,
                       'invoice_serial', v_serial), 'internal');

  return jsonb_build_object('charge_id', v_charge, 'invoice_id', v_invoice, 'invoice_serial', v_serial,
    'amount_minor', v_activity.cost_minor, 'state', 'charged');
end $$;

revoke all on function app.activity_fee_charge(uuid, uuid) from public;
grant execute on function app.activity_fee_charge(uuid, uuid) to authenticated;

create or replace function public.activity_fee_charge(p_activity uuid, p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.activity_fee_charge(p_activity, p_member) $$;

revoke all on function public.activity_fee_charge(uuid, uuid) from public, anon;
grant execute on function public.activity_fee_charge(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- what cancelling would cost

/**
 * The numbers the confirmation screen must show before anybody presses cancel: how many are registered, how much was
 * charged, how much was actually paid, how much is still owed, and whether this person may do it at all.
 *
 * The screen shows exactly these numbers, so the confirmation and the transaction cannot disagree.
 */
create or replace function app.activity_cancel_preview(p_activity uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_registered integer;
  v_waitlisted integer;
  v_charges integer;
  v_charged bigint;
  v_paid bigint;
  v_open bigint;
  v_edge jsonb;
  v_workflow jsonb := app.activity_workflow();
  v_blockers jsonb := '[]'::jsonb;
  v_can boolean := true;
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)
          or app.has_permission('activities.update', null)) then
    raise exception 'not allowed to read an activity cancellation' using errcode = '42501';
  end if;

  select * into v_activity from activities a where a.id = p_activity;
  if not found then perform app.save_problem('activity_not_found'); end if;

  select count(*) filter (where r.state = 'registered')::int,
         count(*) filter (where r.state = 'waitlisted')::int
    into v_registered, v_waitlisted
    from activity_registrations r where r.activity_id = p_activity;

  select count(*)::int, coalesce(sum(c.amount_minor), 0)::bigint
    into v_charges, v_charged
    from activity_fee_charges c
   where c.activity_id = p_activity and c.state = 'charged';

  select coalesce(sum(p.amount_minor), 0)::bigint into v_paid
    from activity_fee_charges c
    join payments p on p.invoice_id = c.invoice_id and p.reversed_at is null
   where c.activity_id = p_activity and c.state = 'charged';

  select coalesce(sum(app.fees_invoice_balance(c.invoice_id)), 0)::bigint into v_open
    from activity_fee_charges c
   where c.activity_id = p_activity and c.state = 'charged';

  if v_activity.status = 'cancelled' then
    v_can := false;
    v_blockers := v_blockers || to_jsonb('already_cancelled'::text);
  end if;
  if v_activity.starts_at <= now() then
    v_can := false;
    v_blockers := v_blockers || to_jsonb('activity_already_started'::text);
  end if;

  v_edge := case when v_workflow is null then null
                 else app.activity_workflow_edge(v_activity.status::text, 'cancelled') end;
  if v_edge is null then
    v_can := false;
    v_blockers := v_blockers || to_jsonb('cancellation_not_in_workflow'::text);
  elsif not (app.is_admin() or app.has_permission(v_edge ->> 'permission', null)) then
    v_can := false;
    v_blockers := v_blockers || to_jsonb('not_permitted'::text);
  end if;

  if v_paid > 0 and not (app.is_admin() or app.has_permission('finance.approve', null)) then
    v_can := false;
    v_blockers := v_blockers || to_jsonb('refund_needs_finance_approval'::text);
  end if;

  return jsonb_build_object(
    'activity_id', p_activity,
    'title_ar', v_activity.title_ar,
    'status', v_activity.status::text,
    'starts_at', v_activity.starts_at,
    'registered', v_registered,
    'waitlisted', v_waitlisted,
    'charges', v_charges,
    'charged_minor', v_charged,
    'paid_minor', v_paid,
    'open_minor', v_open,
    'refund_minor', v_paid,
    'can_cancel', v_can,
    'blockers', v_blockers,
    'workflow_published', v_workflow is not null
  );
end $$;

revoke all on function app.activity_cancel_preview(uuid) from public;
grant execute on function app.activity_cancel_preview(uuid) to authenticated;

create or replace function public.activity_cancel_preview(p_activity uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.activity_cancel_preview(p_activity) $$;

revoke all on function public.activity_cancel_preview(uuid) from public, anon;
grant execute on function public.activity_cancel_preview(uuid) to authenticated;

-- ---------------------------------------------------------------- cancelling

/**
 * Calls an activity off.
 *
 * The order of the refusals is the order a person would ask the questions:
 *   1. is there a reason? (a cancellation nobody can explain later is not a record)
 *   2. does this activity exist, and is it still ahead of us?
 *   3. does the published workflow allow this move from where it stands?
 *   4. may this person make that move?
 *   5. if money was paid, is this person allowed to reverse it?
 * Then, in one transaction: the status, the registrations, the fees, the notices and the audit.
 */
create or replace function app.activity_cancel(p_activity uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_edge jsonb;
  v_permission text;
  v_workflow jsonb := app.activity_workflow();
  v_self_allowed boolean;
  v_actor uuid := app.current_user_id();
  v_charge activity_fee_charges%rowtype;
  v_payment payments%rowtype;
  v_registered integer := 0;
  v_waitlisted integer := 0;
  v_charges integer := 0;
  v_paid bigint := 0;
  v_refunded bigint := 0;
  v_voided integer := 0;
  v_notified integer := 0;
  v_cancelled_registrations integer := 0;
begin
  if v_reason is null then perform app.save_problem('cancellation_reason_required'); end if;

  select * into v_activity from activities a where a.id = p_activity for update;
  if not found then perform app.save_problem('activity_not_found'); end if;

  -- The same request twice is the same answer, and not a second set of notices.
  if v_activity.status = 'cancelled' then
    return jsonb_build_object('activity_id', p_activity, 'status', 'cancelled', 'changed', false,
      'refunded_minor', 0, 'voided_invoices', 0, 'notified', 0);
  end if;

  if v_activity.starts_at <= now() then perform app.save_problem('activity_already_started'); end if;

  if v_workflow is null then perform app.save_problem('cancellation_not_in_workflow'); end if;
  v_edge := app.activity_workflow_edge(v_activity.status::text, 'cancelled');
  if v_edge is null then perform app.save_problem('cancellation_not_in_workflow'); end if;

  v_permission := v_edge ->> 'permission';
  if not (app.is_admin() or app.has_permission(v_permission, null)) then
    raise exception 'this move needs the permission %', v_permission using errcode = '42501';
  end if;

  v_self_allowed := coalesce((v_workflow -> 'self_approval_allowed')::text, 'true')::boolean;
  if not v_self_allowed and v_activity.responsible_user_id is not null
     and v_activity.responsible_user_id = v_actor then
    raise exception 'this activity is yours, and the workflow does not allow approving your own work'
      using errcode = '42501', hint = 'ask another approver, or change the workflow setting';
  end if;

  select coalesce(sum(p.amount_minor), 0)::bigint into v_paid
    from activity_fee_charges c
    join payments p on p.invoice_id = c.invoice_id and p.reversed_at is null
   where c.activity_id = p_activity and c.state = 'charged';

  if v_paid > 0 and not (app.is_admin() or app.has_permission('finance.approve', null)) then
    perform app.save_problem('refund_needs_finance_approval',
      jsonb_build_object('paid_minor', v_paid::text));
  end if;

  update activities
     set status = 'cancelled',
         cancelled_at = now(),
         cancelled_by = v_actor,
         cancellation_reason = v_reason
   where id = p_activity;

  -- Counted before the roster moves: these are the numbers the audit and the screen report, and reading them after
  -- the update would say that nobody was coming to the activity that was just called off.
  select count(*) filter (where r.state = 'registered')::int,
         count(*) filter (where r.state = 'waitlisted')::int
    into v_registered, v_waitlisted
    from activity_registrations r where r.activity_id = p_activity;

  -- The roster follows the activity. A member who was already marked attended keeps that fact: they came, and the
  -- record of it is not the cancellation's to erase.
  update activity_registrations r
     set state = 'cancelled',
         cancelled_reason = v_reason
   where r.activity_id = p_activity
     and r.state in ('registered', 'waitlisted');
  get diagnostics v_cancelled_registrations = row_count;

  for v_charge in
    select * from activity_fee_charges c
     where c.activity_id = p_activity and c.state = 'charged'
     order by c.charged_at
     for update
  loop
    v_charges := v_charges + 1;

    -- Money that arrived is returned by reversing it: the row, the amount and the receipt all stay, and the balance
    -- goes back up. `fees_payment_reverse` asks `finance.approve`, which was checked above.
    for v_payment in
      select * from payments p
       where p.invoice_id = v_charge.invoice_id and p.reversed_at is null
       order by p.recorded_at
       for update
    loop
      perform app.fees_payment_reverse(v_payment.id, v_reason);
      v_refunded := v_refunded + v_payment.amount_minor;
    end loop;

    -- The charge itself no longer exists, so the invoice that asks for it is voided — kept, with its serial, so the
    -- numbering stays gapless, and with the reason on it.
    if (select state from invoices i where i.id = v_charge.invoice_id) <> 'void' then
      update invoices
         set state = 'void',
             void_reason = v_reason,
             voided_by = v_actor,
             voided_at = now()
       where id = v_charge.invoice_id;
      v_voided := v_voided + 1;
    end if;

    update activity_fee_charges
       set state = 'released',
           released_at = now(),
           released_by = v_actor,
           release_reason = v_reason
     where id = v_charge.id;
  end loop;

  -- The people who were coming are told. A member with no account yet has no profile to notify, and the roster is
  -- where their unit leader sees them: a notification row for nobody would be a message into a void.
  insert into notifications (user_id, kind, payload)
  select m.user_id, 'activity.cancelled',
         jsonb_build_object('activity_id', p_activity, 'title_ar', v_activity.title_ar,
                            'starts_at', v_activity.starts_at, 'reason', v_reason)
    from activity_registrations r
    join members m on m.id = r.member_id
   where r.activity_id = p_activity
     and r.state = 'cancelled'
     and m.user_id is not null;
  get diagnostics v_notified = row_count;

  perform app.audit_write('activities.cancelled', 'activities', p_activity, 'update', 'success',
    jsonb_build_object('organization_id', v_activity.organization_id, 'from', v_activity.status::text,
                       'reason', v_reason, 'registered', v_registered, 'waitlisted', v_waitlisted,
                       'charges_released', v_charges, 'paid_minor', v_paid, 'refunded_minor', v_refunded,
                       'invoices_voided', v_voided, 'notified', v_notified,
                       'registrations_cancelled', v_cancelled_registrations), 'internal');

  return jsonb_build_object(
    'activity_id', p_activity,
    'status', 'cancelled',
    'changed', true,
    'from', v_activity.status::text,
    'registrations_cancelled', v_cancelled_registrations,
    'charges_released', v_charges,
    'refunded_minor', v_refunded,
    'voided_invoices', v_voided,
    'notified', v_notified
  );
end $$;

revoke all on function app.activity_cancel(uuid, text) from public;
grant execute on function app.activity_cancel(uuid, text) to authenticated;

create or replace function public.activity_cancel(p_activity uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.activity_cancel(p_activity, p_reason) $$;

revoke all on function public.activity_cancel(uuid, text) from public, anon;
grant execute on function public.activity_cancel(uuid, text) to authenticated;

-- ---------------------------------------------------------------- the fees, as the screen lists them

create or replace function app.activity_fees(p_activity uuid)
returns table (
  member_id uuid, scout_code text, first_name_ar text, last_name_ar text,
  charge_id uuid, amount_minor bigint, charge_state text,
  invoice_id uuid, invoice_serial integer, invoice_state text,
  paid_minor bigint, outstanding_minor bigint,
  released_at timestamptz, release_reason text,
  total_count integer
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_activity activities%rowtype;
begin
  if not (app.is_admin() or app.has_permission('activities.view', null)
          or app.has_permission('activities.update', null)
          or app.has_permission('finance.view', null)) then
    raise exception 'not allowed to read activity fees' using errcode = '42501';
  end if;

  select * into v_activity from activities a where a.id = p_activity;
  if not found then perform app.save_problem('activity_not_found'); end if;

  return query
    select m.id, m.scout_code, m.first_name_ar, m.last_name_ar,
           c.id, c.amount_minor, c.state,
           i.id, i.serial, i.state::text,
           coalesce((select sum(p.amount_minor) from payments p
                      where p.invoice_id = i.id and p.reversed_at is null), 0)::bigint,
           case when c.state = 'released' then 0::bigint else app.fees_invoice_balance(i.id) end,
           c.released_at, c.release_reason,
           count(*) over ()::int
      from activity_fee_charges c
      join members m on m.id = c.member_id
      join invoices i on i.id = c.invoice_id
     where c.activity_id = p_activity
     order by m.last_name_ar, m.first_name_ar;
end $$;

revoke all on function app.activity_fees(uuid) from public;
grant execute on function app.activity_fees(uuid) to authenticated;

create or replace function public.activity_fees(p_activity uuid)
returns table (
  member_id uuid, scout_code text, first_name_ar text, last_name_ar text,
  charge_id uuid, amount_minor bigint, charge_state text,
  invoice_id uuid, invoice_serial integer, invoice_state text,
  paid_minor bigint, outstanding_minor bigint,
  released_at timestamptz, release_reason text,
  total_count integer
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.activity_fees(p_activity) $$;

revoke all on function public.activity_fees(uuid) from public, anon;
grant execute on function public.activity_fees(uuid) to authenticated;
