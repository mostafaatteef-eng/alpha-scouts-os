-- 0306_a_guardian_code_can_be_consumed_through_the_api.sql
--
-- The fourth defect behind the guardian activation, found by probing the deployed function rather than
-- reading it: with a real guardian, a live code and the right password, the call answered the plain
-- `invalid` that only the paths after the refusal can produce — and the code stayed `issued`, so nothing had
-- been consumed. `consume_guardian_code` works when called directly as the owner, so the failure was the call.
--
-- 0300 granted `app.consume_guardian_code` to the service role and created a public wrapper for *issue* only.
-- PostgREST exposes `public` and nothing else, so `admin.rpc('consume_guardian_code', …)` from the activation
-- function could not resolve: there was no `public.consume_guardian_code` to find. The member path never had
-- this problem because `public.consume_activation_code` has existed since 0029.
--
-- The wrapper is the same shape as the member one: invoker, so the caller's own rights are what count, and
-- executable by the service role alone, because consuming a code is the activation function's step and nobody
-- else's.

create or replace function public.consume_guardian_code(p_code_hash text)
returns table (guardian_id uuid, organization_id uuid)
language sql
security invoker
set search_path = pg_catalog, public, app
as $$
  select * from app.consume_guardian_code(p_code_hash)
$$;

revoke all on function public.consume_guardian_code(text) from public, anon, authenticated;
grant execute on function public.consume_guardian_code(text) to service_role;

-- The value this migration produced: the door the function calls exists, the service role can execute it, and
-- a client cannot. The row count of the table is deliberately not asserted: whether a code is issued or spent
-- is production's business, not this file's.
do $do$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'consume_guardian_code'
      and pg_get_function_identity_arguments(p.oid) = 'p_code_hash text'
  ) then
    raise exception '0306: public.consume_guardian_code is missing, so the activation function cannot spend a code';
  end if;

  if not has_function_privilege('service_role', 'public.consume_guardian_code(text)', 'EXECUTE') then
    raise exception '0306: the service role cannot execute the door the activation function calls';
  end if;

  if has_function_privilege('authenticated', 'public.consume_guardian_code(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.consume_guardian_code(text)', 'EXECUTE') then
    raise exception '0306: a client can spend a guardian code';
  end if;
end
$do$;

insert into supabase_migrations.schema_migrations (version, name)
values ('0306', 'a_guardian_code_can_be_consumed_through_the_api')
on conflict (version) do nothing;

commit;
