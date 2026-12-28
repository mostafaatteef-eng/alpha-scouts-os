-- 0180_parent_portal.sql — Phase 02: the guardian's own portal.
--
-- Measured on `cad43de`: of the four portals, the guardian's is the one that was never built. `/parent` rendered the
-- generic landing, `/parent/consents` rendered the same landing, and `/parent/fees` rendered it too. A parent signed in
-- and got nothing, while the data those three screens describe already existed in the database: the guardian links
-- (0068), the consent answers (0091), the invoices and payments (0097). The only guardian read that existed was
-- attendance (0131).
--
-- There was a second, quieter gap: **fees were unreadable to a parent by construction.** `app.fees_invoices` (0098) and
-- every other read in that module are gated on `finance.view`/`finance.create`/`finance.update`, so a guardian asking
-- "what do I owe for my son" could only be answered by a member of staff. That is not a permission a parent should
-- hold: it opens the whole organisation's money. The answer is a read that can only ever return the caller's own
-- children, which is what `app.my_child_fees()` below is.
--
-- ---------------------------------------------------------------- the shape of these three reads
--
-- **None of them takes a member id.** That is the permission, not a detail. 0131 made the same decision for attendance
-- and 0065 for the scout's own portal: a function with a member parameter is a function that can be asked about
-- somebody else, and the answer then depends on a row-level policy being right on every call. A function with no such
-- parameter can only answer about the person asking, and the link it reads is `guardians.user_id`, which the browser
-- cannot set.
--
-- **None of them raises for a signed-in account with no children.** `app.my_portal()` (0177) sends an account to the
-- parent portal when it holds the `parent` role *or* a guardian row. An account an administrator created with the
-- parent role but has not linked to a scout yet is a real, reachable state. Raising `42501` there would put an error on
-- the home screen of a parent whose only problem is that the register has not been filled in yet; the honest answer is
-- "linked: false, children: []", and that discloses nothing.
--
-- **A guardian with two children gets two entries, always.** This is the case that breaks a naive join: `select ...
-- into v_child` picks one row silently, and `join member_guardians` without a lateral aggregate multiplies every
-- consent and every invoice by the number of children. The children are built one row per `member_guardians` row and
-- each child's facts are computed in a lateral subquery bound to that child's id.

-- ---------------------------------------------------------------- 1. the children

/**
 * One entry per child the caller is a guardian of: who they are, where they sit, and whether they can sign in.
 *
 * `status` is the register's own enum, not a word: the screen writes "منتظر", "نشط", "موقوف" in the language the parent
 * reads. `has_account` is not a security fact — it is what decides whether the card offers "his own portal" or says
 * the account has not been activated yet.
 */
create or replace function app.my_children()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_children jsonb;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(child order by child ->> 'name'), '[]'::jsonb)
    into v_children
    from (
      select jsonb_build_object(
               'member_id', m.id,
               'scout_code', m.scout_code,
               'name', btrim(m.first_name_ar || ' ' || m.last_name_ar),
               'stage_name_ar', s.name_ar,
               'unit_name_ar', u.name_ar,
               'status', m.status::text,
               'birth_date', m.birth_date,
               'joined_on', m.joined_on,
               'relation', mg.relation,
               'is_primary', mg.is_primary,
               'has_account', m.user_id is not null
             ) as child
        from member_guardians mg
        join guardians g on g.id = mg.guardian_id and g.user_id = v_user
        join members m on m.id = mg.member_id
        join units u on u.id = m.unit_id
        join scout_stages s on s.id = m.stage_id
    ) rows;

  return jsonb_build_object(
    'linked', jsonb_array_length(v_children) > 0,
    'children', v_children
  );
end $$;

revoke all on function app.my_children() from public;
grant execute on function app.my_children() to authenticated;

comment on function app.my_children() is
  'The caller''s own children from member_guardians: identity, unit, stage, status, and whether each can sign in (0180).';

-- ---------------------------------------------------------------- 2. their consents

/**
 * For each child: whether a consent answer is on file for the wording currently in force, and what it allows.
 *
 * The state is `app.consent_state_code` (0091) — the same function the registration gate and the staff register ask, so
 * a parent and an administrator can never disagree about whether a child is covered. This read does not re-implement
 * that rule and does not soften it: `outdated` means "granted against a wording that has since been replaced", which
 * is a real state a family has to answer again.
 *
 * **Reading is all a parent can do here, and that is deliberate.** Signing goes through the tokenised link
 * (`consent_open` / `consent_submit`, 0091), which asks for the scout code and a verification code, and issuing that
 * link is a staff action (`consent_request_create` requires `consent.create`/`consent.update`). A "sign here" button in
 * the portal would be a second signing path with weaker proof of who is signing, so the screen says what is missing and
 * tells the parent the link comes from the unit.
 */
create or replace function app.my_child_consents()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_children jsonb;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(child order by child ->> 'name'), '[]'::jsonb)
    into v_children
    from (
      select jsonb_build_object(
               'member_id', m.id,
               'name', btrim(m.first_name_ar || ' ' || m.last_name_ar),
               'scout_code', m.scout_code,
               'state', app.consent_state_code(m.id),
               'current_version', (
                 select t.version from consent_texts t
                  where t.organization_id = m.organization_id and t.status = 'published'
               ),
               'answered_version', last_answer.text_version,
               'answered_at', last_answer.recorded_at,
               'answer_status', last_answer.status,
               'media_scope', last_answer.media_scope,
               'health_scope', last_answer.health_scope
             ) as child
        from member_guardians mg
        join guardians g on g.id = mg.guardian_id and g.user_id = v_user
        join members m on m.id = mg.member_id
        left join lateral (
          select c.text_version, c.recorded_at, c.status, c.media_scope, c.health_scope
            from guardian_consents c
           where c.member_id = m.id
           order by c.recorded_at desc
           limit 1
        ) last_answer on true
    ) rows;

  return jsonb_build_object(
    'linked', jsonb_array_length(v_children) > 0,
    'children', v_children
  );
end $$;

revoke all on function app.my_child_consents() from public;
grant execute on function app.my_child_consents() to authenticated;

comment on function app.my_child_consents() is
  'Per child, the consent state in force and the last answer on file. State comes from app.consent_state_code (0091), never re-derived (0180).';

-- ---------------------------------------------------------------- 3. what is owed

/**
 * For each child: every invoice that is not void, what has been paid against it, and the balance. Plus one total.
 *
 * The arithmetic is 0098's arithmetic, not a second definition: `credits` is the sum of `invoice_credits`, `paid` is
 * the sum of `payments` that have not been reversed, and the balance is `total - credits - paid`. A parent's number and
 * the finance screen's number for the same invoice have to be the same number, or both are wrong.
 *
 * **This is a read, not a payment path.** The product is a register, not a collector (DECISIONS.md, owner 2026-12-27):
 * there is no gateway, no card, no online payment. The screen shows the balance and how the unit takes money, and
 * nothing here can move a piastre.
 *
 * `outstanding_minor` sums only invoices with a positive balance, so a credit note larger than the invoice does not
 * quietly pay off a sibling's debt. It is per child, and the total at the end is the sum of the children — which is
 * the only place the two meet.
 */
create or replace function app.my_child_fees()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_children jsonb;
  v_total bigint;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(child order by child ->> 'name'), '[]'::jsonb),
         coalesce(sum((child ->> 'outstanding_minor')::bigint), 0)
    into v_children, v_total
    from (
      select jsonb_build_object(
               'member_id', m.id,
               'name', btrim(m.first_name_ar || ' ' || m.last_name_ar),
               'scout_code', m.scout_code,
               'outstanding_minor', coalesce(bal.outstanding_minor, 0),
               'invoices', coalesce(bal.invoices, '[]'::jsonb)
             ) as child
        from member_guardians mg
        join guardians g on g.id = mg.guardian_id and g.user_id = v_user
        join members m on m.id = mg.member_id
        left join lateral (
          select sum(greatest(i.total_minor - i.credits_minor - i.paid_minor, 0))::bigint as outstanding_minor,
                 jsonb_agg(jsonb_build_object(
                   'invoice_id', i.id,
                   'number', i.year_code || '-' || lpad(i.serial::text, 4, '0'),
                   'year_code', i.year_code,
                   'kind', i.kind,
                   'total_minor', i.total_minor,
                   'credits_minor', i.credits_minor,
                   'paid_minor', i.paid_minor,
                   'balance_minor', i.total_minor - i.credits_minor - i.paid_minor,
                   'state', i.state,
                   'issued_on', i.issued_on,
                   'due_on', i.due_on
                 ) order by i.issued_on desc, i.serial desc) as invoices
            from (
              select inv.id, inv.serial, inv.kind, inv.total_minor, inv.issued_on, inv.due_on, inv.state,
                     y.code as year_code,
                     coalesce((select sum(c.amount_minor) from invoice_credits c where c.invoice_id = inv.id), 0)::bigint
                       as credits_minor,
                     coalesce((select sum(p.amount_minor) from payments p
                                where p.invoice_id = inv.id and p.reversed_at is null), 0)::bigint
                       as paid_minor
                from invoices inv
                join membership_years y on y.id = inv.membership_year_id
               where inv.member_id = m.id
                 and inv.state <> 'void'
            ) i
        ) bal on true
    ) rows;

  return jsonb_build_object(
    'linked', jsonb_array_length(v_children) > 0,
    'children', v_children,
    'outstanding_minor', v_total
  );
end $$;

revoke all on function app.my_child_fees() from public;
grant execute on function app.my_child_fees() to authenticated;

comment on function app.my_child_fees() is
  'Per child, the invoices that are not void with credits, payments and balance, computed as 0098 computes them (0180).';

-- ---------------------------------------------------------------- the browser's three doors

-- Same shape as every other module: `public.` is the door, `app.` is the answer, and the door is `security invoker` so
-- the grants above are the only thing standing between the browser and the function.

create or replace function public.my_children()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select app.my_children() $$;

revoke all on function public.my_children() from public, anon;
grant execute on function public.my_children() to authenticated;

create or replace function public.my_child_consents()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select app.my_child_consents() $$;

revoke all on function public.my_child_consents() from public, anon;
grant execute on function public.my_child_consents() to authenticated;

create or replace function public.my_child_fees()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$ select app.my_child_fees() $$;

revoke all on function public.my_child_fees() from public, anon;
grant execute on function public.my_child_fees() to authenticated;
