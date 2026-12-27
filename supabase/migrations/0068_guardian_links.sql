-- 0068_guardian_links.sql — M04: a guardian is linked to a member, and the link is the record.
--
-- 0004 created `guardians` and `member_guardians`; nothing in the product has ever written a link except the import and
-- the member form, each of which writes exactly one. This migration gives the module its own verbs, its own rule about
-- who may write, and the one thing the table was missing: **a member has at most one primary guardian.**
--
-- Five rules, each enforced here rather than in a screen:
--
--   1. **One primary per member.** A partial unique index, not a convention: two "first contacts" is a member whose
--      emergency call goes to whichever row the query happened to return first.
--   2. **One family is one guardian.** A phone number already in `guardians` is reused, not copied — two children of one
--      parent point at one row, which is what makes the siblings real rather than inferred from a name.
--   3. **The relation is one of four.** The product's vocabulary is `father`, `mother`, `guardian`, `other`. The column
--      keeps its free text: rows written before this rule carry words like «جد», and rewriting a family record to fit a
--      constraint is not a migration's decision. The function refuses anything outside the four; the screen offers the
--      four and shows a legacy value as it is stored.
--   4. **Writing is a permission, reading is a scope.** `guardians.update` (the code the roles that own membership hold,
--      or `app.is_admin()`) allows a link or an unlink; what a caller may *see* is decided by `app.member_in_scope`,
--      which is the registry's own predicate — so a guardian who also holds an organisation-wide permission by
--      delegation still sees only their own children (the rule 0066 established, applied here from the start).
--   5. **A member without a guardian is a state, not an oversight.** `member_guardian_exemptions` records who decided
--      that a member needs no guardian and why, so the "no guardian" list can be worked to zero instead of being a
--      permanent warning.

-- ---------------------------------------------------------------- one primary per member

-- Before the index, the rule has to be true of the rows that already exist. A second primary is demoted, never deleted:
-- the link and the person stay, only the claim to be the first contact moves.
with ranked as (
  select member_id, guardian_id,
         row_number() over (partition by member_id order by guardian_id) as position
    from member_guardians
   where is_primary
)
update member_guardians mg
   set is_primary = false
  from ranked r
 where r.position > 1
   and mg.member_id = r.member_id
   and mg.guardian_id = r.guardian_id;

create unique index if not exists member_guardians_one_primary
  on member_guardians (member_id) where is_primary;

comment on index member_guardians_one_primary is
  'A member has at most one primary guardian. Enforced here because two first contacts is an emergency call that goes to the wrong person.';

-- ---------------------------------------------------------------- the registry's scope, named once

-- The predicate `count_members` (0047) already used, given a name so a second module cannot write a second version of
-- it. Deliberately built on the **role** source only: a permission held through a delegation does not widen what a
-- person sees about other people's families (0066).
create or replace function app.member_in_scope(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.is_admin()
      or app.can_access_member(p_member)
      or exists (
        select 1
          from members m
         where m.id = p_member
           and m.unit_id in (
             select pu.unit_id from app.my_permitted_units(array['members.view'], array['role']) pu
           )
      )
$$;

revoke all on function app.member_in_scope(uuid) from public;
grant execute on function app.member_in_scope(uuid) to authenticated;

-- The same answer, from the one function. The signature and the numbers are unchanged; only the body moves.
create or replace function app.count_members(p_organization uuid, p_query text default null, p_status text default null)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if app.current_user_id() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  return (
    select count(*)::int
      from members m
     where m.organization_id = p_organization
       and app.member_in_scope(m.id)
       and (p_status is null or m.status = p_status::app.member_status)
       and (
         nullif(btrim(coalesce(p_query, '')), '') is null
         or m.scout_code ilike '%' || btrim(p_query) || '%'
         or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || btrim(p_query) || '%'
         or coalesce(m.first_name_en || ' ' || m.last_name_en, '') ilike '%' || btrim(p_query) || '%'
       )
  );
end $$;

revoke all on function app.count_members(uuid, text, text) from public;
grant execute on function app.count_members(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- the documented exception

create table if not exists member_guardian_exemptions (
  member_id uuid primary key references members(id) on delete cascade,
  reason text not null,
  recorded_by uuid references profiles(id),
  recorded_at timestamptz not null default now(),
  constraint member_guardian_exemptions_reason_ck check (btrim(reason) <> '')
);

comment on table member_guardian_exemptions is
  'A member who needs no guardian, with who decided it and why. The "no guardian" list is worked to zero, not ignored.';

alter table member_guardian_exemptions enable row level security;

revoke all on member_guardian_exemptions from anon, authenticated;
grant select on member_guardian_exemptions to authenticated;

drop policy if exists member_guardian_exemptions_read on member_guardian_exemptions;
create policy member_guardian_exemptions_read on member_guardian_exemptions
  for select to authenticated
  using (app.is_admin() or app.member_in_scope(member_id));

-- ---------------------------------------------------------------- the four relations

create or replace function app.guardian_relation_code(p_relation text)
returns text
language sql
immutable
as $$
  select case lower(btrim(coalesce(p_relation, '')))
    when 'father' then 'father' when 'أب' then 'father' when 'اب' then 'father' when 'الأب' then 'father'
    when 'mother' then 'mother' when 'أم' then 'mother' when 'ام' then 'mother' when 'الأم' then 'mother'
    when 'guardian' then 'guardian' when 'ولي أمر' then 'guardian' when 'ولي امر' then 'guardian'
    when 'other' then 'other' when 'أخرى' then 'other' when 'اخرى' then 'other'
    else null
  end
$$;

revoke all on function app.guardian_relation_code(text) from public;

-- ---------------------------------------------------------------- writing a link

create or replace function app.guardian_link(
  p_member uuid,
  p_guardian_id uuid default null,
  p_full_name text default null,
  p_phone text default null,
  p_email text default null,
  p_relation text default 'guardian',
  p_make_primary boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member members%rowtype;
  v_guardian guardians%rowtype;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_relation text := app.guardian_relation_code(p_relation);
  v_primary boolean := coalesce(p_make_primary, false);
  v_created_guardian boolean := false;
  v_created_link boolean := true;
begin
  if not (app.is_admin() or app.has_permission('guardians.update')) then
    raise exception 'not allowed to link a guardian' using errcode = '42501';
  end if;

  select * into v_member from members m where m.id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not app.member_in_scope(v_member.id) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;

  if v_relation is null then
    perform app.save_problem('relation_invalid', jsonb_build_object('relation', coalesce(p_relation, '')));
  end if;

  if p_guardian_id is not null then
    select * into v_guardian from guardians g where g.id = p_guardian_id;
    if not found then
      perform app.save_problem('guardian_not_found');
    end if;
    -- A name or a number typed beside an existing guardian is not silently applied: the record is the family's, and an
    -- edit to it belongs to the screen that edits a guardian, not to the act of linking one child.
    if v_name <> '' or v_phone <> '' then
      perform app.save_problem('guardian_given_twice');
    end if;
  else
    if v_name = '' then perform app.save_problem('guardian_name_required'); end if;
    if v_phone = '' then perform app.save_problem('guardian_phone_required'); end if;

    v_phone := regexp_replace(v_phone, '[\s\-()]', '', 'g');
    v_phone := translate(v_phone, '٠١٢٣٤٥٦٧٨٩', '0123456789');
    if v_phone ~ '^0\d{9,10}$' then
      v_phone := '+20' || substr(v_phone, 2);
    end if;
    if v_phone !~ '^\+?[0-9]{8,15}$' then
      perform app.save_problem('guardian_phone_invalid');
    end if;

    -- One family is one guardian: the same number twice is two children of one parent, not two parents.
    select * into v_guardian from guardians g where g.phone = v_phone limit 1;
    if found then
      if v_name <> v_guardian.full_name then
        perform app.save_problem('guardian_phone_taken', jsonb_build_object('name', v_guardian.full_name));
      end if;
    else
      insert into guardians (full_name, phone, email) values (v_name, v_phone, v_email)
      returning * into v_guardian;
      v_created_guardian := true;
    end if;
  end if;

  if exists (select 1 from member_guardians mg where mg.member_id = v_member.id and mg.guardian_id = v_guardian.id) then
    perform app.save_problem('already_linked', jsonb_build_object('name', v_guardian.full_name));
  end if;

  -- The first guardian of a member is the primary one unless the caller says otherwise; a member with a primary keeps
  -- it, and the new link waits.
  if not exists (select 1 from member_guardians mg where mg.member_id = v_member.id) then
    v_primary := true;
  end if;
  if v_primary then
    update member_guardians mg set is_primary = false where mg.member_id = v_member.id and mg.is_primary;
  end if;

  insert into member_guardians (member_id, guardian_id, relation, is_primary)
  values (v_member.id, v_guardian.id, v_relation, v_primary)
  on conflict (member_id, guardian_id) do nothing;
  v_created_link := found;

  perform app.audit_write('guardians.linked', 'member_guardians', v_member.id, 'create', 'success',
    jsonb_build_object('organization_id', v_member.organization_id, 'guardian_id', v_guardian.id,
                       'relation', v_relation, 'primary', v_primary, 'new_guardian', v_created_guardian),
    'internal');

  return jsonb_build_object(
    'member_id', v_member.id,
    'guardian_id', v_guardian.id,
    'guardian_name', v_guardian.full_name,
    'relation', v_relation,
    'is_primary', v_primary,
    'created_guardian', v_created_guardian,
    'created_link', v_created_link
  );
end $$;

revoke all on function app.guardian_link(uuid, uuid, text, text, text, text, boolean) from public;
grant execute on function app.guardian_link(uuid, uuid, text, text, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------- undoing a link

create or replace function app.guardian_unlink(p_member uuid, p_guardian uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member members%rowtype;
  v_link member_guardians%rowtype;
  v_promoted uuid;
begin
  if not (app.is_admin() or app.has_permission('guardians.update')) then
    raise exception 'not allowed to unlink a guardian' using errcode = '42501';
  end if;

  select * into v_member from members m where m.id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not app.member_in_scope(v_member.id) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;

  select * into v_link from member_guardians mg where mg.member_id = p_member and mg.guardian_id = p_guardian;
  if not found then
    perform app.save_problem('link_not_found');
  end if;

  delete from member_guardians mg where mg.member_id = p_member and mg.guardian_id = p_guardian;

  -- A member who still has a guardian still has a first contact: the remaining link is promoted rather than leaving the
  -- member with guardians and no primary.
  if v_link.is_primary then
    select mg.guardian_id into v_promoted
      from member_guardians mg
     where mg.member_id = p_member
     order by mg.guardian_id
     limit 1;
    if v_promoted is not null then
      update member_guardians mg set is_primary = true where mg.member_id = p_member and mg.guardian_id = v_promoted;
    end if;
  end if;

  perform app.audit_write('guardians.unlinked', 'member_guardians', p_member, 'delete', 'success',
    jsonb_build_object('organization_id', v_member.organization_id, 'guardian_id', p_guardian,
                       'promoted', v_promoted),
    'internal');

  return jsonb_build_object('member_id', p_member, 'guardian_id', p_guardian, 'promoted_guardian_id', v_promoted);
end $$;

revoke all on function app.guardian_unlink(uuid, uuid) from public;
grant execute on function app.guardian_unlink(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- recording the exception

create or replace function app.member_guardian_exemption_set(p_member uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member members%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not (app.is_admin() or app.has_permission('guardians.update')) then
    raise exception 'not allowed to record an exemption' using errcode = '42501';
  end if;

  select * into v_member from members m where m.id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not app.member_in_scope(v_member.id) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;
  if v_reason = '' then
    perform app.save_problem('reason_required');
  end if;
  -- An exemption says "this member needs no guardian". A member who has one needs no exemption, and recording one
  -- would hide a link that exists.
  if exists (select 1 from member_guardians mg where mg.member_id = p_member) then
    perform app.save_problem('member_has_guardian');
  end if;

  insert into member_guardian_exemptions (member_id, reason, recorded_by)
  values (p_member, v_reason, app.current_user_id())
  on conflict (member_id) do update set reason = excluded.reason,
                                       recorded_by = excluded.recorded_by,
                                       recorded_at = now();

  perform app.audit_write('guardians.exempted', 'member_guardian_exemptions', p_member, 'create', 'success',
    jsonb_build_object('organization_id', v_member.organization_id), 'internal');

  return jsonb_build_object('member_id', p_member, 'reason', v_reason);
end $$;

revoke all on function app.member_guardian_exemption_set(uuid, text) from public;
grant execute on function app.member_guardian_exemption_set(uuid, text) to authenticated;

create or replace function app.member_guardian_exemption_clear(p_member uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_member members%rowtype;
begin
  if not (app.is_admin() or app.has_permission('guardians.update')) then
    raise exception 'not allowed to clear an exemption' using errcode = '42501';
  end if;

  select * into v_member from members m where m.id = p_member;
  if not found then
    perform app.save_problem('member_not_found');
  end if;
  if not app.member_in_scope(v_member.id) then
    raise exception 'this member is outside your scope' using errcode = '42501';
  end if;

  delete from member_guardian_exemptions e where e.member_id = p_member;
  if not found then
    perform app.save_problem('exemption_not_found');
  end if;

  perform app.audit_write('guardians.exemption_cleared', 'member_guardian_exemptions', p_member, 'delete', 'success',
    jsonb_build_object('organization_id', v_member.organization_id), 'internal');

  return jsonb_build_object('member_id', p_member, 'cleared', true);
end $$;

revoke all on function app.member_guardian_exemption_clear(uuid) from public;
grant execute on function app.member_guardian_exemption_clear(uuid) to authenticated;

-- ---------------------------------------------------------------- public wrappers

create or replace function public.guardian_link(
  p_member uuid,
  p_guardian_id uuid default null,
  p_full_name text default null,
  p_phone text default null,
  p_email text default null,
  p_relation text default 'guardian',
  p_make_primary boolean default false
)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.guardian_link(p_member, p_guardian_id, p_full_name, p_phone, p_email, p_relation, p_make_primary) $$;

create or replace function public.guardian_unlink(p_member uuid, p_guardian uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.guardian_unlink(p_member, p_guardian) $$;

create or replace function public.member_guardian_exemption_set(p_member uuid, p_reason text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.member_guardian_exemption_set(p_member, p_reason) $$;

create or replace function public.member_guardian_exemption_clear(p_member uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.member_guardian_exemption_clear(p_member) $$;

revoke all on function public.guardian_link(uuid, uuid, text, text, text, text, boolean) from public, anon;
revoke all on function public.guardian_unlink(uuid, uuid) from public, anon;
revoke all on function public.member_guardian_exemption_set(uuid, text) from public, anon;
revoke all on function public.member_guardian_exemption_clear(uuid) from public, anon;
grant execute on function public.guardian_link(uuid, uuid, text, text, text, text, boolean) to authenticated;
grant execute on function public.guardian_unlink(uuid, uuid) to authenticated;
grant execute on function public.member_guardian_exemption_set(uuid, text) to authenticated;
grant execute on function public.member_guardian_exemption_clear(uuid) to authenticated;
