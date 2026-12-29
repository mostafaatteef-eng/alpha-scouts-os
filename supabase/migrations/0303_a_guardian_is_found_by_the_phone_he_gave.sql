-- 0303_a_guardian_is_found_by_the_phone_he_gave.sql
--
-- 0302 said the guardian path answered `invalid` because the service role could not read the code table. It
-- could not, and that grant was right to add. Walking the path again after 0302 still answered `invalid`, and
-- the rest of the cause was two more things, neither of them in the data:
--
--   1. the request was refused before the guardian branch ran at all: the precondition demanded a membership
--      number, and a guardian has none. That half is the edge function's (`activation-activate/index.ts`);
--   2. `guardians.phone` is stored in the form `app.normalize_phone` produces — `+201099887766`, and every one
--      of the 14 guardian rows in production is in that form — while the function looked the number up as the
--      digits the caller typed. No guardian row could ever match, so the guardian was always absent.
--
-- The second half belongs here rather than in TypeScript: 0168 says `app.normalize_phone` is the one place a
-- phone is normalised, and a second copy of that rule in the function would drift from it. The way that drift
-- fails is the way it just failed — a guardian who cannot activate, and one sentence saying `invalid`.
--
-- The lookup is service-role only. It answers "is this number a guardian's, and who", which is not a question
-- a browser should be able to ask about an arbitrary number.

create or replace function app.find_guardian_by_phone(p_phone text)
returns table (guardian_id uuid, full_name text, user_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public, app
as $$
  select g.id, g.full_name, g.user_id
  from public.guardians g
  where app.normalize_phone(g.phone) = app.normalize_phone(p_phone)
  -- One number, one account. If two rows carry the same number, the one that already has an account answers,
  -- so the activation is refused as already used instead of opening a second login for the same person. The
  -- order is total (created_at, then id) so the same number always answers the same row.
  order by (g.user_id is null), g.created_at, g.id
  limit 1
$$;

comment on function app.find_guardian_by_phone(text) is
  'The guardian whose stored phone normalises to the one given (0168''s rule). Service-role only: the public activation function is its one caller.';

create or replace function public.find_guardian_by_phone(p_phone text)
returns table (guardian_id uuid, full_name text, user_id uuid)
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select * from app.find_guardian_by_phone(p_phone)
$$;

revoke all on function app.find_guardian_by_phone(text) from public;
grant execute on function app.find_guardian_by_phone(text) to service_role;

revoke all on function public.find_guardian_by_phone(text) from public, anon, authenticated;
grant execute on function public.find_guardian_by_phone(text) to service_role;

-- The value this migration produced, not the row count: a probe guardian whose number is written one way and
-- typed another has to come back as that row, and a number nobody holds has to come back empty. The probe is
-- deleted before the block ends, so nothing is left behind in the table.
do $do$
declare
  v_probe uuid;
  v_found uuid;
  v_count int;
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname = 'find_guardian_by_phone' and p.prosecdef and p.provolatile = 's'
  ) then
    raise exception '0303: app.find_guardian_by_phone is missing, is not security definer, or is not stable';
  end if;

  if has_function_privilege('authenticated', 'public.find_guardian_by_phone(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.find_guardian_by_phone(text)', 'EXECUTE') then
    raise exception '0303: a client can ask the database whose number this is';
  end if;

  if not has_function_privilege('service_role', 'public.find_guardian_by_phone(text)', 'EXECUTE') then
    raise exception '0303: the activation function still cannot look a guardian up';
  end if;

  insert into public.guardians (full_name, phone) values ('0303 probe', '+201000000098')
  returning id into v_probe;

  -- The office types `01000000098`; the row holds `+20100000098`. Both normalise to the same digits.
  select f.guardian_id into v_found from app.find_guardian_by_phone('01000000098') f;
  if v_found is distinct from v_probe then
    raise exception '0303: a guardian typed without the country code did not find his own row (got %)', v_found;
  end if;

  select f.guardian_id into v_found from app.find_guardian_by_phone('+20 100 000 0098') f;
  if v_found is distinct from v_probe then
    raise exception '0303: the same number written with spaces and a plus did not find the row (got %)', v_found;
  end if;

  select count(*) into v_count from app.find_guardian_by_phone('+201000000097') f;
  if v_count <> 0 then
    raise exception '0303: a number nobody holds answered % rows', v_count;
  end if;

  delete from public.guardians g where g.id = v_probe;
end
$do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0303', 'a_guardian_is_found_by_the_phone_he_gave')
on conflict (version) do nothing;

commit;
