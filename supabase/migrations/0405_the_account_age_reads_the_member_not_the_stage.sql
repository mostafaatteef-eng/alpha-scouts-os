-- 0405_the_account_age_reads_the_member_not_the_stage.sql — every member gets his own account, and the age is his.
--
-- The owner's decision (2026-12-30): «الكل يبقى ليه حساب عادي». No age blocks an account any more.
--
-- The rule this replaces was wrong at the root, not just too strict. `app.activation_candidates` judged
-- `scout_stages.min_age < 10`, which is the floor of the stage, not the age of the member sitting in it: a
-- fifteen-year-old in a stage whose floor is seven was refused an account, and a seven-year-old in a stage whose
-- floor is eleven would have been let through. Raising `min_age` would not have fixed it either — it would have
-- redefined the stage and moved the programme's own bands to answer a question about accounts.
--
-- So the age is read from the member's own `birth_date` (0004, `not null`, so it is always there to read), and it is
-- reported as a fact instead of being used as a verdict. What is left in the verdict is what genuinely stops a code:
-- the member already holds an account, or his status is one that is never issued a code (alumni, suspended,
-- withdrawn). Both are facts about the member, not about his stage.
--
-- The guardian link is a separate thing and stays separate: whether a guardian is recorded for the member is
-- reported on his row (`guardian_linked`), because that is what the parent portal will need later, and it has never
-- been what decides whether he may hold an account.
--
-- Two functions change, and both are dropped first: their return shape changes, and `create or replace` cannot
-- change the type of a column in a `returns table`.

-- The stage's own age floor is still a fact the programme keeps, and `app.account_allowed_for_stage` still answers
-- it. It no longer gates anything: this comment is the only place the change is visible from the function itself.
comment on function app.account_allowed_for_stage(uuid) is
  'the stage''s own minimum age as a fact (>= 10); no longer a gate on accounts since 0405';
comment on function app.account_allowed_for_member(uuid) is
  'the stage''s own minimum age for this member''s stage as a fact; no longer a gate on accounts since 0405';

drop function if exists public.activation_candidates(uuid, uuid, uuid, text, int, int);
drop function if exists app.activation_candidates(uuid, uuid, uuid, text, int, int);

create function app.activation_candidates(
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
  -- the member as he is, reported rather than judged
  birth_date date,
  age_years int,
  stage_min_age int,
  guardian_linked boolean,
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
           m.status, m.user_id, m.stage_id, m.unit_id, m.birth_date,
           st.name_ar as st_ar, st.name_en as st_en, st.min_age,
           u.name_ar as un_ar, u.name_en as un_en,
           (select max(c.expires_at) from activation_codes c
             where c.member_id = m.id and c.state = 'issued') as live_expires,
           exists (select 1 from member_guardians mg where mg.member_id = m.id) as has_guardian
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
         birth_date,
         -- his own age, whole years, and null when there is no date to read: an unknown age is reported as unknown,
         -- never guessed from the stage he sits in
         case when birth_date is null then null
              else extract(year from age(current_date, birth_date))::int end,
         min_age,
         has_guardian,
         count(*) over ()::int
  from judged
  order by (verdict = 'ok') desc, scout_code
  limit greatest(p_limit, 1) offset greatest(p_offset, 0)
$$;

revoke all on function app.activation_candidates(uuid, uuid, uuid, text, int, int) from public;
-- The public wrapper below is `security invoker`, so the caller needs execute on this inner function as well.
grant execute on function app.activation_candidates(uuid, uuid, uuid, text, int, int) to authenticated;

-- The screen's read. Authenticated only: an anonymous caller has no organization to list.
create function public.activation_candidates(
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
  member_status text,
  stage_id uuid,
  stage_name_ar text,
  stage_name_en text,
  unit_id uuid,
  unit_name_ar text,
  unit_name_en text,
  eligible boolean,
  reason text,
  live_code_expires_at timestamptz,
  birth_date date,
  age_years int,
  stage_min_age int,
  guardian_linked boolean,
  total_count int
)
language sql
stable
security invoker
set search_path = pg_catalog, public, app
as $$
  select member_id, scout_code, full_name_ar, full_name_en, member_status::text,
         stage_id, stage_name_ar, stage_name_en, unit_id, unit_name_ar, unit_name_en,
         eligible, reason, live_code_expires_at,
         birth_date, age_years, stage_min_age, guardian_linked, total_count
  from app.activation_candidates(p_organization, p_stage, p_unit, p_query, p_limit, p_offset)
$$;

revoke all on function public.activation_candidates(uuid, uuid, uuid, text, int, int) from public;
revoke all on function public.activation_candidates(uuid, uuid, uuid, text, int, int) from anon;
grant execute on function public.activation_candidates(uuid, uuid, uuid, text, int, int) to authenticated;

-- ---------------------------------------------------------------- issuing
-- The same function without the stage-age refusal. Everything else is unchanged: the permission, the hash length, the
-- validity window, the one-live-code rule, and the audit row. What it refuses now is only what the candidate list
-- refuses, so the list and the issuing path still answer the same question the same way.
create or replace function app.issue_activation_code(
  p_member uuid,
  p_code_hash text,
  p_delivery text default 'printed_slip',
  p_valid_days int default 7
)
returns table (code_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public, app
as $$
declare v_org uuid; v_stage uuid;
begin
  if not (app.is_admin() or app.has_permission('users.create', null)) then
    raise exception 'not permitted to issue an activation code' using errcode = '42501';
  end if;
  if length(coalesce(p_code_hash, '')) < 32 then
    raise exception 'a code hash is required' using errcode = '22023';
  end if;
  if p_valid_days is null or p_valid_days < 1 or p_valid_days > 30 then
    raise exception 'the validity has to be between 1 and 30 days' using errcode = '22023';
  end if;

  select m.organization_id, m.stage_id into v_org, v_stage from members m where m.id = p_member;
  if not found then
    raise exception 'unknown member' using errcode = '22023';
  end if;

  -- issuing again revokes the previous live code in the same statement
  update activation_codes c
     set state = 'revoked', revoked_at = now()
   where c.member_id = p_member and c.state = 'issued';

  insert into activation_codes (organization_id, member_id, code_hash, delivery_method, issued_by, expires_at)
  values (v_org, p_member, p_code_hash, p_delivery, app.current_user_id(), now() + make_interval(days => p_valid_days))
  returning id, activation_codes.expires_at into code_id, expires_at;

  perform app.audit_write('identity.activation_code_issued', 'activation_codes', code_id, 'issue', 'success',
    jsonb_build_object('member_id', p_member, 'delivery_method', p_delivery, 'valid_days', p_valid_days),
    'confidential');
  return next;
end $$;

revoke all on function app.issue_activation_code(uuid, text, text, int) from public;
revoke all on function app.issue_activation_code(uuid, text, text, int) from anon;
grant execute on function app.issue_activation_code(uuid, text, text, int) to authenticated;

-- The shape this migration produced. Asserting the definition, not a row count: the defect was a rule inside the
-- body, and a fresh database has no members to check it against.
do $do$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('app.activation_candidates(uuid, uuid, uuid, text, int, int)'::regprocedure);

  if position('min_age < 10' in v_def) > 0 or position('''too_young''' in v_def) > 0 then
    raise exception '0405: the candidate list still judges the stage''s age floor';
  end if;

  if position('birth_date' in v_def) = 0 or position('age_years' in v_def) = 0 then
    raise exception '0405: the candidate list does not report the member''s own age';
  end if;

  v_def := pg_get_functiondef('app.issue_activation_code(uuid, text, text, int)'::regprocedure);
  if position('too young for an account' in v_def) > 0 then
    raise exception '0405: issuing a code still refuses a member for his stage''s age floor';
  end if;
end
$do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0405', 'the_account_age_reads_the_member_not_the_stage')
on conflict (version) do nothing;

commit;
