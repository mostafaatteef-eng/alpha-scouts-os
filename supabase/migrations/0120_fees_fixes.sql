-- 0120_fees_fixes.sql — two corrections to M13, both found after 0096–0099 were applied to production.
--
-- 0096–0099 are applied and are therefore never edited again (AGENTS.md §10: the hash of an applied migration is its
-- identity). Both changes are `create or replace function`, so this file touches no table, no column, no policy and no
-- grant, and applying it twice is a no-op.

-- ---------------------------------------------------------------- 1. arrears keep the stage they were charged under
--
-- `member_subscriptions.unit_id` was written at assignment time for exactly this reason — the same discipline 0062
-- applies to service hours: a per-stage total computed from the member's *current* stage moves last year's debt to
-- another stage the day the member is promoted, and the arrears report then tells the owner that a Cub is behind when
-- the Cub has become a Scout. The column existed and nothing read it, which is the defect: a stored fact nobody uses is
-- a fact that will be wrong by the time somebody does.
--
-- The snapshot is preferred and the member's current unit is the fallback, so a member with no subscription in this
-- year (an activity fee, say) still reports under the unit they are in today.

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
    -- The subscription of this year is the one that carries the stage the money was charged under.
    left join member_subscriptions ms
      on ms.member_id = pi.member_id and ms.membership_year_id = p_year
    left join units u on u.id = coalesce(ms.unit_id, m.unit_id)
    left join scout_stages st on st.id = coalesce(u.stage_id, m.stage_id)
   where pi.due - pi.paid > 0
   order by (pi.due - pi.paid) desc, pi.oldest_due;
end $$;

revoke all on function app.fees_arrears(uuid) from public;
grant execute on function app.fees_arrears(uuid) to authenticated;

-- ---------------------------------------------------------------- 2. a plan that has subscribers stays in its year
--
-- Moving a plan to another membership year would leave its subscriptions pointing at a plan in a year they do not
-- belong to, and the invoice would take that plan's due date — an invoice dated by the wrong year is worse than a
-- refused save. The refusal is a code (`plan_year_locked`) and the sentence lives in the locales, like every other
-- refusal in this module.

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
  v_old subscription_plans%rowtype;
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
    select * into v_old from subscription_plans where id = v_id;
    if not found then perform app.save_problem('plan_not_found'); end if;
    if v_old.membership_year_id <> v_year
       and exists (select 1 from member_subscriptions ms where ms.plan_id = v_id) then
      perform app.save_problem('plan_year_locked', jsonb_build_object('code', v_old.code));
    end if;

    update subscription_plans set
      membership_year_id = v_year, code = v_code, name_ar = v_name, name_en = v_name_en, stage_id = v_stage,
      list_amount_minor = v_amount, instalments_allowed = v_instalments, due_on = v_due,
      notes = nullif(btrim(coalesce(p_payload ->> 'notes', '')), ''), is_active = v_active
    where id = v_id
    returning * into v_row;
  end if;

  perform app.audit_write('finance.plan_saved', 'subscription_plans', v_row.id, case when v_id is null then 'create' else 'update' end,
    'success', jsonb_build_object('code', v_row.code, 'year', v_year, 'amount_minor', v_amount), 'internal');
  return v_row.id;
exception when unique_violation then
  perform app.save_problem('plan_code_taken', jsonb_build_object('code', v_code));
end $$;

revoke all on function app.fees_plan_save(jsonb) from public;
grant execute on function app.fees_plan_save(jsonb) to authenticated;

-- The public wrappers keep their signatures; a function replaced in `app` is reached by the wrapper unchanged. They are
-- re-stated only so this file is readable on its own.
create or replace function public.fees_arrears(p_year uuid)
returns table (member_id uuid, scout_code text, member_name text, stage_name_ar text, unit_name_ar text,
               due_minor bigint, paid_minor bigint, balance_minor bigint, oldest_due date, days_late integer)
language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select * from app.fees_arrears(p_year) $$;

revoke all on function public.fees_arrears(uuid) from public, anon;
grant execute on function public.fees_arrears(uuid) to authenticated;
