-- 0015_members_registry.sql — the members registry (M02), read side and numbering.
--
-- The member tables exist from 0004. This migration adds what a registry needs and
-- nothing that invents data: a membership-number allocator, two read models that run
-- with the caller's permissions (so row level security still decides), and the guard
-- that a membership number is never reused.
--
-- Health and safeguarding columns are deliberately absent from both read models: a
-- registry list is not a medical record, and the screen must not be able to leak one.

create sequence if not exists member_number_seq start 1;

-- Numbers are allocated from a sequence: monotonic, never reused, gaps allowed when a
-- transaction rolls back. The prefix is configuration, not a constant in code.
create or replace function app.next_membership_number(p_organization uuid)
returns text
language plpgsql security definer set search_path = public, app as $$
declare v_prefix text; v_n bigint;
begin
  if not (app.is_admin() or app.has_permission('members.create', null)) then
    raise exception 'not permitted to allocate a membership number' using errcode = '42501';
  end if;
  if not exists (select 1 from organizations o where o.id = p_organization) then
    raise exception 'unknown organization' using errcode = '23503';
  end if;
  select coalesce(c.value ->> 'prefix', 'AS') into v_prefix
  from configuration c where c.key = 'membership_numbering';
  if v_prefix is null then v_prefix := 'AS'; end if;
  v_n := nextval('member_number_seq');
  return v_prefix || '-' || lpad(v_n::text, 4, '0');
end $$;

-- A membership number, once issued, is not rewritten. Correcting a typo is a new number
-- with a recorded reason, so an exported card can always be traced back.
create or replace function app.guard_membership_number() returns trigger
language plpgsql as $$
begin
  if new.scout_code is distinct from old.scout_code
     and coalesce(current_setting('app.allow_membership_renumber', true), 'off') <> 'on' then
    raise exception 'a membership number cannot be changed; issue a new one with a reason'
      using errcode = '23514';
  end if;
  return new;
end $$;

create trigger members_number_immutable before update of scout_code on members
  for each row execute function app.guard_membership_number();

-- Registry search. Invoker rights: the caller sees what their permissions allow.
create or replace function app.search_members(
  p_organization uuid,
  p_query text default null,
  p_stage uuid default null,
  p_unit uuid default null,
  p_status app.member_status default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  member_id uuid, scout_code text, full_name_ar text, full_name_en text,
  gender app.gender, birth_date date, status app.member_status,
  stage_code text, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  is_synthetic boolean, total_count int
)
language sql stable as $$
  with matched as (
    select m.*,
           st.code as st_code, st.name_ar as st_ar, st.name_en as st_en,
           u.code as un_code, u.name_ar as un_ar, u.name_en as un_en
    from members m
    join scout_stages st on st.id = m.stage_id
    join units u on u.id = m.unit_id
    where m.organization_id = p_organization
      and (p_stage is null or m.stage_id = p_stage)
      and (p_unit is null or m.unit_id = p_unit)
      and (p_status is null or m.status = p_status)
      and (
        nullif(btrim(coalesce(p_query, '')), '') is null
        or m.scout_code ilike '%' || btrim(p_query) || '%'
        or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || btrim(p_query) || '%'
        or coalesce(m.first_name_en || ' ' || m.last_name_en, '') ilike '%' || btrim(p_query) || '%'
      )
  )
  select member_id, scout_code, full_name_ar, full_name_en, gender, birth_date, status,
         st_code, st_ar, st_en, unit_id, un_code, un_ar, un_en, is_synthetic,
         count(*) over ()::int
  from (
    select m.id as member_id, m.scout_code,
           (m.first_name_ar || ' ' || m.last_name_ar) as full_name_ar,
           nullif(btrim(coalesce(m.first_name_en, '') || ' ' || coalesce(m.last_name_en, '')), '') as full_name_en,
           m.gender, m.birth_date, m.status,
           m.st_code, m.st_ar, m.st_en, m.unit_id, m.un_code, m.un_ar, m.un_en, m.is_synthetic
    from matched m
    order by m.first_name_ar, m.last_name_ar, m.scout_code
    limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(coalesce(p_offset, 0), 0)
  ) page
$$;

-- One member, with their guardians as names and relations only. No health, no documents.
create or replace function app.member_card(p_member uuid)
returns table (
  member_id uuid, scout_code text, full_name_ar text, full_name_en text,
  gender app.gender, birth_date date, status app.member_status, joined_on date,
  stage_code text, stage_name_ar text, stage_name_en text,
  unit_id uuid, unit_code text, unit_name_ar text, unit_name_en text,
  is_synthetic boolean, guardians jsonb
)
language sql stable as $$
  select m.id, m.scout_code,
         (m.first_name_ar || ' ' || m.last_name_ar),
         nullif(btrim(coalesce(m.first_name_en, '') || ' ' || coalesce(m.last_name_en, '')), ''),
         m.gender, m.birth_date, m.status, m.joined_on,
         st.code, st.name_ar, st.name_en,
         u.id, u.code, u.name_ar, u.name_en, m.is_synthetic,
         coalesce((
           select jsonb_agg(jsonb_build_object('name', g.full_name, 'relation', mg.relation, 'primary', mg.is_primary)
                            order by mg.is_primary desc, g.full_name)
           from member_guardians mg join guardians g on g.id = mg.guardian_id
           where mg.member_id = m.id
         ), '[]'::jsonb)
  from members m
  join scout_stages st on st.id = m.stage_id
  join units u on u.id = m.unit_id
  where m.id = p_member
$$;

grant execute on function app.next_membership_number(uuid) to authenticated;
grant execute on function app.search_members(uuid, text, uuid, uuid, app.member_status, int, int) to authenticated;
grant execute on function app.member_card(uuid) to authenticated;
grant usage, select on sequence member_number_seq to authenticated;
