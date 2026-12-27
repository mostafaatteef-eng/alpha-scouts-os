-- 0069_guardian_reads.sql — M04: the three lists the screen draws, and the numbers above them.
--
-- One list of guardians with how many members each is linked to; one guardian opened to show every member they are
-- linked to; and the members who have no guardian, so the list can be worked to zero.
--
-- The scope is `app.member_in_scope` (0068) in every one of them, and the gate is `app.is_admin() or
-- app.has_permission('members.view')` — the registry's own permission, because this is the registry seen by family.
-- It is a code people actually hold: `unit_leader`, `membership`, `dgsl`, `gsl` and `admin` all carry it, which is what
-- makes "a leader sees the guardians of their own unit's members" true without inventing a second permission.
--
-- The one number that is a member count — how many members there are — is `app.count_members`, the same function the
-- registry uses, so the two screens cannot disagree about how many members exist.

-- ---------------------------------------------------------------- who may write

-- `guardians.update` is the code this module's write functions check. `admin` carries it from the catalogue's template;
-- the two roles the RACI makes responsible for membership and family records hold `guardians.manage` instead, so they
-- are mapped to the code the screen and the server ask. Additive, like 0037: nothing is removed, and re-running changes
-- nothing.
insert into role_permissions (role_code, permission_code)
select r.code, 'guardians.update'
  from (values ('dgsl'), ('membership')) as r(code)
 where exists (select 1 from roles ro where ro.code = r.code)
on conflict do nothing;

-- ---------------------------------------------------------------- who may read

-- The gate, named once. It is deliberately three ways in, because the product has three kinds of reader and only one of
-- them is a role that holds a permission:
--
--   * `admin`, and any role holding `members.view` or `guardians.view` (membership, dgsl, gsl);
--   * **a post over a unit** — a unit leader reads the families of their own unit. The registry itself reads by
--     appointment rather than by permission (0066), so a permission-only gate would have locked every unit leader out of
--     a screen about their own scouts;
--   * nothing else. A scout's own account holds no post, so it is refused here and reads its family through the member
--     portal (0065).
--
-- What a caller then sees is `app.member_in_scope` row by row, so the gate and the rows agree: passing the gate never
-- means seeing everyone.
create or replace function app.can_read_guardians()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select app.current_user_id() is not null
     and (
       app.is_admin()
       or app.has_permission('members.view')
       or app.has_permission('guardians.view')
       or exists (select 1 from units u where app.can_access_unit(u.id))
     )
$$;

revoke all on function app.can_read_guardians() from public;
grant execute on function app.can_read_guardians() to authenticated;

-- ---------------------------------------------------------------- the numbers

create or replace function app.guardians_summary(p_organization uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_members int;
  v_guardians int;
  v_links int;
  v_without int;
  v_exempt int;
begin
  if not app.can_read_guardians() then
    raise exception 'not allowed to read guardians' using errcode = '42501';
  end if;

  -- The registry's own count, so "how many members" has one answer in both screens.
  v_members := app.count_members(p_organization);

  select count(distinct mg.guardian_id)::int, count(*)::int
    into v_guardians, v_links
    from member_guardians mg
   where app.member_in_scope(mg.member_id);

  select count(*)::int into v_without
    from members m
   where m.organization_id = p_organization
     and app.member_in_scope(m.id)
     and not exists (select 1 from member_guardians mg where mg.member_id = m.id)
     and not exists (select 1 from member_guardian_exemptions e where e.member_id = m.id);

  select count(*)::int into v_exempt
    from member_guardian_exemptions e
   where app.member_in_scope(e.member_id);

  return jsonb_build_object(
    'members', coalesce(v_members, 0),
    'guardians', coalesce(v_guardians, 0),
    'links', coalesce(v_links, 0),
    'without_guardian', coalesce(v_without, 0),
    'exempt', coalesce(v_exempt, 0)
  );
end $$;

revoke all on function app.guardians_summary(uuid) from public;
grant execute on function app.guardians_summary(uuid) to authenticated;

-- ---------------------------------------------------------------- the guardians

create or replace function app.guardians_list(p_organization uuid, p_query text default null)
returns table (
  guardian_id uuid,
  full_name text,
  phone text,
  email text,
  has_account boolean,
  member_count int,
  member_names text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_query text := nullif(btrim(coalesce(p_query, '')), '');
begin
  if not app.can_read_guardians() then
    raise exception 'not allowed to read guardians' using errcode = '42501';
  end if;

  return query
    select g.id, g.full_name, g.phone, g.email, g.user_id is not null,
           count(mg.member_id)::int,
           -- The children, in the order the registry writes a name: family name first.
           string_agg(m.last_name_ar || ' ' || m.first_name_ar, '، ' order by m.last_name_ar, m.first_name_ar)
      from guardians g
      join member_guardians mg on mg.guardian_id = g.id
      join members m on m.id = mg.member_id
     where m.organization_id = p_organization
       and app.member_in_scope(m.id)
       and (v_query is null
            or g.full_name ilike '%' || v_query || '%'
            or g.phone ilike '%' || v_query || '%')
     group by g.id, g.full_name, g.phone, g.email, g.user_id
     order by g.full_name;
end $$;

revoke all on function app.guardians_list(uuid, text) from public;
grant execute on function app.guardians_list(uuid, text) to authenticated;

-- ---------------------------------------------------------------- one guardian, every member

create or replace function app.guardian_detail(p_guardian uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare v_body jsonb;
begin
  if not app.can_read_guardians() then
    raise exception 'not allowed to read a guardian' using errcode = '42501';
  end if;

  select jsonb_build_object(
           'guardian_id', g.id,
           'full_name', g.full_name,
           'phone', g.phone,
           'email', g.email,
           'has_account', g.user_id is not null,
           'members', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'member_id', m.id,
                      'scout_code', m.scout_code,
                      'first_name_ar', m.first_name_ar,
                      'last_name_ar', m.last_name_ar,
                      'unit_name_ar', u.name_ar,
                      'stage_name_ar', st.name_ar,
                      'status', m.status::text,
                      'relation', mg.relation,
                      'is_primary', mg.is_primary
                    ) order by mg.is_primary desc, m.last_name_ar, m.first_name_ar)
               from member_guardians mg
               join members m on m.id = mg.member_id
               join units u on u.id = m.unit_id
               join scout_stages st on st.id = m.stage_id
              where mg.guardian_id = g.id
                and app.member_in_scope(m.id)
           ), '[]'::jsonb)
         )
    into v_body
    from guardians g
   where g.id = p_guardian
     and exists (
       select 1 from member_guardians mg
        where mg.guardian_id = g.id and app.member_in_scope(mg.member_id)
     );

  if v_body is null then
    -- The same answer for "no such guardian" and "not yours": a different one would say whether an id exists.
    perform app.save_problem('guardian_not_found');
  end if;
  return v_body;
end $$;

revoke all on function app.guardian_detail(uuid) from public;
grant execute on function app.guardian_detail(uuid) to authenticated;

-- ---------------------------------------------------------------- members and their guardian state

create or replace function app.members_guardian_status(p_organization uuid, p_only_without boolean default false)
returns table (
  member_id uuid,
  scout_code text,
  first_name_ar text,
  last_name_ar text,
  unit_name_ar text,
  stage_name_ar text,
  status text,
  guardian_count int,
  exemption_reason text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
begin
  if not app.can_read_guardians() then
    raise exception 'not allowed to read guardians' using errcode = '42501';
  end if;

  return query
    select m.id, m.scout_code, m.first_name_ar, m.last_name_ar, u.name_ar, st.name_ar, m.status::text,
           (select count(*)::int from member_guardians mg where mg.member_id = m.id),
           e.reason
      from members m
      join units u on u.id = m.unit_id
      join scout_stages st on st.id = m.stage_id
      left join member_guardian_exemptions e on e.member_id = m.id
     where m.organization_id = p_organization
       and app.member_in_scope(m.id)
       and (
         not coalesce(p_only_without, false)
         or (
           not exists (select 1 from member_guardians mg where mg.member_id = m.id)
           and e.member_id is null
         )
       )
     order by m.last_name_ar, m.first_name_ar
     limit 500;
end $$;

revoke all on function app.members_guardian_status(uuid, boolean) from public;
grant execute on function app.members_guardian_status(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- which tabs the bar may draw

-- The members area draws one tab bar over six screens. A tab the account cannot use must not be drawn at all: drawn and
-- then refused, it tells the person they had access and that something is broken.
--
-- The tabs' visibility is not decided here. `app.my_capabilities` (0075/0076) is the one answer the navigation, the
-- tab bars and each screen's gate read; this module contributes `can_read_guardians` to it and nothing else, so a bar
-- cannot be half-decided by two functions that part company at the first change.


-- ---------------------------------------------------------------- public wrappers

create or replace function public.guardians_summary(p_organization uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.guardians_summary(p_organization) $$;

create or replace function public.guardians_list(p_organization uuid, p_query text default null)
returns table (
  guardian_id uuid, full_name text, phone text, email text,
  has_account boolean, member_count int, member_names text
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.guardians_list(p_organization, p_query) $$;

create or replace function public.guardian_detail(p_guardian uuid)
returns jsonb language sql security invoker set search_path = pg_catalog, public, app
as $$ select app.guardian_detail(p_guardian) $$;

create or replace function public.members_guardian_status(p_organization uuid, p_only_without boolean default false)
returns table (
  member_id uuid, scout_code text, first_name_ar text, last_name_ar text,
  unit_name_ar text, stage_name_ar text, status text, guardian_count int, exemption_reason text
)
language sql security invoker set search_path = pg_catalog, public, app
as $$ select * from app.members_guardian_status(p_organization, p_only_without) $$;


revoke all on function public.guardians_summary(uuid) from public, anon;
revoke all on function public.guardians_list(uuid, text) from public, anon;
revoke all on function public.guardian_detail(uuid) from public, anon;
revoke all on function public.members_guardian_status(uuid, boolean) from public, anon;
grant execute on function public.guardians_summary(uuid) to authenticated;
grant execute on function public.guardians_list(uuid, text) to authenticated;
grant execute on function public.guardian_detail(uuid) to authenticated;
grant execute on function public.members_guardian_status(uuid, boolean) to authenticated;
