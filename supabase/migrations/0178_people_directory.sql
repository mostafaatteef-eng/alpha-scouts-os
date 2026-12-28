-- 0178_people_directory.sql
--
-- One read for the «الأشخاص» screen: everybody the caller may see, with what each person actually has — a member
-- record, a login account, or both. The two tables stay separate on purpose (the owner's decision, 2026-12-28): a
-- member record and a login account have different lifecycles, and merging them is what produced an account with a
-- member role and no member row falling through to the administrative shell.
--
-- `security invoker`, so the caller's own RLS decides the rows: a leader sees the members they may see and no staff
-- account at all, an administrator sees both. A security-definer read here would have handed every caller the whole
-- directory, which is exactly the mistake this screen must not make.
--
-- The join is on `members.user_id = staff_accounts.user_id`. A member with no account has no `user_id` (null) and
-- cannot be joined to anything, which is why the row is built with a full join on the two keys rather than a left
-- join from either side.

create or replace function public.people_directory(p_limit int default 500, p_offset int default 0)
returns table (
  member_id uuid,
  user_id uuid,
  full_name text,
  scout_code text,
  login_code text,
  role_code text,
  has_record boolean,
  has_account boolean
)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  with m as (
    select mm.id, mm.user_id, btrim(mm.first_name_ar || ' ' || mm.last_name_ar) as nm, mm.scout_code
      from members mm
     order by mm.created_at desc
     limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  ),
  a as (
    select s.user_id, s.full_name, s.login_code
      from staff_accounts s
     where s.disabled_at is null
  )
  select m.id as member_id,
         coalesce(m.user_id, a.user_id) as user_id,
         coalesce(m.nm, a.full_name) as full_name,
         m.scout_code,
         a.login_code,
         ur.role_code,
         (m.id is not null) as has_record,
         (a.user_id is not null) as has_account
    from m
    full join a on a.user_id = m.user_id
    left join user_roles ur on ur.user_id = coalesce(m.user_id, a.user_id)
   order by coalesce(m.nm, a.full_name)
$$;

comment on function public.people_directory(int, int) is
  'Everyone the caller may see, with whether they have a member record, a login account, or both (0178). RLS applies.';

revoke all on function public.people_directory(int, int) from public, anon;
grant execute on function public.people_directory(int, int) to authenticated;
