-- 0304_the_organisation_calendar_needs_an_organisation_grant.sql
--
-- 0299 reverted the unit-leader grant because, with it live, "another unit's calendar cannot be read (42501)"
-- went from passing to accepted. Reading the two functions that check touches settles what happened, and it is
-- not one thing but two.
--
-- The check itself was written against a person who held nothing. `app.calendar_range` refuses at all only when
-- the caller holds no `calendar.view` anywhere:
--
--     if not (v_all or exists (select 1 from app.my_permitted_units(array['calendar.view']))) then
--       raise exception 'not allowed to read the calendar' errcode '42501';
--
-- A unit leader who holds `calendar.view` at his unit — which the `unit_leader` role does carry, measured in
-- production — passes that door legitimately, and then the row filter keeps him to his own unit. So the honest
-- answer for another unit's range is an empty list, not 42501, and the check has to say that. That half is the
-- harness's, and it comes back with the grant.
--
-- The other half is a real defect, and it is the one the question was actually asking about. `v_all` is the
-- organisation-wide read, and it was computed like this:
--
--     v_all := app.is_admin() or app.has_permission('calendar.view', v_org);
--
-- `v_org` comes from the caller's own permitted units, then `coalesce(v_org, app.current_organization_id())`, so
-- it can be null. And `app.has_permission(p, null)` means "do you hold this permission in any scope" — its
-- `via_role` branch says `ur.scope_type = 'organization' or p_scope is null or ur.scope_id = p_scope`. A
-- unit-scoped grant therefore answers true for a question about the organisation, and `v_all` becomes the whole
-- register: every unit's entries. That is the shape to fix, and it is the same shape that would let a unit-scoped
-- grant answer an organisation-wide question anywhere else it is asked with a scope that can be null.
--
-- The organisation-wide read now asks the question it means: is there a grant whose *scope is the organisation*.
-- `app.my_permission_scopes` already answers exactly that — it lists the grants that hold, with their scope — so
-- this asks it rather than re-deriving it. A unit-scoped grant no longer widens the read, and an organisation
-- override or delegation still does, because both appear in that list at organisation scope.
--
-- Nothing here restores the unit-leader grant; that is a separate decision and it comes with the harness change.

create or replace function app.calendar_range(
  p_from timestamptz,
  p_to timestamptz,
  p_unit uuid default null,
  p_include_cancelled boolean default false
)
returns table (
  entry_id uuid, kind text, source text, unit_id uuid, unit_name_ar text,
  subunit_id uuid, subunit_name_ar text,
  title_ar text, title_en text, starts_at timestamptz, ends_at timestamptz, place text,
  leader_id uuid, leader_name text, notes text,
  cancelled boolean, cancel_reason text, can_manage boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, app
as $$
declare
  v_org uuid;
  v_all boolean;
begin
  select s.organization_id into v_org
    from app.my_permitted_units(array['calendar.view', 'calendar.manage']) pu
    join units u on u.id = pu.unit_id
    join organizational_sections s on s.id = u.section_id
   limit 1;
  v_org := coalesce(v_org, app.current_organization_id());

  -- The organisation-wide read asks for an organisation-scoped grant, by name of scope. The permission
  -- question it used to ask answered "yes" for a unit-scoped grant whenever the scope argument was null,
  -- because a null scope there means "in any scope" (0304).
  v_all := app.is_admin() or exists (
    select 1 from app.my_permission_scopes() s
    where s.permission_code = 'calendar.view'
      and s.scope_type = 'organization'
  );

  if p_from is null or p_to is null then
    raise exception 'a calendar range needs two instants' using errcode = '22023';
  end if;
  if p_to <= p_from then
    raise exception 'the range ends before it starts' using errcode = '22023';
  end if;

  if not (v_all or exists (select 1 from app.my_permitted_units(array['calendar.view']))) then
    raise exception 'not allowed to read the calendar' using errcode = '42501';
  end if;

  return query
  select c.id, c.kind::text, c.source::text, c.unit_id, u.name_ar,
         c.subunit_id, su.name_ar,
         c.title_ar, c.title_en, c.starts_at, c.ends_at, c.place,
         c.leader_id, p.full_name_ar, c.notes,
         (c.cancelled_at is not null), c.cancelled_reason,
         (app.is_admin()
          or (c.unit_id is not null and app.has_permission('calendar.manage', c.unit_id))
          -- the same question as v_all, for the same reason: a scope that can be null would let a unit-scoped
          -- grant answer for the organisation's own rows
          or (c.unit_id is null and exists (
            select 1 from app.my_permission_scopes() m
            where m.permission_code = 'calendar.manage' and m.scope_type = 'organization')))
    from calendar_entries c
    left join units u on u.id = c.unit_id
    left join subunits su on su.id = c.subunit_id
    left join profiles p on p.id = c.leader_id
   where c.starts_at < p_to
     and coalesce(c.ends_at, c.starts_at) >= p_from
     and (p_include_cancelled or c.cancelled_at is null)
     and (p_unit is null or c.unit_id = p_unit)
     and (
       (c.unit_id is not null
        and (v_all or exists (
          select 1 from app.my_permitted_units(array['calendar.view']) pu where pu.unit_id = c.unit_id)))
       or (c.unit_id is null and c.organization_id = v_org)
     )
   order by c.starts_at, c.title_ar;
end $$;

revoke all on function app.calendar_range(timestamptz, timestamptz, uuid, boolean) from public;
grant execute on function app.calendar_range(timestamptz, timestamptz, uuid, boolean) to authenticated;

-- The value this migration produced, read back off the definition rather than assumed: the organisation-wide
-- branch no longer asks the permission question with a scope that can be null, and it asks the scope list
-- instead. A later redefinition that puts the old line back is caught here rather than by a unit leader reading
-- another unit's calendar.
do $do$
declare
  v_src text;
begin
  v_src := pg_get_functiondef('app.calendar_range(timestamptz, timestamptz, uuid, boolean)'::regprocedure);

  if v_src like '%has_permission(''calendar.view'', v_org)%' then
    raise exception '0304: the organisation-wide read still asks has_permission with a scope that can be null';
  end if;

  if position('s.scope_type = ''organization''' in v_src) = 0 then
    raise exception '0304: the organisation-wide read does not ask for an organisation-scoped grant';
  end if;

  if position('my_permission_scopes()' in v_src) = 0 then
    raise exception '0304: the organisation-wide read does not read the scope list';
  end if;
end
$do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0304', 'the_organisation_calendar_needs_an_organisation_grant')
on conflict (version) do nothing;

commit;
