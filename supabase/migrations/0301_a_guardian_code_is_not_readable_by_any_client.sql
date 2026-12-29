-- 0301_a_guardian_code_is_not_readable_by_any_client.sql
--
-- 0300 left `guardian_activation_codes` with RLS on and no policies, which is the strongest thing a table can
-- say: no client reads it, and the two security-definer functions are the only door. The schema invariant
-- that every table carries at least one policy then failed the run — and the invariant is right to exist,
-- because "no policy" and "a policy that was forgotten" look identical to a reader.
--
-- This states it instead of leaving it implied: authenticated callers may select nothing from the table. It
-- grants no access, it makes the intent legible, and the invariant keeps its meaning.

create policy guardian_activation_codes_no_client_read
  on public.guardian_activation_codes
  for select
  to authenticated
  using (false);

insert into supabase_migrations.schema_migrations (version, name)
values ('0301', 'a_guardian_code_is_not_readable_by_any_client')
on conflict (version) do nothing;

commit;
