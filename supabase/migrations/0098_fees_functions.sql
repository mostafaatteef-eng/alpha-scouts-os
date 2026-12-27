-- 0098_fees_functions.sql — the rules of M13, on the server.
--
-- Everything a screen can do is one function here, and every function asks `finance.*` itself: the browser is not the
-- authorization (rule 14). Reads are `stable` and return rows; writes are `security definer` and write an audit row.
--
-- Three conventions run through the file:
--   * a refusal is a **code with its parameters** (`app.save_problem`, 0059), never an Arabic sentence. The sentence
--     lives in the locales (`fees.problem.*`), so a wording change is not a migration;
--   * **money is piastres** (`amount_minor bigint`). Nothing here divides or multiplies by 100: the number the database
--     holds is the number the screen shows, formatted by the browser;
--   * a number has **one source**. The invoice balance is computed from the invoice, its credits and its non-reversed
--     payments, in one place (`app.fees_invoice_balance`), and every other function reads that.

-- ---------------------------------------------------------------- shared pieces

/** The organisation the single-tenant system runs. `0043` reads it the same way. */
create or replace function app.fees_organization()
returns uuid
language sql stable security definer set search_path = pg_catalog, public, app
as $$ select o.id from organizations o order by o.created_at limit 1 $$;

revoke all on function app.fees_organization() from public;

/** What the invoice still asks for: total, minus credits, minus the payments that were not reversed. */
create or replace function app.fees_invoice_balance(p_invoice uuid)
returns bigint
language sql stable security definer set search_path = pg_catalog, public, app
as $$
  select greatest(
    coalesce(i.total_minor, 0)
      - coalesce((select sum(c.amount_minor) from invoice_credits c where c.invoice_id = i.id), 0)
      - coalesce((select sum(p.amount_minor) from payments p where p.invoice_id = i.id and p.reversed_at is null), 0),
    0)
    from invoices i where i.id = p_invoice
$$;

revoke all on function app.fees_invoice_balance(uuid) from public;

/** Takes the next serial of a year under lock. Two callers cannot take the same number, and none is skipped. */
create or replace function app.fees_take_serial(p_table text, p_year uuid)
returns integer
language plpgsql security definer set search_path = pg_catalog, public, app
as $$
declare
  v_next integer;
begin
  if p_table = 'invoice' then
    insert into invoice_sequences (membership_year_id) values (p_year) on conflict (membership_year_id) do nothing;
    select next_serial into v_next from invoice_sequences where membership_year_id = p_year for update;
    update invoice_sequences set next_serial = v_next + 1 where membership_year_id = p_year;
  elsif p_table = 'receipt' then
    insert into receipt_sequences (membership_year_id) values (p_year) on conflict (membership_year_id) do nothing;
    select next_serial into v_next from receipt_sequences where membership_year_id = p_year for update;
    update receipt_sequences set next_serial = v_next + 1 where membership_year_id = p_year;
  else
    raise exception 'unknown serial table %', p_table using errcode = '22023';
  end if;
  return v_next;
end $$;

revoke all on function app.fees_take_serial(text, uuid) from public;

/** A date the payload carries, or a refusal naming the field. */
create or replace function app.fees_date(p_payload jsonb, p_field text, p_required boolean default true)
returns date
language plpgsql immutable set search_path = pg_catalog, public, app
as $$
declare
  v_text text := nullif(btrim(coalesce(p_payload ->> p_field, '')), '');
  v_date date;
begin
  if v_text is null then
    if p_required then perform app.save_problem('field_required', jsonb_build_object('field', p_field)); end if;
    return null;
  end if;
  begin
    v_date := v_text::date;
  exception when others then
    perform app.save_problem('date_invalid', jsonb_build_object('field', p_field));
  end;
  return v_date;
end $$;

revoke all on function app.fees_date(jsonb, text, boolean) from public;

-- ---------------------------------------------------------------- the year

/**
 * Creates or updates a membership year. Making one current clears the flag on the others in the same transaction, so
 * "the current year" is never two rows.
 */
create or replace function app.fees_year_save(p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid := nullif(btrim(coalesce(p_payload ->> 'id', '')), '')::uuid;
  v_code text := nullif(btrim(coalesce(p_payload ->> 'code', '')), '');
  v_starts date;
  v_ends date;
  v_current boolean := coalesce((p_payload ->> 'is_current')::boolean, false);
  v_org uuid;
  v_row membership_years%rowtype;
begin
  if not (app.is_admin() or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to define a membership year' using errcode = '42501';
  end if;

  if v_code is null or v_code !~ '^[0-9]{4}(/[0-9]{4})?$' then
    perform app.save_problem('year_code_invalid');
  end if;
  v_starts := app.fees_date(p_payload, 'starts_on');
  v_ends := app.fees_date(p_payload, 'ends_on');
  if v_ends <= v_starts then
    perform app.save_problem('year_dates_invalid');
  end if;

  v_org := app.fees_organization();
  if v_org is null then
    perform app.save_problem('organization_missing');
  end if;

  if v_id is null then
    insert into membership_years (organization_id, code, starts_on, ends_on, is_current, notes, created_by)
    values (v_org, v_code, v_starts, v_ends, v_current, nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), app.current_user_id())
    on conflict (organization_id, code) do update
      set starts_on = excluded.starts_on, ends_on = excluded.ends_on, notes = excluded.notes
    returning * into v_row;
  else
    update membership_years set
      code = v_code, starts_on = v_starts, ends_on = v_ends,
      notes = nullif(btrim(coalesce(p_payload ->> 'notes', '')), '')
    where id = v_id
    returning * into v_row;
    if not found then perform app.save_problem('year_not_found'); end if;
  end if;

  if v_current then
    update membership_years set is_current = (id = v_row.id)
     where organization_id = v_row.organization_id;
  end if;

  perform app.audit_write('finance.year_saved', 'membership_years', v_row.id, case when v_id is null then 'create' else 'update' end,
    'success', jsonb_build_object('code', v_row.code, 'is_current', v_current), 'internal');
  return v_row.id;
end $$;

revoke all on function app.fees_year_save(jsonb) from public;
grant execute on function app.fees_year_save(jsonb) to authenticated;

-- ---------------------------------------------------------------- the plans

/**
 * Creates or updates a subscription plan. The amount arrives in piastres as an integer string: a screen that sends
 * "1250.5" is refused rather than rounded, because half a piastre is not a thing anybody paid.
 */
create or replace function app.fees_plan_save(p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app
as $$
declare
  v_id uuid := nullif(btrim(coalesce(p_payload ->> 'id', '')), '')::uuid;
  v_year uuid := nullif(btrim(coalesce(p_payload ->> 'membership_year_id', '')), '')::uuid;
  v_code text := nullif(btrim(coalesce(p_payload ->> 'code', '')), '');
  v_name text := nullif(btrim(coalesce(p_payload ->> 'name_ar', '')), '');
  v_name_en text := nullif(btrim(coalesce(p_payload ->> 'name_en', '')), '');
  v_stage uuid := nullif(btrim(coalesce(p_payload ->> 'stage_id', '')), '')::uuid;
  v_amount bigint;
  v_instalments integer;
  v_due date;
  v_active boolean := coalesce((p_payload ->> 'is_active')::boolean, true);
  v_row subscription_plans%rowtype;
  v_org uuid;
begin
  if not (app.is_admin() or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to define a subscription plan' using errcode = '42501';
  end if;

  if v_year is null then perform app.save_problem('year_required'); end if;
  if not exists (select 1 from membership_years y where y.id = v_year) then perform app.save_problem('year_not_found'); end if;
  if v_code is null or v_code !~ '^[A-Za-z0-9_-]{2,32}$' then perform app.save_problem('plan_code_invalid'); end if;
  if v_name is null then perform app.save_problem('plan_name_required'); end if;

  begin
    v_amount := btrim(coalesce(p_payload ->> 'amount_minor', ''))::bigint;
  exception when others then
    perform app.save_problem('amount_invalid');
  end;
  if v_amount is null or v_amount < 0 then perform app.save_problem('amount_invalid'); end if;
  if v_amount > 100000000 then perform app.save_problem('amount_too_large'); end if;

  v_instalments := coalesce(nullif(btrim(coalesce(p_payload ->> 'instalments_allowed', '')), '')::int, 1);
  if v_instalments < 1 or v_instalments > 12 then perform app.save_problem('instalments_invalid'); end if;
  v_due := app.fees_date(p_payload, 'due_on');

  if v_stage is not null and not exists (select 1 from scout_stages s where s.id = v_stage) then
    perform app.save_problem('stage_not_found');
  end if;

  v_org := app.fees_organization();

  if v_id is null then
    insert into subscription_plans (organization_id, membership_year_id, code, name_ar, name_en, stage_id,
      list_amount_minor, instalments_allowed, due_on, notes, is_active, created_by)
    values (v_org, v_year, v_code, v_name, v_name_en, v_stage, v_amount, v_instalments, v_due,
      nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), v_active, app.current_user_id())
    returning * into v_row;
  else
    update subscription_plans set
      membership_year_id = v_year, code = v_code, name_ar = v_name, name_en = v_name_en, stage_id = v_stage,
      list_amount_minor = v_amount, instalments_allowed = v_instalments, due_on = v_due,
      notes = nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), is_active = v_active
    where id = v_id
    returning * into v_row;
    if not found then perform app.save_problem('plan_not_found'); end if;
  end if;

  perform app.audit_write('finance.plan_saved', 'subscription_plans', v_row.id, case when v_id is null then 'create' else 'update' end,
    'success', jsonb_build_object('code', v_row.code, 'year', v_year, 'amount_minor', v_amount), 'internal');
  return v_row.id;
exception when unique_violation then
  perform app.save_problem('plan_code_taken', jsonb_build_object('code', v_code));
end $$;

revoke all on function app.fees_plan_save(jsonb) from public;
grant execute on function app.fees_plan_save(jsonb) to authenticated;

-- ---------------------------------------------------------------- the member's subscription

/**
 * Puts a member on a plan for a year, or changes the agreed amount.
 *
 * The plan price is snapshotted here, so a later price change never rewrites an amount somebody already agreed to. A
 * discount needs a reason and the `finance.approve` permission: the person who grants a reduction is not the person who
 * typed it, unless they hold both.
 *
 * Once an invoice exists for the subscription, the amount is frozen — changing it would leave an invoice that asks for
 * a number nobody agreed to. The way to change an invoiced amount is a credit note (app.fees_credit_add).
 */
create or replace function app.fees_subscription_save(p_member uuid, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app
as $$
declare
  v_year uuid := nullif(btrim(coalesce(p_payload ->> 'membership_year_id', '')), '')::uuid;
  v_plan uuid := nullif(btrim(coalesce(p_payload ->> 'plan_id', '')), '')::uuid;
  v_discount bigint := coalesce(nullif(btrim(coalesce(p_payload ->> 'discount_minor', '')), '')::bigint, 0);
  v_reason text := nullif(btrim(coalesce(p_payload ->> 'discount_reason', '')), '');
  v_state app.subscription_state := coalesce(nullif(btrim(coalesce(p_payload ->> 'state', '')), '')::app.subscription_state, 'active');
  v_member members%rowtype;
  v_plan_row subscription_plans%rowtype;
  v_row member_subscriptions%rowtype;
  v_existing member_subscriptions%rowtype;
  v_amount bigint;
begin
  if not (app.is_admin() or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to set a member subscription' using errcode = '42501';
  end if;

  select * into v_member from members where id = p_member;
  if not found then perform app.save_problem('member_not_found'); end if;
  if v_year is null then perform app.save_problem('year_required'); end if;
  if v_plan is null then perform app.save_problem('plan_required'); end if;

  select * into v_plan_row from subscription_plans where id = v_plan;
  if not found then perform app.save_problem('plan_not_found'); end if;
  if v_plan_row.membership_year_id <> v_year then perform app.save_problem('plan_other_year'); end if;
  if not v_plan_row.is_active then perform app.save_problem('plan_inactive'); end if;

  if v_discount < 0 then perform app.save_problem('discount_invalid'); end if;
  if v_discount > v_plan_row.list_amount_minor then perform app.save_problem('discount_too_large'); end if;
  if v_discount > 0 then
    if v_reason is null then perform app.save_problem('discount_reason_required'); end if;
    if not (app.is_admin() or app.has_permission('finance.approve', null)) then
      perform app.save_problem('discount_needs_approval');
    end if;
  end if;

  v_amount := v_plan_row.list_amount_minor - v_discount;

  select * into v_existing from member_subscriptions
   where member_id = p_member and membership_year_id = v_year for update;

  if found then
    if exists (select 1 from invoices i where i.subscription_id = v_existing.id and i.state <> 'void') then
      if v_existing.amount_minor <> v_amount or v_existing.plan_id <> v_plan then
        perform app.save_problem('subscription_invoiced');
      end if;
    end if;
    update member_subscriptions set
      plan_id = v_plan, unit_id = v_member.unit_id,
      list_amount_minor = v_plan_row.list_amount_minor, discount_minor = v_discount, amount_minor = v_amount,
      discount_reason = case when v_discount > 0 then v_reason else null end,
      approved_by = case when v_discount > 0 then app.current_user_id() else null end,
      state = v_state
    where id = v_existing.id
    returning * into v_row;
  else
    insert into member_subscriptions (member_id, membership_year_id, plan_id, unit_id, list_amount_minor,
      discount_minor, amount_minor, discount_reason, approved_by, state, created_by)
    values (p_member, v_year, v_plan, v_member.unit_id, v_plan_row.list_amount_minor, v_discount, v_amount,
      case when v_discount > 0 then v_reason else null end,
      case when v_discount > 0 then app.current_user_id() else null end,
      v_state, app.current_user_id())
    returning * into v_row;
  end if;

  perform app.audit_write('finance.subscription_saved', 'member_subscriptions', v_row.id,
    case when v_existing.id is null then 'create' else 'update' end, 'success',
    jsonb_build_object('member_id', p_member, 'year', v_year, 'plan', v_plan,
      'amount_minor', v_amount, 'discount_minor', v_discount), 'internal');
  return v_row.id;
end $$;

revoke all on function app.fees_subscription_save(uuid, jsonb) from public;
grant execute on function app.fees_subscription_save(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- the invoice

/**
 * Issues the invoice for a subscription. Idempotent: a subscription that already has a live invoice returns that one,
 * so a double click or a retried request cannot charge a member twice.
 */
create or replace function app.fees_invoice_issue(p_subscription uuid)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app
as $$
declare
  v_sub member_subscriptions%rowtype;
  v_plan subscription_plans%rowtype;
  v_member members%rowtype;
  v_existing uuid;
  v_id uuid;
  v_serial integer;
begin
  if not (app.is_admin() or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to issue an invoice' using errcode = '42501';
  end if;

  select * into v_sub from member_subscriptions where id = p_subscription;
  if not found then perform app.save_problem('subscription_not_found'); end if;
  if v_sub.state <> 'active' then perform app.save_problem('subscription_not_active'); end if;

  select id into v_existing from invoices where subscription_id = v_sub.id and state <> 'void' limit 1;
  if v_existing is not null then return v_existing; end if;

  select * into v_plan from subscription_plans where id = v_sub.plan_id;
  select * into v_member from members where id = v_sub.member_id;

  v_serial := app.fees_take_serial('invoice', v_sub.membership_year_id);

  insert into invoices (organization_id, membership_year_id, member_id, subscription_id, serial, kind,
    total_minor, due_on, state, created_by)
  values (v_plan.organization_id, v_sub.membership_year_id, v_sub.member_id, v_sub.id, v_serial, 'subscription',
    v_sub.amount_minor, v_plan.due_on, 'issued', app.current_user_id())
  returning id into v_id;

  insert into invoice_lines (invoice_id, position, description_ar, amount_minor)
  values (v_id, 1, v_plan.name_ar, v_sub.list_amount_minor);

  if v_sub.discount_minor > 0 then
    insert into invoice_lines (invoice_id, position, description_ar, amount_minor, discount_reason, approved_by)
    values (v_id, 2, 'خصم', -v_sub.discount_minor, v_sub.discount_reason, v_sub.approved_by);
  end if;

  perform app.audit_write('finance.invoice_issued', 'invoices', v_id, 'create', 'success',
    jsonb_build_object('member_id', v_sub.member_id, 'year', v_sub.membership_year_id,
      'serial', v_serial, 'total_minor', v_sub.amount_minor), 'internal');
  return v_id;
end $$;

revoke all on function app.fees_invoice_issue(uuid) from public;
grant execute on function app.fees_invoice_issue(uuid) to authenticated;

/**
 * Voids an invoice. The row stays, its serial stays, and the numbering keeps no hole. An invoice with money against it
 * is refused: the payments have to be reversed first, so the ledger and the invoice never disagree about what happened.
 */
create or replace function app.fees_invoice_void(p_invoice uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, app
as $$
declare
  v_row invoices%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not (app.is_admin() or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to void an invoice' using errcode = '42501';
  end if;

  select * into v_row from invoices where id = p_invoice for update;
  if not found then perform app.save_problem('invoice_not_found'); end if;
  if v_row.state = 'void' then perform app.save_problem('invoice_already_void'); end if;
  if v_reason is null then perform app.save_problem('void_reason_required'); end if;
  if exists (select 1 from payments p where p.invoice_id = p_invoice and p.reversed_at is null) then
    perform app.save_problem('invoice_has_payments');
  end if;

  update invoices set state = 'void', void_reason = v_reason, voided_by = app.current_user_id(), voided_at = now()
   where id = p_invoice;

  perform app.audit_write('finance.invoice_voided', 'invoices', p_invoice, 'update', 'success',
    jsonb_build_object('member_id', v_row.member_id, 'serial', v_row.serial, 'reason', v_reason), 'internal');
  return jsonb_build_object('invoice_id', p_invoice, 'state', 'void');
end $$;

revoke all on function app.fees_invoice_void(uuid, text) from public;
grant execute on function app.fees_invoice_void(uuid, text) to authenticated;

/**
 * An explicit credit note. This is the only way an invoice may ask for less than it asked for, and the only way a
 * payment may exceed the original total (REQUIREMENTS.md §M13). It needs `finance.approve`, not `finance.update`.
 */
create or replace function app.fees_credit_add(p_invoice uuid, p_amount bigint, p_reason text)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public, app
as $$
declare
  v_row invoices%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_balance bigint;
  v_id uuid;
begin
  if not (app.is_admin() or app.has_permission('finance.approve', null)) then
    raise exception 'not allowed to credit an invoice' using errcode = '42501';
  end if;

  select * into v_row from invoices where id = p_invoice for update;
  if not found then perform app.save_problem('invoice_not_found'); end if;
  if v_row.state = 'void' then perform app.save_problem('invoice_already_void'); end if;
  if p_amount is null or p_amount <= 0 then perform app.save_problem('amount_invalid'); end if;
  if v_reason is null then perform app.save_problem('credit_reason_required'); end if;

  v_balance := app.fees_invoice_balance(p_invoice);
  if p_amount > v_balance then perform app.save_problem('credit_over_balance'); end if;

  insert into invoice_credits (invoice_id, amount_minor, reason, approved_by, created_by)
  values (p_invoice, p_amount, v_reason, app.current_user_id(), app.current_user_id())
  returning id into v_id;

  update invoices set state = (case when app.fees_invoice_balance(p_invoice) = 0 then 'paid' else state end)::app.invoice_state
   where id = p_invoice;

  perform app.audit_write('finance.invoice_credited', 'invoices', p_invoice, 'update', 'success',
    jsonb_build_object('amount_minor', p_amount, 'reason', v_reason), 'internal');
  return v_id;
end $$;

revoke all on function app.fees_credit_add(uuid, bigint, text) from public;
grant execute on function app.fees_credit_add(uuid, bigint, text) to authenticated;

-- ---------------------------------------------------------------- the money that arrives

/**
 * Records a payment against an invoice and issues its receipt in the same transaction.
 *
 * The amount is refused when it is larger than what the invoice still asks for: the balance, not the total, is the
 * limit — so the second instalment of a partly paid invoice is accepted and a payment that overshoots is not. A receipt
 * serial is taken under lock, which is what keeps the numbering gapless per year.
 */
create or replace function app.fees_payment_record(p_invoice uuid, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, app
as $$
declare
  v_invoice invoices%rowtype;
  v_amount bigint;
  v_method app.payment_method;
  v_method_text text := lower(btrim(coalesce(p_payload ->> 'method', '')));
  v_reference text := nullif(btrim(coalesce(p_payload ->> 'reference', '')), '');
  v_received date;
  v_balance bigint;
  v_payment uuid;
  v_receipt uuid;
  v_serial integer;
  v_after bigint;
begin
  if not (app.is_admin() or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to record a payment' using errcode = '42501';
  end if;

  select * into v_invoice from invoices where id = p_invoice for update;
  if not found then perform app.save_problem('invoice_not_found'); end if;
  if v_invoice.state = 'void' then perform app.save_problem('invoice_already_void'); end if;

  begin
    v_amount := btrim(coalesce(p_payload ->> 'amount_minor', ''))::bigint;
  exception when others then
    perform app.save_problem('amount_invalid');
  end;
  if v_amount is null or v_amount <= 0 then perform app.save_problem('amount_invalid'); end if;

  if v_method_text = '' then perform app.save_problem('method_required'); end if;
  begin
    v_method := v_method_text::app.payment_method;
  exception when others then
    perform app.save_problem('method_unknown', jsonb_build_object('method', v_method_text));
  end;

  v_received := coalesce(app.fees_date(p_payload, 'received_on', false), app.cairo_today());
  if v_received > app.cairo_today() then
    perform app.save_problem('date_in_future', jsonb_build_object('date', to_char(v_received, 'YYYY-MM-DD')));
  end if;

  v_balance := app.fees_invoice_balance(p_invoice);
  if v_balance = 0 then perform app.save_problem('invoice_settled'); end if;
  if v_amount > v_balance then
    perform app.save_problem('payment_over_balance', jsonb_build_object(
      'balance', v_balance::text, 'requested', v_amount::text));
  end if;

  insert into payments (organization_id, invoice_id, membership_year_id, amount_minor, method, reference,
    received_on, received_by, recorded_by)
  values (v_invoice.organization_id, p_invoice, v_invoice.membership_year_id, v_amount, v_method, v_reference,
    v_received, app.current_user_id(), app.current_user_id())
  returning id into v_payment;

  v_serial := app.fees_take_serial('receipt', v_invoice.membership_year_id);
  insert into receipts (payment_id, membership_year_id, serial, issued_by)
  values (v_payment, v_invoice.membership_year_id, v_serial, app.current_user_id())
  returning id into v_receipt;

  v_after := app.fees_invoice_balance(p_invoice);
  -- The cast is not decoration: a CASE over literals is text, and the column is app.invoice_state.
  update invoices set state = (case when v_after = 0 then 'paid' else 'partly_paid' end)::app.invoice_state
   where id = p_invoice;

  perform app.audit_write('finance.payment_recorded', 'payments', v_payment, 'create', 'success',
    jsonb_build_object('invoice_id', p_invoice, 'member_id', v_invoice.member_id, 'amount_minor', v_amount,
      'method', v_method::text, 'receipt_serial', v_serial, 'balance_after_minor', v_after), 'internal');

  return jsonb_build_object('payment_id', v_payment, 'receipt_id', v_receipt, 'receipt_serial', v_serial,
    'balance_after_minor', v_after);
end $$;

revoke all on function app.fees_payment_record(uuid, jsonb) from public;
grant execute on function app.fees_payment_record(uuid, jsonb) to authenticated;

/**
 * Reverses a payment. The row stays, the receipt stays, and the invoice goes back to what it owed.
 *
 * A reversal is a decision, not a correction of a typo, so it asks `finance.approve` — the same permission that decides
 * a discount. Deleting the row is impossible: there is no delete policy and no delete function.
 */
create or replace function app.fees_payment_reverse(p_payment uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, app
as $$
declare
  v_row payments%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_after bigint;
begin
  if not (app.is_admin() or app.has_permission('finance.approve', null)) then
    raise exception 'not allowed to reverse a payment' using errcode = '42501';
  end if;

  select * into v_row from payments where id = p_payment for update;
  if not found then perform app.save_problem('payment_not_found'); end if;
  if v_row.reversed_at is not null then perform app.save_problem('payment_already_reversed'); end if;
  if v_reason is null then perform app.save_problem('reversal_reason_required'); end if;

  update payments set reversed_at = now(), reversed_by = app.current_user_id(), reversal_reason = v_reason
   where id = p_payment;

  v_after := app.fees_invoice_balance(v_row.invoice_id);
  update invoices set state = (case
      when state = 'void' then 'void'
      when v_after = 0 then 'paid'
      when v_after < total_minor then 'partly_paid'
      else 'issued' end)::app.invoice_state
   where id = v_row.invoice_id;

  perform app.audit_write('finance.payment_reversed', 'payments', p_payment, 'update', 'success',
    jsonb_build_object('invoice_id', v_row.invoice_id, 'amount_minor', v_row.amount_minor, 'reason', v_reason,
      'balance_after_minor', v_after), 'internal');

  return jsonb_build_object('payment_id', p_payment, 'balance_after_minor', v_after);
end $$;

revoke all on function app.fees_payment_reverse(uuid, text) from public;
grant execute on function app.fees_payment_reverse(uuid, text) to authenticated;

-- ---------------------------------------------------------------- reading: the years

create or replace function app.fees_years()
returns table (year_id uuid, code text, starts_on date, ends_on date, is_current boolean,
               plans integer, subscribed integer, due_minor bigint, collected_minor bigint)
language plpgsql stable security definer set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)
          or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to read the membership years' using errcode = '42501';
  end if;

  return query
  select y.id, y.code, y.starts_on, y.ends_on, y.is_current,
         (select count(*)::int from subscription_plans p where p.membership_year_id = y.id and p.archived_at is null),
         (select count(*)::int from member_subscriptions s where s.membership_year_id = y.id and s.state = 'active'),
         coalesce((select sum(i.total_minor) - coalesce((select sum(c.amount_minor) from invoice_credits c
                                                          join invoices ci on ci.id = c.invoice_id
                                                         where ci.membership_year_id = y.id), 0)
                     from invoices i where i.membership_year_id = y.id and i.state <> 'void'), 0)::bigint,
         coalesce((select sum(p.amount_minor) from payments p
                    where p.membership_year_id = y.id and p.reversed_at is null), 0)::bigint
    from membership_years y
   order by y.starts_on desc;
end $$;

revoke all on function app.fees_years() from public;
grant execute on function app.fees_years() to authenticated;

-- ---------------------------------------------------------------- reading: the plans of a year

create or replace function app.fees_plans(p_year uuid)
returns table (plan_id uuid, code text, name_ar text, name_en text, stage_id uuid, stage_name_ar text,
               amount_minor bigint, instalments_allowed smallint, due_on date, is_active boolean, notes text,
               subscribers integer, invoiced_minor bigint, collected_minor bigint)
language plpgsql stable security definer set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)
          or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to read the subscription plans' using errcode = '42501';
  end if;

  return query
  select p.id, p.code, p.name_ar, p.name_en, p.stage_id, s.name_ar,
         p.list_amount_minor, p.instalments_allowed, p.due_on, p.is_active, p.notes,
         (select count(*)::int from member_subscriptions ms where ms.plan_id = p.id and ms.state = 'active'),
         coalesce((select sum(i.total_minor) from invoices i join member_subscriptions ms2 on ms2.id = i.subscription_id
                    where ms2.plan_id = p.id and i.state <> 'void'), 0)::bigint,
         coalesce((select sum(pay.amount_minor) from payments pay
                     join invoices i2 on i2.id = pay.invoice_id
                     join member_subscriptions ms3 on ms3.id = i2.subscription_id
                    where ms3.plan_id = p.id and pay.reversed_at is null), 0)::bigint
    from subscription_plans p
    left join scout_stages s on s.id = p.stage_id
   where p.membership_year_id = p_year
     and p.archived_at is null
   order by p.is_active desc, p.list_amount_minor, p.name_ar;
end $$;

revoke all on function app.fees_plans(uuid) from public;
grant execute on function app.fees_plans(uuid) to authenticated;

-- ---------------------------------------------------------------- reading: members to subscribe

/**
 * The member picker: every active member of the year, with what they already owe, so the screen can show "already on a
 * plan" instead of offering to create a second subscription the unique constraint would refuse.
 */
create or replace function app.fees_members(p_year uuid, p_search text default null, p_limit integer default 200)
returns table (member_id uuid, scout_code text, member_name text, unit_id uuid, unit_name_ar text,
               stage_name_ar text, subscription_id uuid, plan_name text, amount_minor bigint,
               invoiced boolean, paid_minor bigint)
language plpgsql stable security definer set search_path = pg_catalog, public, app
as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)
          or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to read the member fees' using errcode = '42501';
  end if;

  return query
  select m.id, m.scout_code, (m.first_name_ar || ' ' || m.last_name_ar)::text, m.unit_id, u.name_ar, st.name_ar,
         ms.id, pl.name_ar, ms.amount_minor,
         exists (select 1 from invoices i where i.subscription_id = ms.id and i.state <> 'void'),
         coalesce((select sum(p.amount_minor) from payments p join invoices i2 on i2.id = p.invoice_id
                    where i2.subscription_id = ms.id and p.reversed_at is null), 0)::bigint
    from members m
    left join units u on u.id = m.unit_id
    left join scout_stages st on st.id = m.stage_id
    left join member_subscriptions ms on ms.member_id = m.id and ms.membership_year_id = p_year
    left join subscription_plans pl on pl.id = ms.plan_id
   where m.status = 'active'
     and (v_search is null or m.scout_code ilike '%' || v_search || '%'
          or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || v_search || '%')
   order by (ms.id is null) desc, m.first_name_ar, m.last_name_ar
   limit greatest(coalesce(p_limit, 200), 1);
end $$;

revoke all on function app.fees_members(uuid, text, integer) from public;
grant execute on function app.fees_members(uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------- reading: the invoices of a year

create or replace function app.fees_invoices(p_year uuid, p_state text default null, p_limit integer default 200)
returns table (invoice_id uuid, serial integer, number text, member_id uuid, scout_code text, member_name text,
               kind text, total_minor bigint, credits_minor bigint, paid_minor bigint, balance_minor bigint,
               state text, issued_on date, due_on date)
language plpgsql stable security definer set search_path = pg_catalog, public, app
as $$
declare
  v_state app.invoice_state;
  v_year_code text;
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)
          or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to read the invoices' using errcode = '42501';
  end if;

  if nullif(btrim(coalesce(p_state, '')), '') is not null then
    begin
      v_state := lower(btrim(p_state))::app.invoice_state;
    exception when others then
      perform app.save_problem('state_unknown', jsonb_build_object('state', lower(btrim(p_state))));
    end;
  end if;

  select y.code into v_year_code from membership_years y where y.id = p_year;

  return query
  select i.id, i.serial, coalesce(v_year_code, '') || '-' || lpad(i.serial::text, 4, '0'),
         i.member_id, m.scout_code, (m.first_name_ar || ' ' || m.last_name_ar)::text,
         i.kind::text, i.total_minor,
         coalesce((select sum(c.amount_minor) from invoice_credits c where c.invoice_id = i.id), 0)::bigint,
         coalesce((select sum(p.amount_minor) from payments p where p.invoice_id = i.id and p.reversed_at is null), 0)::bigint,
         app.fees_invoice_balance(i.id),
         i.state::text, i.issued_on, i.due_on
    from invoices i
    join members m on m.id = i.member_id
   where i.membership_year_id = p_year
     and (v_state is null or i.state = v_state)
   order by i.state = 'void', i.serial desc
   limit greatest(coalesce(p_limit, 200), 1);
end $$;

revoke all on function app.fees_invoices(uuid, text, integer) from public;
grant execute on function app.fees_invoices(uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------- reading: one invoice, whole

/**
 * One invoice with everything that belongs to it: its lines, its payments with their receipt numbers, its credit notes,
 * and the three questions the screen must not answer for itself — may I take a payment, reverse one, or credit it.
 */
create or replace function app.fees_invoice(p_invoice uuid)
returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, app
as $$
declare
  v_row invoices%rowtype;
  v_member members%rowtype;
  v_year membership_years%rowtype;
  v_can_write boolean;
  v_can_approve boolean;
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)
          or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to read this invoice' using errcode = '42501';
  end if;

  select * into v_row from invoices where id = p_invoice;
  if not found then perform app.save_problem('invoice_not_found'); end if;
  select * into v_member from members where id = v_row.member_id;
  select * into v_year from membership_years where id = v_row.membership_year_id;

  v_can_write := app.is_admin() or app.has_permission('finance.create', null) or app.has_permission('finance.update', null);
  v_can_approve := app.is_admin() or app.has_permission('finance.approve', null);

  return jsonb_build_object(
    'invoice', jsonb_build_object(
      'id', v_row.id,
      'serial', v_row.serial,
      'number', coalesce(v_year.code, '') || '-' || lpad(v_row.serial::text, 4, '0'),
      'kind', v_row.kind::text,
      'state', v_row.state::text,
      'total_minor', v_row.total_minor,
      'balance_minor', app.fees_invoice_balance(v_row.id),
      'issued_on', to_char(v_row.issued_on, 'YYYY-MM-DD'),
      'due_on', to_char(v_row.due_on, 'YYYY-MM-DD'),
      'void_reason', v_row.void_reason,
      'member_id', v_member.id,
      'scout_code', v_member.scout_code,
      'member_name', v_member.first_name_ar || ' ' || v_member.last_name_ar,
      'year_code', v_year.code),
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'description', l.description_ar, 'amount_minor', l.amount_minor, 'reason', l.discount_reason)
        order by l.position) from invoice_lines l where l.invoice_id = v_row.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'amount_minor', p.amount_minor, 'method', p.method::text, 'reference', p.reference,
        'received_on', to_char(p.received_on, 'YYYY-MM-DD'), 'reversed', p.reversed_at is not null,
        'reversal_reason', p.reversal_reason, 'receipt_serial', r.serial)
        order by p.recorded_at) from payments p
        left join receipts r on r.payment_id = p.id
        where p.invoice_id = v_row.id), '[]'::jsonb),
    'credits', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'amount_minor', c.amount_minor, 'reason', c.reason,
        'at', to_char(c.created_at at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI'))
        order by c.created_at) from invoice_credits c where c.invoice_id = v_row.id), '[]'::jsonb),
    'can', jsonb_build_object(
      'pay', v_can_write and v_row.state <> 'void' and app.fees_invoice_balance(v_row.id) > 0,
      'reverse', v_can_approve,
      'credit', v_can_approve and v_row.state <> 'void' and app.fees_invoice_balance(v_row.id) > 0,
      'void', v_can_write and v_row.state <> 'void'
                and not exists (select 1 from payments p where p.invoice_id = v_row.id and p.reversed_at is null)));
end $$;

revoke all on function app.fees_invoice(uuid) from public;
grant execute on function app.fees_invoice(uuid) to authenticated;

-- ---------------------------------------------------------------- reading: arrears

/**
 * What is still owed, member by member: asked (total minus credits), paid, and the difference.
 *
 * Only members with something left to pay appear — a list of everybody with zeroes at the bottom is a list nobody
 * reads. `oldest_due` is the earliest unpaid due date, so a row can say how late it is without a second query.
 */
create or replace function app.fees_arrears(p_year uuid)
returns table (member_id uuid, scout_code text, member_name text, stage_name_ar text, unit_name_ar text,
               due_minor bigint, paid_minor bigint, balance_minor bigint, oldest_due date, days_late integer)
language plpgsql stable security definer set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)
          or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to read the arrears' using errcode = '42501';
  end if;

  return query
  with per_invoice as (
    select i.member_id,
           sum(i.total_minor
               - coalesce((select sum(c.amount_minor) from invoice_credits c where c.invoice_id = i.id), 0)) as due,
           sum(coalesce((select sum(p.amount_minor) from payments p
                          where p.invoice_id = i.id and p.reversed_at is null), 0)) as paid,
           min(i.due_on) filter (where app.fees_invoice_balance(i.id) > 0) as oldest_due
      from invoices i
     where i.membership_year_id = p_year and i.state <> 'void'
     group by i.member_id
  )
  select m.id, m.scout_code, (m.first_name_ar || ' ' || m.last_name_ar)::text, st.name_ar, u.name_ar,
         pi.due::bigint, pi.paid::bigint, (pi.due - pi.paid)::bigint, pi.oldest_due,
         case when pi.oldest_due is null then 0
              else greatest(app.cairo_today() - pi.oldest_due, 0) end
    from per_invoice pi
    join members m on m.id = pi.member_id
    left join units u on u.id = m.unit_id
    left join scout_stages st on st.id = m.stage_id
   where pi.due - pi.paid > 0
   order by (pi.due - pi.paid) desc, pi.oldest_due;
end $$;

revoke all on function app.fees_arrears(uuid) from public;
grant execute on function app.fees_arrears(uuid) to authenticated;

/** The same number, grouped by stage: what the leadership looks at before it looks at names. */
create or replace function app.fees_arrears_by_stage(p_year uuid)
returns table (stage_name_ar text, members integer, due_minor bigint, paid_minor bigint, balance_minor bigint,
               overdue_members integer)
language plpgsql stable security definer set search_path = pg_catalog, public, app
as $$
begin
  if not (app.is_admin() or app.has_permission('finance.view', null)
          or app.has_permission('finance.create', null) or app.has_permission('finance.update', null)) then
    raise exception 'not allowed to read the arrears' using errcode = '42501';
  end if;

  return query
  select coalesce(a.stage_name_ar, '—'),
         count(*)::int,
         sum(a.due_minor)::bigint,
         sum(a.paid_minor)::bigint,
         sum(a.balance_minor)::bigint,
         count(*) filter (where a.days_late > 0)::int
    from app.fees_arrears(p_year) a
   group by a.stage_name_ar
   order by sum(a.balance_minor) desc;
end $$;

revoke all on function app.fees_arrears_by_stage(uuid) from public;
grant execute on function app.fees_arrears_by_stage(uuid) to authenticated;

-- ---------------------------------------------------------------- what the browser calls
-- Invoker rights, so row level security still decides what is visible; the permission check inside each function is the
-- authorization, and these wrappers add no second answer.

create or replace function public.fees_year_save(p_payload jsonb)
returns uuid language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.fees_year_save(p_payload) $$;

create or replace function public.fees_plan_save(p_payload jsonb)
returns uuid language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.fees_plan_save(p_payload) $$;

create or replace function public.fees_subscription_save(p_member uuid, p_payload jsonb)
returns uuid language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.fees_subscription_save(p_member, p_payload) $$;

create or replace function public.fees_invoice_issue(p_subscription uuid)
returns uuid language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.fees_invoice_issue(p_subscription) $$;

create or replace function public.fees_invoice_void(p_invoice uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.fees_invoice_void(p_invoice, p_reason) $$;

create or replace function public.fees_credit_add(p_invoice uuid, p_amount bigint, p_reason text)
returns uuid language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.fees_credit_add(p_invoice, p_amount, p_reason) $$;

create or replace function public.fees_payment_record(p_invoice uuid, p_payload jsonb)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.fees_payment_record(p_invoice, p_payload) $$;

create or replace function public.fees_payment_reverse(p_payment uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.fees_payment_reverse(p_payment, p_reason) $$;

create or replace function public.fees_years()
returns table (year_id uuid, code text, starts_on date, ends_on date, is_current boolean,
               plans integer, subscribed integer, due_minor bigint, collected_minor bigint)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.fees_years() $$;

create or replace function public.fees_plans(p_year uuid)
returns table (plan_id uuid, code text, name_ar text, name_en text, stage_id uuid, stage_name_ar text,
               amount_minor bigint, instalments_allowed smallint, due_on date, is_active boolean, notes text,
               subscribers integer, invoiced_minor bigint, collected_minor bigint)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.fees_plans(p_year) $$;

create or replace function public.fees_members(p_year uuid, p_search text default null, p_limit integer default 200)
returns table (member_id uuid, scout_code text, member_name text, unit_id uuid, unit_name_ar text,
               stage_name_ar text, subscription_id uuid, plan_name text, amount_minor bigint,
               invoiced boolean, paid_minor bigint)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.fees_members(p_year, p_search, p_limit) $$;

create or replace function public.fees_invoices(p_year uuid, p_state text default null, p_limit integer default 200)
returns table (invoice_id uuid, serial integer, number text, member_id uuid, scout_code text, member_name text,
               kind text, total_minor bigint, credits_minor bigint, paid_minor bigint, balance_minor bigint,
               state text, issued_on date, due_on date)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.fees_invoices(p_year, p_state, p_limit) $$;

create or replace function public.fees_invoice(p_invoice uuid)
returns jsonb language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select app.fees_invoice(p_invoice) $$;

create or replace function public.fees_arrears(p_year uuid)
returns table (member_id uuid, scout_code text, member_name text, stage_name_ar text, unit_name_ar text,
               due_minor bigint, paid_minor bigint, balance_minor bigint, oldest_due date, days_late integer)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.fees_arrears(p_year) $$;

create or replace function public.fees_arrears_by_stage(p_year uuid)
returns table (stage_name_ar text, members integer, due_minor bigint, paid_minor bigint, balance_minor bigint,
               overdue_members integer)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.fees_arrears_by_stage(p_year) $$;

-- The default EXECUTE grant on a new function is to PUBLIC, which would let an anonymous visitor call it. Each one is
-- revoked from public and anon and granted to authenticated only (the pattern 0062 set).
do $$
declare
  v_sig text;
begin
  foreach v_sig in array array[
    'public.fees_year_save(jsonb)',
    'public.fees_plan_save(jsonb)',
    'public.fees_subscription_save(uuid, jsonb)',
    'public.fees_invoice_issue(uuid)',
    'public.fees_invoice_void(uuid, text)',
    'public.fees_credit_add(uuid, bigint, text)',
    'public.fees_payment_record(uuid, jsonb)',
    'public.fees_payment_reverse(uuid, text)',
    'public.fees_years()',
    'public.fees_plans(uuid)',
    'public.fees_members(uuid, text, integer)',
    'public.fees_invoices(uuid, text, integer)',
    'public.fees_invoice(uuid)',
    'public.fees_arrears(uuid)',
    'public.fees_arrears_by_stage(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', v_sig);
    execute format('grant execute on function %s to authenticated', v_sig);
  end loop;
end $$;
