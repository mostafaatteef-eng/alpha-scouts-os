-- 0232_member_profile_changes.sql — Phase 02 item 3: what a scout may change, and what goes to their leader.
--
-- Today a scout reads their file and changes nothing: `members_save` is a staff path, and the member's own page is
-- read-only. The owner's rule is narrower than "let them edit": a scout may correct the things that are theirs to know
-- (where they go to school, a phone number), a change to who they are (their name, their date of birth) goes to their
-- unit leader for approval, and the register's own facts — membership number, stage, unit, status — stay with the
-- administrator.
--
-- Two tables carry that:
--
--   * `member_field_policy` — one row per field, saying whether a scout may write it directly (`self_edit`) or must ask
--     (`approval_required`). It is **data, not a constant in a function**, so the owner can change his mind about one
--     field without a migration.
--   * `member_field_changes` — one row per request: who asked, which field, the old and new value, and the decision.
--     Append-only in spirit: a decided request is never edited, a new one is made instead.
--
-- **No field is self-editable unless the policy says so, and the policy is checked on the server.** A screen that hides
-- an input is not a permission; `app.member_field_request` refuses a field the policy does not open, whatever the
-- browser sends.
--
-- The defaults below are a judgement, not a fact, and they are stated so they can be argued with:
--
--   self_edit          school, phone, email            — the scout knows these better than the register does
--   approval_required  first/last/father/grandfather   — a name is identity; the leader approves the correction
--                      names (Ar and En), birth_date
--   locked             scout_code, stage_id, unit_id,   — the organisation's own facts; admin only
--                      status, gender, joined_on
--
-- `national_id` and anything health-related are not in the table at all: they are not "locked", they are not part of
-- this path, and a field that is absent is refused by the same check that refuses a field the policy does not open.

-- ---------------------------------------------------------------- the policy

create table if not exists member_field_policy (
  field text primary key,
  self_edit boolean not null default false,
  approval_required boolean not null default false,
  note_ar text,
  constraint member_field_policy_one_way check (not (self_edit and approval_required))
);

comment on table member_field_policy is
  'Per field: may a scout write it directly (self_edit), or must their unit leader approve the change (approval_required)? A field absent from this table cannot be changed by a scout at all (0232).';

insert into member_field_policy (field, self_edit, approval_required, note_ar) values
  ('school', true, false, 'المدرسة'),
  ('phone', true, false, 'رقم هاتف العضو'),
  ('email', true, false, 'البريد الإلكتروني'),
  ('first_name_ar', false, true, 'الاسم الأول'),
  ('father_name_ar', false, true, 'اسم الأب'),
  ('grandfather_name_ar', false, true, 'اسم الجد'),
  ('last_name_ar', false, true, 'اسم العائلة'),
  ('first_name_en', false, true, 'الاسم الأول بالإنجليزية'),
  ('father_name_en', false, true, 'اسم الأب بالإنجليزية'),
  ('grandfather_name_en', false, true, 'اسم الجد بالإنجليزية'),
  ('last_name_en', false, true, 'اسم العائلة بالإنجليزية'),
  ('birth_date', false, true, 'تاريخ الميلاد')
on conflict (field) do nothing;

-- ---------------------------------------------------------------- the requests

do $$ begin
  create type app.field_change_state as enum ('pending', 'approved', 'rejected', 'withdrawn');
exception when duplicate_object then null; end $$;

create table if not exists member_field_changes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  field text not null references member_field_policy(field) on delete restrict,
  old_value text,
  new_value text not null,
  state app.field_change_state not null default 'pending',
  requested_by uuid not null references profiles(id),
  requested_at timestamptz not null default now(),
  decided_by uuid references profiles(id),
  decided_at timestamptz,
  decision_reason text,
  constraint member_field_changes_decision_ck check (
    state = 'pending' or (decided_at is not null and (state = 'withdrawn' or decided_by is not null))
  ),
  constraint member_field_changes_new_ck check (nullif(btrim(new_value), '') is not null)
);

create index if not exists member_field_changes_open_idx
  on member_field_changes (member_id, state) where state = 'pending';

comment on table member_field_changes is
  'A scout''s request to change one field of their own record. A decided row is never edited; a new request is made instead (0232).';

alter table member_field_changes enable row level security;

-- A scout sees their own requests. A leader sees the ones for members in their scope, because deciding is a read first.
drop policy if exists member_field_changes_read on member_field_changes;
create policy member_field_changes_read on member_field_changes
  for select using (
    app.current_user_id() is not null
    and (
      exists (select 1 from members m where m.id = member_field_changes.member_id and m.user_id = app.current_user_id())
      or app.is_admin()
      or app.member_in_scope(member_field_changes.member_id)
    )
  );

-- ---------------------------------------------------------------- what the scout may do

/**
 * The fields this scout may change without asking, and the ones that need their leader. Read by the profile screen to
 * draw an input only where an input will work; the write path checks the same table, so hiding an input is a courtesy
 * and never the permission.
 */
create or replace function app.my_editable_fields()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member uuid;
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select m.id into v_member from members m where m.user_id = app.current_user_id() order by m.created_at limit 1;
  if v_member is null then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'self_edit', coalesce((
      select jsonb_agg(field order by field) from member_field_policy where self_edit
    ), '[]'::jsonb),
    'approval_required', coalesce((
      select jsonb_agg(field order by field) from member_field_policy where approval_required
    ), '[]'::jsonb),
    'open_requests', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'field', c.field, 'old_value', c.old_value, 'new_value', c.new_value,
               'requested_at', c.requested_at) order by c.requested_at desc)
        from member_field_changes c
       where c.member_id = v_member and c.state = 'pending'
    ), '[]'::jsonb)
  );
end $$;

revoke all on function app.my_editable_fields() from public;
grant execute on function app.my_editable_fields() to authenticated;

/**
 * Ask for a change. A field the policy opens is applied at once and the request is recorded as approved by the scout
 * themselves; a field that needs approval is recorded as pending and the member's record is **not** touched until a
 * leader decides. A field that is not in the policy is refused — that is the whole gate.
 */
create or replace function app.member_field_request(p_field text, p_value text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_member members%rowtype;
  v_policy member_field_policy%rowtype;
  v_old text;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into v_member from members m where m.user_id = v_user order by m.created_at limit 1;
  if not found then
    raise exception 'this account is not linked to a scout' using errcode = '42501';
  end if;

  select * into v_policy from member_field_policy p where p.field = lower(btrim(coalesce(p_field, '')));
  if not found then
    raise exception 'this field cannot be changed from here' using errcode = '42501';
  end if;

  -- The old value is read from the record itself, not from the browser: a request that says "from X" is a claim.
  execute format('select ($1).%I::text', v_policy.field) into v_old using v_member;

  insert into member_field_changes (organization_id, member_id, field, old_value, new_value, state,
                                    requested_by, decided_by, decided_at)
  values (v_member.organization_id, v_member.id, v_policy.field, v_old, btrim(p_value),
          case when v_policy.self_edit then 'approved'::app.field_change_state else 'pending'::app.field_change_state end,
          v_user,
          case when v_policy.self_edit then v_user end,
          case when v_policy.self_edit then now() end)
  returning id into v_id;

  -- A self-editable field is applied immediately. The whitelist above is what makes this `execute` safe: the column
  -- name comes from the policy table, never from the caller.
  if v_policy.self_edit then
    execute format('update members set %I = $1 where id = $2', v_policy.field) using btrim(p_value), v_member.id;
  end if;

  return jsonb_build_object('id', v_id, 'state', case when v_policy.self_edit then 'approved' else 'pending' end);
end $$;

revoke all on function app.member_field_request(text, text) from public;
grant execute on function app.member_field_request(text, text) to authenticated;

/**
 * Decide a request. The unit leader decides the requests of the members they hold, an administrator decides any; a
 * scout may withdraw their own. Approving writes the value to the member's record; rejecting and withdrawing change
 * nothing but the request.
 */
create or replace function app.member_field_decide(p_request uuid, p_decision text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_user uuid := app.current_user_id();
  v_row member_field_changes%rowtype;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into v_row from member_field_changes c where c.id = p_request for update;
  if not found then
    raise exception 'unknown request' using errcode = 'P0002';
  end if;
  if v_row.state <> 'pending' then
    raise exception 'this request was already decided' using errcode = '22023';
  end if;

  if v_decision = 'withdrawn' then
    if v_row.requested_by <> v_user then
      raise exception 'only the scout who asked may withdraw' using errcode = '42501';
    end if;
  elsif v_decision in ('approved', 'rejected') then
    -- `member_in_scope` answers "may I see this member", and a scout may see themselves — which would have let the
    -- person who asked approve their own request and made the whole approval step decorative. The requester is
    -- therefore refused here explicitly, whatever their scope says.
    if v_row.requested_by = v_user then
      raise exception 'you cannot decide your own request' using errcode = '42501';
    end if;
    if not (app.is_admin() or app.member_in_scope(v_row.member_id)) then
      raise exception 'this request is outside your scope' using errcode = '42501';
    end if;
  else
    raise exception 'decision_unknown' using errcode = '22023';
  end if;

  if v_decision = 'approved' then
    execute format('update members set %I = $1 where id = $2', v_row.field) using v_row.new_value, v_row.member_id;
  end if;

  update member_field_changes
     set state = v_decision::app.field_change_state,
         decided_by = v_user,
         decided_at = now(),
         decision_reason = nullif(btrim(coalesce(p_reason, '')), '')
   where id = p_request;

  return jsonb_build_object('id', p_request, 'state', v_decision);
end $$;

revoke all on function app.member_field_decide(uuid, text, text) from public;
grant execute on function app.member_field_decide(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- the browser's doors

create or replace function public.my_editable_fields()
returns jsonb language sql stable security invoker set search_path = pg_catalog, public, app
as $$ select app.my_editable_fields() $$;
revoke all on function public.my_editable_fields() from public, anon;
grant execute on function public.my_editable_fields() to authenticated;

create or replace function public.member_field_request(p_field text, p_value text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.member_field_request(p_field, p_value) $$;
revoke all on function public.member_field_request(text, text) from public, anon;
grant execute on function public.member_field_request(text, text) to authenticated;

create or replace function public.member_field_decide(p_request uuid, p_decision text, p_reason text default null)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.member_field_decide(p_request, p_decision, p_reason) $$;
revoke all on function public.member_field_decide(uuid, text, text) from public, anon;
grant execute on function public.member_field_decide(uuid, text, text) to authenticated;
