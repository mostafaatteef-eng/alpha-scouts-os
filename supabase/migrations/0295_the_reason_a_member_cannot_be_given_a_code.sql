-- 0295_the_reason_a_member_cannot_be_given_a_code.sql — report the account before the age.
--
-- The candidate list explains each row it will not issue for, and the explanation was ordered by age
-- first. So a scout who already had his own account, in a stage under the account age limit, was
-- labelled «السن أقل من حد الحساب، وليه حساب ولي أمر» — told to the operator as a child whose guardian
-- holds the account, when in fact he holds it himself. P4-MEMBER-01 read that way on the live screen
-- while his `members.user_id` was set.
--
-- Eligibility is unchanged: neither verdict is issuable. What changes is which true reason is printed
-- first. A member with an account is reported as having one, whatever his stage's age limit.
--
-- 0030 is applied and immutable, so the function is replaced here rather than edited there.

create or replace function app.activation_candidates(
  p_organization uuid,
  p_stage uuid default null,
  p_unit uuid default null,
  p_query text default null,
  p_limit int default 500,
  p_offset int default 0
)
returns table (
  member_id uuid,
  scout_code text,
  full_name_ar text,
  full_name_en text,
  member_status app.member_status,
  stage_id uuid,
  stage_name_ar text,
  stage_name_en text,
  unit_id uuid,
  unit_name_ar text,
  unit_name_en text,
  eligible boolean,
  reason text,
  live_code_expires_at timestamptz,
  total_count int
)
language sql
stable
-- Invoker on purpose: row level security on `members` decides what this user can see, exactly as it
-- does for the registry list. A definer function here would leak members across organizations.
set search_path = pg_catalog, public, app
as $$
  with base as (
    select m.id, m.scout_code, m.first_name_ar, m.last_name_ar, m.first_name_en, m.last_name_en,
           m.status, m.user_id, m.stage_id, m.unit_id,
           st.name_ar as st_ar, st.name_en as st_en, st.min_age,
           u.name_ar as un_ar, u.name_en as un_en,
           (select max(c.expires_at) from activation_codes c
             where c.member_id = m.id and c.state = 'issued') as live_expires
    from members m
    join scout_stages st on st.id = m.stage_id
    join units u on u.id = m.unit_id
    where m.organization_id = p_organization
      and (p_stage is null or m.stage_id = p_stage)
      and (p_unit is null or m.unit_id = p_unit)
      and (
        nullif(btrim(coalesce(p_query, '')), '') is null
        or m.scout_code ilike '%' || btrim(p_query) || '%'
        or (m.first_name_ar || ' ' || m.last_name_ar) ilike '%' || btrim(p_query) || '%'
        or coalesce(m.first_name_en || ' ' || m.last_name_en, '') ilike '%' || btrim(p_query) || '%'
      )
  ), judged as (
    select b.*,
           case
             when b.user_id is not null then 'has_account'
             when b.min_age < 10 then 'too_young'
             when b.status not in ('applicant', 'active') then 'status'
             else 'ok'
           end as verdict
    from base b
  )
  select id, scout_code,
         (first_name_ar || ' ' || last_name_ar),
         nullif(btrim(coalesce(first_name_en, '') || ' ' || coalesce(last_name_en, '')), ''),
         status, stage_id, st_ar, st_en, unit_id, un_ar, un_en,
         verdict = 'ok', verdict, live_expires,
         count(*) over ()::int
  from judged
  order by (verdict = 'ok') desc, scout_code
  limit greatest(p_limit, 1) offset greatest(p_offset, 0)
$$;

-- The shape this migration produced: the same function, same signature, and the two clauses in the
-- order that makes the reason true. Asserting the definition, not a row count, because the defect was
-- an order inside the body and a fresh database has no rows to check it against.
do $do$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('app.activation_candidates(uuid, uuid, uuid, text, int, int)'::regprocedure);

  if position('when b.user_id is not null then ''has_account''' in v_def) = 0
     or position('when b.min_age < 10 then ''too_young''' in v_def) = 0 then
    raise exception '0295: the verdict clauses are missing from app.activation_candidates';
  end if;

  if position('when b.user_id is not null then ''has_account''' in v_def)
     > position('when b.min_age < 10 then ''too_young''' in v_def) then
    raise exception '0295: has_account is still judged after too_young';
  end if;

  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname = 'activation_candidates' and p.provolatile = 's'
  ) then
    raise exception '0295: app.activation_candidates is not a stable function';
  end if;
end
$do$;
-- The file records its own version, as every migration from 0253 on does: verify-schema fails a file that
-- does not, because a migration the drift gate cannot see is a migration production will look unapplied
-- against forever. Production already carries this row — it was written by hand in the SQL editor when the
-- migration was applied — so this line is a no-op there and the file, not the database, was the thing that
-- was wrong.
insert into supabase_migrations.schema_migrations (version, name)
values ('0295', 'the_reason_a_member_cannot_be_given_a_code')
on conflict (version) do nothing;

commit;
